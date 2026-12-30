"""save.py <log> <result.json>: keep the machine-readable part of an evaluation log."""
import json, sys
line = next(l for l in open(sys.argv[1], encoding="utf-8", errors="replace") if l.startswith("RESULT_JSON"))
json.dump(json.loads(line[12:]), open(sys.argv[2], "w", encoding="utf-8"), indent=1, ensure_ascii=False)
