"""blender -b --factory-startup --python build.py -- CACHE OUTPUT [BLEND]"""

from pathlib import Path
import sys
import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from roster import PLAYERS
from face import Sculpt
from tailor import outfit
from rig import bind


def build(cache, out, save=None):
    out.mkdir(parents=True, exist_ok=True)
    sculpt = Sculpt(cache)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    finish = bpy.data.materials.new("Clubhouse cotton")
    if bpy.app.version < (5, 0, 0):
        finish.use_nodes = True
    nodes = finish.node_tree.nodes
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.72
    paint = nodes.new("ShaderNodeVertexColor")
    paint.layer_name = "Color"
    finish.node_tree.links.new(paint.outputs["Color"], bsdf.inputs["Base Color"])
    rigs = []
    for index, player in enumerate(PLAYERS):
        collection = bpy.data.collections.new(player.name.title())
        scene.collection.children.link(collection)
        bpy.ops.object.select_all(action="DESELECT")
        parts = [("head", sculpt.head(player), (0, 1.669, 0.062)), *outfit(player)]
        rig = bind(collection, parts, player, finish)
        for part in collection.objects:
            part.select_set(True)
        bpy.ops.export_scene.gltf(
            filepath=str(out / (player.name + ".glb")),
            use_selection=True,
            export_vertex_color="ACTIVE",
            export_materials="NONE",
            export_texcoords=False,
            export_extras=False,
        )
        for part in collection.objects:
            part.name = player.name + "_" + part.name
            part.data.name = part.name
        rigs.append(rig)
        rig.location.y += (index - 1.5) * 0.89
    if save:
        from studio import studio

        studio(scene, rigs)
        bpy.ops.wm.save_as_mainfile(filepath=str(save), compress=True)


build(*(Path(p) for p in sys.argv[sys.argv.index("--") + 1 :]))
