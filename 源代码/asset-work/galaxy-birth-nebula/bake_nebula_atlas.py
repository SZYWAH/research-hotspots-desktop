"""CPU Cycles emission bake, no numpy pixel fabrication and no external assets.

blender --background --factory-startup --threads 2 --python-exit-code 1
  --python bake_nebula_atlas.py -- --resolution 256 --atlases 1 --pilot
Final export requires an explicit --final flag; files are isolated from star experiments.
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import sys
import time

import bpy

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent


def arguments():
    parser = argparse.ArgumentParser()
    parser.add_argument("--resolution", type=int, default=256)
    parser.add_argument("--atlases", type=int, choices=(1, 2), default=1)
    parser.add_argument("--pilot", action="store_true")
    parser.add_argument("--final", action="store_true")
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def math_node(nodes, links, operation, *values):
    node = nodes.new("ShaderNodeMath")
    node.operation = operation
    for index, value in enumerate(values):
        if isinstance(value, (float, int)):
            node.inputs[index].default_value = value
        else:
            links.new(value, node.inputs[index])
    return node.outputs[0]


def material_for_tile(index):
    material = bpy.data.materials.new(f"nebula-data-filament-{index:02d}")
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    nodes.clear()
    tex = nodes.new("ShaderNodeTexCoord")
    separate = nodes.new("ShaderNodeSeparateXYZ")
    links.new(tex.outputs["UV"], separate.inputs[0])
    x, y = separate.outputs["X"], separate.outputs["Y"]
    noise = nodes.new("ShaderNodeTexNoise")
    noise.noise_dimensions = "4D"
    noise.inputs["Scale"].default_value = 4.2 + index * 0.21
    noise.inputs["Detail"].default_value = 5
    noise.inputs["Roughness"].default_value = 0.68
    noise.inputs["Distortion"].default_value = 0.9
    noise.inputs["W"].default_value = index * 3.781
    links.new(tex.outputs["UV"], noise.inputs["Vector"])
    fine = nodes.new("ShaderNodeTexNoise")
    fine.noise_dimensions = "4D"
    fine.inputs["Scale"].default_value = 31
    fine.inputs["Detail"].default_value = 3
    fine.inputs["Roughness"].default_value = 0.7
    fine.inputs["W"].default_value = index * 1.791
    links.new(tex.outputs["UV"], fine.inputs["Vector"])
    m = lambda op, *args: math_node(nodes, links, op, *args)
    sine = m("SINE", m("ADD", m("MULTIPLY", x, 6.3), index * 0.73))
    center = m("ADD", 0.5, m("ADD", m("MULTIPLY", sine, 0.11), m("MULTIPLY", m("SUBTRACT", noise.outputs["Fac"], 0.5), 0.48)))
    offset = m("ABSOLUTE", m("SUBTRACT", y, center))
    band = m("MAXIMUM", 0, m("SUBTRACT", 1, m("MULTIPLY", offset, 4.6)))
    # A continuous ribbon with nested turbulent wisps and a dark internal lane.
    envelope = m("POWER", band, 1.7)
    ridge = m("POWER", m("MAXIMUM", 0, m("SUBTRACT", 1, m("MULTIPLY", offset, 18))), 1.1)
    dust = m("MULTIPLY", ridge, m("MULTIPLY", noise.outputs["Fac"], 0.83))
    turbulence = m("MULTIPLY", m("ADD", 0.15, m("MULTIPLY", noise.outputs["Fac"], 0.85)), m("ADD", 0.38, m("MULTIPLY", fine.outputs["Fac"], 0.62)))
    density = m("MULTIPLY", m("MULTIPLY", envelope, turbulence), m("SUBTRACT", 1, dust))
    edge_x = m("MINIMUM", m("MULTIPLY", x, 9), m("MULTIPLY", m("SUBTRACT", 1, x), 9))
    edge_y = m("MINIMUM", m("MULTIPLY", y, 9), m("MULTIPLY", m("SUBTRACT", 1, y), 9))
    feather = m("MAXIMUM", 0, m("MINIMUM", 1, m("MINIMUM", edge_x, edge_y)))
    density = m("MULTIPLY", density, feather)
    alpha = m("MINIMUM", 1, m("MULTIPLY", density, 2.8))
    rim = m("MULTIPLY", m("POWER", band, 3.4), m("POWER", fine.outputs["Fac"], 2.2))
    rgb = nodes.new("ShaderNodeCombineColor")
    rgb.mode = "RGB"
    for socket, value in zip(("Red", "Green", "Blue"), (density, rim, dust)):
        links.new(value, rgb.inputs[socket])
    emission = nodes.new("ShaderNodeEmission")
    links.new(rgb.outputs[0], emission.inputs["Color"])
    transparent = nodes.new("ShaderNodeBsdfTransparent")
    mix = nodes.new("ShaderNodeMixShader")
    links.new(alpha, mix.inputs[0])
    links.new(transparent.outputs[0], mix.inputs[1])
    links.new(emission.outputs[0], mix.inputs[2])
    output = nodes.new("ShaderNodeOutputMaterial")
    links.new(mix.outputs[0], output.inputs["Surface"])
    return material


def configure_scene(resolution):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 4
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 1
    scene.cycles.transparent_max_bounces = 2
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 2
    scene.render.resolution_x = resolution
    scene.render.resolution_y = resolution
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.view_settings.view_transform = "Raw"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0
    scene.view_settings.gamma = 1
    bpy.ops.object.camera_add(location=(0, 0, 6))
    camera = bpy.context.object
    camera.rotation_euler = (0, 0, 0)
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 4
    scene.camera = camera
    return scene


def main():
    args = arguments()
    if args.final == args.pilot:
        raise RuntimeError("Choose exactly one of --pilot / --final")
    if args.pilot and (args.resolution > 512 or args.atlases != 1):
        raise RuntimeError("Pilot must be <=512, exactly one atlas")
    if args.final and (args.resolution != 2048 or args.atlases != 2):
        raise RuntimeError("Final requires two 2048 atlases")
    output = HERE / "pilot" if args.pilot else REPO / "src" / "visuals" / "galaxyBirthNebula" / "assets"
    output.mkdir(parents=True, exist_ok=True)
    started = time.perf_counter()
    entries = []
    for atlas in range(args.atlases):
        scene = configure_scene(args.resolution)
        for tile in range(4):
            bpy.ops.mesh.primitive_plane_add(size=1.998, location=(-1 + (tile % 2) * 2, -1 + (tile // 2) * 2, 0))
            bpy.context.object.name = f"filament-tile-{atlas * 4 + tile}"
            bpy.context.object.data.materials.append(material_for_tile(atlas * 4 + tile))
        name = f"nebula-atlas-{'ab'[atlas]}.png"
        scene.render.filepath = str(output / name)
        # The blend source contains the actual shader nodes used by this atlas.
        bpy.ops.wm.save_as_mainfile(filepath=str(HERE / (f"nebula-source-{'ab'[atlas]}.blend" if args.final else "pilot" / Path("nebula-pilot.blend"))))
        bpy.ops.render.render(write_still=True)
        data = (output / name).read_bytes()
        entries.append({"file": name, "width": args.resolution, "height": args.resolution, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(), "tiles": [atlas * 4 + i for i in range(4)]})
    manifest = {
        "schema": "sidera-galaxy-birth-nebula-assets-v1",
        "status": "CPU_PILOT" if args.pilot else "BLENDER_CPU_EMISSION_BAKED",
        "source": "asset-work/galaxy-birth-nebula/bake_nebula_atlas.py",
        "sourceSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "blenderVersion": bpy.app.version_string,
        "engine": "CYCLES", "device": "CPU", "threads": 2, "samples": 4,
        "colorSpace": "linear-data-no-color-space",
        "channels": {"r": "density", "g": "bright-fiber-rim", "b": "dark-lane-occlusion", "a": "coverage"},
        "elapsedSeconds": round(time.perf_counter() - started, 3),
        "purpose": "Decorative non-semantic clouds only; never paper entities.",
        "assets": entries,
    }
    (output / "asset-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest), flush=True)


if __name__ == "__main__":
    main()
