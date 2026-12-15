"""Copy the effective resistance demo from the paper's code repository to assets/demos/effective-resistance/.

The demo is made and tested there, in demo/. Never edit the copy.

    python tools/copy_resistance_demo.py path/to/Effective-resistance-in-metric-spaces-experiments
    python tools/copy_resistance_demo.py path/to/... --check     only says whether the copy is up to date
"""
import sys
from pathlib import Path

FILES = ["er-core.js", "er-paint.js", "er-demo.js", "er-closing.js", "er-demo.css", "half-moon.js", "clamp.js", "clamp-closing.js"]
TO = Path(__file__).resolve().parent.parent / "assets/demos/effective-resistance"

source = Path(sys.argv[1]) / "demo"
different = [name for name in FILES
             if not (TO / name).exists() or (TO / name).read_bytes() != (source / name).read_bytes()]
if "--check" in sys.argv:
    sys.exit(f"Not up to date: {', '.join(different)}" if different else 0)
TO.mkdir(parents=True, exist_ok=True)
for name in different:
    (TO / name).write_bytes((source / name).read_bytes())
print("Copied:", ", ".join(different) or "nothing, all files are up to date")
