import os
from pathlib import Path

DATA_DIR = Path(os.environ.get("ZETTEL_DATA_DIR", "./data")).resolve()
DB_PATH = DATA_DIR / "zettelbox.db"
ASSETS_DIR = DATA_DIR / "assets"
ACCESS_TOKEN = os.environ.get("ZETTEL_ACCESS_TOKEN", "dev-local-token-change-me")
MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_IMAGE_MIMES = {
    "image/webp": ".webp",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
}
SCHEMA_VERSION = "1.0"
