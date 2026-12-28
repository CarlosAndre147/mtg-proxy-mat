# The slab of slate one of the mats of the horde may be (img/modes/horde-slate.webp):
#   node scripts/mode-scenes.mjs --carve cut.png
#   blender -b -P scripts/mode-slate.py -- slab.png 64 100 cut.png
#   node scripts/mode-scenes.mjs --slate slab.png
# A cleft face of slate 576 mm by 96 mm, the size the far side of the table has beside a
# card of 63 mm, seen from straight above and lit by one low sun. The relief is real
# geometry, so the steps of the cleavage cast their own shadows.
import sys
import bpy

args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
out = args[0] if args else "slab.png"
samples = int(args[1]) if len(args) > 1 else 96
share = int(args[2]) if len(args) > 2 else 100  # of the size, for a quick look
cut = args[3] if len(args) > 3 else None  # what is cut in it: node scripts/mode-scenes.mjs --carve cut.png

WIDE, HIGH = 0.576, 0.096
PIXELS = (4608, 768)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = samples
scene.cycles.use_denoising = False  # it would take the grain of the stone for noise
scene.render.resolution_x, scene.render.resolution_y = PIXELS
scene.render.resolution_percentage = share
scene.render.image_settings.file_format = "PNG"
scene.render.filepath = out
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"

prefs = bpy.context.preferences.addons["cycles"].preferences
for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI"):
    try:
        prefs.compute_device_type = kind
        prefs.get_devices()
        found = [d for d in prefs.devices if d.type == kind]
        if found:
            for d in prefs.devices:
                d.use = d.type == kind
            scene.cycles.device = "GPU"
            print("device", kind)
            break
    except Exception:
        pass

# The slab: a grid fine enough for one face in each pixel of two.
bpy.ops.mesh.primitive_grid_add(x_subdivisions=PIXELS[0] // 2, y_subdivisions=PIXELS[1] // 2, size=1)
slab = bpy.context.object
slab.scale = (WIDE, HIGH, 1)
bpy.ops.object.transform_apply(scale=True)
bpy.ops.object.shade_smooth()

stone = bpy.data.materials.new("slate")
stone.use_nodes = True
stone.displacement_method = "BOTH"
nodes, links = stone.node_tree.nodes, stone.node_tree.links
shader = nodes["Principled BSDF"]
place = nodes.new("ShaderNodeTexCoord")


def noise(scale, detail, rough, stretch=(1, 1, 1)):
    turn = nodes.new("ShaderNodeMapping")
    turn.inputs["Scale"].default_value = stretch
    turn.inputs["Rotation"].default_value = (0, 0, 0.12)
    links.new(place.outputs["Object"], turn.inputs["Vector"])
    one = nodes.new("ShaderNodeTexNoise")
    one.inputs["Scale"].default_value = scale
    one.inputs["Detail"].default_value = detail
    one.inputs["Roughness"].default_value = rough
    links.new(turn.outputs["Vector"], one.inputs["Vector"])
    return one.outputs["Fac"]


def math(kind, a, b=None, clamp=False):
    one = nodes.new("ShaderNodeMath")
    one.operation = kind
    one.use_clamp = clamp
    for socket, value in ((0, a), (1, b)):
        if value is None:
            continue
        if isinstance(value, (int, float)):
            one.inputs[socket].default_value = value
        else:
            links.new(value, one.inputs[socket])
    return one.outputs[0]


# Slate splits in thin sheets: long, shallow terraces along the grain, each ending in a
# small sharp step. A slow field is cut into levels, and the cut is kept a little soft.
slow = noise(9, 3, 0.45, (1, 3.2, 1))
levels = 7
scaled = math("MULTIPLY", slow, levels)
whole = math("FLOOR", scaled)
part = math("FRACT", scaled)
terraces = math("DIVIDE", math("ADD", whole, math("MULTIPLY", math("SUBTRACT", part, 0.97), 33, clamp=True)), levels)
ripple = noise(46, 5, 0.6, (1, 2.4, 1))  # the grain of the cleft face
grain = noise(700, 3, 0.7)  # what a finger feels
height = math(
    "ADD",
    math("ADD", math("MULTIPLY", terraces, 0.0016), math("MULTIPLY", slow, 0.0012)),
    math("ADD", math("MULTIPLY", ripple, 0.0003), math("MULTIPLY", grain, 0.00022)),
)
if cut:
    # Lines cut with a point, half a millimetre deep.
    drawn = nodes.new("ShaderNodeTexImage")
    drawn.image = bpy.data.images.load(cut)
    drawn.image.colorspace_settings.name = "Non-Color"
    drawn.extension = "EXTEND"
    links.new(place.outputs["UV"], drawn.inputs["Vector"])
    height = math("SUBTRACT", height, math("MULTIPLY", drawn.outputs["Color"], 0.0006))
lift = nodes.new("ShaderNodeDisplacement")
lift.inputs["Midlevel"].default_value = 0
lift.inputs["Scale"].default_value = 1
links.new(height, lift.inputs["Height"])
links.new(lift.outputs["Displacement"], nodes["Material Output"].inputs["Displacement"])

# Almost no colour: a blue grey that barely changes from sheet to sheet.
ramp = nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].color = (0.030, 0.033, 0.037, 1)
ramp.color_ramp.elements[1].color = (0.052, 0.056, 0.060, 1)
links.new(math("ADD", math("MULTIPLY", terraces, 0.6), math("MULTIPLY", ripple, 0.4)), ramp.inputs["Fac"])
links.new(ramp.outputs["Color"], shader.inputs["Base Color"])
links.new(math("ADD", 0.5, math("MULTIPLY", ripple, 0.22)), shader.inputs["Roughness"])
slab.data.materials.append(stone)

sun = bpy.data.lights.new("sun", "SUN")
sun.energy = 3.4
sun.angle = 0.05
lamp = bpy.data.objects.new("sun", sun)
lamp.rotation_euler = (1.15, 0, -0.6)  # low, from the far left corner
scene.collection.objects.link(lamp)

world = bpy.data.worlds.new("dark")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.5, 0.55, 0.6, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.12
scene.world = world

eye = bpy.data.cameras.new("eye")
eye.type = "ORTHO"
eye.ortho_scale = WIDE
camera = bpy.data.objects.new("eye", eye)
camera.location = (0, 0, 1)
scene.collection.objects.link(camera)
scene.camera = camera

bpy.ops.render.render(write_still=True)
print("saved", out)
