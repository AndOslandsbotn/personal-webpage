"""Draw the small pictures of the publication list: content/publications/*/thumb.*

Run it from the top folder of the site. It needs numpy, scipy and Pillow:

    python tools/draw_publication_thumbs.py

sfv-2026            LVM's map of the 50,000 digits at level 2, from the project (embedding-zoom)
cgraphlp-2024       an illustration: the network of the paper's figure, with a direction that turns along the links
ap-inversion-2023   heartbeats of the Beeler-Reuter model (1977), which the paper uses. From green to red, the slow inward
                    current gets stronger. That is one of the numbers that the paper estimates from such curves
erms-2023           the voltage in a cloud of points between two regions, held at 1 and at 0
streamrak-2022      a random part of the dots in the paper's figure
beam-impact-2019    a part of the paper's photo
"""
import random
import re
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.sparse import diags
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree

PAPERS = Path("content/publications")
DEMO = Path("content/projects/embedding-zoom")
W, H = 480, 360
FINE = 3    # pixels are drawn this much finer, for soft edges
TEAL, GREY, RED = "#16807a", "#9a9a9a", "#d1495b"
RAMP = [TEAL, "#8cc7bd", "#e9d8a6", "#ee9b62", RED]
DIGITS = ["#56b4e9", "#009e73", "#cc79a7", "#0059b2", "#8c6d31", "#e8590c", "#7b3fa0", "#c9a800", "#8b1a3a", "#17a2a2"]    # as in digits.js


def rgb(colour):
    return [int(colour[i:i + 2], 16) for i in (1, 3, 5)]


def ramp(values):
    """Colours for values from 0 to 1."""
    stops = np.array([rgb(c) for c in RAMP], float)
    return np.stack([np.interp(values, np.linspace(0, 1, len(stops)), stops[:, i]) for i in range(3)], axis=-1).astype(int)


def blank():
    image = Image.new("RGB", (W * FINE, H * FINE), "white")
    return image, ImageDraw.Draw(image)


def dots(draw, places, colours, radius):
    for (x, y), colour in zip(places, colours):
        draw.ellipse([FINE * v for v in (x - radius, y - radius, x + radius, y + radius)], fill=tuple(map(int, colour)))


def save(image, paper):
    image.resize((W, H), Image.LANCZOS).quantize(128, dither=0).save(PAPERS / paper / "thumb.png", optimize=True)


def save_svg(body, paper):
    (PAPERS / paper / "thumb.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180" viewBox="0 0 240 180">{body}</svg>\n')


def digit_map():
    places = np.fromfile(DEMO / "lvm-2d-1.bin", "<u2").reshape(-1, 2).astype(float)
    places[:, 1] *= -1
    labels = np.fromfile(DEMO / "labels.bin", "u1")[:len(places)]
    low, high = np.percentile(places, 0.3, axis=0), np.percentile(places, 99.7, axis=0)
    places = (places - (low + high) / 2) * ((np.array([W, H]) - 36) / (high - low)).min() + [W / 2, H / 2]
    some = np.random.default_rng(0).permutation(len(places))[:20000]
    image, draw = blank()
    dots(draw, places[some], np.array([rgb(c) for c in DIGITS])[labels[some]], 1.2)
    save(image, "sfv-2026")


def voltage_in_a_cloud():
    x, y = np.random.default_rng(3).uniform(0, 1, (2, 16000))
    middle = 0.5 + 0.17 * np.sin(2 * np.pi * x)
    width = (0.17 + 0.1 * np.cos(2 * np.pi * (x - 0.5)) ** 2) * np.sqrt(np.clip(1 - np.abs((x - 0.5) / 0.45) ** 5, 0, 1))
    inside = np.abs(y - middle) < width
    places = np.c_[x[inside] * W, (1 - y[inside]) * H][:2600]

    network = cKDTree(places).sparse_distance_matrix(cKDTree(places), 22, output_type="coo_matrix").tocsr()
    network.data[:] = 1
    laplacian = (diags(np.asarray(network.sum(1)).ravel()) - network).tocsr()
    centres, radius = np.array([[92, 113], [388, 247]]), 26
    high, low = (np.linalg.norm(places - centre, axis=1) < radius for centre in centres)
    free = ~(high | low)
    voltage = high.astype(float)
    voltage[free] = spsolve(laplacian[free][:, free].tocsc(), -(laplacian[free][:, high] @ voltage[high]))

    image, draw = blank()
    dots(draw, places, ramp(voltage), 3.1)
    for centre in centres:
        draw.ellipse([*(FINE * (centre - radius - 3)), *(FINE * (centre + radius + 3))], outline="#1a1a1a", width=3 * FINE)
    save(image, "erms-2023")


# The gates of the Beeler-Reuter model: the seven constants for opening, and for closing
GATES = {
    "x1": ((.0005, .083, 50, 0, 0, .057, 1), (.0013, -.06, 20, 0, 0, -.04, 1)),
    "m": ((0, 0, 47, -1, 47, -.1, -1), (40, -.056, 72, 0, 0, 0, 0)),
    "h": ((.126, -.25, 77, 0, 0, 0, 0), (1.7, 0, 22.5, 0, 0, -.082, 1)),
    "j": ((.055, -.25, 78, 0, 0, -.2, 1), (.3, 0, 32, 0, 0, -.1, 1)),
    "d": ((.095, -.01, -5, 0, 0, -.072, 1), (.07, -.017, 44, 0, 0, .05, 1)),
    "f": ((.012, -.008, 28, 0, 0, .15, 1), (.0065, -.02, 30, 0, 0, -.2, 1)),
}


def rate(v, c):
    return (c[0] * np.exp(c[1] * (v + c[2])) + c[3] * (v + c[4])) / (np.exp(c[5] * (v + c[2])) + c[6])


def heartbeat(slow_inward, length=420, step=0.01):
    """Time (ms) and voltage (mV) after a short push."""
    v, calcium = -84.57, 1e-7
    gate = {name: rate(v, a) / (rate(v, a) + rate(v, b)) for name, (a, b) in GATES.items()}
    beat = []
    for i in range(int(length / step)):
        for name, (a, b) in GATES.items():
            opening, closing = rate(v, a), rate(v, b)
            goal = opening / (opening + closing)
            gate[name] = goal + (gate[name] - goal) * np.exp(-step * (opening + closing))
        near = v + 23 + 1e-9
        potassium = .35 * (4 * (np.exp(.04 * (v + 85)) - 1) / (np.exp(.08 * (v + 53)) + np.exp(.04 * (v + 53)))
                           + .2 * near / (1 - np.exp(-.04 * near)))
        outward = gate["x1"] * .8 * (np.exp(.04 * (v + 77)) - 1) / np.exp(.04 * (v + 35))
        sodium = (4 * gate["m"] ** 3 * gate["h"] * gate["j"] + .003) * (v - 50)
        slow = slow_inward * gate["d"] * gate["f"] * (v + 82.3 + 13.0287 * np.log(calcium))
        push = 30 if 15 <= i * step < 16.5 else 0
        calcium += step * (-1e-7 * slow + .07 * (1e-7 - calcium))
        v += step * (push - potassium - outward - sodium - slow)
        if i % 50 == 0:
            beat.append((i * step, v))
    return np.array(beat)


def heartbeats():
    strengths = np.linspace(0.03, 0.12, 8)    # the model's own value is 0.09
    beats = np.array([heartbeat(s) for s in strengths])
    low, high = beats.min((0, 1)), beats.max((0, 1))
    places = (beats - low) / (high - low) * [W - 60, 80 - H] + [30, H - 40]
    image, draw = blank()
    for line, colour in zip(places, ramp(np.linspace(0, 1, len(beats)))):
        draw.line([tuple(p) for p in line * FINE], fill=tuple(map(int, colour)), width=14, joint="curve")
    save(image, "ap-inversion-2023")


def scatter():
    found = {"#20b2aa": [], "#dc143c": []}    # StreaMRAK, and the method it is compared with
    for path in ET.parse(PAPERS / "streamrak-2022/avg_nn_lvl6_dumbell.svg").getroot().iter("{http://www.w3.org/2000/svg}path"):
        for colour, places in found.items():
            if f"fill:{colour}" in (path.get("style") or ""):
                x, y = map(float, re.findall(r"-?\d*\.?\d+", path.get("d"))[:2])
                places.append((x - 1.99 * (colour == "#20b2aa"), y))    # a circle's path starts at its right edge
    ours, others = found.values()
    heights = sorted(y for _, y in ours + others)
    (left, _), (right, _) = min(others), max(others)
    low, high = heights[0], heights[-8]
    random.seed(1)
    body = ""
    for colour, places in ((RED, random.sample(others, len(others) // 3)), (TEAL, random.sample(ours, len(ours) // 4))):
        for x, y in places:
            body += (f'<circle cx="{16 + (x - left) / (right - left) * 208:.1f}" cy="{164 - (y - low) / (high - low) * 148:.1f}" '
                     f'r="2.6" fill="{colour}" fill-opacity=".75"/>')
    save_svg(body, "streamrak-2022")


def network():
    nodes = {1: (36, 90, -60), 2: (120, 32, 0), 3: (204, 90, 60), 4: (120, 148, 130)}    # x, y and direction
    body = ""
    for a, b in ((1, 2), (2, 3), (3, 4), (4, 1), (2, 4)):
        body += '<path d="M{} {}L{} {}" stroke="{}" stroke-width="2.5"/>'.format(*nodes[a][:2], *nodes[b][:2], GREY)
    for x, y, turn in nodes.values():
        body += (f'<circle cx="{x}" cy="{y}" r="20" fill="white" stroke="{TEAL}" stroke-width="2.5"/>'
                 f'<path transform="translate({x} {y}) rotate({turn})" d="M-11 0H10M4 -6L11 0L4 6" fill="none" stroke="{RED}" '
                 'stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>')
    save_svg(body, "cgraphlp-2024")


def photo():
    image = Image.open(PAPERS / "beam-impact-2019/beam-impact-exp-setup.jpg")
    width, height = image.size
    part = int(width * 0.6)
    tall = part * 3 // 4
    left = width - part - int(width * 0.08)
    if tall > height:
        part, tall = height * 4 // 3, height
        left = width - part - int(width * 0.06)
    image.crop((left, 0, left + part, tall)).resize((W, H), Image.LANCZOS).save(PAPERS / "beam-impact-2019/thumb.jpg", quality=80)


for draw_one in (digit_map, voltage_in_a_cloud, heartbeats, scatter, network, photo):
    draw_one()
