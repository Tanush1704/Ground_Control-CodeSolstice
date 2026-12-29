"""Runtime settings shared by the hosted and local API."""

import os
from pathlib import Path
from urllib.parse import urlsplit


def allowed_origins(value: str | None = None) -> list[str]:
    raw = os.environ.get("GROUNDCONTROL_CORS_ORIGINS", "") if value is None else value
    origins = dict.fromkeys(item.strip().rstrip("/") for item in raw.split(",") if item.strip())
    for origin in origins:
        url = urlsplit(origin)
        if (
            url.scheme not in {"http", "https"}
            or not url.hostname
            or "*" in url.hostname
            or url.path
            or url.query
            or url.fragment
            or url.username is not None
            or url.password is not None
        ):
            raise ValueError("GROUNDCONTROL_CORS_ORIGINS must contain exact http(s) origins")
    return list(origins)



def report_database_path() -> Path:
    override = os.environ.get("GROUNDCONTROL_REPORT_DB")
    if override:
        return Path(override).expanduser()
    return Path(__file__).resolve().parents[1] / ".groundcontrol" / "reports.sqlite3"


def building_database_path() -> Path:
    override = os.environ.get("GROUNDCONTROL_BUILDING_DB")
    if override:
        return Path(override)
    return Path(__file__).resolve().parents[1] / ".groundcontrol" / "buildings.sqlite3"


def account_database_path() -> Path:
    override = os.environ.get("GROUNDCONTROL_ACCOUNT_DB")
    if override:
        return Path(override).expanduser()
    return Path(__file__).resolve().parents[1] / ".groundcontrol" / "accounts.sqlite3"


def account_origin() -> str | None:
    raw = os.environ.get("GROUNDCONTROL_ACCOUNT_ORIGIN")
    if not raw:
        return None
    origins = allowed_origins(raw)
    if len(origins) != 1 or not origins[0].startswith("https://"):
        raise ValueError("GROUNDCONTROL_ACCOUNT_ORIGIN must be one exact HTTPS origin")
    return origins[0]
