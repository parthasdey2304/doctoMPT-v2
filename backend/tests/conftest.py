import os
import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

os.environ.setdefault("APP_ENV", "test")
os.environ.setdefault("API_SECRET_KEY", "test-api-secret-key-m1")
os.environ.setdefault("JWT_SECRET", "test-jwt-secret-m1-32-bytes-minimum-key")
