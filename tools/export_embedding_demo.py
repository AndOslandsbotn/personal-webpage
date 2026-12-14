"""Write the data files of the demo that shows LVM and UMAP side by side (content/projects/embedding-zoom/).

Uses the localized-voltage-maps repository and changes nothing there. Run from that repository, with its environment
and a GPU (about three minutes), and after that time_on_processor.py:

    PYTHONPATH=.:<this folder> .venv/bin/python <this file> [folder for check.bin]

Both methods map the same 50,000 digits, in 2D and in 3D, and place the same 5,000 digits that neither has seen.

LVM has two levels, as in the paper. Each digit belongs to the landmark with the highest voltage at its cell. The digits of
a landmark are one region, its cells are split from the parent cells, and the regions are fitted independently. To show
them in one picture, a region is only moved as a whole:
  1. Its area (in 3D its volume) follows its number of digits.
  2. It is turned, and mirrored if needed, to match its digits' places at level 1 as well as possible.
  3. Its middle starts at its landmark's place at level 1. Regions that overlap are then pushed apart.
None of this changes which digits are close to each other inside a region.

UMAP is NVIDIA's version (cuML). Both methods have the settings of the paper's experiments. Times are from data in ordinary
memory to places in ordinary memory, on the same graphics card. The regions do not depend on each other, so as in the paper,
the time of LVM's map is that with all regions in parallel: level 1 and the slowest region.

Files (little-endian, places with 16 bit per coordinate, digits sorted so that nearby ones share a picture file):
    lvm-<d>d-<level>.bin  umap-<d>d.bin     places of the 50,000 digits in 2D and 3D
    new-<d>d.bin                            places of the 5,000 unseen digits: LVM level 1, LVM level 2, UMAP
    labels.bin                              the digits, then the unseen ones, then for 2D and 3D LVM's and UMAP's guess for
                                            each unseen digit: the most common digit among the 10 nearest dots (8 bit)
    model-00.bin  model-01.bin ...          LVM's model of level 1, and of each region, to place a drawn digit
    examples.bin                            unseen digits to try, 784 pixels each, and then their labels (8 bit)
    pictures/NN.png                         1,000 digit pictures each, with 4 shades
    demo.json                               scales, borders, UMAP's settings and the measurements

A model has, for each cell: its landmark with the highest voltage (8 bit; at level 1 this is the region), 20 numbers (32-bit
floats), its centre (784, 8 bit) and three directions (3 x 784, signed 8 bit). A digit goes to its nearest cell c, as in LVM's
local chart. With u its products with the three directions, its place in 2D is a + u M, where the numbers are a (2), M (3 x 2),
and the same for 3D: a (3), M (3 x 3). The places are those on the page: scaling, turning and moving a region are already
in a and M.

check.bin, written only if a folder is given: 300 unseen digits (8 bit), then LVM's places for them at level 1 and 2 in 2D and
at level 1 and 2 in 3D (32-bit floats), to compare the browser with. check-umap.bin: 1,000 unseen digits, then UMAP's guesses
for them in 2D and 3D (8 bit).
"""
import io
import json
import sys
import time
from pathlib import Path

import numpy as np
import torch
from PIL import Image
from scipy.linalg import orthogonal_procrustes
from scipy.spatial import ConvexHull
from umap.umap_ import find_ab_params

from experiments.common.datasets import load
from lvm import LocalizedVoltageMaps
from lvm.cells import assign_cells
from lvm.region import fit_region

OUT = Path(__file__).resolve().parents[1] / "content/projects/embedding-zoom"
SOURCE = Path("experiments/sfv/mnist/zoom/embeddings.npz")    # a saved map. Its places give the order of the digits
FILLED = 0.5        # the regions' total area, as a share of a circle (ball) around level 1
MARGIN = 0.012      # from the outermost digits to the border
NEAR = 10
UNSEEN, CHECKED, CHECKED_UMAP, EXAMPLES = 5000, 300, 1000, 40
FITS, RUNS = 5, 20  # for the times
PER_SHEET, COLUMNS, GREYS = 1000, 40, 4
UMAP = {"n_neighbors": 30, "min_dist": 0.0}
# As in experiments/sfv/mnist8m/hierarchy_scaling/run_lvm.py
LVM = {"cells": {"refine": {"strategy": "lloyd", "passes": 10, "tolerance": 0.05}, "masses": {"rel_error": None},
                 "kmeans": {"lloyd": {"iterations": 3}}}}


def blocks(rows: np.ndarray, xy: np.ndarray) -> list[np.ndarray]:
    """Cut the rows into blocks of PER_SHEET digits that lie close together."""
    if len(rows) <= PER_SHEET:
        return [np.sort(rows)]
    axis = np.ptp(xy[rows], axis=0).argmax()
    rows = rows[np.argsort(xy[rows, axis], kind="stable")]
    cut = len(rows) // PER_SHEET // 2 * PER_SHEET
    return blocks(rows[:cut], xy) + blocks(rows[cut:], xy)


def turn(moving: np.ndarray, fixed: np.ndarray) -> np.ndarray:
    """The rotation, mirrored or not, that brings `moving` closest to `fixed` (orthogonal Procrustes)."""
    u, _, vt = np.linalg.svd(moving.T @ fixed)
    return u @ vt


def picture_sheet(digits: np.ndarray) -> bytes:
    sheet = np.zeros((int(np.ceil(len(digits) / COLUMNS)) * 28, COLUMNS * 28), "u1")
    for i, digit in enumerate(digits):
        y, x = divmod(i, COLUMNS)
        sheet[y * 28:y * 28 + 28, x * 28:x * 28 + 28] = digit
    picture = Image.fromarray(sheet, mode="P")
    picture.putpalette([v for g in range(GREYS) for v in [round(255 - g * 255 / (GREYS - 1))] * 3])
    buffer = io.BytesIO()
    picture.save(buffer, "PNG", optimize=True, bits=int(np.ceil(np.log2(GREYS))))
    return buffer.getvalue()


class Chunks:
    def __init__(self, data):
        self.data = data

    def __iter__(self):
        for start in range(0, len(self.data), 10_000):
            yield self.data[start:start + 10_000]


def place(region, data, config, device: str = "cuda") -> np.ndarray:
    return np.concatenate([region.transform_chunk(torch.as_tensor(chunk, device=device), config=config).cpu().numpy()
                           for chunk in Chunks(data)]).astype(float)


def regions_of(data: np.ndarray, root, device: str = "cuda") -> np.ndarray:
    """The landmark with the highest voltage at each digit's cell."""
    cell_region = root.maps.argmax(dim=0)
    return np.concatenate([cell_region[assign_cells(torch.as_tensor(chunk, device=device), root.centroids)].cpu().numpy()
                           for chunk in Chunks(data)])


def two_levels(X: np.ndarray, dimension: int, device: str = "cuda", seed: int = 0):
    """The fitted models: level 1, and then each region's. With the settings, each digit's region, and the seconds it takes
    to make the map with all regions in parallel: level 1 and the slowest region, with the places of their digits."""
    start = time.perf_counter()
    level1 = LocalizedVoltageMaps(random_state=seed, n_components=dimension, device=device, config=LVM).fit(X)
    root, config = level1.root_, level1.config_
    place(root, X, config, device)
    cell_region = root.maps.argmax(dim=0)
    region = regions_of(X, root, device)
    first = time.perf_counter() - start
    models, others = [root], []
    for number in range(len(root.landmarks)):
        mine = X[region == number]
        start = time.perf_counter()
        models.append(fit_region(Chunks(mine), config, device=device, region_id=(number,), seed=seed,
                                 parents=root.centroids[cell_region == number]))
        place(models[-1], mine, config, device)
        others.append(time.perf_counter() - start)
    return models, config, region, first + max(others)


def place_two_levels(points: np.ndarray, models: list, config, device: str = "cuda") -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The places at level 1, the regions, and the places in the regions. Each region still has its own coordinates."""
    region = regions_of(points, models[0], device)
    level1 = place(models[0], points, config, device)
    level2 = np.empty_like(level1)
    for number in np.unique(region):
        mine = region == number
        level2[mine] = place(models[number + 1], points[mine], config, device)
    return level1, region, level2


def arrange(level1: np.ndarray, region: np.ndarray, landmarks: np.ndarray, own: list[np.ndarray]):
    """The regions side by side, the corner points of their borders, and how each region was moved: matrix, shift."""
    dimension = level1.shape[1]
    radius = np.sqrt(((level1 - level1.mean(0)) ** 2).sum(1).mean()) * 1.6
    shapes, moves = [], []
    for number, points in enumerate(own):
        hull = ConvexHull(points)
        share = len(points) / len(level1) * FILLED
        size = (share * radius ** dimension * (np.pi if dimension == 2 else 4 / 3 * np.pi) / hull.volume) ** (1 / dimension)
        target = level1[region == number]
        own_middle = points.mean(0)
        points = (points - own_middle) * size
        matrix = turn(points, target - target.mean(0))
        points = points @ matrix
        corners = points[hull.vertices]
        middle = (corners.max(0) + corners.min(0)) / 2
        shapes.append((points - middle, corners - middle))
        moves.append((size * matrix, -own_middle @ matrix * size - middle))

    middles = landmarks.astype(float).copy()
    for step in range(20_000):
        pushed = 0.0
        for i in range(len(shapes)):
            for j in range(i):
                axis = middles[j] - middles[i]
                axis /= np.linalg.norm(axis) + 1e-12
                # how far the two overlap along the line between their middles
                overlap = ((shapes[i][1] + middles[i]) @ axis).max() - ((shapes[j][1] + middles[j]) @ axis).min() + 3 * MARGIN
                if overlap > 1e-5:
                    middles[i] -= axis * overlap * 0.3
                    middles[j] += axis * overlap * 0.3
                    pushed = max(pushed, overlap)
        if pushed < 1e-4:
            break
        if step < 3000:
            middles += 0.02 * (landmarks - middles)    # back towards the landmarks, as far as there is room
    print(f"{dimension}D: arranged in {step} steps, moved {np.linalg.norm(middles - landmarks, axis=1).round(2)}")

    placed = np.empty_like(level1)
    for number, (points, _) in enumerate(shapes):
        moves[number] = (moves[number][0], moves[number][1] + middles[number])
        placed[region == number] = points + middles[number]
    return placed, [corners + middle for (_, corners), middle in zip(shapes, middles)], moves


def border(corners: np.ndarray) -> np.ndarray:
    """Corner points a little outside the outermost digits. The page draws the outline around them as it is seen."""
    if corners.shape[1] == 2:
        angles = np.linspace(0, 2 * np.pi, 48, endpoint=False)
        ball = np.stack([np.cos(angles), np.sin(angles)], 1)
    else:
        ball = np.random.default_rng(0).normal(size=(40, 3))
        ball /= np.linalg.norm(ball, axis=1, keepdims=True)
    around = (corners[:, None] + MARGIN * ball[None]).reshape(-1, corners.shape[1])
    return around[ConvexHull(around).vertices]


def packed_model(flat, flat_config, flat_move, deep, deep_config, deep_move) -> bytes:
    """One model for 2D and 3D. Both fits have the same cells, and the two directions of 2D lie within the three of 3D."""
    assert len(flat.centroids) == len(deep.centroids) and float((flat.centroids - deep.centroids).abs().max()) < 1e-3
    assert flat.chart.origin == deep.chart.origin == "anchor"
    cells, pixels = deep.centroids.shape
    number = lambda tensor: tensor.double().cpu().numpy()
    directions = number(deep.chart.bases).T.reshape(cells, 3, pixels)
    # A cell of three digits has only two directions. The third is rounding noise, and LVM has no 3D chart there.
    directions[~deep.chart.valid.cpu().numpy(), 2] = 0
    steps = np.abs(directions).max(2).clip(1e-12) / 127
    whole = np.round(directions / steps[:, :, None])
    floats = []
    for model, config, (matrix, shift), k in ((flat, flat_config, flat_move, 2), (deep, deep_config, deep_move, 3)):
        chart, valid = model.chart, model.chart.valid.cpu().numpy()
        own = number(chart.bases).T.reshape(cells, k, pixels)
        within = np.einsum("cjp,ckp->cjk", directions, own)                # the directions of this fit, in those of 3D
        assert np.abs(np.einsum("cjk,cjp->ckp", within, directions) - own)[valid].max() < 1e-3
        onto = number(chart.scales)[:, None, None] * number(chart.rotations)
        start = number(chart.anchors) - np.einsum("ck,ckj->cj", number(chart.centres), onto)
        onto = np.einsum("cjk,ckl->cjl", within, onto)
        start[~valid], onto[~valid] = place(model, model.centroids.float().cpu().numpy(), config)[~valid], 0
        floats += [start @ matrix + shift, (onto @ matrix * steps[:, :, None]).reshape(cells, -1)]
        if not valid.all():
            print(f"{k}D: {(~valid).sum()} of {cells} cells have too few digits for a chart")
    return (flat.maps.argmax(dim=0).cpu().numpy().astype("u1").tobytes() + bytes(-cells % 4)
            + np.hstack(floats).astype("<f4").tobytes()
            + np.round(number(deep.centroids).clip(0, 1) * 255).astype("u1").tobytes() + whole.astype("i1").tobytes())


def seconds(run, runs: int) -> float:
    run()    # the first run also sets up the graphics card
    times = []
    for _ in range(runs):
        start = time.perf_counter()
        run()
        times.append(time.perf_counter() - start)
    return float(np.median(times))


def nearest(points: np.ndarray, queries: np.ndarray, count: int = NEAR) -> np.ndarray:
    data, queries = (torch.as_tensor(a, dtype=torch.float64, device="cuda") for a in (points, queries))
    return torch.cat([torch.cdist(part, data).topk(count, largest=False).indices for part in queries.split(500)]).cpu().numpy()


def nearest_others(points: np.ndarray) -> np.ndarray:
    """Each point's nearest neighbours, without itself."""
    near = nearest(points, points, NEAR + 1)
    itself = near == np.arange(len(points))[:, None]
    itself[~itself.any(1), -1] = True    # more copies of the point than fit in the list
    return near[~itself].reshape(len(points), NEAR)


def most_common(near: np.ndarray, labels: np.ndarray) -> np.ndarray:
    return np.array([np.bincount(row, minlength=10).argmax() for row in labels[near]])


def found(real: np.ndarray, near: np.ndarray) -> float:
    return round(float((real[:, :, None] == near[:, None, :]).any(2).mean()), 4)


def packed(places: np.ndarray, low: np.ndarray, span: float) -> bytes:
    return np.round(np.clip((places - low) / span, 0, 1) * 65535).astype("<u2").tobytes()


def main() -> None:
    from cuml.manifold import UMAP as NvidiaUmap

    unordered, labels = load("eval", n=50_000, seed=0)
    unordered, labels = unordered.astype(np.float32), np.asarray(labels)    # LVM's fit depends on this order
    saved = np.load(SOURCE)["level0"]
    order = np.concatenate(blocks(np.arange(len(saved)), (saved - saved.min(0)) / np.ptp(saved, axis=0).max()))
    X, labels = unordered[order], labels[order]
    new, truth = load("tune", n=UNSEEN, seed=0)
    new, truth = new.astype(np.float32), np.asarray(truth)
    real, new_real = nearest_others(X), nearest(X, new)

    OUT.mkdir(parents=True, exist_ok=True)
    a, b = find_ab_params(1.0, UMAP["min_dist"])
    info = {"unseen": UNSEEN, "sheet": {"digits": PER_SHEET, "columns": COLUMNS, "size": 28},
            "umap": {"neighbours": UMAP["n_neighbors"], "a": float(a), "b": float(b), "span": {}}, "views": {}, "measured": {}}
    fits, checks, umap_checks, guesses = [], [], [], []
    for dimension in (2, 3):
        # LVM
        two_levels(unordered, dimension)    # the first run also sets up the graphics card
        lvm_fit = float(np.median([two_levels(unordered, dimension)[3] for _ in range(FITS)]))
        models, config, region, _ = two_levels(unordered, dimension)
        level1, again, own = place_two_levels(unordered, models, config)
        assert np.array_equal(region, again)
        place_lvm = lambda: place_two_levels(new, models, config)
        lvm_place = seconds(place_lvm, RUNS)
        low, scale = level1.min(0), float(np.ptp(level1, axis=0).max())
        root = models[0]
        landmarks = (place(root, root.centroids[root.landmarks].float().cpu().numpy(), config) - low) / scale
        level1 = (level1 - low) / scale
        placed, corners, moves = arrange(level1, region, landmarks, [own[region == number] for number in range(len(landmarks))])
        moves = [(np.eye(dimension) / scale, -low / scale)] + moves
        fits.append((models, config, moves))
        new1, new_region, new2 = place_lvm()
        new1 = new1 @ moves[0][0] + moves[0][1]
        for number in np.unique(new_region):
            mine = new_region == number
            new2[mine] = new2[mine] @ moves[number + 1][0] + moves[number + 1][1]
        checks += [new1[:CHECKED], new2[:CHECKED]]
        level1, placed, region = level1[order], placed[order], region[order]

        # UMAP
        fit_umap = lambda: NvidiaUmap(n_components=dimension, build_algo="brute_force_knn", **UMAP).fit(X)
        umap_fit = seconds(fit_umap, FITS)
        umap = fit_umap()
        place_umap = lambda: np.asarray(umap.transform(new))
        umap_place = seconds(place_umap, RUNS)
        umap_map, umap_new = np.asarray(umap.embedding_).astype(float), place_umap().astype(float)
        # A map has no direction of its own, so UMAP's is turned (and mirrored if needed) to look as much as possible like LVM's
        turned, _ = orthogonal_procrustes(umap_map - umap_map.mean(0), level1 - level1.mean(0))
        umap_map, umap_new = umap_map @ turned, umap_new @ turned
        # The page shows it about as wide as LVM's. Its own units are needed to place a drawn digit
        unit = float(np.ptp(np.concatenate([umap_map, umap_new]), axis=0).max())
        info["umap"]["span"][f"{dimension}d"] = round(unit, 6)
        umap_map, umap_new = umap_map / unit, umap_new / unit

        # Measured on the maps as they are shown
        cells = sum(len(model.centroids) for model in models)
        measured = {"fit": [lvm_fit, umap_fit], "place": [lvm_place, umap_place], "wrong": [], "lost": [], "kept": [], "digit": [],
                    # at one byte per pixel. LVM: each cell's region, centre, directions and numbers. UMAP: the pictures and the map
                    "bytes": [cells * (1 + 784 * (1 + dimension) + 4 * (dimension + dimension ** 2)), X.size + 4 * dimension * len(X)]}
        for shown, places in ((placed, new2), (umap_map, umap_new)):
            near = nearest(shown, places)
            guesses.append(most_common(near, labels))
            measured["wrong"].append(int((guesses[-1] != truth).sum()))
            measured["lost"].append(round(NEAR * (1 - found(new_real, near)), 2))
            among = nearest_others(shown)
            measured["kept"].append(found(real, among))
            measured["digit"].append(round(float((most_common(among, labels) == labels).mean()), 4))
        near = nearest(level1, new1)
        measured["level1"] = {"wrong": int((most_common(near, labels) != truth).sum()), "lost": round(NEAR * (1 - found(new_real, near)), 2)}
        measured["across"] = round(float((region[new_real] != new_region[:, None]).mean()), 4)    # neighbours in another region
        info["measured"][f"{dimension}d"] = measured
        print(f"{dimension}D", json.dumps(measured))
        umap_checks.append(guesses[-1][:CHECKED_UMAP])

        # Files
        news, boxes = [], {}
        for name, places, others in (("lvm-{}d-0", level1, new1), ("lvm-{}d-1", placed, new2), ("umap-{}d", umap_map, umap_new)):
            both = np.concatenate([places, others])
            corner, span = both.min(0), float(np.ptp(both, axis=0).max())
            (OUT / f"{name.format(dimension)}.bin").write_bytes(packed(places, corner, span))
            news.append(packed(others, corner, span))
            boxes[name[:-4] if name == "umap-{}d" else name[-1]] = {"low": corner.round(6).tolist(), "span": round(span, 6)}
        (OUT / f"new-{dimension}d.bin").write_bytes(b"".join(news))
        info["views"][f"lvm-{dimension}d"] = {"maps": [boxes["0"], boxes["1"]], "borders": [border(c).round(4).tolist() for c in corners]}
        info["views"][f"umap-{dimension}d"] = {"maps": [boxes["umap"]]}

    (flat, flat_config, flat_moves), (deep, deep_config, deep_moves) = fits
    info["cells"] = [len(model.centroids) for model in deep]
    for number in range(len(deep)):
        (OUT / f"model-{number:02}.bin").write_bytes(packed_model(
            flat[number], flat_config, flat_moves[number], deep[number], deep_config, deep_moves[number]))
    (OUT / "labels.bin").write_bytes(b"".join(part.astype("u1").tobytes() for part in (labels, truth, *guesses)))
    pack = lambda pictures: np.round(np.clip(pictures, 0, 1) * 255).astype("u1").tobytes()
    examples = np.concatenate([np.flatnonzero(truth == digit)[:EXAMPLES // 10] for digit in range(10)])
    examples = np.random.default_rng(0).permutation(examples)
    (OUT / "examples.bin").write_bytes(pack(new[examples]) + truth[examples].astype("u1").tobytes())
    (OUT / "pictures").mkdir(exist_ok=True)
    digits = np.round(X / X.max() * (GREYS - 1)).astype("u1").reshape(-1, 28, 28)
    for start in range(0, len(digits), PER_SHEET):
        (OUT / f"pictures/{start // PER_SHEET:02}.png").write_bytes(picture_sheet(digits[start:start + PER_SHEET]))
    if len(sys.argv) > 1:
        folder = Path(sys.argv[1])
        (folder / "check.bin").write_bytes(pack(new[:CHECKED]) + b"".join(places.astype("<f4").tobytes() for places in checks))
        (folder / "check-umap.bin").write_bytes(pack(new[:CHECKED_UMAP]) + b"".join(guess.astype("u1").tobytes() for guess in umap_checks))
    (OUT / "demo.json").write_text(json.dumps(info, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
