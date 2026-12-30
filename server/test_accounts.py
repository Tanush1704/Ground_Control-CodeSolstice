import asyncio
import json
import os
import sqlite3
import stat
import tempfile
import unittest
from contextlib import closing
from datetime import UTC, datetime
from http.cookies import SimpleCookie
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit

from server.accessibility import PRESETS
from server.account_store import MIGRATIONS, AccountStoreUnavailable, SQLiteAccounts
from server.accounts import SESSION_SECONDS, digest
from server.main import app

LOCAL_ORIGIN = "http://localhost:5179"
PASSWORD = "A long test passphrase"
ALICE = {"email": "alice@example.test", "password": PASSWORD}
BOB = {"email": "bob@example.test", "password": PASSWORD}
PROFILE = PRESETS["wheelchair"].model_dump(mode="json")


class AccountTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.path = Path(directory) / "accounts.sqlite3"
        self.buildings = Path(directory) / "buildings.sqlite3"
        self.reports = Path(directory) / "reports.sqlite3"
        self.enterContext(patch.dict(os.environ, {
            "GROUNDCONTROL_ACCOUNT_DB": str(self.path), "GROUNDCONTROL_ACCOUNT_ORIGIN": "", "GROUNDCONTROL_ACCOUNT_PROXY_ORIGIN": "",
            "GROUNDCONTROL_BUILDING_DB": str(self.buildings), "GROUNDCONTROL_REPORT_DB": str(self.reports),
        }))
        self.now = self.enterContext(patch("server.accounts.clock", return_value=1000))

    async def request(self, path, method="GET", data=None, *, cookie=None, csrf=None, site=LOCAL_ORIGIN, **overrides):
        url = urlsplit(site)
        headers = {"host": url.netloc, "origin": site, "x-groundcontrol-request": "account"}
        if cookie:
            headers["cookie"] = cookie
        if csrf:
            headers["x-csrf-token"] = csrf
        if data is not None:
            headers["content-type"] = "application/json"
        headers.update(overrides)
        messages = []
        body = json.dumps(data).encode() if data is not None else b""
        start = True

        async def receive():
            nonlocal start
            if start:
                start = False
                return {"type": "http.request", "body": body}
            await asyncio.Event().wait()

        async def send(message):
            messages.append(message)

        await asyncio.wait_for(app({
            "type": "http", "asgi": {"version": "3.0", "spec_version": "2.4"},
            "http_version": "1.1", "method": method, "scheme": url.scheme,
            "path": "/api/" + path, "query_string": b"",
            "server": (url.hostname, url.port or 443), "client": ("127.0.0.1", 10000),
            "headers": [(key.encode(), value.encode()) for key, value in headers.items()],
        }, receive, send), timeout=5)
        start, *body_chunks = messages
        raw = b"".join(chunk.get("body", b"") for chunk in body_chunks)
        return start["status"], {k.decode(): v.decode() for k, v in start["headers"]}, json.loads(raw) if raw else None

    async def account(self, credentials=ALICE, operation="register", status=201, **options):
        code, headers, session = await self.request("account/" + operation, "POST", credentials, **options)
        self.assertEqual(code, status)
        self.assertEqual(headers["cache-control"], "no-store")
        cookie = SimpleCookie(headers["set-cookie"])
        item = next(iter(cookie.values()))
        self.assertTrue(item["httponly"])
        self.assertEqual(item["samesite"], "lax")
        self.assertEqual(item["max-age"], str(SESSION_SECONDS))
        self.assertEqual(item["path"], "/")
        self.assertFalse(item["domain"])
        return f"{item.key}={item.value}", session, item

    async def test_https_frontend_rewrite_keeps_origin_csrf_and_secure_cookie_checks(self):
        frontend = "https://frontend.example.test"
        upstream = "backend.example.test"
        with patch.dict(os.environ, {"GROUNDCONTROL_ACCOUNT_ORIGIN": frontend,
                                    "GROUNDCONTROL_ACCOUNT_PROXY_ORIGIN": f"https://{upstream}"}):
            cookie, session, secure = await self.account(site=frontend, host=upstream)
            self.assertEqual(secure.key, "__Host-groundcontrol-session")
            self.assertTrue(secure["secure"])
            self.assertEqual((await self.request("account/session", site=frontend, host=upstream, cookie=cookie))[0], 200)
            self.assertEqual((await self.request("account/logout", "POST", site=frontend, host=upstream, cookie=cookie))[0], 403)
            headers = dict(site=frontend, host=upstream, cookie=cookie, csrf=session["csrf_token"])
            self.assertEqual((await self.request("account/logout", "POST", **(headers | {"origin": f"https://{upstream}"})))[0], 403)
            self.assertEqual((await self.request("account/logout", "POST", **(headers | {"host": "other.example.test"})))[0], 403)
            self.assertEqual((await self.request("account/logout", "POST", **headers))[0], 204)

    async def test_public_demo_disables_shared_writes_and_keeps_guest_simulation_available(self):
        from server.test_buildings import example
        from server.test_reports import input_report

        self.enterContext(patch.dict(os.environ, {"GROUNDCONTROL_PUBLIC_DEMO_READ_ONLY": "0"}))
        document = example()
        report = input_report().model_dump(mode="json")
        guest = {"x-groundcontrol-mode": "judge"}
        status, _, imported = await self.request("buildings", "POST", document, **guest)
        self.assertEqual(status, 201)
        path = f"buildings/{imported['id']}"
        self.assertEqual((await self.request("reports", "POST", report, **guest))[0], 201)

        with patch.dict(os.environ, {"GROUNDCONTROL_PUBLIC_DEMO_READ_ONLY": "1"}):
            cookie, _, _ = await self.account()
            for headers in ({}, guest, {"cookie": cookie}):
                with self.subTest(headers=headers):
                    for target, method, data in (
                        ("buildings", "POST", document),
                        (path, "PUT", {"revision": 1, "document": document}),
                        ("reports", "POST", report),
                    ):
                        code, _, result = await self.request(target, method, data, **headers)
                        self.assertEqual(code, 403, result)
                        self.assertIn("disabled in this public demo", result["detail"])
            self.assertEqual((await self.request(path, **guest))[2]["revision"], 1)
            self.assertEqual(len((await self.request("buildings", **guest))[2]), 2)
            self.assertEqual(len((await self.request("reports", **guest))[2]["reports"]), 1)
            self.assertEqual(len((await self.request("reports"))[2]["reports"]), 0)
            scenario = {"start": "entrance", "end": "cinema", "profile": "wheelchair", "changes": {"west_lift": False}}
            code, _, result = await self.request("routes", "POST", scenario, **guest)
            self.assertEqual(code, 200, result)
            self.assertIsNotNone(result["accessible"])

    async def test_session_rotation_logout_and_expiry(self):
        first, _, _ = await self.account()
        second, session, _ = await self.account({"email": "ALICE@EXAMPLE.TEST", "password": PASSWORD},
                                               "login", 200, cookie=first)
        self.assertNotEqual(first, second)
        self.assertEqual((await self.request("account/session", cookie=first))[0], 401)
        self.assertEqual((await self.request("account/session", cookie=second))[2], session)
        status, headers, _ = await self.request("account/logout", "POST", cookie=second, csrf=session["csrf_token"])
        self.assertEqual(status, 204)
        self.assertIn("Max-Age=0", headers["set-cookie"])
        self.assertEqual((await self.request("account/session", cookie=second))[0], 401)
        third, _, _ = await self.account(ALICE, "login", 200)
        self.now.return_value = 1000 + SESSION_SECONDS
        self.assertEqual((await self.request("account/session", cookie=third))[0], 401)

    async def test_account_profiles_are_private_and_persist_after_logout(self):
        alice, session, _ = await self.account()
        bob, other_session, _ = await self.account(BOB)
        self.assertEqual((await self.request("account/profile", "PUT", PROFILE, cookie=alice, csrf=session["csrf_token"]))[0], 200)
        self.assertIsNone((await self.request("account/profile", cookie=bob))[2])
        modified = PRESETS["pedestrian"].model_dump(mode="json")
        self.assertEqual((await self.request("account/profile", "PUT", modified, cookie=bob, csrf=other_session["csrf_token"]))[0], 200)
        self.assertEqual((await self.request("account/profile", "PUT", {**PROFILE, "account_id": 2},
                                             cookie=alice, csrf=session["csrf_token"]))[0], 422)
        self.assertEqual((await self.request("account/profile"))[0], 401)
        self.assertEqual((await self.request("account/profile", "PUT", PROFILE))[0], 401)
        await self.request("account/logout", "POST", cookie=alice, csrf=session["csrf_token"])
        restored, _, _ = await self.account(ALICE, "login", 200)
        self.assertEqual((await self.request("account/profile", cookie=restored))[2], PROFILE)
        self.assertEqual((await self.request("account/profile", cookie=bob))[2], modified)

    async def test_custom_profile_round_trip_and_invalid_edit_preserves_saved_values(self):
        cookie, session, _ = await self.account()
        csrf = session["csrf_token"]
        custom = {**PRESETS["pedestrian"].model_dump(mode="json"), "custom": True}
        custom["hard"].update(width=0.81, passage=1.16, turning=1.8, stairs=False, surfaces=["rubber"])
        custom["endurance"].update(max_distance=34, speed=0.55, rest_seconds=80, rest_requirement="aid_space")
        custom["preferences"].update(prefer_seating=True)
        path = "account/profile"
        self.assertEqual((await self.request(path, "PUT", custom, cookie=cookie, csrf=csrf))[2], custom)
        invalid = {**custom, "hard": {**custom["hard"], "width": 0}}
        self.assertEqual((await self.request(path, "PUT", invalid, cookie=cookie, csrf=csrf))[0], 422)
        self.assertEqual((await self.request(path, "GET", cookie=cookie, csrf=csrf))[2], custom)
        restored, second, _ = await self.account(ALICE, "login", 200, cookie=cookie)
        self.assertEqual((await self.request(path, "GET", cookie=restored, csrf=second["csrf_token"]))[2], custom)

    async def test_stale_editor_cannot_read_or_overwrite_a_different_accounts_profile(self):
        alice, a, _ = await self.account()
        bob, b, _ = await self.account(BOB, cookie=alice)
        path = "account/profile"
        bob_profile = PRESETS["scooter"].model_dump(mode="json")
        self.assertEqual((await self.request(path, "PUT", bob_profile, cookie=bob, csrf=b["csrf_token"]))[0], 200)
        status, _, body = await self.request(path, cookie=bob, csrf=a["csrf_token"])
        self.assertEqual(status, 403)
        self.assertNotIn("hard", body)
        self.assertEqual((await self.request(path, "PUT", PROFILE, cookie=bob, csrf=a["csrf_token"]))[0], 403)
        self.assertEqual((await self.request(path, cookie=bob, csrf=b["csrf_token"]))[2], bob_profile)
        self.assertEqual((await self.request(path, cookie=alice))[0], 401)

    async def test_history_is_private_bounded_and_clearable(self):
        alice, a, _ = await self.account()
        bob, b, _ = await self.account(BOB)
        path = "account/journeys"
        trip = {"start": "entrance", "end": "cinema"}
        owner = {"cookie": alice, "csrf": a["csrf_token"]}
        other = {"cookie": bob, "csrf": b["csrf_token"]}
        for method in ("GET", "POST", "DELETE"):
            self.assertEqual((await self.request(path, method, trip))[0], 401)
            self.assertEqual((await self.request(path, method, trip, cookie=bob, csrf=a["csrf_token"]))[0], 403)
        for end in ("cinema", "cinema", "food", "books", "cafe", "market", "fashion", "seating", "washroom", "exit"):
            status, headers, history = await self.request(path, "POST", {**trip, "end": end}, **owner)
            self.assertEqual(status, 200)
            self.assertEqual(headers["cache-control"], "no-store")
        self.assertEqual(len(history), 8)
        self.assertEqual(history[0]["end"], "exit")
        self.assertEqual((await self.request(path, **other))[2], [])
        await self.request(path, "POST", trip, **other)
        self.assertEqual((await self.request(path, "DELETE", **owner))[0], 204)
        self.assertEqual((await self.request(path, **owner))[2], [])
        self.assertEqual(len((await self.request(path, **other))[2]), 1)

    async def test_history_rejects_spoofed_fields_and_wrong_building(self):
        cookie, session, _ = await self.account()
        async def record(**fields):
            return await self.request("account/journeys", "POST", fields, cookie=cookie, csrf=session["csrf_token"])
        self.assertEqual((await record(start="entrance", end="lab"))[0], 422)
        self.assertEqual((await record(start="entrance", end="cinema", account_id=1))[0], 422)
        self.assertEqual((await record(start="cinema", end="cinema"))[0], 422)
        self.assertEqual((await record(start="entrance", end="cinema"))[2][0]["building_id"], "mall")

    async def test_judge_reports_do_not_change_visitor_routes_or_evidence(self):
        judge = {"x-groundcontrol-mode": "judge"}
        trip = {"start": "entrance", "end": "cinema", "profile": PROFILE,
                "use_saved_reports": True, "strategy": "balanced"}
        before = (await self.request("routes", "POST", trip))[2]
        report = {"landmark_id": "west_ground", "feature_id": "west_lift", "source": "Demo visitor",
                  "observed_at": datetime.now(UTC).isoformat(), "observation_type": "outage"}
        self.assertEqual((await self.request("reports", "POST", report, **judge))[0], 201)
        self.assertEqual(len((await self.request("reports", **judge))[2]["reports"]), 1)
        self.assertEqual((await self.request("reports"))[2]["reports"], [])
        self.assertEqual((await self.request("reports/evidence"))[2]["features"], {})
        self.assertEqual((await self.request("routes", "POST", trip))[2], before)
        demo = (await self.request("routes", "POST", trip, **judge))[2]
        self.assertIn("east_ground", demo["accessible"]["nodes"])
        self.assertIn("west_ground", before["accessible"]["nodes"])

    async def test_writes_require_correct_origin_intent_and_session_csrf(self):
        alice, session, _ = await self.account()
        _, other, _ = await self.account(BOB)
        for options in ({}, {"csrf": "wrong"}, {"csrf": other["csrf_token"]},
                        {"csrf": session["csrf_token"], "origin": "https://foreign.example"},
                        {"csrf": session["csrf_token"], "origin": ""},
                        {"csrf": session["csrf_token"], "sec-fetch-site": "same-site"},
                        {"csrf": session["csrf_token"], "x-groundcontrol-request": ""}):
            with self.subTest(options=list(options)):
                self.assertEqual((await self.request("account/profile", "PUT", PROFILE, cookie=alice, **options))[0], 403)
                self.assertEqual((await self.request("account/logout", "POST", cookie=alice, **options))[0], 403)
        self.assertIsNone((await self.request("account/profile", cookie=alice))[2])

    async def test_cross_origin_registration_and_login_are_rejected(self):
        for operation in ("register", "login"):
            for options in ({"origin": "https://foreign.example"}, {"origin": ""}, {"x-groundcontrol-request": ""},
                            {"sec-fetch-site": "cross-site"}, {"site": "http://foreign.example"}):
                with self.subTest(operation=operation, options=options):
                    self.assertEqual((await self.request("account/" + operation, "POST", ALICE, **options))[0], 403)
        self.assertFalse(self.path.exists())

    async def test_https_requires_configured_origin_and_uses_secure_host_cookie(self):
        origin = "https://accounts.example.test"
        self.assertEqual((await self.request("account/register", "POST", ALICE, site=origin))[0], 403)
        with patch.dict(os.environ, {"GROUNDCONTROL_ACCOUNT_ORIGIN": origin}):
            self.assertEqual((await self.request("account/register", "POST", ALICE))[0], 403)
            cookie, _, item = await self.account(site=origin)
            self.assertEqual(item.key, "__Host-groundcontrol-session")
            self.assertTrue(item["secure"])
            self.assertEqual((await self.request("account/session", cookie=cookie, site=origin))[0], 200)

    async def test_passwords_and_sessions_use_private_storage(self):
        cookie, _, item = await self.account()
        with closing(sqlite3.connect(self.path)) as db:
            password_hash = db.execute("SELECT password_hash FROM accounts").fetchone()[0]
            stored = db.execute("SELECT digest FROM sessions").fetchone()[0]
        self.assertTrue(password_hash.startswith("$argon2id$"))
        self.assertNotIn(PASSWORD, password_hash)
        self.assertEqual(stored, digest(item.value))
        self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)
        self.assertFalse(self.reports.exists())
        self.assertFalse(self.buildings.exists())
        with self.subTest("a fresh repository can read the active session"):
            self.assertIsNotNone(SQLiteAccounts(self.path).account_for_session(digest(item.value), 1001))
            self.assertEqual((await self.request("account/session", cookie=cookie))[0], 200)

    async def test_account_db_cannot_point_to_public_simulation_store(self):
        for path in (self.buildings, self.reports, self.reports.with_name("reports-academic.sqlite3"),
                     self.reports.parent / "judge" / self.reports.name):
            with self.subTest(path=path.name), patch.dict(os.environ, {"GROUNDCONTROL_ACCOUNT_DB": str(path)}):
                self.assertEqual((await self.request("account/register", "POST", ALICE))[0], 503)
                self.assertFalse(path.exists())

    async def test_delete_profile_is_private_and_requires_current_csrf(self):
        alice, first, _ = await self.account()
        bob, second, _ = await self.account(BOB)
        for cookie, session in ((alice, first), (bob, second)):
            self.assertEqual((await self.request("account/profile", "PUT", PROFILE,
                                                cookie=cookie, csrf=session["csrf_token"]))[0], 200)
            await self.request("account/journeys", "POST", {"start": "entrance", "end": "cinema"},
                               cookie=cookie, csrf=session["csrf_token"])
        self.assertEqual((await self.request("account/profile", "DELETE"))[0], 401)
        for token in (None, second["csrf_token"]):
            self.assertEqual((await self.request("account/profile", "DELETE", cookie=alice, csrf=token))[0], 403)
        self.assertEqual((await self.request("account/profile", "DELETE", cookie=alice, csrf=first["csrf_token"]))[0], 204)
        self.assertIsNone((await self.request("account/profile", cookie=alice))[2])
        self.assertEqual((await self.request("account/profile", cookie=bob))[2], PROFILE)

        for cookie, session, expected in ((alice, first, 0), (bob, second, 1)):
            rows = (await self.request("account/journeys", cookie=cookie, csrf=session["csrf_token"]))[2]
            self.assertEqual(len(rows), expected)

    async def test_new_accounts_get_five_editable_starters_and_login_never_reseeds(self):
        first, session, _ = await self.account()
        auth = {"cookie": first, "csrf": session["csrf_token"]}
        status, headers, initial = await self.request("account/profiles", **auth)
        self.assertEqual((status, headers["cache-control"]), (200, "no-store"))
        self.assertIsNone(initial["active_id"])
        self.assertEqual([row["name"] for row in initial["profiles"]],
                         ["Manual wheelchair", "Powered wheelchair", "Mobility scooter",
                          "Crutch-assisted mobility", "Limited walking endurance"])
        for row, preset in zip(initial["profiles"], ("wheelchair", "powered", "scooter", "crutches", "elderly")):
            expected = PRESETS[preset].model_dump(mode="json")
            if preset == "elderly":
                expected["endurance"]["max_distance"] = 16
            self.assertEqual(row["mobility"], expected)
        last = None
        for profile in initial["profiles"]:
            self.assertEqual((await self.request(f"account/profiles/{profile['id']}", "DELETE", **auth))[0], 200)
            last = profile
        second, session, _ = await self.account(ALICE, "login", 200, cookie=first)
        auth = {"cookie": second, "csrf": session["csrf_token"]}
        self.assertEqual((await self.request("account/profiles", **auth))[2], {"active_id": None, "profiles": []})
        custom = dict(PRESETS["pedestrian"].model_dump(mode="json"), custom=True)
        status, _, record = await self.request("account/profiles", "POST", {"name": "My route", "mobility": custom}, **auth)
        self.assertEqual(status, 201)
        self.assertGreater(record["profiles"][0]["id"], last["id"])
        self.assertEqual(record["profiles"][0]["mobility"], custom)

    async def test_independent_profiles_history_and_account_boundaries(self):
        first, alice, _ = await self.account()
        other, bob, _ = await self.account(BOB)
        owner = {"cookie": first, "csrf": alice["csrf_token"]}
        stranger = {"cookie": other, "csrf": bob["csrf_token"]}
        status, _, result = await self.request("account/profiles", **owner)
        starter = result["profiles"][0]
        path = f"account/profiles/{starter['id']}"
        self.assertEqual((await self.request(path + "/active", "PUT", **owner))[2]["active_id"], starter["id"])
        history = {"start": "entrance", "end": "cinema"}
        self.assertEqual((await self.request("account/journeys", "POST", history, **owner))[0], 200)
        self.assertEqual((await self.request("account/profiles", cookie=first))[0], 403)
        self.assertEqual((await self.request("account/profiles"))[0], 401)
        self.assertEqual((await self.request("account/profiles", cookie=other, csrf=alice["csrf_token"]))[0], 403)
        for verb, suffix, data in (("PATCH", "", {"name": "Outside account"}), ("DELETE", "", None),
                                    ("PUT", "/active", None), ("POST", "/duplicate", None)):
            self.assertEqual((await self.request(path + suffix, verb, data, **stranger))[0], 404)
        status, _, result = await self.request(path + "/duplicate", "POST", **owner)
        self.assertEqual(status, 201)
        copy = result["profiles"][-1]
        self.assertEqual(copy["mobility"], starter["mobility"])
        self.assertEqual(result["active_id"], starter["id"])
        copy_path = f"account/profiles/{copy['id']}"
        edited = PRESETS["scooter"].model_dump(mode="json")
        result = (await self.request(copy_path, "PATCH", {"name": "Test alternative", "mobility": edited}, **owner))[2]
        self.assertEqual(result["profiles"][0], starter)
        self.assertEqual(result["profiles"][-1]["mobility"], edited)
        self.assertEqual(result["profiles"][-1]["name"], "Test alternative")
        self.assertEqual((await self.request(copy_path + "/active", "PUT", **owner))[2]["active_id"], copy["id"])
        self.assertEqual((await self.request("account/profile", **owner))[2], edited)
        self.assertIsNone((await self.request(copy_path, "DELETE", **owner))[2]["active_id"])
        self.assertEqual(len((await self.request("account/journeys", **owner))[2]), 1)
        self.assertEqual((await self.request("account/profiles", "DELETE", **owner))[2],
                         {"active_id": None, "profiles": []})
        self.assertEqual((await self.request("account/journeys", **owner))[2], [])
        self.assertEqual(len((await self.request("account/profiles", **stranger))[2]["profiles"]), 5)

    async def test_v6_migration_preserves_saved_profile_session_and_history(self):
        recorded = {"building_id": "mall", "building_name": "Grandview Mall", "start": "entrance",
                    "end": "cinema", "origin": "Main entrance", "destination": "Cinema"}
        saved = PRESETS["pedestrian"].model_dump(mode="json") | {"custom": True}
        with closing(sqlite3.connect(self.path)) as db, db:
            for migration in MIGRATIONS[:3]:
                for statement in migration:
                    db.execute(statement)
            db.execute("PRAGMA user_version = 3")
            db.execute("INSERT INTO accounts VALUES (1, ?, 'saved-hash'), (2, ?, 'other-hash')", (ALICE["email"], BOB["email"]))
            db.execute("INSERT INTO profiles VALUES (1, ?)", (json.dumps(saved),))
            db.execute("INSERT INTO sessions VALUES ('session-digest', 1, 3000)")
            db.execute("INSERT INTO journeys VALUES (1, 1, 'mall', 'entrance', 'cinema', ?)", (json.dumps(recorded),))
        repo = SQLiteAccounts(self.path)
        self.assertEqual(repo.account_for_session("session-digest", 1000), (1, ALICE["email"], 3000))
        collection = repo.profiles(1)
        self.assertEqual(len(collection.profiles), 1)
        self.assertEqual(collection.active_id, collection.profiles[0].id)
        self.assertEqual(collection.profiles[0].mobility.model_dump(mode="json"), saved)
        self.assertEqual(repo.journeys(1)[0].model_dump(), recorded)
        self.assertIsNone(repo.profiles(2).active_id)
        self.assertEqual(len(repo.profiles(2).profiles), 5)
        self.assertEqual(SQLiteAccounts(self.path).profiles(1), collection)
        with closing(sqlite3.connect(self.path)) as db:
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], 4)
            self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0], "ok")
            self.assertFalse(db.execute("PRAGMA foreign_key_check").fetchall())

    async def test_judge_requests_cannot_use_private_endpoints_with_an_existing_cookie(self):
        cookie, session, _ = await self.account()
        for endpoint in ("session", "profile", "profiles", "journeys"):
            status, headers, body = await self.request("account/" + endpoint, cookie=cookie,
                csrf=session["csrf_token"], **{"x-groundcontrol-mode": "judge"})
            self.assertEqual((status, headers["cache-control"]), (403, "no-store"))
            self.assertNotIn(ALICE["email"], str(body))

    async def test_corrupt_private_records_fail_closed(self):
        cookie, _, _ = await self.account()
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("UPDATE mobility_profiles SET mobility = 'private-corrupt-record', active = 1 WHERE id = 1")
        status, _, body = await self.request("account/profile", cookie=cookie)
        self.assertEqual(status, 503)
        self.assertNotIn("private-corrupt-record", str(body))

    async def test_public_validation_omits_submitted_profile_values(self):
        payload = {"profile": {"hard": {"width": "private-dimension"}}, "start": "entrance", "end": "cinema"}
        status, _, body = await self.request("routes", "POST", payload)
        self.assertEqual(status, 422)
        self.assertNotIn("private-dimension", str(body))

    async def test_validation_does_not_echo_submitted_credentials(self):
        for payload in ({**ALICE, "password": "private"}, {"email": "secret-value", "password": PASSWORD},
                        {**ALICE, "unexpected": PASSWORD}, [{**ALICE}]):
            status, headers, detail = await self.request("account/register", "POST", payload)
            self.assertEqual(status, 422)
            self.assertEqual(headers["cache-control"], "no-store")
            for secret in (PASSWORD, "private", "secret-value", ALICE["email"]):
                self.assertNotIn(secret, str(detail))

    async def test_login_errors_are_generic_and_retries_are_throttled(self):
        await self.account()
        wrong = {**ALICE, "password": "wrong password"}
        for attempt in range(8):
            status, _, detail = await self.request("account/login", "POST", wrong)
            self.assertEqual((status, detail), (401, {"detail": "Email or password is incorrect"}))
        status, headers, _ = await self.request("account/login", "POST", ALICE)
        self.assertEqual(status, 429)
        self.assertIn("retry-after", headers)
        self.assertEqual((await self.request("account/login", "POST", BOB))[2], detail)
        self.assertEqual((await self.request("account/register", "POST", ALICE))[0], 409)
        self.now.return_value += 900
        await self.account(ALICE, "login", 200)

    async def test_guest_and_account_routes_ignore_the_private_profile(self):
        request = {"start": "entrance", "end": "cinema", "profile": "wheelchair"}
        status, _, guest = await self.request("routes", "POST", request)
        self.assertEqual(status, 200)
        cookie, session, _ = await self.account()
        self.assertEqual((await self.request("account/profile", "PUT", PRESETS["pedestrian"].model_dump(mode="json"),
                                             cookie=cookie, csrf=session["csrf_token"]))[0], 200)
        self.assertEqual((await self.request("routes", "POST", request, cookie=cookie))[2], guest)

    async def test_migrations_refuse_an_unversioned_simulator_database(self):
        with closing(sqlite3.connect(self.path)) as db:
            db.execute("CREATE TABLE reports(id INTEGER PRIMARY KEY)")
        self.assertEqual((await self.request("account/register", "POST", ALICE))[0], 503)
        with closing(sqlite3.connect(self.path)) as db:
            self.assertEqual(db.execute("SELECT name FROM sqlite_schema").fetchall(), [("reports",)])
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], 0)

    async def test_migrations_preserve_existing_data_and_refuse_newer_schema(self):
        with closing(sqlite3.connect(self.path)) as db, db:
            for statement in MIGRATIONS[0]:
                db.execute(statement)
            db.execute("PRAGMA user_version = 1")
            db.execute("INSERT INTO accounts VALUES (1, ?, ?)", (ALICE["email"], "existing-hash"))
            db.execute("INSERT INTO profiles VALUES (1, ?)", (json.dumps(PROFILE),))
        repo = SQLiteAccounts(self.path)
        self.assertEqual(repo.profile(1).model_dump(mode="json"), PROFILE)
        self.assertEqual(SQLiteAccounts(self.path).credentials(ALICE["email"]), (1, "existing-hash"))
        with closing(sqlite3.connect(self.path)) as db:
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], len(MIGRATIONS))
            db.execute("PRAGMA user_version = 99")
        with self.assertRaises(AccountStoreUnavailable):
            repo.credentials(ALICE["email"])
        self.assertEqual((await self.request("account/register", "POST", BOB))[0], 503)
