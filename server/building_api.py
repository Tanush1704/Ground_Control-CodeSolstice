"""Building catalog, document storage, and request-scoped navigation."""

import sqlite3
from contextlib import closing
from functools import lru_cache
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from .settings import building_database_path, shared_writes_disabled
from .buildings import BuildingDocument, compile_building, layout_warnings
from .mall_graph import DATA, MALL_BUILDING, using_building

router = APIRouter(prefix="/api/buildings", tags=["buildings"])
BUILTINS = {"academic": DATA / "academic.json"}


def database():
    path = building_database_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=5)
    connection.execute("""CREATE TABLE IF NOT EXISTS buildings (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, revision INTEGER NOT NULL, document TEXT NOT NULL
    )""")
    return connection


@lru_cache(maxsize=4)
def decode(id_: str, raw: str):
    doc = BuildingDocument.model_validate_json(raw)
    return doc, compile_building(id_, doc)


def builtin(id_: str):
    path = BUILTINS.get(id_)
    return decode(id_, path.read_text()) if path and path.is_file() else None


def record(id_: str):
    if item := builtin(id_):
        return (*item, None)
    with closing(database()) as db:
        row = db.execute("SELECT document, revision FROM buildings WHERE id = ?", (id_,)).fetchone()
    if row is None:
        raise HTTPException(404, "Building not found")
    return (*decode(id_, row[0]), row[1])


@router.get("")
def catalog():
    rows = [{"id": "mall", "name": MALL_BUILDING.layout["name"], "editable": False}]
    with closing(database()) as db:
        rows.extend({"id": row[0], "name": row[1], "editable": True}
                    for row in db.execute("SELECT id, name FROM buildings ORDER BY name, id"))
    return rows


@router.get("/{id_}")
def get_building(id_: str):
    if id_ == "mall":
        return {"id": id_, "layout": MALL_BUILDING.layout, "landmarks": MALL_BUILDING.landmarks,
                "report_landmarks": MALL_BUILDING.report_landmarks, "warnings": [], "document": None, "revision": None}
    doc, graph, revision = record(id_)
    return {"id": id_, "layout": graph.layout, "landmarks": graph.landmarks, "report_landmarks": graph.report_landmarks,
            "warnings": layout_warnings(graph), "document": doc, "revision": revision}


def require_shared_writes():
    if shared_writes_disabled():
        raise HTTPException(403, "Shared building and report changes are disabled in this public demo.")


@router.post("", status_code=201, dependencies=[Depends(require_shared_writes)])
def import_building(document: BuildingDocument):
    id_ = "b-" + uuid4().hex
    graph = compile_building(id_, document)
    encoded = document.model_dump_json()
    with closing(database()) as db, db:
        # Serialize competing imports so retries open the existing model.
        db.execute("BEGIN IMMEDIATE")
        existing = db.execute("SELECT id, revision FROM buildings WHERE document = ? ORDER BY id LIMIT 1",
                              (encoded,)).fetchone()
        if existing:
            id_, revision = existing
        else:
            db.execute("INSERT INTO buildings VALUES (?, ?, ?, ?)", (id_, document.name, 1, encoded))
            revision = 1
    return {"id": id_, "revision": revision, "warnings": layout_warnings(graph)}


class BuildingEdit(BaseModel):
    revision: int = Field(ge=1)
    document: BuildingDocument


@router.put("/{id_}", dependencies=[Depends(require_shared_writes)])
def update_building(id_: str, edit: BuildingEdit):
    if id_ == "mall" or id_ in BUILTINS:
        raise HTTPException(409, "Save a copy to edit this demonstration building")
    graph = compile_building(id_, edit.document)
    with closing(database()) as db, db:
        write = db.execute("UPDATE buildings SET name = ?, document = ?, revision = revision + 1 WHERE id = ? AND revision = ?",
                           (edit.document.name, edit.document.model_dump_json(), id_, edit.revision))
        if write.rowcount != 1:
            raise HTTPException(409, "The building was edited elsewhere. Reload it or save your work as a copy.")
    return {"id": id_, "revision": edit.revision + 1, "warnings": layout_warnings(graph)}


async def building_scope(x_groundcontrol_building: Annotated[str, Header()] = "mall",
                         x_groundcontrol_building_revision: Annotated[int | None, Header()] = None):
    if x_groundcontrol_building == "mall":
        selected = MALL_BUILDING
    else:
        _, selected, revision = record(x_groundcontrol_building)
        if x_groundcontrol_building_revision is not None and x_groundcontrol_building_revision != revision:
            raise HTTPException(409, "The building has changed. Reload the building to continue.")
    with using_building(selected):
        yield
