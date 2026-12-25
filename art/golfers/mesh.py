"""Model in yards, facing +Z with Y up. Blender export rotates to the game's +X."""

from functools import lru_cache
from math import cos, sin, pi, tau
import bpy
from mathutils import Vector


@lru_cache(None)
def rgb(hexcode):
    return Vector(tuple((int(hexcode[i : i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)))


def color(c):
    return rgb(c) if isinstance(c, str) else c


def tint(c, k):
    return color(c) * k


def mix(c, d, t):
    return color(c).lerp(color(d), min(1, max(0, t)))


def samples(points, steps):
    """Catmull-Rom with pinned ends, also interpolates width."""
    p = [Vector(v) for v in points]
    for i in range(len(p) - 1):
        a, b, c, d = p[max(0, i - 1)], p[i], p[i + 1], p[min(len(p) - 1, i + 2)]
        for j in range(steps):
            t = j / steps
            yield b + ((c - a) + ((2 * a - 5 * b + 4 * c - d) + (3 * b - a - 3 * c + d) * t) * t) * (
                t * 0.5
            )
    yield p[-1]


class Model:
    def __init__(self):
        self.v, self.c, self.f = [], [], []

    def pt(self, p, col):
        self.v.append(tuple(p))
        self.c.append(color(col))
        return len(self.v) - 1

    def join(self, first, second, closed=True):
        for i in range(0 if closed else 1, len(first)):
            self.f.append((first[i - 1], first[i], second[i], second[i - 1]))

    def shell(self, rows, cap=True, closed=True):
        rings = list(rows)
        for a, b in zip(rings, rings[1:]):
            self.join(a, b, closed)
        if cap:
            self.f.extend([rings[0][::-1], rings[-1]])

    def loft(self, col, sections, n=24, adjust=None, cap=True):
        # A section gives height, width radius, depth radius, forward and lateral offset.
        def ring(j, y, w, d, z=0, x=0):
            for i in range(n):
                a = tau * i / n
                p = Vector((x + w * sin(a), y, z + d * cos(a)))
                c = adjust(p, a, j) if adjust else None
                yield self.pt(p, c if c is not None else col)

        self.shell((list(ring(j, *row)) for j, row in enumerate(sections)), cap)

    def oval(self, col, center, size, n=12, m=8, adjust=None):
        x, y, z = center
        w, h, d = size
        self.loft(
            col,
            [
                (y + h * sin(a), w * cos(a), d * cos(a), z, x)
                for a in ((j / m - 0.5) * (pi - 0.014) for j in range(m + 1))
            ],
            n,
            adjust,
        )

    def tube(self, col, points, radius=None, n=8, steps=1, flatten=1):
        # Parallel transport the cross section to avoid twists in a curved lock of hair.
        path = list(samples([(*p, radius) if radius is not None else p for p in points], steps))
        rings = []
        previous = None
        for j, p in enumerate(path):
            direction = (path[min(j + 1, len(path) - 1)].xyz - path[max(j - 1, 0)].xyz).normalized()
            if previous is None or abs(previous.dot(direction)) > 0.99:
                previous = Vector((0, 0, 1)) if abs(direction.z) < 0.96 else Vector((1, 0, 0))
            u = previous.cross(direction).normalized()
            previous = direction.cross(u)
            rings.append(
                [
                    self.pt(p.xyz + (u * cos(a) + previous * sin(a) * flatten) * max(p.w, 0.00003), col)
                    for a in (tau * i / n for i in range(n))
                ]
            )
        self.shell(rings)

    def object(self, name, origin, collection, material):
        def convert(p):
            x, y, z = p
            return z, x, y

        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([convert(p) for p in self.v], [], self.f)
        mesh.polygons.foreach_set("use_smooth", [True] * len(self.f))
        attr = mesh.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
        attr.data.foreach_set("color", [x for c in self.c for x in (*c, 1.0)])
        mesh.color_attributes.active_color = attr
        mesh.materials.append(material)
        obj = bpy.data.objects.new(name, mesh)
        obj.location = convert(origin)
        collection.objects.link(obj)
        return obj
