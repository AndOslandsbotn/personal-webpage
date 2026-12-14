"""Write turning.bin, the dots of LVM's 3D map at level 1 that turn on the project card (assets/js/turning-map.js).

Run it after export_embedding_demo.py. It needs only numpy:

    python3 tools/export_turning_map.py

A third of the 50,000 digits, because the picture is small. The file has each dot's x, y and z (16 bit) and then each dot's
digit (8 bit). preview.png, the still picture, is a screenshot of the first moment.
"""
from pathlib import Path

import numpy as np

FOLDER = Path(__file__).resolve().parents[1] / "content/projects/embedding-zoom"

places = np.fromfile(FOLDER / "lvm-3d-0.bin", "<u2").reshape(-1, 3)
digits = np.fromfile(FOLDER / "labels.bin", "u1")[:len(places)]
some = np.sort(np.random.default_rng(0).permutation(len(places))[:len(places) // 6 * 2])    # an even number, as 16-bit values need
(FOLDER / "turning.bin").write_bytes(places[some].tobytes() + digits[some].tobytes())
print(f"{len(some)} dots, {7 * len(some) / 1000:.0f} kB")
