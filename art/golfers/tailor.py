"""Athletic cuts and accessories. Coordinates match the pivots in src/golf/pose.js."""

from math import sin, cos, pi, tau
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mesh import Model, tint
from style import insignia, IVORY, NAVY, GOLD

WHITE = "fcfbf5"


def band(m, c, y, w, d, h, z=0, n=24):
    m.loft(c, [(y, w, d, z), (y + h, w, d, z)], n, cap=False)


def shirt(player):
    m = Model()
    c = player.polo
    female = player.female
    kai = player.name == "kai"
    maya = player.name == "maya"
    grant = player.name == "grant"
    dark = tint(c, 0.58)
    # The centre back of the collar is higher than the placket and both tails tuck into the belt.
    if female:
        body = [
            (-0.533, 0.144, 0.104, -0.004),
            (-0.475, 0.153, 0.108, -0.004),
            (-0.441, 0.155, 0.112),
            (-0.427, 0.156, 0.112),
            (-0.415, 0.15, 0.109),
            (-0.394, 0.152, 0.11),
            (-0.36, 0.148, 0.106),
            (-0.316, 0.146, 0.102),
            (-0.26, 0.153, 0.112),
            (-0.213, 0.165, 0.128, 0.009),
            (-0.161, 0.183, 0.153, 0.023),
            (-0.12, 0.192, 0.165, 0.027),
            (-0.082, 0.194, 0.159, 0.024),
            (-0.045, 0.194, 0.148, 0.016),
            (-0.021, 0.208, 0.135, 0.008),
            (0.009, 0.219, 0.119, 0.005),
            (0.035, 0.201, 0.105, 0.005),
            (0.06, 0.163, 0.096, 0.01),
            (0.075, 0.096, 0.079, 0.016),
        ]
    else:
        body = [
            (-0.545, 0.166, 0.118, -0.014),
            (-0.493, 0.174, 0.124, -0.014),
            (-0.477, 0.184, 0.134, -0.01),
            (-0.45, 0.192, 0.143, -0.008),
            (-0.433, 0.19, 0.142, -0.008),
            (-0.412, 0.183, 0.134, -0.006),
            (-0.392, 0.186, 0.137, -0.006),
            (-0.342, 0.182, 0.132, -0.007),
            (-0.27, 0.187, 0.131, -0.008),
            (-0.206, 0.199, 0.143, -0.006),
            (-0.161, 0.216, 0.152, 0.002),
            (-0.117, 0.229, 0.16, 0.007),
            (-0.087, 0.235, 0.166, 0.007),
            (-0.046, 0.241, 0.163, 0.005),
            (-0.018, 0.249, 0.154, 0.002),
            (0.007, 0.25, 0.144),
            (0.039, 0.221, 0.129),
            (0.063, 0.19, 0.108),
            (0.081, 0.102, 0.092, 0.015),
        ]

    def fold(p, a, j):
        if 2 <= j < 7:
            p.y += 0.011 * sin(3 * a + j * 0.41) + 0.007 * sin(2 * a - j * 0.18)
        if j >= 14:
            p.y -= 0.018 * abs(sin(a)) ** 3
            if maya:
                p.x *= 0.94
                p.y -= 0.01 * abs(sin(a)) ** 3
        if j < 16:
            p.z += (0.0017 if female else 0.004) * sin(11 * a + p.y * 3) * abs(sin(a))
        if 9 < j < 15:
            p.z -= (0.013 if female else 0.006) * max(0, cos(a)) ** 39
        k = [
            0.59,
            0.78,
            0.95,
            1,
            0.91,
            0.7,
            0.92,
            0.94,
            0.94,
            0.95,
            1,
            1,
            0.99,
            0.97,
            0.96,
            0.99,
            1,
            1,
            0.81,
        ][j]
        if abs(sin(a)) > 0.925:
            k *= 0.81
        if kai and j >= 15:
            return tint("314760", k)
        if maya and j < 4:
            return tint("9c2446", k)
        return tint(c, k)

    m.loft(c, body, 40, fold)
    # Inset side stripes, following the fabric contour.
    for s in [-1, 1]:
        seams = []
        for j in range(1, 16):
            y, w, d, *offset = body[j]
            row = []
            for k in range(6):
                a = s * (1.38 + 0.055 * k - 0.22 * sin(j * pi / 16))
                p = Vector(((w + 0.002) * sin(a), y, (offset[0] if offset else 0) + (d + 0.002) * cos(a)))
                fold(p, a, j)
                row.append(m.pt(p, player.detail if k == 1 and not grant else dark))
            seams.append(row[::s])
        m.shell(seams, False, False)
    # Neck joins both at address and at the top of the follow-through.
    w = 0.058 if female else 0.071
    m.loft(
        player.skin,
        [
            (0.023, w * 1.48, 0.087, 0.018),
            (0.073, w * 1.09, 0.07, 0.023),
            (0.106, w * 0.98, 0.073, 0.035),
            (0.148, w * 0.94, 0.073, 0.043),
            (0.192, w * 0.85, 0.065, 0.056),
            (0.219, w * 0.6, 0.052, 0.064),
        ],
        24,
        lambda p, a, j: tint(player.skin, [0.63, 0.86, 0.94, 0.87, 0.82, 0.67][j]),
    )
    if grant or player.name == "liv":
        # Project the two folded lapels onto the actual chest contour.
        trim = IVORY if grant else player.detail
        m.loft(
            trim,
            [
                (0.031, 0.103, 0.101, 0.026),
                (0.069, 0.088, 0.085, 0.029),
                (0.091, 0.081, 0.081, 0.029),
                (0.094, 0.075, 0.079, 0.029),
                (0.086, 0.067, 0.076, 0.029),
            ],
            32,
            cap=False,
        )
        surface = BVHTree.FromPolygons(m.v, m.f)
        for side in [-1, 1]:
            rows = []
            for t in (0, 0.04, 0.08, 0.24, 0.44, 0.63, 0.78, 0.91, 1):
                row = []
                for j in range(13):
                    u = j / 12
                    x = side * (0.021 + 0.085 * u + t * (0.003 - 0.051 * u))
                    hem = -0.036 + 0.102 * abs(u - 0.35)
                    y = hem + t * (0.073 - 0.014 * u - hem)
                    front = surface.ray_cast((x, y, 0.4), (0, 0, -1))[0]
                    z = front.z + 0.005 + 0.008 * sin(t * pi)
                    row.append(m.pt((x, y, z), NAVY if t == 0.04 else trim))
                rows.append(row[::side])
            m.shell(rows, False, False)
    else:
        m.loft(
            c,
            [
                (0.035, 0.109, 0.099, 0.019),
                (0.071, 0.088, 0.084, 0.02),
                (0.102, 0.08, 0.081, 0.021),
                (0.104, 0.073, 0.074, 0.021),
                (0.081, 0.068, 0.07, 0.022),
            ],
            32,
            cap=False,
        )
        band(m, player.detail, 0.088, 0.084, 0.084, 0.006, 0.021)
    seam_z = 0.164 if female else 0.162
    placket = [
        (0, -0.174, 0.161 if female else 0.149),
        (0, -0.128, 0.18 if female else 0.16),
        (0, -0.084, 0.176 if female else 0.169),
        (0, -0.04, seam_z),
        (0, 0.001, 0.137 if female else 0.151),
        (0, 0.045, 0.114 if female else 0.127),
        (0, 0.083, 0.1),
    ]
    if grant or player.name == "liv":
        placket = placket[1:5]
    m.tube(dark, placket, 0.006, steps=2)
    if grant or player.name == "liv":
        for x, y, z in placket[1:4:2]:
            m.oval(IVORY, (x, y, z + 0.009), (0.007, 0.007, 0.003), 10, 6)
    else:
        m.tube(player.detail, [(x, y, z + 0.0056) for x, y, z in placket], 0.0018, n=6, steps=2)
        m.tube(GOLD, [(0, 0.034, 0.132), (0, 0.010, 0.149)], 0.004)
    if grant or kai:
        for pos, depth, col in [
            (-0.176, 0.01, IVORY if grant else "476384"),
            (-0.188, 0.004, NAVY if grant else GOLD),
        ]:
            rows = []
            for y in [pos, pos + depth]:
                row = []
                for j in range(48):
                    a = tau * j / 48
                    r = 1 + (y + 0.124) * 0.98
                    row.append(
                        m.pt(
                            (0.234 * sin(a) * r, y + 0.027 * abs(sin(a)) ** 2, 0.167 * r * cos(a) + 0.004),
                            col,
                        )
                    )
                rows.append(row)
            m.shell(rows, False)
    insignia(m, 0.122 if not female else 0.109, -0.074, 0.158 if female else 0.151, 0.016, player.detail)
    return m


def hips(player):
    m = Model()
    c = player.pants
    female = player.female
    # Pleats taper out at the waistband. The undershorts are attached to the thighs.
    if female:

        def pleat(p, a, j):
            t = max(0, 1 - j / 5)
            p.z *= 1 + 0.037 * t * sin(22 * a)
            p.x *= 1 + 0.037 * t * sin(22 * a)
            p.y += 0.006 * t * sin(4 * a) + 0.004 * t * cos(22 * a)
            return tint(c, (0.94 + 0.2 * t * sin(22 * a)) * (0.73 if j == 0 else 1))

        m.loft(
            c,
            [
                (-0.322, 0.289, 0.256, 0.009),
                (-0.32, 0.293, 0.26, 0.009),
                (-0.302, 0.29, 0.257, 0.009),
                (-0.223, 0.266, 0.221, 0.005),
                (-0.128, 0.236, 0.183, -0.007),
                (-0.056, 0.217, 0.168, -0.009),
                (0.009, 0.186, 0.135, -0.003),
                (0.057, 0.161, 0.118),
                (0.062, 0.148, 0.107),
            ],
            88,
            pleat,
            False,
        )
        band(m, tint(c, 0.81), 0.029, 0.177, 0.128, 0.026)
        band(m, player.polo, 0.049, 0.17, 0.124, 0.007)
        # Dark underskirt also closes the view below the pleated hem.
        m.loft(
            tint(c, 0.7), [(-0.183, 0.174, 0.127), (-0.112, 0.176, 0.145, -0.012), (0.018, 0.144, 0.102)]
        )
    else:
        trousers(m, player)
        band(m, "4a2d23" if player.name == "grant" else NAVY, 0.011, 0.2, 0.151, 0.042, -0.011, 32)
        for a in (0.55, 1.4, 2.36, 3.92, 4.88, 5.73):
            m.tube(c, [(0.201 * sin(a), y, 0.152 * cos(a) - 0.011) for y in (0.004, 0.056)], 0.009)
        m.tube(
            GOLD,
            [
                (-0.031, 0.015, 0.144),
                (0.031, 0.015, 0.144),
                (0.031, 0.049, 0.144),
                (-0.031, 0.049, 0.144),
                (-0.031, 0.015, 0.144),
            ],
            0.004,
            n=6,
        )
    return m


def trousers(m, player):
    # Sew the two leg tubes into one continuous waistband. Sixteen edges
    # per leg face outwards and four meet along the inside seam.
    c = player.pants
    half = {}
    seam = {}
    for sign in (1, -1):
        _, leg_mesh = leg(player)
        base = len(m.v)
        for (x, y, z), ink in zip(leg_mesh.v, leg_mesh.c):
            m.pt((sign * max(0.002, x * sign + 0.105), y - 0.948, z), ink)
        m.f.extend([i + base for i in face] for face in leg_mesh.f)
        prev = [len(m.v) - 20 + (sign * (i - 3)) % 20 for i in range(20)]
        for y, w, d, z in [(-0.159, 0.217, 0.133, -0.012), (-0.128, 0.222, 0.149, -0.013)]:
            row = []
            for j in range(20):
                a = pi * j / 16
                if j <= 16:
                    x = w * sin(a)
                    depth = d * cos(a) - 0.018 * abs(cos(a)) ** 18
                    if y < -0.15:
                        x = x * 0.52 + 0.48 * (0.105 + 0.106 * sin(tau * (j - 3) / 20))
                        depth = depth * 0.52 + 0.48 * 0.125 * cos(tau * (j - 3) / 20)
                    idx = m.pt((sign * x, y, z + depth), c)
                else:
                    t = (j - 16) / 4
                    if y < -0.15:
                        idx = m.pt((sign * 0.012, y - 0.008, z + 0.123 * (2 * t - 1)), tint(c, 0.85))
                    elif j in seam:
                        idx = seam[j]
                    else:
                        seam[j] = idx = m.pt(
                            (0, y - 0.017 * sin(pi * t), z + 0.131 * (2 * t - 1)), tint(c, 0.82)
                        )
                row.append(idx)
            m.join(prev[::sign], row[::sign])
            prev = row
        half[sign] = prev[:17]
    prev = half[1][:16] + half[-1][16:0:-1]
    for y, w, d, z in [
        (-0.096, 0.222, 0.161, -0.015),
        (-0.051, 0.216, 0.165, -0.014),
        (-0.008, 0.204, 0.15, -0.012),
        (0.027, 0.191, 0.14, -0.011),
        (0.054, 0.176, 0.125, -0.009),
    ]:
        row = [m.pt((w * sin(a), y, z + d * cos(a)), c) for a in (tau * i / 32 for i in range(32))]
        m.join(prev, row)
        prev = row
    m.f.append(prev)


def leg(player):
    thigh, shin = Model(), Model()
    f = player.female
    c = player.skin if f else player.pants
    upper = [
        (0.47, 0.071, 0.071),
        (0.495, 0.071, 0.073),
        (0.563, 0.079, 0.084, 0.004),
        (0.643, 0.088, 0.097, 0.005),
        (0.752, 0.102, 0.117, 0.003),
    ]
    if f:
        thigh.loft(
            tint(player.pants, 0.68),
            [
                (0.232, 0.088, 0.1),
                (0.254, 0.093, 0.109),
                (0.315, 0.094, 0.107, 0.004),
                (0.368, 0.082, 0.088, -0.008),
                (0.428, 0.07, 0.079, -0.012),
            ],
            20,
        )
        shin.loft(
            c,
            [
                (-0.016, 0.039, 0.044),
                (0.041, 0.043, 0.048),
                (0.118, 0.045, 0.047),
                (0.196, 0.051, 0.056, -0.007),
                (0.275, 0.065, 0.072, -0.011),
                (0.324, 0.07, 0.073, -0.009),
                (0.368, 0.065, 0.067, -0.003),
                (0.415, 0.065, 0.066),
                (0.441, 0.068, 0.068),
            ]
            + upper[:4]
            + [(0.687, 0.079, 0.089), (0.72, 0.039, 0.056)],
            20,
        )
        shin.loft(
            WHITE,
            [(0.004, 0.052, 0.057), (0.044, 0.052, 0.055), (0.08, 0.049, 0.052), (0.084, 0.05, 0.052)],
            20,
        )
        band(shin, player.polo, 0.064, 0.052, 0.055, 0.008)
    else:

        def cuff(p, a, j):
            if j in (2, 3, 4, 8, 9, 10):
                p.y += 0.012 * sin(3 * a + j)
            return tint(
                c, [0.6, 0.98, 1, 0.76, 0.96, 0.95, 0.94, 0.98, 0.98, 0.79, 0.97, 0.94, 0.98][min(j, 12)]
            )

        shin.loft(
            c,
            [
                (0.005, 0.062, 0.065),
                (0.013, 0.077, 0.081),
                (0.036, 0.08, 0.08),
                (0.063, 0.074, 0.077),
                (0.082, 0.078, 0.078),
                (0.124, 0.068, 0.073),
                (0.204, 0.069, 0.077, -0.006),
                (0.283, 0.077, 0.086, -0.011),
                (0.344, 0.078, 0.081, -0.006),
                (0.372, 0.075, 0.075, -0.003),
                (0.397, 0.08, 0.084),
                (0.45, 0.079, 0.078),
            ]
            + [(y, w * 1.05, d * 1.09, *z) for y, w, d, *z in upper[:5]],
            20,
            cuff,
            False,
        )
    return thigh, shin


def shoe(player):
    m = Model()
    accent = player.polo

    def instep(p, a, j):
        p.x *= 1 + 0.108 * cos(a)
        if j in (0, 1, 2):
            p.y += 0.011 * max(0, cos(a)) ** 6
        return [NAVY, NAVY, "c9d3d0", WHITE, WHITE, "dedcd3", "e9ece3", WHITE, WHITE, "bdc9c7", NAVY, NAVY][
            j
        ]

    m.loft(
        WHITE,
        [
            (0.002, 0.07, 0.144, -0.144),
            (0.013, 0.077, 0.154, -0.144),
            (0.02, 0.077, 0.155, -0.144),
            (0.027, 0.078, 0.155, -0.144),
            (0.044, 0.076, 0.152, -0.145),
            (0.048, 0.075, 0.149, -0.145),
            (0.063, 0.073, 0.144, -0.147),
            (0.084, 0.067, 0.132, -0.157),
            (0.112, 0.063, 0.096, -0.186),
            (0.128, 0.061, 0.077, -0.198),
            (0.133, 0.057, 0.068, -0.2),
            (0.117, 0.041, 0.053, -0.199),
        ],
        24,
        instep,
    )
    for side in [-1, 1]:
        m.tube(
            accent,
            [
                (side * 0.071, 0.069, -0.103, 0.001),
                (side * 0.072, 0.064, -0.149, 0.011),
                (side * 0.066, 0.093, -0.198, 0.009),
                (side * 0.035, 0.081, -0.266, 0.002),
            ],
            n=6,
            steps=2,
        )
    for j in range(4):
        z, y = -0.082 - 0.017 * j, 0.092 + j * 0.009
        m.tube(
            "fffef6", [(-0.032, y - 0.007, z), (0, y, z + 0.005), (0.032, y - 0.006, z - 0.005)], 0.004, n=6
        )
    m.tube(accent, [(0, 0.07, -0.291), (0, 0.131, -0.27)], 0.008)
    return m


def arm(player, lead):
    sleeve, forearm, hand = Model(), Model(), Model()
    f = player.female
    c = player.skin
    polo = player.polo

    def fit(p, a, j):
        if f:
            p.x *= 0.83
            p.z *= 0.83
        return tint(c, 0.9 + 0.1 * sin(pi * j / 10))

    if player.name != "maya":
        k = 0.82 if f else 0.96
        hem = 0.223 if f else 0.145
        sleeve.loft(
            polo,
            [
                (y, w * k, d * k)
                for y, w, d in [
                    (hem - 0.004, 0.082, 0.082),
                    (hem, 0.088, 0.09),
                    (hem + 0.024, 0.089, 0.092),
                    (hem + 0.032, 0.086, 0.089),
                    (hem + 0.044, 0.089, 0.095),
                    (0.285, 0.093, 0.098),
                    (0.313, 0.096, 0.101),
                    (0.332, 0.091, 0.092),
                    (0.35, 0.071, 0.077),
                    (0.362, 0.044, 0.051),
                    (0.365, 0.014, 0.016),
                ]
            ],
            22,
            lambda p, a, j: tint(polo, [0.4, 0.58, 1, 0.79, 1, 1, 1, 0.99, 0.97, 0.97, 0.95][j]),
        )
        band(sleeve, player.detail, hem + 0.003, 0.09 * k, 0.093 * k, 0.011)
        band(sleeve, NAVY, hem + 0.018, 0.09 * k, 0.093 * k, 0.005)
    arm_rows = [
        (0.021, 0.033, 0.033),
        (0.059, 0.036, 0.033),
        (0.112, 0.038, 0.035),
        (0.164, 0.043, 0.041),
        (0.213, 0.052, 0.051),
        (0.267, 0.061, 0.06),
        (0.303, 0.062, 0.061),
        (0.345, 0.056, 0.055),
        (0.379, 0.055, 0.056),
        (0.42, 0.058, 0.064),
        (0.488, 0.065, 0.078, 0.004),
        (0.55, 0.069, 0.077, 0.005),
        (0.597, 0.064, 0.069),
        (0.645, 0.067, 0.072),
        (0.68, 0.075, 0.079),
        (0.71, 0.07, 0.073),
        (0.723, 0.058, 0.06),
        (0.731, 0.044, 0.044),
        (0.735, 0.02, 0.019),
    ]
    if player.name != "maya":
        arm_rows = arm_rows[:12] + [(0.632, 0.052, 0.053)]
    forearm.loft(c, arm_rows, 18, fit)
    if lead:
        forearm.loft(
            IVORY,
            [(0.009, 0.041, 0.04), (0.045, 0.042, 0.04), (0.075, 0.043, 0.04), (0.08, 0.04, 0.038)],
            16,
        )
        band(forearm, NAVY, 0.062, 0.044, 0.041, 0.009)
    else:
        band(forearm, "252736", 0.069, 0.041, 0.041, 0.03)
        forearm.oval(GOLD, (-0.041, 0.084, 0), (0.007, 0.022, 0.022), 12, 8)
        forearm.oval(NAVY, (-0.045, 0.084, 0), (0.006, 0.019, 0.019), 12, 8)
    s = 1 if lead else -1
    glove = IVORY if lead else c
    hand.oval(glove, (s * 0.018, 0, 0), (0.036, 0.06, 0.052), 14, 10)
    for j in range(4):
        y = -0.034 + j * 0.022
        hand.tube(
            tint(glove, 0.95),
            [(s * 0.03, y, 0.026), (-s * 0.005, y, 0.036), (-s * 0.026, y, 0.014), (-s * 0.026, y, -0.019)],
            0.012,
            n=7,
            steps=2,
        )
    hand.tube(
        glove,
        [(s * 0.023, 0.024, -0.023), (s * 0.006, 0.022, -0.044), (-s * 0.015, -0.003, -0.033)],
        0.016,
        n=8,
        steps=2,
    )
    if lead:
        hand.oval(NAVY, (s * 0.053, -0.001, -0.002), (0.003, 0.019, 0.019))
        hand.oval(IVORY, (s * 0.056, -0.001, -0.002), (0.0015, 0.006, 0.006))
    return sleeve, forearm, hand


def outfit(player):
    yield "shirt", shirt(player), (0, 1.525, 0.013)
    yield "hips", hips(player), (0, 0.989, 0)
    for s, suffix in [(1, "L"), (-1, "R")]:
        thigh, shin = leg(player) if player.female else (Model(), Model())
        yield "thigh" + suffix, thigh, (0.105 * s, 0.48, 0)
        yield "shin" + suffix, shin, (0.105 * s, 0.041, 0)
        yield "shoe" + suffix, shoe(player), (0.105 * s, -0.064, 0.194)
        upper, lower, hand = arm(player, s > 0)
        yield "sleeve" + suffix, upper, (0.207 * s, 1.189, 0.013)
        yield "forearm" + suffix, lower, (0.207 * s, 0.821, 0.013)
        yield "hand" + suffix, hand, (0.207 * s, 0.821, 0.013)
