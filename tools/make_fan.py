"""
Builds src/sim/assets/fans.json: a light seated person for the crowd and benches, in two poses (sitting and up cheering).
Needs node and the meshoptimizer package (npm install --no-save meshoptimizer).
"""
import numpy as np, json, os, sys, subprocess, importlib.util
from scipy.spatial.transform import Rotation as Ro
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); SIMP = os.environ.get('SIMP', f'{HERE}/simplify.mjs')
import io, contextlib
spec = importlib.util.spec_from_file_location('mb', f'{HERE}/make_body.py'); mb = importlib.util.module_from_spec(spec)
with contextlib.redirect_stdout(io.StringIO()): spec.loader.exec_module(mb)
D = mb.mh.macro(african=.33, asian=.33, caucasian=.34, muscle=.5, weight=.55, height=.5, ideal=.5) - mb.mh.macro(**mb.BASE); P = mb.P + D * mb.S; P[:, 1] -= P[mb.Q.ravel(), 1].min(); JP = np.array([b[2] for b in mb.skeleton(mb.X0 + D)]); JP = (JP - [0, mb.ground, 0]) * mb.S; ID, PAR, W = mb.ID, mb.PAR, mb.W
J = lambda n: JP[ID[n]]
def between(a, b): a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); q = np.r_[np.cross(a, b), 1 + a @ b]; return Ro.from_quat(q / np.linalg.norm(q))
def pose(dirs, hips, lean):
    """dirs: where each limb bone should point. Everything else follows its parent."""
    R = {}; Pn = {}; nxt = dict(arm='fore', fore='hand', hand='fin', thigh='shin', shin='foot')
    for i, n in enumerate(mb.NAMES):
        p = PAR[i]
        if p < 0: R[n] = Ro.identity(); Pn[n] = np.array(hips, float)
        else:
            pn = mb.NAMES[p]; Pn[n] = Pn[pn] + R[pn].apply(J(n) - J(pn)); R[n] = R[pn]
            if n in ('sp1', 'sp2', 'sp3'): R[n] = Ro.from_euler('x', lean / 3) * R[pn]
            k, s = n[:-1], n[-1]
            if k in nxt and (k, s) in dirs: R[n] = between(J(nxt[k] + s) - J(n), np.array(dirs[(k, s)], float))
            if k == 'foot': R[n] = Ro.identity()
    for s in 'LR': R['armT' + s] = R['arm' + s]; Pn['armT' + s] = Pn['arm' + s]; R['foreT' + s] = R['fore' + s]; R['hem' + s] = R['thigh' + s]; Pn['hem' + s] = Pn['thigh' + s]; Pn['foreT' + s] = Pn['fore' + s] + R['fore' + s].apply(J('foreT' + s) - J('fore' + s))
    out = np.zeros_like(P)
    for n, i in ID.items(): out += W[:, [i]] * (R[n].apply(P - J(n)) + Pn[n])
    return out
seat = .46; down = lambda s: {('thigh', s): (.10 * (1 if s == 'L' else -1), -.08, 1), ('shin', s): (0, -1, .05)}
sit = {**down('L'), **down('R')}
for s, x in (('L', 1), ('R', -1)): sit.update({('arm', s): (x * .28, -1, .22), ('fore', s): (-x * .42, -.28, 1), ('hand', s): (-x * .5, -.3, .8)})
up = {}
for s, x in (('L', 1), ('R', -1)): up.update({('thigh', s): (x * .06, -1, .03), ('shin', s): (0, -1, -.05), ('arm', s): (x * .55, 1, .1), ('fore', s): (x * .12, 1, .12), ('hand', s): (0, 1, .1)})
A = pose(sit, (0, seat + .10, -.05), .12); B = pose(up, (0, J('hips')[1], .0), -.04)
keep = mb.Q[(mb.isl != 'mouth')]; tri = np.concatenate([keep[:, [0, 1, 2]], keep[:, [0, 2, 3]]]); tri = tri[(tri[:, 1] != tri[:, 2])]
out = {}
for name, n in (('low', 130), ('high', 420)):
    # decimate the seated shape, where most of the crowd is seen
    open('/tmp/fan.in', 'wb').write(np.array([len(A), len(tri)], '<u4').tobytes() + A.astype('<f4').tobytes() + tri.astype('<u4').tobytes()); print(subprocess.run(['node', SIMP, '/tmp/fan.in', '/tmp/fan.out', str(n)], capture_output=True, text=True, cwd=os.path.dirname(SIMP)).stdout.strip()); t = np.frombuffer(open('/tmp/fan.out', 'rb').read(), '<u4').reshape(-1, 3); u, inv = np.unique(t, return_inverse=True); t = inv.reshape(-1, 3)
    w = W[u]; g = lambda *k: w[:, [ID[x + s] for x in k for s in 'LR']].sum(1); skin = (w[:, ID['head']] + w[:, ID['neck']] * .8 > .5) | (g('hand', 'fin', 'tip', 'thumb') > .5); hair = (mb.hl[u] > .004) & (w[:, ID['head']] > .5); legs = g('thigh', 'shin', 'hem') > .5; shoe = g('foot', 'toe') > .5
    part = np.where(hair, 3, np.where(skin, 1, np.where(shoe, 4, np.where(legs, 2, 0))))
    f = lambda X: np.round(X[u] * 1000).astype(int).ravel().tolist()
    out[name] = dict(a=f(A), b=f(B), part=part.tolist(), tri=t.ravel().tolist()); print(name, len(u), 'verts', len(t), 'tris')
open(f'{HERE}/../src/sim/assets/fans.json', 'w').write(json.dumps(out, separators=(',', ':')))
