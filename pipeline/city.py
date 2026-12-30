"""The city profile, city/seattle.json: the only place for limits and coordinates."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CITY = json.loads((ROOT / "city" / "seattle.json").read_text())
