import json, re
import os
S = os.path.dirname(os.path.abspath(__file__)) + '/'
E = json.load(open(S + 'fw/eval.json'))
C = json.load(open(S + 'fw/cost.json'))
C2 = json.load(open(S + 'fw/cost2.json'))
F2 = json.load(open(S + 'pf/fol_bf2.json'))
F1 = json.load(open(S + 'pf/fol_bf_v1.json'))
T = json.load(open(S + 'pf/tree.json'))
css = open(S + 'style_block.html').read()

def e(k): return E['forest_' + k]
def f1(x): return f'{x:.1f}'
VAR = [
  ('head', 'Head-aligned grid, 270 rows (existing)', 'existing', 'direct'),
  ('texB', 'Head-aligned grid, 810 rows (existing)', 'existing', 'direct'),
  ('vol', 'Volumetric world cells (existing)', 'existing', 'deferred'),
  ('gravS', 'Gravity cells, screen-space copy', 'screen-space', 'deferred'),
  ('gravD', 'Gravity cells, depth-aware copy', 'depth-aware', 'deferred'),
  ('gravWT', 'Gravity cells turning with the head (de-rolled), world texels', 'world data', 'direct'),
  ('gravWS', 'Gravity cells, world texels, cell-snapped silhouettes', 'world data', 'direct'),
  ('gravW', 'Gravity cells, world texels', 'world data', 'direct'),
  ('gravA', 'Gravity cells, world texels, 0.5 m anchor (new default)', 'world data + anchor', 'direct'),
]
cols = ['stereo', 'roll', 'yaw', 'strafe', 'dolly']
def cls(v, k):
    h = e('head')[k] if k != 'long' else e('head')['long']['mean']
    return 'g' if v > h + 0.4 else ('r' if v < h - 0.4 else '')
rows = []
for k, name, grp, arch in VAR:
    o = e(k)
    tds = ''.join(f'<td class="{cls(o[c], c)}">{f1(o[c])}</td>' for c in cols)
    L = o.get('long', {})
    lm = L.get('mean')
    tds += f'<td class="{cls(lm, "long") if lm else ""}">{f1(lm) if lm else "–"}</td><td>{L.get("below93", "–")}/60</td><td>{f1(o["noSample"])}</td><td>{o["cellW"]:.1f} × {o["cellH"]:.1f}</td><td>{o["ms"]:.0f}</td>'
    rows.append(f'<tr><td>{name}<br><small>{grp} · {arch}</small></td>{tds}</tr>')
evalTable = '\n'.join(rows)

# anchor radius table
anc = [('gravW', 'off (rays from the head)'), ('gravA25', '0.25 m'), ('gravA', '0.5 m'), ('gravA1', '1.0 m')]
ancRows = '\n'.join(f'<tr><td>{n}</td><td>{f1(e(k)["strafe"])}</td><td>{f1(e(k)["dolly"])}</td><td>{e(k)["long"]["jumps"]}</td><td>{f1(e(k)["long"]["mean"])}</td><td>{f1(e(k)["long"]["min"])}</td><td>{e(k)["long"]["below93"]}/60</td></tr>' for k, n in anc)
ancRows += f'<tr><td>Head-aligned (reference)</td><td>{f1(e("head")["strafe"])}</td><td>{f1(e("head")["dolly"])}</td><td>–</td><td>{f1(e("head")["long"]["mean"])}</td><td>{f1(e("head")["long"]["min"])}</td><td>{e("head")["long"]["below93"]}/60</td></tr>'

# supersampling table
def c2(pose, v): return next(r for r in C2 if r['pose'] == pose and r['v'] == v)
def c1(pose, v, pop=500):
    for r in C:
        if r['pose'] == pose and r['v'] == v and r['pop'] == pop: return r
    raise KeyError(pose)
ss = [('gravA', '3× (default)', 'gravA'), ('gravA2', '2×', 'gravA2'), ('gravA15', '1.5×', 'gravA15')]
ssRows = ''
for k, n, ck in ss:
    o = e(k)
    ssRows += f'<tr><td>Gravity + anchor, {n}</td><td>{c2("trail", ck)["internal"]}</td><td>{f1(o["stereo"])}</td><td>{f1(o["roll"])}</td><td>{f1(o["strafe"])}</td><td>{f1(o["long"]["mean"])}</td><td>{c2("trail", ck)["ms"]:.0f}</td><td>{c2("dense", ck)["ms"]:.0f}</td></tr>'
h = e('head')
ssRows += f'<tr><td>Head-aligned, 270 rows</td><td>{c1("trail","head")["internal"] if "internal" in c1("trail","head") else "≈491x270"}</td><td>{f1(h["stereo"])}</td><td>{f1(h["roll"])}</td><td>{f1(h["strafe"])}</td><td>{f1(h["long"]["mean"])}</td><td>{c1("trail","head")["ms"]:.0f}</td><td>{c1("dense","head")["ms"]:.0f}</td></tr>'
ssRows += f'<tr><td>Head-aligned, 810 rows</td><td>{c2("trail","head810")["internal"]}</td><td>{f1(e("texB")["stereo"])}</td><td>{f1(e("texB")["roll"])}</td><td>{f1(e("texB")["strafe"])}</td><td>{f1(e("texB")["long"]["mean"]) if "long" in e("texB") else "–"}</td><td>{c2("trail","head810")["ms"]:.0f}</td><td>{c2("dense","head810")["ms"]:.0f}</td></tr>'

# cost per preset
VN = {'head': 'Head-aligned 270', 'gravW': 'Gravity, world texels', 'gravA': 'Gravity + anchor', 'gravAclassic': 'Gravity + anchor, classic foliage', 'gravD': 'Gravity depth-aware (deferred)', 'vol': 'Volumetric (deferred)'}
costRows = ''
for v, n in VN.items():
    costRows += f'<tr><td>{n}</td>' + ''.join(f'<td>{c1(p, v)["ms"]:.0f}</td>' for p in ['trail', 'dense', 'canopy', 'glade'])
    try: costRows += ''.join(f'<td>{c1(p, v, 1000)["ms"]:.0f}</td>' for p in ['trail', 'dense'])
    except KeyError: costRows += '<td>–</td><td>–</td>'
    costRows += '</tr>'

# foliage
def fb(F, pose, name): return next(r for r in F if r.get('pose') == pose and r.get('name') == name)
folRows = ''
for pose, lab in [('edge', 'Clearing edge'), ('path', 'Dirt path'), ('forest', 'Inside the wood')]:
    for name, n in [('classic', 'Classic tiers (Phase 1)'), ('noClusters', 'Interior culling, classic far tiers'), ('adaptive', 'Adaptive clusters (new default)')]:
        r = fb(F2, pose, name)
        folRows += f'<tr><td>{lab}</td><td>{n}</td><td>{r["ms"]:.0f}</td><td>{r["seg"]["leaves"]:.0f}</td><td>{r["leafRaster"]:.1f}</td><td>{r["tris"]/1e6:.2f} M</td></tr>'
v1Rows = ''
for pose in ['edge', 'path', 'forest']:
    a, b = fb(F1, pose, 'classic'), fb(F1, pose, 'adaptive')
    v1Rows += f'<tr><td>{pose}</td><td>{a["ms"]:.0f}</td><td>{b["ms"]:.0f}</td><td>{b["tris"]/1e6:.2f} M</td></tr>'
W = {r['walk']: r for r in F2 if 'walk' in r}
treeRows = ''
TR = {(r['pose'], r['v']): r for r in T['rows']}
for pose in ['near', 'mid', 'far', 'under', 'inside']:
    treeRows += f'<tr><td>{pose}</td>' + ''.join(f'<td>{TR[(pose, v)]["leavesMs"]:.0f}<small> / {TR[(pose, v)]["leafRaster"]/TR[(pose, v)]["px"]:.2f}</small></td>' for v in ['full', 'tight', 'c50', 'c25', 'c10', 'c10t', 'classic']) + '</tr>'
texMB = F2[-1]['texMB']

g = {k: e('gravA')[k] for k in ['stereo', 'roll', 'strafe']}
html = open(S + 'forest_tpl.html').read()
for k, v in dict(CSS=css, EVAL=evalTable, ANC=ancRows, SS=ssRows, COST=costRows, FOL=folRows, V1=v1Rows, TREE=treeRows,
                 WCa=f'{W["classic"]["avg"]:.0f}', WCp=f'{W["classic"]["p95"]:.0f}', WCq=f'{W["classic"]["p99"]:.0f}',
                 WAa=f'{W["adaptive"]["avg"]:.0f}', WAp=f'{W["adaptive"]["p95"]:.0f}', WAq=f'{W["adaptive"]["p99"]:.0f}', WAc=f'{W["adaptive"]["levelChangesPerFrame"]:.1f}',
                 TEX=f'{texMB:.0f}', LA=f1(e('gravA')['long']['mean']), LH=f1(h['long']['mean']), LW=f1(e('gravW')['long']['mean']),
                 SA=f1(e('gravA')['stereo']), SH=f1(h['stereo']), RA=f1(e('gravA')['roll']), RH=f1(h['roll']), TA=f1(e('gravA')['strafe']), TH=f1(h['strafe']), TW=f1(e('gravW')['strafe'])).items():
    html = html.replace('{{' + k + '}}', v)
assert '{{' not in html, re.findall(r'\{\{\w+\}\}', html)
open(S + '../../report/forest.html', 'w').write(html)
print('ok', len(html))
