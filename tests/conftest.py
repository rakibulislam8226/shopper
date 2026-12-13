"""Point the whole test run at a throwaway database before ``app.config`` loads.

The integration suite drops and recreates this database, so it must never be
the development one: whatever ``POSTGRES_DB`` says, tests use ``<name>_test``.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import dotenv_values

_env = dotenv_values(Path(__file__).resolve().parents[1] / ".env")
_db = os.environ.get("POSTGRES_DB") or _env.get("POSTGRES_DB") or "shopper"
os.environ["POSTGRES_DB"] = _db if _db.endswith("_test") else f"{_db}_test"
os.environ["APP_ENV"] = "test"
# The suite makes many calls from one client; the limiter is tested elsewhere.
os.environ["RATE_LIMIT_TIMES"] = "100000"
