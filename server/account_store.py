"""SQLite implementation of the private account repository."""

import json
import os
import sqlite3
from contextlib import closing, contextmanager
from pathlib import Path
from typing import Literal, Protocol

from pydantic import BaseModel, TypeAdapter, ValidationError

from .accessibility import Mobility, PRESETS

class CustomMobility(Mobility):
    """A self-described profile with the existing pedestrian presentation preset."""

    preset: Literal["pedestrian"]
    custom: Literal[True]


AccountMobility = CustomMobility | Mobility
ACCOUNT_MOBILITY = TypeAdapter(AccountMobility)

class SavedMobilityProfile(BaseModel):
    id: int
    name: str
    mobility: AccountMobility


class ProfileCollection(BaseModel):
    profiles: list[SavedMobilityProfile]
    active_id: int | None


PROFILE_NAME_LIMIT = 60
STARTER_LABELS = (
    ("wheelchair", "Manual wheelchair"),
    ("powered", "Powered wheelchair"),
    ("scooter", "Mobility scooter"),
    ("crutches", "Crutch-assisted mobility"),
    ("elderly", "Limited walking endurance"),
)
# Keep the starter aligned with the existing mall demonstration configuration.
ENDURANCE_DEMO = json.loads(
    (Path(__file__).resolve().parents[1] / "data" / "mall.json").read_text()
)["enduranceDemo"]


def starter_rows(account_id: int):
    for preset, name in STARTER_LABELS:
        mobility = PRESETS[preset]
        if preset == ENDURANCE_DEMO["profile"]:
            endurance = mobility.endurance.model_copy(update={"max_distance": ENDURANCE_DEMO["maxDistance"]})
            mobility = Mobility.model_validate(mobility.model_dump() | {"endurance": endurance})
        yield account_id, name, mobility.model_dump_json()


class JourneySummary(BaseModel):
    building_id: str
    building_name: str
    start: str
    end: str
    origin: str
    destination: str


HISTORY_LIMIT = 8

MIGRATIONS = (
    (
        """CREATE TABLE accounts (
            id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL
        )""",
        """CREATE TABLE sessions (
            digest TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            expires_at INTEGER NOT NULL
        )""",
        "CREATE INDEX sessions_expiry ON sessions(expires_at)",
        """CREATE TABLE profiles (
            account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, mobility TEXT NOT NULL
        )""",
    ),
    (
        """CREATE TABLE auth_attempts (
            id INTEGER PRIMARY KEY, bucket TEXT NOT NULL, attempted_at INTEGER NOT NULL
        )""",
        "CREATE INDEX auth_attempts_bucket ON auth_attempts(bucket, attempted_at)",
        "CREATE INDEX auth_attempts_expiry ON auth_attempts(attempted_at)",
    ),
    (
        """CREATE TABLE journeys (
            id INTEGER PRIMARY KEY,
            account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            building_id TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL,
            summary TEXT NOT NULL, UNIQUE(account_id, building_id, start, end)
        )""",
        "CREATE INDEX recent_journeys ON journeys(account_id, id DESC)",
    ),
    (
        """CREATE TABLE mobility_profiles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
            mobility TEXT NOT NULL,
            active INTEGER NOT NULL DEFAULT 0 CHECK(active IN (0, 1))
        )""",
        "CREATE INDEX mobility_profiles_account ON mobility_profiles(account_id, id)",
        "CREATE UNIQUE INDEX one_active_mobility_profile ON mobility_profiles(account_id) WHERE active = 1",
        """INSERT INTO mobility_profiles(account_id, name, mobility, active)
            SELECT account_id, 'Saved mobility profile', mobility, 1 FROM profiles ORDER BY account_id""",
        "DROP TABLE profiles",
    ),
)

MULTIPLE_PROFILES_VERSION = 4
INSERT_PROFILE = "INSERT INTO mobility_profiles(account_id, name, mobility) VALUES (?, ?, ?)"


class AccountStoreUnavailable(RuntimeError):
    pass


class DuplicateAccount(Exception):
    pass


class ProfileNotFound(Exception):
    pass


class AccountRepository(Protocol):
    def register(self, email: str, password_hash: str, session: str, expires: int, now: int, old: str | None) -> int: ...
    def credentials(self, email: str) -> tuple[int, str] | None: ...
    def start_session(self, account_id: int, session: str, expires: int, now: int, old: str | None) -> None: ...
    def account_for_session(self, session: str, now: int) -> tuple[int, str, int] | None: ...
    def revoke(self, session: str) -> None: ...
    def profile(self, account_id: int) -> AccountMobility | None: ...
    def save_profile(self, account_id: int, profile: AccountMobility) -> None: ...
    def clear_profile_data(self, account_id: int) -> None: ...
    def profiles(self, account_id: int) -> ProfileCollection: ...
    def create_profile(self, account_id: int, name: str, profile: AccountMobility) -> ProfileCollection: ...
    def update_profile(self, account_id: int, profile_id: int, name: str | None,
                       mobility: AccountMobility | None) -> ProfileCollection: ...
    def duplicate_profile(self, account_id: int, profile_id: int) -> ProfileCollection: ...
    def remove_profile(self, account_id: int, profile_id: int) -> ProfileCollection: ...
    def activate_profile(self, account_id: int, profile_id: int) -> ProfileCollection: ...
    def journeys(self, account_id: int) -> list[JourneySummary]: ...
    def remember(self, account_id: int, journey: JourneySummary) -> None: ...
    def clear_journeys(self, account_id: int) -> None: ...
    def allow_attempt(self, buckets: tuple[tuple[str, int], ...], now: int, period: int) -> bool: ...


class SQLiteAccounts:
    def __init__(self, path: Path):
        self.path = path

    @contextmanager
    def connect(self):
        try:
            self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            os.close(os.open(self.path, os.O_CREAT | os.O_WRONLY, 0o600))
            with closing(sqlite3.connect(self.path, timeout=5)) as db, db:
                db.execute("PRAGMA foreign_keys = ON")
                version = db.execute("PRAGMA user_version").fetchone()[0]
                if version != len(MIGRATIONS):
                    db.execute("BEGIN IMMEDIATE")
                    version = db.execute("PRAGMA user_version").fetchone()[0]
                    if version > len(MIGRATIONS):
                        raise AccountStoreUnavailable("Account database version is newer than this application")
                    if version == 0 and db.execute("SELECT 1 FROM sqlite_schema LIMIT 1").fetchone():
                        raise AccountStoreUnavailable("Expected an empty account database")
                    for index in range(version, len(MIGRATIONS)):
                        for statement in MIGRATIONS[index]:
                            db.execute(statement)
                        if index + 1 == MULTIPLE_PROFILES_VERSION:
                            accounts_without_profile = db.execute("""
                                SELECT id FROM accounts
                                WHERE NOT EXISTS (SELECT 1 FROM mobility_profiles WHERE account_id = accounts.id)
                            """).fetchall()
                            for (account_id,) in accounts_without_profile:
                                db.executemany(INSERT_PROFILE, starter_rows(account_id))
                        db.execute(f"PRAGMA user_version = {index + 1}")
                    db.commit()
                yield db
        except (OSError, sqlite3.Error, ValidationError) as error:
            raise AccountStoreUnavailable("Account storage is temporarily unavailable") from error

    @staticmethod
    def insert_session(db, account_id, session, expires, now, old):
        db.execute("DELETE FROM sessions WHERE expires_at <= ? OR digest = ?", (now, old))
        db.execute("INSERT INTO sessions VALUES (?, ?, ?)", (session, account_id, expires))

    def register(self, email, password_hash, session, expires, now, old):
        with self.connect() as db:
            account = db.execute(
                "INSERT INTO accounts(email, password_hash) VALUES (?, ?) ON CONFLICT(email) DO NOTHING",
                (email, password_hash),
            )
            if account.rowcount != 1:
                raise DuplicateAccount
            account_id = account.lastrowid
            db.executemany(INSERT_PROFILE, starter_rows(account_id))
            self.insert_session(db, account_id, session, expires, now, old)
            return account_id

    def credentials(self, email):
        with self.connect() as db:
            return db.execute("SELECT id, password_hash FROM accounts WHERE email = ?", (email,)).fetchone()

    def start_session(self, account_id, session, expires, now, old):
        with self.connect() as db:
            self.insert_session(db, account_id, session, expires, now, old)

    def account_for_session(self, session, now):
        with self.connect() as db:
            return db.execute("""SELECT accounts.id, accounts.email, sessions.expires_at FROM sessions
                JOIN accounts ON accounts.id = sessions.account_id
                WHERE sessions.digest = ? AND sessions.expires_at > ?""", (session, now)).fetchone()

    def revoke(self, session):
        with self.connect() as db:
            db.execute("DELETE FROM sessions WHERE digest = ?", (session,))

    @staticmethod
    def collection(db, account_id: int) -> ProfileCollection:
        rows = db.execute("""SELECT id, name, mobility, active FROM mobility_profiles
            WHERE account_id = ? ORDER BY id""", (account_id,))
        profiles = []
        active_id = None
        for profile_id, name, mobility, active in rows:
            profiles.append(SavedMobilityProfile(id=profile_id, name=name, mobility=ACCOUNT_MOBILITY.validate_json(mobility)))
            if active:
                active_id = profile_id
        return ProfileCollection(profiles=profiles, active_id=active_id)

    def profiles(self, account_id):
        with self.connect() as db:
            return self.collection(db, account_id)

    def create_profile(self, account_id, name, profile):
        with self.connect() as db:
            db.execute(INSERT_PROFILE, (account_id, name, profile.model_dump_json()))
            return self.collection(db, account_id)

    def update_profile(self, account_id, profile_id, name, mobility):
        with self.connect() as db:
            result = db.execute("""UPDATE mobility_profiles SET name = coalesce(?, name), mobility = coalesce(?, mobility)
                WHERE account_id = ? AND id = ?""",
                (name, mobility.model_dump_json() if mobility is not None else None, account_id, profile_id))
            if result.rowcount != 1:
                raise ProfileNotFound
            return self.collection(db, account_id)

    def duplicate_profile(self, account_id, profile_id):
        with self.connect() as db:
            suffix = " (copy)"
            result = db.execute("""INSERT INTO mobility_profiles(account_id, name, mobility)
                SELECT account_id, rtrim(substr(name, 1, ?)) || ?, mobility
                FROM mobility_profiles WHERE account_id = ? AND id = ?""",
                (PROFILE_NAME_LIMIT - len(suffix), suffix, account_id, profile_id))
            if result.rowcount != 1:
                raise ProfileNotFound
            return self.collection(db, account_id)

    def remove_profile(self, account_id, profile_id):
        with self.connect() as db:
            result = db.execute("DELETE FROM mobility_profiles WHERE account_id = ? AND id = ?",
                                (account_id, profile_id))
            if result.rowcount != 1:
                raise ProfileNotFound
            return self.collection(db, account_id)

    def activate_profile(self, account_id, profile_id):
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("UPDATE mobility_profiles SET active = 0 WHERE account_id = ? AND active = 1", (account_id,))
            result = db.execute("UPDATE mobility_profiles SET active = 1 WHERE account_id = ? AND id = ?",
                                (account_id, profile_id))
            if result.rowcount != 1:
                raise ProfileNotFound
            return self.collection(db, account_id)

    # Compatibility for the original single-profile account endpoints.
    def profile(self, account_id):
        with self.connect() as db:
            row = db.execute("SELECT mobility FROM mobility_profiles WHERE account_id = ? AND active = 1",
                             (account_id,)).fetchone()
            return ACCOUNT_MOBILITY.validate_json(row[0]) if row else None

    def save_profile(self, account_id, profile):
        with self.connect() as db:
            mobility = profile.model_dump_json()
            result = db.execute("UPDATE mobility_profiles SET mobility = ? WHERE account_id = ? AND active = 1",
                                (mobility, account_id))
            if result.rowcount == 0:
                db.execute("INSERT INTO mobility_profiles(account_id, name, mobility, active) VALUES (?, ?, ?, 1)",
                           (account_id, "Saved mobility profile", mobility))

    def clear_profile_data(self, account_id):
        with self.connect() as db:
            db.execute("DELETE FROM mobility_profiles WHERE account_id = ?", (account_id,))
            db.execute("DELETE FROM journeys WHERE account_id = ?", (account_id,))

    def journeys(self, account_id):
        with self.connect() as db:
            rows = db.execute("SELECT summary FROM journeys WHERE account_id = ? ORDER BY id DESC", (account_id,))
            return [JourneySummary.model_validate_json(row[0]) for row in rows]

    def remember(self, account_id, journey):
        with self.connect() as db:
            db.execute("""INSERT OR REPLACE INTO journeys(account_id, building_id, start, end, summary)
                VALUES (?, ?, ?, ?, ?)""", (account_id, journey.building_id, journey.start, journey.end,
                                              journey.model_dump_json()))
            db.execute("""DELETE FROM journeys WHERE account_id = ? AND id NOT IN
                (SELECT id FROM journeys WHERE account_id = ? ORDER BY id DESC LIMIT ?)""",
                       (account_id, account_id, HISTORY_LIMIT))

    def clear_journeys(self, account_id):
        with self.connect() as db:
            db.execute("DELETE FROM journeys WHERE account_id = ?", (account_id,))

    def allow_attempt(self, buckets, now, period):
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("DELETE FROM auth_attempts WHERE attempted_at <= ?", (now - period,))
            for bucket, limit in buckets:
                count = db.execute("SELECT count(*) FROM auth_attempts WHERE bucket = ?", (bucket,)).fetchone()[0]
                if count >= limit:
                    return False
            db.executemany("INSERT INTO auth_attempts(bucket, attempted_at) VALUES (?, ?)",
                           ((bucket, now) for bucket, _ in buckets))
            return True
