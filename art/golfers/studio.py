"""Leave the editable Blender source open on the lineup, with vertex paint visible."""

from mathutils import Vector, Quaternion
import bpy


def studio(scene, rigs):
    # Pose after export. These adjustments only affect opening the source file.
    for i, rig in enumerate(rigs):
        rig.location.z = 0.064
        pose = rig.pose.bones
        pose["head"].rotation_quaternion = Quaternion((0, 1, 0), (0.13, -0.19, 0.21, -0.08)[i])
        for side, sign in [("L", 1), ("R", -1)]:
            # Every bone has its own world pivot, just as it does at runtime.
            upper, lower, hand = [pose[part + side] for part in ["sleeve", "forearm", "hand"]]
            elbow_shift = Vector((0, sign * 0.065, 0.006))
            hand_shift = Vector((0.076, sign * 0.097, 0.017))
            for bone, shift, turn in (
                (upper, elbow_shift, -elbow_shift),
                (lower, hand_shift, elbow_shift - hand_shift),
                (hand, hand_shift, elbow_shift - hand_shift),
            ):
                rest = bone.bone.matrix_local.to_3x3()
                delta = Vector((0, 0, 0.336 if bone == upper else 0.368)) + turn
                bone.location = rest.inverted() @ shift
                bone.rotation_quaternion = Vector((0, 1, 0)).rotation_difference(rest.inverted() @ delta)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = None
    camera = bpy.data.objects.new("Lineup", bpy.data.cameras.new("Portrait"))
    camera.location = (6.9, 0, 1.48)
    target = Vector((0, 0, 1.05))
    camera.rotation_mode = "QUATERNION"
    camera.rotation_quaternion = (target - camera.location).to_track_quat("-Z", "Y")
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 4.12
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.world = bpy.data.worlds.new("Clubhouse")
    scene.world.color = (0.065, 0.126, 0.139)
    for title, location, power, size, color in [
        ("Key", (3, -3, 4), 310, 3, (1, 0.89, 0.77)),
        ("Fill", (2, 4, 3), 270, 3.5, (0.68, 0.83, 1)),
        ("Rim", (-2, 0, 3), 460, 2, (1, 0.83, 0.65)),
    ]:
        light = bpy.data.lights.new(title, type="AREA")
        light.energy = power
        light.size = size
        light.color = color
        lamp = bpy.data.objects.new(title, light)
        lamp.location = location
        lamp.rotation_euler = (target - lamp.location).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lamp)
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 12
    scene.render.resolution_x = 1800
    scene.render.resolution_y = 1050
    scene.view_settings.view_transform = "AgX"
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type != "VIEW_3D":
                continue
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.shading.type = "SOLID"
            space.shading.light = "STUDIO"
            space.shading.color_type = "VERTEX"
            space.shading.show_object_outline = False
            space.shading.background_type = "WORLD"
            space.region_3d.view_perspective = "ORTHO"
            space.region_3d.view_rotation = camera.rotation_quaternion
            space.region_3d.view_distance = 3.2
            space.region_3d.view_location = target
