"""Time LVM and the standard UMAP library on the processor (content/projects/embedding-zoom/processor.json).

Run it after export_embedding_demo.py, and in the same way. It needs no graphics card, but nothing else should be
running (a few minutes):

    PYTHONPATH=.:<this folder> .venv/bin/python <this file>

The digits and settings are those of export_embedding_demo.py. LVM has two levels, and the time of its map is also here
that with all regions in parallel. umap-learn searches with an index, so it does not compare a new digit with all the old
ones. Both methods may use all cores. Each pair of numbers is LVM, UMAP.
"""
import json
import time

import numpy as np
import umap

from experiments.common.datasets import load
from export_embedding_demo import OUT, UMAP, UNSEEN, place_two_levels, two_levels

FITS = 3


def seconds(run, runs: int) -> float:
    run()    # the first run also compiles and prepares the index
    times = []
    for _ in range(runs):
        start = time.perf_counter()
        run()
        times.append(time.perf_counter() - start)
    return float(np.median(times))


def measure(X: np.ndarray, new: np.ndarray, dimension: int) -> dict:
    def fit_lvm(X):
        models, config, _, took = two_levels(X, dimension, "cpu")
        return lambda points: place_two_levels(points, models, config, "cpu"), took

    def fit_umap(X):
        start = time.perf_counter()
        fitted = umap.UMAP(n_components=dimension, **UMAP).fit(X)
        return fitted.transform, time.perf_counter() - start

    result = {"fit": [], "place": []}
    for fit in (fit_lvm, fit_umap):
        fit(X[:5000])[0](new[:50])    # compiles
        runs = [fit(X) for _ in range(FITS)]
        result["fit"].append(float(np.median([took for _, took in runs])))
        result["place"].append(seconds(lambda: runs[-1][0](new), 5))
    print(f"{dimension}D", json.dumps(result), flush=True)
    return result


def main() -> None:
    X = load("eval", n=50_000, seed=0)[0].astype(np.float32)
    new = load("tune", n=UNSEEN, seed=0)[0].astype(np.float32)
    result = {f"{dimension}d": measure(X, new, dimension) for dimension in (2, 3)}
    (OUT / "processor.json").write_text(json.dumps(result, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
