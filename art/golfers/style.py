"""Tailored headwear, jewellery and sculpted locks. No external textures."""

from math import sin, cos, pi, tau, sqrt
from random import Random
from mesh import mix

IVORY = "fff6de"
GOLD = "ffbd52"
NAVY = "182c42"


def insignia(m, x, y, z, size, ink):
    # The four-point glint on the AstraLinks ball.
    for dx, dy in [(1, 0), (0, 1)]:
        m.tube(
            ink,
            [
                (x + dx * size * t, y + dy * size * t, z, size * (0.26 if not t else 0.015))
                for t in (-1, 0, 1)
            ],
            n=6,
            steps=2,
        )


def style(m, player):
    hair = player.hair
    shine = player.highlight
    female = player.female
    grant = player.name == "grant"
    maya = player.name == "maya"
    liv = player.name == "liv"
    rng = Random(27)

    # Hairline from temples to nape, with a close fade around the ears.
    def hairline(a, t, lift=0):
        u = abs((a + pi) % tau - pi)
        start = 0.184 - 0.012 * cos(6 * u) * 0.48 + 0.002 * sin(17 * a)
        if u > 0.66:
            start = max(0.094, 0.179 - 0.145 * (u - 0.66))
        if u > 1.27:
            start = max(0.045 if female else 0.014, 0.143 - 0.21 * max(0, u - 1.8))
        y = start + (0.267 - start) * t
        r = (1 - 0.008 * cos(15 * a + 4 * t)) * sqrt(max(0.0001, 1 - ((y - 0.141) / 0.127) ** 2))
        return ((0.097 + lift) * sin(a) * r, y, (0.135 + lift) * cos(a) * r + (0.009 if female else -0.003))

    rings = []
    for j in range(14):
        ring = []
        for i in range(72):
            a = tau * i / 72
            x, y, z = hairline(a, j / 13)
            if not j:
                x, z = x * 0.89, z * 0.89
            ring.append(
                m.pt(
                    (x, y, z),
                    mix(
                        hair,
                        shine,
                        (0.08 + 0.045 * sin(21 * a + j * 0.32))
                        if not liv
                        else (0.48 + 0.23 * sin(17 * a + j * 0.16)),
                    ),
                )
            )
        rings.append(ring)
    m.shell(rings, False)
    m.f.append(rings[-1])

    for s in (-1, 1):
        m.tube(
            hair,
            [
                (s * 0.083, 0.09, 0.041, 0.002),
                (s * 0.084, 0.111, 0.045, 0.009),
                (s * 0.084, 0.144, 0.037, 0.012),
                (s * 0.075, 0.184, 0.013, 0.011),
            ],
            n=9,
            steps=3,
        )
        if female:
            m.oval(GOLD, (s * 0.092, 0.067, 0.023), (0.0058, 0.0058, 0.0058))
            if maya:
                m.tube(
                    GOLD,
                    [
                        (s * (0.094 + 0.005 * cos(a)), 0.053 + 0.016 * sin(a), 0.022 + 0.014 * cos(a))
                        for a in (tau * i / 18 for i in range(19))
                    ],
                    0.00165,
                    n=6,
                )
    if grant or liv:
        cap(m, liv)
    if grant:
        sunglasses(m)
    if not female:
        if not grant:
            # A low, swept side part. Broad locks define the volume.
            for j in range(9):
                t = j / 8
                x = -0.068 + t * 0.141
                peak = sin(pi * t) ** 0.74
                path = [
                    (x, 0.172 + 0.005 * peak, 0.071 + 0.032 * peak, 0.008),
                    (x - 0.012, 0.192 + 0.011 * peak, 0.076 + 0.035 * peak, 0.017),
                    (x - 0.018, 0.20 + 0.036 * peak, 0.058 + 0.02 * peak, 0.023),
                    (x - 0.009, 0.205 + 0.047 * peak, 0.012, 0.023),
                    (x * 0.86 + 0.023, 0.204 + 0.035 * peak, -0.03, 0.019),
                    (x * 0.77 + 0.011, 0.185 + 0.03 * peak, -0.084, 0.002),
                ]
                m.tube(mix(hair, shine, rng.random() * 0.1), path, steps=3, n=10)
            for s in (-1, 1):
                for j in range(5):
                    h = 0.127 + 0.012 * j
                    m.tube(
                        mix(hair, shine, 0.13),
                        [
                            (s * 0.072, h - 0.008, 0.066, 0.001),
                            (s * 0.084, h + 0.014, 0.043, 0.009),
                            (s * 0.088, h + 0.026, 0.009, 0.013),
                            (s * 0.076, h + 0.039, -0.04, 0.013),
                            (s * 0.068, h + 0.032, -0.079, 0.002),
                        ],
                        n=7,
                        steps=3,
                    )
        return

    for j in range(45):
        a = tau * j / 45
        path = [
            (*hairline(a + 0.54 * t, t, 0.001), 0.0005 + 0.0029 * sin(t * pi))
            for t in (0.08, 0.25, 0.41, 0.56, 0.70, 0.82, 0.94, 0.99)
        ]
        m.tube(
            mix(hair, shine, rng.uniform(0.27, 0.98) if liv else rng.uniform(0.08, 0.38)),
            path,
            n=5,
            flatten=0.73,
        )

    if maya:
        # A bound high puff. Each lobe has a separate light-catching crown.
        m.tube(GOLD, [(0, 0.207, -0.06), (0, 0.226, -0.082)], 0.065, n=24)
        m.oval(hair, (0.005, 0.253, -0.114), (0.092, 0.081, 0.086), 20, 14)
        for i in range(55):
            y = 1 - (i + 0.5) / 55 * 2
            a = i * 2.39996
            w = sqrt(1 - y * y)
            r = rng.uniform(0.018, 0.03)
            cx, cy, cz = (0.005 + 0.079 * w * cos(a), 0.253 + y * 0.063, -0.114 + 0.069 * w * sin(a))
            m.oval(mix(hair, shine, rng.uniform(0.025, 0.16)), (cx, cy, cz), (r, r * 0.92, r), 8, 6)
        for s in (-1, 1):
            for j in range(2):
                m.tube(
                    mix(hair, shine, 0.25 * j),
                    [
                        (
                            s * (0.08 + 0.005 * sin(a) + 0.003 * j),
                            0.128 - 0.0033 * a,
                            0.056 + 0.008 * cos(a) + 0.0016 * a,
                            0.003 * (1 - a / 19),
                        )
                        for a in [i * 0.65 for i in range(27)]
                    ],
                    n=5,
                )
    else:
        # A swept ponytail with a dark root and honey-coloured ribbons.
        m.tube(NAVY, [(0, 0.167, -0.1), (0, 0.17, -0.139)], 0.038, n=16)
        for j in range(17):
            a = tau * j / 17
            x, z = 0.031 * sin(a), 0.029 * cos(a)
            path = [
                (x * 0.64, 0.166, -0.094 + z * 0.4, 0.008),
                (x, 0.177, -0.151 + z * 0.63, 0.017),
                (x * 1.38 + 0.011, 0.122, -0.185 + z, 0.022),
                (x * 1.41 + 0.016, 0.035, -0.189 + z, 0.019),
                (x * 1.14 - 0.003, -0.024, -0.169 + z, 0.015),
                (x * 0.68 - 0.03, -0.077 + rng.random() * 0.04, -0.201 + z, 0.0005),
            ]
            m.tube(mix(hair, shine, rng.uniform(0.16, 0.93)), path, n=7, steps=3)
        for s in (-1, 1):
            m.tube(
                mix(hair, shine, 0.67),
                [
                    (s * 0.064, 0.153, 0.061, 0.007),
                    (s * 0.081, 0.107, 0.053, 0.005),
                    (s * 0.084, 0.091, 0.066, 0.004),
                    (s * 0.073, 0.064, 0.063, 0.0002),
                ],
                n=7,
                steps=4,
            )


def cap(m, visor):
    base = "edf8f4" if visor else IVORY
    trim = "0e746f" if visor else NAVY

    def fit(p, a, j):
        p.y += cos(a) * 0.014 if visor else 0.014 * cos(a) * max(0, 1 - j * 0.18)

    crown = [(0.144, 0.097, 0.136, 0.002), (0.147, 0.101, 0.14, 0.002), (0.173, 0.101, 0.14, 0.002)]
    if visor:
        crown += [(0.182, 0.098, 0.137, 0.002), (0.182, 0.091, 0.128, 0.002)]
    else:
        crown += [
            (0.201, 0.096, 0.136),
            (0.235, 0.084, 0.113),
            (0.258, 0.058, 0.076),
            (0.269, 0.02, 0.026),
            (0.27, 0.001, 0.001),
        ]
    m.loft(base, crown, n=48, adjust=fit, cap=False)
    m.loft(trim, [(0.144, 0.099, 0.139, 0.002), (0.148, 0.102, 0.141, 0.002)], n=48, adjust=fit, cap=False)
    # Double-surface curved brim, piped around the free edge.
    rows = []
    edge = []
    for t, dy, ink in [
        (0, -0.005, trim),
        (0.5, -0.006, trim),
        (1, -0.006, trim),
        (1, -0.002, trim),
        (0.993, 0, base),
        (0.5, 0.001, base),
        (0, 0, base),
    ]:
        row = []
        for j in range(35):
            u = j / 17 - 1
            x = (0.091 - 0.006 * t) * u
            y = 0.163 - 0.024 * u * u - 0.009 * t + dy
            z = (0.132 - 0.074 * u * u) * (1 - t) + (0.103 + 0.118 * (1 - u * u) ** 0.55) * t
            row.append(m.pt((x, y, z), ink))
            if t == 0.993:
                edge.append((x, y, z))
        rows.append(row)
    m.shell(rows, False, False)
    m.tube(trim, edge, 0.00145, n=6)
    if not visor:
        m.oval(NAVY, (0, 0.27, 0), (0.011, 0.006, 0.011))
        for j in range(6):
            a = (j + 0.5) * tau / 6
            m.tube(
                "dbd2bc",
                [
                    (
                        w * 1.006 * sin(a),
                        y + 0.014 * cos(a) * max(0, 1 - i * 0.18) + 0.0006,
                        d * 1.006 * cos(a) + (z[0] if z else 0),
                    )
                    for i, (y, w, d, *z) in enumerate(crown)
                    if i
                ],
                0.0008,
                n=5,
            )
        insignia(m, 0, 0.205, 0.14, 0.021, trim)
    else:
        insignia(m, 0, 0.177, 0.144, 0.013, trim)


def sunglasses(m):
    # Polarised wraparound lenses, thin acetate temples and a warm sky reflection.
    rim = "1a1c25"
    for s in [-1, 1]:
        rows = []
        for t in [0, 0.03, 0.18, 0.41, 0.5, 0.55, 0.74, 0.97, 1]:
            row = []
            for j in range(19):
                u = j / 18
                x = 0.009 + u * 0.07
                h = 0.006 + 0.013 * max(0, sin(pi * u)) ** 0.36
                y = 0.113 + h * (2 * t - 1) + 0.006 * u
                z = 0.134 - 0.045 * u * u - 0.004 * t
                col = (
                    mix("132238", "764629", t * 1.35) if t < 0.5 else mix("c69653", "482e35", (t - 0.5) * 2)
                )
                row.append(m.pt((s * x, y, z), col))
            rows.append(row[::s])
        m.shell(rows, False, False)
        frame = rows[-1] + [r[-1] for r in rows[:-1][::-1]] + rows[0][::-1] + [r[0] for r in rows[1:]]
        m.tube(rim, [m.v[i] for i in frame], 0.0021, n=7)
        m.tube(
            rim,
            [
                (s * 0.078, 0.126, 0.09),
                (s * 0.088, 0.126, 0.063),
                (s * 0.092, 0.12, 0.011),
                (s * 0.096, 0.111, -0.021),
            ],
            0.003,
            n=7,
        )
        m.tube(GOLD, [(s * 0.08, 0.126, 0.093), (s * 0.086, 0.126, 0.077)], 0.0014, n=6)
    m.tube(rim, [(-0.01, 0.125, 0.134), (0, 0.128, 0.136), (0.01, 0.125, 0.134)], 0.0028, n=8, steps=2)
