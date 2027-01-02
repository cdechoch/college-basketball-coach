"""
Builds src/sim/assets/motion.bin: short captured clips moved onto the game's own skeleton.
Source: Carnegie Mellon University motion capture database (mocap.cs.cmu.edu), BVH conversion by B. Hahne.
Only the converted clips ship with the game. Run:  BVH_DIR=/path python3 tools/make_motion.py
"""
import numpy as np, json, os, sys
sys.path.insert(0, os.path.dirname(__file__)); import bvh
from scipy.spatial.transform import Rotation as Ro
from scipy.ndimage import gaussian_filter1d
D = os.environ.get('BVH_DIR', 'bvh'); HERE = os.path.dirname(os.path.abspath(__file__)); FPS = 30
raw = open(f'{HERE}/../src/sim/assets/body.bin', 'rb').read(); n = np.frombuffer(raw[:4], '<u4')[0]; B = json.loads(raw[4:4 + n]); NAMES = B['bones']; JP = np.array(B['joints']); ID = {k: i for i, k in enumerate(NAMES)}
SRC = dict(hips='Hips', sp1='LowerBack', sp2='Spine', sp3='Spine1', neck='Neck1', head='Head', clavL='LeftShoulder', armL='LeftArm', foreL='LeftForeArm', handL='LeftHand', thighL='LeftUpLeg', shinL='LeftLeg', footL='LeftFoot', toeL='LeftToeBase', clavR='RightShoulder', armR='RightArm', foreR='RightForeArm', handR='RightHand', thighR='RightUpLeg', shinR='RightLeg', footR='RightFoot', toeR='RightToeBase')
BONES = list(SRC); NB = len(BONES); PAR = [BONES.index(NAMES[B['parent'][ID[b]]]) if B['parent'][ID[b]] >= 0 else -1 for b in BONES]; J = np.array([JP[ID[b]] for b in BONES])
def between(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); c = np.cross(a, b); w = 1 + a @ b; q = np.r_[c, w]; return Ro.from_quat(q / np.linalg.norm(q))
RB = {b: Ro.identity() for b in BONES}; fin = {s: JP[ID['fin' + s]] for s in 'LR'}
for s, x in (('L', 1), ('R', -1)):
    g = lambda k: JP[ID[k + s]]; u, f, h = g('fore') - g('arm'), g('hand') - g('fore'), fin[s] - g('hand'); RB['arm' + s] = between(np.array([x, 0, 0.]), u); RB['fore' + s] = between(u, f) * RB['arm' + s]; RB['hand' + s] = between(f, h) * RB['fore' + s]
    t, sh = g('shin') - g('thigh'), g('foot') - g('shin'); RB['thigh' + s] = between(np.array([0, -1., 0]), t); RB['shin' + s] = between(t, sh) * RB['thigh' + s]
OFF = np.array([(RB[BONES[p]].inv().apply(J[i] - J[p]) if p >= 0 else J[i]) for i, p in enumerate(PAR)])
LEG = np.linalg.norm(J[BONES.index('shinL')] - J[BONES.index('thighL')]) + np.linalg.norm(J[BONES.index('footL')] - J[BONES.index('shinL')])
cache = {}
def load(f):
    if f not in cache:
        nm, par, off, R, P, dt = bvh.world(f'{D}/{f}.bvh'); ix = [nm.index(SRC[b]) for b in BONES]; T0 = R[0][ix]; G = np.einsum('fjab,jcb->fjac', R[1:][:, ix], T0)
        for s in 'LR': k = BONES.index('arm' + s); G[:, k] = G[:, k] @ Ro.from_euler('x', -28, degrees=True).as_matrix()   # the capture suit's elbow hinge sits 28 degrees round from ours
        leg = np.linalg.norm(off[nm.index('LeftLeg')]) + np.linalg.norm(off[nm.index('LeftFoot')]); sc = LEG / leg; mid = (P[1:, nm.index('LeftUpLeg')] + P[1:, nm.index('RightUpLeg')]) / 2 * sc; cache[f] = (G, mid, 1 / dt, sc)
    return cache[f]
def fk(G, root):
    P = np.zeros(G.shape[:2] + (3,))
    for i, p in enumerate(PAR): P[:, i] = root if p < 0 else P[:, p] + np.einsum('fab,b->fa', G[:, p], OFF[i])
    return P
yaw_of = lambda R: np.unwrap(np.arctan2(R[:, 0, 2], R[:, 2, 2]))
def roty(a): c, s, o, z = np.cos(a), np.sin(a), np.ones_like(a), np.zeros_like(a); return np.stack([c, z, s, z, o, z, -s, z, c], -1).reshape(a.shape + (3, 3))
MIR = [BONES.index(b[:-1] + ('R' if b[-1] == 'L' else 'L')) if b[-1] in 'LR' else i for i, b in enumerate(BONES)]; MX = np.diag([-1., 1, 1])
def mirror(G, root): return np.einsum('ab,fjbc,cd->fjad', MX, G[:, MIR], MX), root * [-1, 1, 1]
def resample(G, root, fps, t0, t1, rate=1.0):
    n = int(round((t1 - t0) / rate * FPS)) + 1; t = (t0 + np.arange(n) * rate / FPS) * fps; a = np.clip(np.floor(t).astype(int), 0, len(G) - 2); u = np.clip(t - a, 0, 1)
    out = np.zeros((n,) + G.shape[1:])
    for j in range(G.shape[1]):
        q0, q1 = Ro.from_matrix(G[a, j]).as_quat(), Ro.from_matrix(G[a + 1, j]).as_quat(); q1 = np.where((q0 * q1).sum(1, keepdims=True) < 0, -q1, q1); q = q0 * (1 - u[:, None]) + q1 * u[:, None]; out[:, j] = Ro.from_quat(q).as_matrix()
    return out, root[a] * (1 - u[:, None]) + root[a + 1] * u[:, None]
def contacts(P, vel=None):
    C = np.zeros((len(P), 2), bool)
    for k, s in enumerate('LR'):
        a, t = P[:, BONES.index('foot' + s)], P[:, BONES.index('toe' + s)]; v = np.linalg.norm(np.gradient((a + t) / 2, 1 / FPS, axis=0)[:, [0, 2]], axis=1); h = np.minimum(a[:, 1] - J[BONES.index('footL')][1], t[:, 1] - J[BONES.index('toeL')][1]); C[:, k] = (h < .045) & (v < 1.25)
    return C
def best_cycle(G, root, lo, hi):
    """Finds the start and length whose two ends match best."""
    f = np.concatenate([G[:, [BONES.index(b) for b in ('thighL', 'shinL', 'thighR', 'shinR', 'armL', 'foreL', 'armR', 'foreR', 'sp3', 'hips')]].reshape(len(G), -1)], 1); v = np.gradient(f, axis=0) * 4; f = np.c_[f, v]; best = (1e9, 0, 0)
    for T in range(lo, min(hi, len(G) - 1) + 1):
        d = ((f[T:] - f[:-T]) ** 2).sum(1); i = d.argmin()
        if d[i] < best[0] - 1e-9: best = (d[i], i, T)
    return best
CL = {}
def clip(name, f, t0, t1, loop=None, mir=False, rate=1.0, face='hips', keep=0.0, ev=None, drop=0.0):
    """loop=(shortest, longest cycle in seconds). One-shots keep their turn relative to a straight line from first to last heading."""
    G, root, fps, sc = load(f)
    if mir: G, root = mirror(G, root)
    G, root = resample(G, root, fps, t0, t1, rate); err = 0
    if loop: err, i, T = best_cycle(G, root, int(loop[0] * FPS), int(loop[1] * FPS)); G, root = G[i:i + T + 1], root[i:i + T + 1]
    N = len(G); y = yaw_of(G[:, 0]); t = np.linspace(0, 1, N)
    if loop: ref = np.full(N, y.mean()); 
    else: turns = np.round((y[-1] - y[0]) / (2 * np.pi)) * 2 * np.pi; ref = y[0] + (y[-1] - y[0] - turns) * t if face == 'hips' else np.full(N, y[0] if face == 'start' else y[-1])
    Ri = roty(-ref); G = np.einsum('fab,fjbc->fjac', Ri, G); vel = (root[-1] - root[0]) / ((N - 1) / FPS); 
    if loop: base = root[:1] + vel * (np.arange(N) / FPS)[:, None]; v = roty(np.array([-y.mean()]))[0] @ vel
    else: base = gaussian_filter1d(root, max(1, N * .22), axis=0, mode='nearest') if keep == 0 else root[:1] + (root[-1:] - root[:1]) * (np.arange(N) / (N - 1))[:, None]; v = np.zeros(3)
    rel = np.einsum('fab,fb->fa', Ri, root - base); rel[:, 1] = root[:, 1]
    if loop: rel[:, [0, 2]] -= rel[:-1, [0, 2]].mean(0)
    # stance foot rests on the floor
    Pw = fk(np.einsum('fab,fjbc->fjac', roty(ref), G), root); C = contacts(Pw); low = np.minimum(Pw[:, BONES.index('footL')][:, 1], Pw[:, BONES.index('footR')][:, 1]) - J[BONES.index('footL')][1]; lt = np.minimum(Pw[:, BONES.index('toeL')][:, 1], Pw[:, BONES.index('toeR')][:, 1]) - J[BONES.index('toeL')][1]; dy = np.percentile(np.minimum(low, lt), 12); rel[:, 1] -= dy + drop; Pw[..., 1] -= dy; C = contacts(Pw)
    if ev: # the game adds its own jump height, so take the captured one out
        lowest = np.minimum.reduce([Pw[:, BONES.index('foot' + s), 1] - J[BONES.index('footL')][1] for s in 'LR'] + [Pw[:, BONES.index('toe' + s), 1] - J[BONES.index('toeL')][1] for s in 'LR']); tt = np.arange(N) / FPS; a, b = (ev[0] - t0) / rate, (ev[2] - t0) / rate; air = (tt > a - .02) & (tt < b + .02); up = np.where(air, np.maximum(0, lowest), 0); rel[:, 1] -= gaussian_filter1d(up, .8); C[air] = False
    if name in ('fall', 'getUp'): rel[:, 1] = gaussian_filter1d(np.maximum(rel[:, 1], .125), .8)   # a body on its back rests on the floor, not in it
    if loop:    # close the seam by spreading the mismatch over the cycle
        w = (np.arange(N) / (N - 1))[:, None]
        for j in range(NB):
            q = Ro.from_matrix(G[:, j]); dlt = (q[0] * q[-1].inv()).as_rotvec(); G[:, j] = (Ro.from_rotvec(dlt[None] * (w - .0)) * q).as_matrix()
        rel += (rel[0] - rel[-1]) * w; G, rel, C = G[:-1], rel[:-1], C[:-1]
    CL[name] = dict(G=G, root=rel, C=C, loop=bool(loop), v=v, turn=0.0, dur=(len(G) if loop else len(G) - 1) / FPS, err=err, ev=[round((e - t0) / rate, 3) for e in ev] if ev else []); print(f'{name:12s} {f} {len(G)/FPS:.2f}s err {err:.2f} v ({v[0]:.2f},{v[2]:.2f}) contact L{C[:,0].mean():.2f} R{C[:,1].mean():.2f} hipY {rel[:,1].mean():.2f}')
exec(open(f'{HERE}/clips.py').read())
LOC = [0] + [None] * (NB - 1); buf = bytearray(); meta = dict(bones=BONES, fps=FPS, clips={})
for k, c in CL.items():
    N = len(c['G']); q = np.zeros((N, NB, 4))
    for j, p in enumerate(PAR): q[:, j] = Ro.from_matrix(c['G'][:, j] if p < 0 else np.einsum('fba,fbc->fac', c['G'][:, p], c['G'][:, j])).as_quat()
    for i in range(1, N): q[i] = np.where((q[i] * q[i - 1]).sum(-1, keepdims=True) < 0, -q[i], q[i])
    o = len(buf); buf.extend(np.round(q * 32767).astype('<i2').tobytes()); r = len(buf); buf.extend(np.round(np.clip(c['root'], -3.2, 3.2) * 10000).astype('<i2').tobytes()); ct = len(buf); buf.extend((c['C'][:, 0] * 1 + c['C'][:, 1] * 2).astype('u1').tobytes())
    while len(buf) % 4: buf.append(0)
    meta['clips'][k] = [N, int(c['loop']), round(float(c['v'][0]), 3), round(float(c['v'][2]), 3), o, r, ct, c['ev']]
js = json.dumps(meta, separators=(',', ':')).encode(); js += b' ' * ((4 - len(js) % 4) % 4); open(f'{HERE}/../src/sim/assets/motion.bin', 'wb').write(np.array([len(js)], '<u4').tobytes() + js + bytes(buf)); print('bytes', len(js) + len(buf))
