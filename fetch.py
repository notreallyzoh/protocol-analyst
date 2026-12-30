"""Download the protocols and models (about 2.9 GB) and verify every checksum. Needs only Python."""
import hashlib
import json
import shutil
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while block := f.read(1 << 20):
            h.update(block)
    return h.hexdigest()


failed = 0
for name, item in json.loads((ROOT / "downloads.json").read_text()).items():
    path = ROOT / name
    if path.exists() and digest(path) == item["sha256"]:
        print("ok      ", name)
        continue
    print("fetching", name, flush=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(path.name + ".part")
    request = urllib.request.Request(item["url"], headers={"User-Agent": "protocol-analyst-setup"})
    with urllib.request.urlopen(request, timeout=60) as response, part.open("wb") as out:
        shutil.copyfileobj(response, out)
    if digest(part) == item["sha256"]:
        part.replace(path)
    else:
        failed += 1
        print("CHECKSUM MISMATCH, not installed:", part)
sys.exit(bool(failed))
