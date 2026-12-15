import json,sys
d=json.load(open('prof/prof.json'))
for pose,P in d['poses'].items():
  V=P['variants']; ref=V['reference']; ref2=V.get('reference (again)',ref)
  rm=(ref['ms']+ref2['ms'])/2
  print(f"\n== {pose}  ref {ref['ms']} / again {ref2['ms']}  → {rm:.0f} ms  cpu {ref['cpu']} cull {ref['bfFrameMs']} ug {ref.get('ugMs')}  dc {ref['dc']} tris {ref['tris']} vis {ref['vis']} tiers {ref['tiers']} plants {ref['ug']}")
  print('  segs', ref['seg']); print('  segCount', ref['segCount'])
  for k,v in V.items():
    if k.startswith('warm') or k.startswith('reference'): continue
    print(f"  {k:40s} {v['ms']:7.1f}  Δ {v['ms']-rm:+7.1f} ({(v['ms']-rm)/rm*100:+5.1f}%)  tris {v['tris']}")
  print('  mono', P['mono'], f"{P['mono']['ms']/rm*100:.0f}% of stereo")
  print('  frag', P['frag'])
print(d.get('load'))
