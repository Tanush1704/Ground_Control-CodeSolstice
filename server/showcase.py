"""Public showcase entry point. Keep persistent data outside the application checkout."""

import os
from importlib import import_module
from pathlib import Path

from .settings import account_origin, account_proxy_origin


def storage_root() -> Path:
    value = os.environ.get("GROUNDCONTROL_SHOWCASE_DATA_DIR")
    if not value or not Path(value).is_absolute():
        raise RuntimeError("Set GROUNDCONTROL_SHOWCASE_DATA_DIR to an absolute path on persistent disk")
    root = Path(value).resolve()
    checkout = Path(__file__).resolve().parents[1]
    if root.is_relative_to(checkout) or not root.is_dir() or not os.access(root, os.W_OK | os.X_OK):
        raise RuntimeError("Showcase storage must be a writable directory outside the application checkout")
    return root


def create_app():
    root = storage_root()
    if not account_origin() or not account_proxy_origin():
        raise RuntimeError("Set both HTTPS origins for the public showcase")
    os.environ.update({
        "GROUNDCONTROL_ACCOUNT_DB": str(root / "accounts.sqlite3"),
        "GROUNDCONTROL_BUILDING_DB": str(root / "buildings.sqlite3"),
        "GROUNDCONTROL_REPORT_DB": str(root / "reports.sqlite3"),
        "GROUNDCONTROL_PUBLIC_DEMO_READ_ONLY": "1",
        "GROUNDCONTROL_CORS_ORIGINS": "",
    })
    return import_module(".main", __package__).app
