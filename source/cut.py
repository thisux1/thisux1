"""The black hole of the profile, cut like the plates of a print: split into a few flat tones, each
tone one outline. Run it only when it changes; the renderer
(../render-profile.mjs) reads source/plates and needs nothing but Node.

    python source/cut.py

Needs numpy and scipy.
"""
import json
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter as blur
from scipy.ndimage import map_coordinates

PLATES = Path(__file__).parent / "plates"
INK, CRIMSON = range(2)
UNIT = 1000


# ---- outlines ----

EDGES = {1: [(3, 0)], 2: [(0, 1)], 3: [(3, 1)], 4: [(1, 2)], 6: [(0, 2)], 7: [(3, 2)], 8: [(2, 3)], 9: [(2, 0)],
         11: [(2, 1)], 12: [(1, 3)], 13: [(1, 0)], 14: [(0, 3)], 5: [(3, 0), (1, 2)], 10: [(0, 1), (2, 3)]}


def loops(field):
    """Closed outlines of field > 0, always with the inside on the same hand, placed between pixels."""
    f = np.pad(field, 1, constant_values=-1.0).astype(float)
    f[f == 0] = 1e-9
    s = f > 0
    case = s[:-1, :-1] * 1 + s[:-1, 1:] * 2 + s[1:, 1:] * 4 + s[1:, :-1] * 8
    edge = lambda y, x, e: [(y, x, 0), (y, x + 1, 1), (y + 1, x, 0), (y, x, 1)][e]
    after = {}
    for y, x in zip(*(a.tolist() for a in np.nonzero((case > 0) & (case < 15)))):
        for a, b in EDGES[int(case[y, x])]:
            after[edge(y, x, a)] = edge(y, x, b)

    def place(k):
        y, x, down = k
        a, b = f[y, x], f[y + 1, x] if down else f[y, x + 1]
        t = a / (a - b)
        return (x - 1, y - 1 + t) if down else (x - 1 + t, y - 1)

    out = []
    while after:
        k = next(iter(after))
        run = []
        while k in after:
            run.append(place(k))
            k = after.pop(k)
        if len(run) > 5:
            out.append(np.array(run))
    return out


def simple(p, tolerance):
    n = len(p)
    closed = np.vstack([p, p[:1]])
    far = int(((p - p[0]) ** 2).sum(1).argmax())
    keep = np.zeros(n + 1, bool)
    keep[[0, far, n]] = True
    left = [(0, far), (far, n)]
    while left:
        a, b = left.pop()
        if b - a < 2:
            continue
        d, r = closed[b] - closed[a], closed[a + 1:b] - closed[a]
        length = np.hypot(*d)
        off = np.abs(d[0] * r[:, 1] - d[1] * r[:, 0]) / length if length > 1e-9 else np.hypot(*r.T)
        k = int(off.argmax())
        if off[k] > tolerance:
            k += a + 1
            keep[k] = True
            left += [(a, k), (k, b)]
    return closed[keep][:-1]


def pairs(steps):
    text = ""
    for a, b in steps:
        text += f"{'' if not text or a < 0 else ' '}{a}{'' if b < 0 else ' '}{b}"
    return text


def path(field, span, tolerance=0.55, least=9, unit=UNIT):
    """`span` is what the picture measures across; the origin is its middle."""
    n = field.shape[0]
    d = ""
    for p in loops(field):
        x, y = p.T
        if abs((x * np.roll(y, -1) - y * np.roll(x, -1)).sum()) / 2 < least:
            continue
        p = np.round((simple(p, tolerance) + 0.5) / n * span * unit - span * unit / 2).astype(int)
        steps = np.diff(p, axis=0)
        steps = steps[(steps != 0).any(1)].tolist()
        if len(steps) > 1:
            d += f"M{pairs([p[0].tolist()])}l{pairs(steps)}z"
    return d


# ---- the black hole ----

IN, OUT, TILT = 6, 21, np.radians(81)
SIN, COS = np.sin(TILT), np.cos(TILT)
IMPACT = np.concatenate([np.linspace(0.02, 4.9, 120), np.linspace(4.9, 5.6, 420)[1:], np.linspace(5.6, 27, 520)[1:]])
STEP = 0.01


def rays():
    """1/r along the light ray of each impact parameter (Schwarzschild, in units of the mass)."""
    u, v = np.zeros(len(IMPACT)), 1 / IMPACT
    table, over = np.zeros((len(IMPACT), int(3.2 * np.pi / STEP))), np.zeros(len(IMPACT), bool)
    pull = lambda u: 3 * u * u - u
    for j in range(1, table.shape[1]):
        k1, l1 = v, pull(u)
        k2, l2 = v + STEP / 2 * l1, pull(u + STEP / 2 * k1)
        k3, l3 = v + STEP / 2 * l2, pull(u + STEP / 2 * k2)
        k4, l4 = v + STEP * l3, pull(u + STEP * k3)
        u = np.where(over, u, u + STEP / 6 * (k1 + 2 * k2 + 2 * k3 + k4))
        v = np.where(over, v, v + STEP / 6 * (l1 + 2 * l2 + 2 * l3 + l4))
        over |= (u >= 0.5) | (u < 0)
        u = np.clip(u, 1e-6, 0.5)
        table[:, j] = u
    return table


def hole():
    """A thin disc as a far observer sees it: flat tones, and the orbits its light runs along."""
    table = rays()
    radius = lambda b, angle: 1 / np.maximum(map_coordinates(table, [np.interp(b, IMPACT, np.arange(len(IMPACT))), angle / STEP], order=1, mode="nearest"), 1e-6)

    def crossing(rise):
        c = np.arctan2(-COS, rise * SIN)
        return np.where(c <= 0, c + np.pi, c)

    def see(a, b):
        impact = np.hypot(a, b) + 1e-9
        r, turns = np.zeros(a.shape), np.full(a.shape, -1)
        for k in range(3):
            there = radius(impact, crossing(b / impact) + k * np.pi)
            new = (turns < 0) & (there >= IN) & (there <= OUT)
            r[new], turns[new] = there[new], k
        shift = np.sqrt(1 - 3 / np.maximum(r, 3.1)) / (1 + np.maximum(r, 1) ** -1.5 * a * SIN)
        return r, turns, np.where(turns >= 0, shift, 1)

    pixel, top = 0.05, 17
    a, b = np.meshgrid(np.arange(-24, 24, pixel), np.arange(top, top - 48, -pixel))
    r, turns, shift = see(a, b)
    flux = 163 * np.maximum(r, 1) ** -2.1 * (1 - np.sqrt(5.2 / np.maximum(r, 5.3))) * shift**3.1
    fade = np.clip((OUT - r) / 10, 0, 1)
    bright = np.clip(flux, 0, 1.4) ** 0.42 * np.where(turns == 0, fade * fade * (3 - 2 * fade), np.where((turns == 1) & (b < -2), 0.62, 0))
    level, redness = blur(bright, 1.4), (0.90 - blur(shift, 3)) * 6
    down = top - 24
    flat = lambda f: path(f, 48, 0.5, 14)
    shapes = [[red, i, flat(np.minimum((level - cut) * 6, redness if red else -redness))] for i, cut in enumerate((0.10, 0.24, 0.42, 0.62, 0.82)) for red in (0, 1)]

    def orbit(r0, k):
        points = []
        for q in np.linspace(0, 2 * np.pi, 1441)[:-1]:
            reach = np.maximum.accumulate(radius(IMPACT, np.full(len(IMPACT), crossing(np.sin(q)) + k * np.pi)))
            i = np.searchsorted(reach, r0)
            if not 0 < i < len(IMPACT):
                points.append(None)
                continue
            impact = IMPACT[i - 1] + (r0 - reach[i - 1]) / (reach[i] - reach[i - 1] + 1e-12) * (IMPACT[i] - IMPACT[i - 1])
            x, y = impact * np.cos(q), impact * np.sin(q)
            points.append((x, y) if see(np.array([x]), np.array([y]))[1][0] == k else None)
        if all(points):
            return [points + points[:1]]
        runs, run = [], []
        start = next((i for i in range(len(points)) if points[i] and not points[i - 1]), 0)
        for p in points[start:] + points[:start] + [None]:
            if p:
                run.append(p)
            elif run:
                runs, run = runs + ([run] if len(run) > 30 else []), []
        return runs

    def curve(run):
        """Closer together where it bends, so the ends of a flat ellipse stay round."""
        p = np.array([(x, down - y) for x, y in run]) * UNIT / 6
        step = np.diff(p, axis=0)
        heading = np.unwrap(np.arctan2(step[:, 1], step[:, 0]))
        kept, last, walked = [p[0]], heading[0], 0
        for i in range(1, len(step)):
            walked += np.hypot(*step[i])
            if walked > 1.4 * UNIT / 6 or abs(heading[i] - last) > 0.16:
                kept.append(p[i])
                last, walked = heading[i], 0
        p = np.round(np.array(kept + [p[-1]])).astype(int)
        d, here = f"M{pairs([p[0].tolist()])}", p[0]
        for i in range(1, len(p) - 1):
            to = (p[i] + p[i + 1]) // 2
            d += f"q{pairs([(p[i] - here).tolist(), (to - here).tolist()])}"
            here = to
        return f"{d}L{pairs([p[-1].tolist()])}"

    drawn = lambda radii, k: [[r0, [curve(run) for run in orbit(r0, k)]] for r0 in radii]
    return {"unit": UNIT, "reach": 6, "down": down, "tones": [s for s in shapes if s[2]],
            "orbits": drawn([6.3, 6.9, 7.6, 8.4, 9.3, 10.3, 11.4, 12.6, 13.9], 0), "under": drawn([7.0, 9.0, 12.0], 1)}


if __name__ == "__main__":
    PLATES.mkdir(exist_ok=True)
    text = json.dumps(hole(), separators=(",", ":"))
    (PLATES / "hole.json").write_text(text + "\n")
    print(len(text) // 1024, "KB")
