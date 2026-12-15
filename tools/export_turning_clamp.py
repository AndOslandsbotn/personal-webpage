"""Write turning.bin, the scanned clamp that turns on the project card (assets/js/turning-map.js).

Run it after copy_resistance_demo.py. It needs numpy and scipy:

    python3 tools/export_turning_clamp.py

The file has the x, y and z (16 bit) of each center of the finest cover, and then its voltage (8 bit): 255 in region A and
0 in region C, with the Voronoi-mass measure, as in the demo. preview.png, the still picture, is a screenshot of the first moment.
"""
import base64
import json
import re
from pathlib import Path

import numpy as np
from scipy.sparse import diags
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree

SITE = Path(__file__).resolve().parents[1]
LYING = np.radians(82)  # turned in the plane of the scan, so that the clamp fills a wide picture


def numbers(text):
    return np.frombuffer(base64.b64decode(text), "<u2").astype(float)


data = json.loads(re.search(r"= (\{\"dims.*\});", (SITE / "assets/demos/effective-resistance/clamp.js").read_text()).group(1))
points = np.array(data["low"]) + data["step"] * numbers(data["points"]).reshape(-1, 3)
mass = numbers(data["levels"][-1]["share"])
mass /= mass.sum()

tree = cKDTree(points)
edges = tree.sparse_distance_matrix(tree, data["rho"], output_type="coo_matrix").tocsr()
edges.setdiag(0)
edges.eliminate_zeros()
edges.data[:] = 1
weights = diags(mass) @ edges @ diags(mass)
laplacian = (diags(np.asarray(weights.sum(1)).ravel()) - weights).tocsr()
a, c = (tree.query_ball_point(data["places"][i], data["radius"]) for i in (0, 2))
volt = np.zeros(len(points))
volt[a] = 1
free = np.ones(len(points), bool)
free[a] = free[c] = False
volt[free] = splu(laplacian[free][:, free].tocsc()).solve(-np.asarray(laplacian[free][:, a].sum(1)).ravel())

turn = np.array([[np.cos(LYING), np.sin(LYING), 0], [-np.sin(LYING), np.cos(LYING), 0], [0, 0, 1]])
places = points @ turn
even = len(places) // 2 * 2  # as 16-bit values need
places = np.round((places - places.min(0)) / np.ptp(places, axis=0).max() * 65535).astype("<u2")[:even]
out = SITE / "content/projects/effective-resistance/turning.bin"
out.write_bytes(places.tobytes() + np.round(255 * volt[:even]).astype("u1").tobytes())
print(f"{even} dots, {7 * even / 1000:.0f} kB")
