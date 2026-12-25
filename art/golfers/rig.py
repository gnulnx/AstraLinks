"""Build one flat armature. The game supplies world-space joint solutions for every bone."""

import bpy
from mathutils import Vector
from collections import defaultdict


def smooth(value):
    t = max(0, min(1, value))
    return t * t * (3 - 2 * t)


def weights(name, v, skirt):
    x, y, z = v
    if name == "shirt" and y < -0.27:
        w = smooth((-y - 0.27) / 0.23)
        return {"shirt": 1 - w, "hips": w}
    if name == "hips" and not skirt and y < -0.036:
        side = "L" if x >= 0 else "R"
        thigh = "thigh" + side
        if y < -0.4:
            t = smooth((y + 0.948 - 0.36) / 0.155)
            return {"shin" + side: 1 - t, thigh: t}
        t = smooth((-y - 0.043) / 0.165) * max(smooth(abs(x) / 0.079), smooth((-y - 0.128) / 0.069))
        return {"hips": 1 - t, thigh: t}
    if name == "hips" and skirt and y < -0.015:
        leg = "thighL" if x >= 0 else "thighR"
        t = 0.61 * smooth((-y - 0.018) / 0.22)
        w = 0.5 + 0.5 * smooth(abs(x) / 0.095)
        return {"hips": 1 - t, leg: t * w, ("thighL" if x < 0 else "thighR"): t * (1 - w)}
    if name.startswith("forearm"):
        w = smooth((y - 0.303) / 0.134)
        return {name: 1 - w, "sleeve" + name[-1]: w}
    if skirt and (name.startswith("thigh") or (name.startswith("shin") and y > 0.66)):
        height = y if name.startswith("thigh") else y - 0.439
        w = 0.56 * smooth((height - 0.2) / 0.22)
        return {"thigh" + name[-1]: 1 - w, "hips": w}
    if name.startswith("shin"):
        w = smooth((y - 0.36) / 0.155)
        return {name: 1 - w, "thigh" + name[-1]: w}
    return {name: 1}


def bind(collection, parts, player, finish):
    armature = bpy.data.armatures.new("Swing")
    rig = bpy.data.objects.new("Swing", armature)
    collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for name, _, (x, y, z) in parts:
        bone = armature.edit_bones.new(name)
        bone.head = (z, x, y)
        bone.tail = (z, x, y + 0.08)
        bone.roll = 0
    bpy.ops.object.mode_set(mode="OBJECT")
    rig.display_type = "WIRE"
    from mesh import Model

    merged = Model()
    groups = defaultdict(list)
    for name, model, org in parts:
        base = len(merged.v)
        for i, v in enumerate(model.v):
            for joint, w in weights(name, v, player.female).items():
                if w > 0:
                    groups[joint, round(w, 4)].append(base + i)
            merged.pt(Vector(org) + Vector(v), model.c[i])
        merged.f.extend([i + base for i in f] for f in model.f)
    obj = merged.object("Athlete", (0, 0, 0), collection, finish)
    obj.parent = rig
    for (joint, w), ids in groups.items():
        group = obj.vertex_groups.get(joint) or obj.vertex_groups.new(name=joint)
        group.add(ids, w, "REPLACE")
    obj.modifiers.new("Swing", "ARMATURE").object = rig
    bake_occlusion(obj)
    return rig


def bake_occlusion(obj):
    # Cheap deterministic contact shading in the rest pose. Keep the radius
    # short so a golfer turning or raising an arm never has a baked arm shadow.
    from math import sqrt, cos, sin
    from mathutils.bvhtree import BVHTree

    mesh = obj.data
    mesh.update()
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [p.vertices[:] for p in mesh.polygons])
    directions = []
    for j in range(36):
        z = (j + 0.5) / 18 - 1
        r = sqrt(1 - z * z)
        directions.append(Vector((cos(j * 2.4) * r, sin(j * 2.4) * r, z)))
    light = []
    for v in mesh.vertices:
        p = v.co + v.normal * 0.00035
        visibility = 0
        for direction in directions:
            k = v.normal.dot(direction)
            if k < 0.04:
                continue
            distance = tree.ray_cast(p, direction, 0.036)[3]
            if distance is not None:
                visibility += k * (1 - distance / 0.036)
        light.append(max(0.44, 1 - visibility * 0.066))
    adjacent = [[] for _ in mesh.vertices]
    for e in mesh.edges:
        a, b = e.vertices
        adjacent[a].append(light[b])
        adjacent[b].append(light[a])
    paint = mesh.color_attributes["Color"].data
    for i, values in enumerate(adjacent):
        k = (sum(values) + 2 * light[i]) / (2 + len(values))
        r, g, b, _ = paint[i].color
        paint[i].color = (r * k, g * k, b * k, 1)
