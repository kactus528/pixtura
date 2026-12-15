# Builds the report images from the outputs in pf/ and fw/ (run after the measurement scripts).
import os
from PIL import Image, ImageDraw
H = os.path.dirname(os.path.abspath(__file__)) + '/'
R = H + '../../report/'

# single tree: one column per foliage variant, one row per view (left-eye crops from fol_tree.js)
V = ['full', 'tight', 'c50', 'c25', 'c10', 'c10t', 'classic']
P = ['near', 'mid', 'far', 'above', 'under', 'inside']
T = 230
o = Image.new('RGB', (T * len(V), 20 + T * len(P)), (20, 18, 26)); d = ImageDraw.Draw(o)
for c, v in enumerate(V):
    d.text((c * T + 5, 4), v, fill=(236, 230, 218))
    for r, p in enumerate(P):
        o.paste(Image.open(f'{H}pf/tree_{p}_{v}.jpg').convert('RGB').resize((T, T), Image.LANCZOS), (c * T, 20 + r * T))
o.save(R + 'fol_tree.jpg', quality=86)

# 500 trees, inside the wood: classic tiers vs adaptive clusters (left eye of fol_bf2.js stills)
a, b = (Image.open(f'{H}pf/bf_forest_{k}.jpg') for k in ('classic', 'adaptive'))
w, h = a.size
o = Image.new('RGB', (1120, 616))
for i, im in enumerate((a, b)): o.paste(im.crop((0, 0, w // 2, h)).resize((560, 616), Image.LANCZOS), (i * 560, 0))
o.save(R + 'fol_bf_cmp.jpg', quality=85)

# Forest Walk stills (fw_cost.js) and hero
ims = [Image.open(f'{H}fw/still_{p}.jpg').resize((540, 594), Image.LANCZOS) for p in ['trail', 'dense', 'canopy', 'glade']]
o = Image.new('RGB', (1080, 1188))
for i, im in enumerate(ims): o.paste(im, ((i % 2) * 540, (i // 2) * 594))
o.save(R + 'fw_stills.jpg', quality=86)
Image.open(f'{H}fw/still_trail.jpg').save(R + 'fw_hero.jpg', quality=88)

# stability sheet (fw_eval.js): frame, pixels changed by a 4 degree roll, pixels changed by a 3 cm strafe
rows = [('head', 'Head-aligned (existing)'), ('gravS', 'Gravity, screen-space copy (deferred)'), ('gravD', 'Gravity, depth-aware (deferred)'),
        ('gravW', 'Gravity, world-space texels (direct)'), ('gravA', 'Gravity, world texels + 0.5 m anchor (direct)'), ('vol', 'Volumetric (existing, deferred)')]
T, box = 330, (150, 90, 690, 630)
o = Image.new('RGB', (T * 3, (T + 22) * len(rows)), (20, 18, 26)); d = ImageDraw.Draw(o)
for r, (k, lab) in enumerate(rows):
    y = r * (T + 22) + 22
    for c, n in enumerate(['base', 'miss_roll', 'miss_strafe']):
        o.paste(Image.open(f'{H}fw/forest_{k}_{n}.png').convert('RGB').crop(box).resize((T, T), Image.LANCZOS), (c * T, y))
    d.text((6, y - 17), lab + '  |  frame  ·  changed after a 4° head roll (red)  ·  changed after a 3 cm strafe (red)', fill=(236, 230, 218))
o.save(R + 'fw_sheet.jpg', quality=86)
print('images written to', os.path.normpath(R))
