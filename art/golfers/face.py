"""Wrap the original hair and details over a morphed, CC0 MPFB head."""

from collections import defaultdict
from math import exp, sin, cos, tau, sqrt
import numpy as np
from mathutils.bvhtree import BVHTree
from mesh import Model, mix, tint, samples
from style import style


class Sculpt:
    def __init__(self, directory):
        self.directory = directory
        v = []
        self.groups = defaultdict(list)
        for line in (directory / "base.obj").read_text().splitlines():
            if line.startswith("v "):
                v.append(list(map(float, line.split()[1:4])))
            if line.startswith("g "):
                group = line.split()[1]
            if line.startswith("f "):
                self.groups[group].append([int(x.split("/")[0]) - 1 for x in line.split()[1:]])
        self.base = np.array(v)
        # The vermilion border follows concentric loops in this revision of the mesh.
        edges = defaultdict(set)
        linked = defaultdict(set)
        for f in self.groups["body"]:
            for j, k in enumerate(f):
                h = f[j - 1]
                linked[k].add(h)
                linked[h].add(k)
                edges[k, h].update(f)
                edges[h, k].update(f)
        self.lips = {}
        self.upper = set()
        for start, upper, lower in [
            (362, 0.76, 0.7),
            (455, 0.79, 0.78),
            (466, 0.86, 0.98),
            (467, 0.82, 1.12),
            (509, 0.65, 1.01),
            (468, 0.46, 0.7),
            (474, 0.21, 0.25),
            (520, 0.12, 0.15),
            (540, 0.09, 0.12),
        ]:
            a, b = start, max(linked[start], key=lambda i: self.base[i, 0])
            self.lips[start] = upper
            self.upper.add(start)
            for j in range(1, 38):
                t = abs(19 - j)
                self.lips[b] = upper if t > 9 else lower
                if t > 9:
                    self.upper.add(b)
                a, b = b, next(iter(linked[b] - edges[a, b]))
            assert b == start

    def shape(self, player):
        coords = self.base.copy()

        def morph(name, weight):
            data = np.loadtxt(self.directory / (name + ".target.gz"))
            coords[data[:, 0].astype(int)] += data[:, 1:] * weight

        female = player.female
        sex = "female" if female else "male"
        for shape, k in zip(("caucasian", "african", "asian"), player.shape):
            morph(f"{shape}-{sex}-young", k)
        morph(f"universal-{sex}-young-maxmuscle-averageweight", 0.38 if female else 0.78)
        morph("head-diamond" if female else "head-square", 0.2 if female else 0.43)
        morph("chin-width-incr", 0.07 if female else 0.41)
        morph("mouth-angles-up", {"maya": 0.62, "liv": 0.42, "grant": 0.24, "kai": 0.3}[player.name])
        morph("mouth-scale-horiz-incr", 0.27 if female else 0.29)
        morph("mouth-upperlip-volume-incr", 0.04 if female else 0.0)
        morph("mouth-lowerlip-volume-incr", 0.06 if female else 0)
        for s in ("l", "r"):
            morph(s + "-cheek-bones-incr", 0.33)
            morph(s + "-eye-scale-incr", 0.62 if female else 0.36)
            morph(s + "-eye-corner2-up", 0.24 if female else 0.08)
        eye = np.mean(coords[np.unique(self.groups["joint-l-eye"])], axis=0)
        factor = 0.036 / eye[0]
        coords = (coords - [0, eye[1], eye[2]]) * factor + [0, 0.116, 0.09]
        if female:
            coords[:, 0] *= 1 - 0.044 * np.exp(-(((coords[:, 1] - 0.044) / 0.055) ** 2))
        # A soft, asymmetric smile, strongest at the corners.
        x, y, z = coords.T
        mouth = coords[494, 1]
        smile = np.exp(
            -(((np.abs(x) - 0.034) / 0.021) ** 2) - ((y - mouth) / 0.024) ** 2 - ((z - 0.118) / 0.045) ** 2
        )
        lips = np.exp(-((x / 0.041) ** 4 + ((y - mouth) / 0.019) ** 4 + ((z - 0.126) / 0.025) ** 4))
        y -= (y - mouth) * lips * (0.28 if female else 0.47)
        y += (
            (0.0068 if player.name == "maya" else 0.0044)
            + x * (0.06 if player.name in ("liv", "kai") else -0.034)
        ) * smile
        # Pull back the mouth plane and bring the two lip loops together.
        z -= (0.003 if female else 0.005) * lips
        for i in self.lips:
            separation = (0.0008 if i in self.upper else -0.0008) * min(1, max(0, 1 - (x[i] / 0.032) ** 2))
            if player.name == "maya":
                separation *= -2.2
            y[i] -= separation
        return coords

    def head(self, player):
        m = Model()
        v = self.shape(player)
        female = player.female
        # Truncate inside the polo collar. The rest of the athlete is built for the swing pivots.
        valid = v[:, 1] > (-0.024 if female else -0.021)
        ix = {}
        for f in self.groups["body"]:
            if not all(valid[i] for i in f):
                continue
            for i in f:
                if i in ix:
                    continue
                x, y, z = v[i]
                a = abs(x)
                c = player.skin
                if z > 0.057:

                    def mark(u, h, w, d):
                        return exp(-(((a - u) / w) ** 2) - ((y - h) / d) ** 2)

                    c = mix(c, "d64743", mark(0.055, 0.09, 0.028, 0.015) * (0.29 if female else 0.15))
                    c = mix(c, "682931", mark(0.037, 0.122, 0.026, 0.009) * (0.49 if female else 0.29))
                    c = mix(c, "792e2e", mark(0.014, 0.065, 0.006, 0.004) * 0.86)
                if player.name == "grant" and z > -0.04:
                    edge = 0.012 + 0.049 * (a / 0.082) ** 2 + max(0, 0.052 - z) * 0.48
                    cheek = min(1, max(0, 0.52 + (edge - y) * 52))
                    upper = mark(0.014, 0.04, 0.026, 0.0055) * 0.92 if z > 0.103 else 0
                    if y < 0.078 and z > -0.025 and not (a > 0.086 and z < 0.034):
                        c = mix(c, player.hair, min(0.88, 0.88 * cheek + upper))
                if i in self.lips:
                    c = mix(c, tint(player.lips, self.lips[i]), 0.86 if female else 0.72)
                if 0.018 < z < 0.104 and y < 0.04:
                    c = tint(c, 0.83 + 0.17 * min(1, y / 0.04))
                if y < 0.022 and z < 0.072:
                    # Tuck the head cut inside the neck and soften the join.
                    t = min(1, (0.022 - y) / 0.036)
                    x *= 1 - 0.46 * t
                    z = z * (1 - 0.54 * t) - 0.008 * t
                ix[i] = m.pt((x, y, z), c)
            m.f.append([ix[i] for i in f])

        surface = BVHTree.FromPolygons(m.v, m.f)

        def front(x, y, offset=0):
            p = surface.ray_cast((x, y, 0.3), (0, 0, -1))[0]
            return (x, y, p.z + offset if p else 0.025)

        for sign in (-1, 1):
            # A continuous lash line follows the morphed upper eyelid.
            ids = (14766, 14762, 14761, 14760, 14743, 14742, 14744, 14745, 14746, 14747, 14748)
            top = [v[i] for i in ids]
            mid = top[4]
            ey = (mid[1] + v[14756, 1]) * 0.5 - 0.0003
            ex = 0.0365
            radius = mid[2] - 0.09 + 0.00035
            eye(m, player, sign, ex, ey, radius)
            line = []
            for j, (x, y, z) in enumerate(top):
                width = (0.00194 if female else 0.00119) * (sin(j * 0.255) + 0.17)
                line.append((sign * x, y + 0.0007, z + 0.003, width))
            if female:
                line.append((sign * (top[-1][0] + 0.006), top[-1][1] + 0.0028, top[-1][2], 0.0001))
            m.tube("21151b", line, n=6, steps=2)
            brow = [
                (0.016, 0.134, 0.0007),
                (0.02, 0.135, 0.0027),
                (0.027, 0.136, 0.0032),
                (0.04, 0.138, 0.0035),
                (0.05, 0.1375, 0.0027),
                (0.063, 0.131, 0.00015),
            ]
            brow = [
                (
                    *front(
                        sign * x,
                        y + (0.001 if female else -0.0034) + (0.0017 * sign if player.name == "kai" else 0),
                        0.00045,
                    ),
                    r * (0.81 if female else 1.14),
                )
                for x, y, r in samples(brow, 4)
            ]
            m.tube("673f2b" if player.name == "liv" else tint(player.hair, 0.65), brow, n=8, flatten=0.5)
        if player.name == "maya":
            m.tube(
                "fff5e8",
                [
                    (v[i, 0], v[i, 1] - 0.00275, v[i, 2] - 0.0034, 0.0042)
                    for i in [7209, 11955, 7213, 7218, 7221, 7224, 468, 465, 462, 459, 453, 5353, 449]
                ],
                n=10,
                steps=3,
                flatten=0.55,
            )
        style(m, player)
        return m


def eye(m, player, sign, x, y, r):
    # Recessed, domed iris with a dark limbal ring, a lower colour sweep and catchlights.
    x *= sign
    m.oval("fff2e4", (x, y, 0.09), (r * 1.07, r, r), 24, 14)
    rings = []
    for size, c in [
        (1.06, "231822"),
        (0.92, "221825"),
        (0.84, player.eyes),
        (0.54, player.eyes),
        (0.50, "130f18"),
        (0.01, "130f18"),
    ]:
        d = (0.0084 if player.female else 0.008) * size
        ring = []
        for i in range(24):
            a = tau * i / 24
            dx, dy = d * cos(a) - sign * 0.00065 + 0.0011, d * sin(a) + 0.0001
            z = 0.09027 + sqrt(r * r - (dx / 1.07) ** 2 - dy * dy)
            ring.append(m.pt((x + dx, y + dy, z), tint(c, 0.77 - 0.59 * sin(a))))
        rings.append(ring)
    m.shell(rings, False)
    for dx, dy, w in ((-0.0028, 0.003, 0.00142), (0.002, -0.002, 0.00055)):
        m.oval("ffffff", (x + dx, y + dy, 0.09 + r + 0.00011), (w, w, w * 0.45), 8, 5)
