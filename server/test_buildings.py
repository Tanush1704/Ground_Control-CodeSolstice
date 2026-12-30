from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from fastapi import HTTPException
from pydantic import ValidationError

from server.accessibility import PRESETS
from server.building_api import BuildingEdit, catalog, get_building, import_building, update_building
from server.buildings import BuildingDocument
from server.main import RouteRequest, routes
from server.mall_graph import building, using_building
from server.building_api import record


def example(**updates):
    return {
        "schema_version": 1, "name": "Test annex", "provenance": "Synthetic test",
        "width": 20, "depth": 16, "floors": [{"id": 0, "label": "Ground"}],
        "nodes": [{"id": "entry", "label": "Entrance", "floor": 0, "x": 0, "z": 0, "kind": "entrance"},
                  {"id": "office", "label": "Office", "floor": 0, "x": 5, "z": 0, "kind": "destination"}],
        "connections": [{"id": "hall", "source": "entry", "target": "office", "label": "Hall",
                         "measurement": "measured", "width": 1.6, "threshold": 0, "surface": "tile"}],
    } | updates


class BuildingTests(TestCase):
    def setUp(self):
        directory = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.dict("os.environ", {"GROUNDCONTROL_BUILDING_DB": str(directory / "buildings.sqlite3"),
                                                  "GROUNDCONTROL_REPORT_DB": str(directory / "reports.sqlite3")}))

    def test_import_catalog_and_default_mall_are_independent(self):
        id_ = import_building(BuildingDocument.model_validate(example()))["id"]
        self.assertIn(id_, [item["id"] for item in catalog()])
        self.assertEqual(get_building(id_)["document"].name, "Test annex")
        with using_building(record(id_)[1]):
            plan = routes(RouteRequest(start="entry", end="office", profile="wheelchair"))
            self.assertEqual(plan["accessible"]["nodes"], ["entry", "office"])
        self.assertEqual(building().id, "mall")
        self.assertIn("entrance", building().nodes)

    def test_default_catalog_and_idempotent_imports(self):
        self.assertEqual([item["id"] for item in catalog()], ["mall"])
        doc = BuildingDocument.model_validate(example())
        first = import_building(doc)
        self.assertEqual(import_building(doc), first)
        other = import_building(BuildingDocument.model_validate(example(name="Another annex")))
        self.assertNotEqual(first["id"], other["id"])
        self.assertEqual(len(catalog()), 3)

    def test_invalid_references_and_floors_are_rejected(self):
        for update in ({"floors": [{"id": 1, "label": "Level"}]},
                       {"connections": [example()["connections"][0] | {"target": "missing"}]},
                       {"connections": [example()["connections"][0] | {"width": -1}]}):
            with self.subTest(update=update), self.assertRaises(ValidationError):
                BuildingDocument.model_validate(example(**update))

    def test_disconnected_import_is_flagged_and_unroutable(self):
        response = import_building(BuildingDocument.model_validate(example(connections=[])))
        self.assertIn("disconnected", response["warnings"][0])
        with using_building(record(response["id"])[1]):
            self.assertIsNone(routes(RouteRequest(start="entry", end="office", profile="wheelchair"))["accessible"])

    def test_estimated_clearance_is_not_verified(self):
        connection = example()["connections"][0] | {"measurement": "estimated"}
        response = import_building(BuildingDocument.model_validate(example(connections=[connection])))
        with using_building(record(response["id"])[1]):
            result = routes(RouteRequest(start="entry", end="office", profile=PRESETS["wheelchair"]))
            self.assertIsNone(result["accessible"])
            self.assertTrue(any(reason["code"] == "measurement_unknown" for reason in result["exclusions"]))


    def test_edits_keep_building_identity_and_reject_stale_revisions(self):
        id_ = import_building(BuildingDocument.model_validate(example()))["id"]
        document = BuildingDocument.model_validate(example(name="Edited annex"))
        updated = update_building(id_, BuildingEdit(revision=1, document=document))
        self.assertEqual((updated["id"], updated["revision"]), (id_, 2))
        self.assertEqual(get_building(id_)["document"].name, "Edited annex")
        with self.assertRaises(HTTPException) as error:
            update_building(id_, BuildingEdit(revision=1, document=document))
        self.assertEqual(error.exception.status_code, 409)

    def test_reference_scale_does_not_make_an_estimated_connection_verified(self):
        floor = {"id": 0, "label": "Street", "plan": {
            "image": "data:image/jpeg;base64,/9j/2Q==", "pixel_width": 100,
            "pixel_height": 100, "metres_per_pixel": .04, "source": "Test plan",
        }}
        link = example()["connections"][0] | {"measurement": "estimated"}
        doc = BuildingDocument.model_validate(example(floors=[floor], connections=[link]))
        id_ = import_building(doc)["id"]
        self.assertEqual(get_building(id_)["document"].floors[0].plan.metres_per_pixel, .04)
        with using_building(record(id_)[1]):
            self.assertIsNone(routes(RouteRequest(start="entry", end="office", profile="wheelchair"))["accessible"])
