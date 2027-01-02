"""
Builds src/sim/assets/body.bin: one basketball player with a 34-bone skeleton, uniform, shoes and hair
shell, plus the shape controls that make each player different. Source: MakeHuman base mesh and targets (CC0).
Run:  MH_DATA=/path/to/makehuman/data python3 tools/make_body.py
"""
import numpy as np, json, sys, os
sys.path.insert(0, os.path.dirname(__file__))
import mh
from scipy import sparse
from scipy.spatial import cKDTree

V, T, F, FT, G = mh.load_base(); tgt = mh.target
BASE = dict(african=.5, asian=.08, caucasian=.42, muscle=.82, weight=.42, height=.78, ideal=.85)
both = lambda n: tgt(f'armslegs/l-{n}') + tgt(f'armslegs/r-{n}')
pair = lambda d, n: tgt(f'{d}/l-{n}') + tgt(f'{d}/r-{n}')
X0 = V + mh.macro(**BASE) + .55 * pair('eyes', 'eye-height2-decr') + .3 * pair('eyes', 'eye-height1-decr') + .3 * pair('eyes', 'eye-height3-decr') + 0.5 * both('hand-fingers-length-incr') + 0.55 * both('hand-scale-incr')
body = G == 'body'; ground = mh.joints(X0, F, G)['ground'][1]
S = 1.98 / (X0[np.unique(F[body]), 1].max() - ground)
fix = lambda X: (X - [0, ground, 0]) * S
def mac(**k): return mh.macro(**{**BASE, **k}) - mh.macro(**BASE)
# --- shape controls -------------------------------------------------------------------------
M = {
    'bulk': mac(muscle=.95, weight=.82), 'lean': mac(muscle=.62, weight=.2), 'cut': mac(muscle=1, weight=.38) + .4 * both('upperarm-muscle-incr') + .4 * both('lowerleg-muscle-incr'),
    'arms': 1.0 * tgt('measure/measure-upperarm-length-incr') + 1.0 * tgt('measure/measure-lowerarm-length-incr'),
    'legs': .6 * tgt('armslegs/lowerlegs-height-incr') + .6 * tgt('armslegs/upperlegs-height-incr'), 'wide': tgt('torso/torso-scale-horiz-incr') * .5 + tgt('torso/torso-vshape-incr') * .5,
    'african': mh.macro(**{**BASE, 'african': 1, 'asian': 0, 'caucasian': 0}) - mh.macro(**BASE), 'caucasian': mh.macro(**{**BASE, 'african': 0, 'asian': 0, 'caucasian': 1}) - mh.macro(**BASE),
    'jaw': tgt('chin/chin-width-incr') * .7 + tgt('chin/chin-bones-incr') * .6 + tgt('head/head-square') * .5, 'chin': tgt('chin/chin-height-incr') * .6 + tgt('chin/chin-prominent-incr') * .4,
    'noseW': tgt('nose/nose-scale-horiz-incr') * .6 + tgt('nose/nose-nostrils-width-incr') * .5, 'noseL': tgt('nose/nose-scale-vert-incr') * .5 + tgt('nose/nose-hump-incr') * .5,
    'lips': tgt('mouth/mouth-upperlip-volume-incr') * .8 + tgt('mouth/mouth-lowerlip-volume-incr') * .8 + tgt('mouth/mouth-scale-vert-incr') * .3, 'cheek': pair('cheek', 'cheek-bones-incr') * .8 - pair('cheek', 'cheek-volume-incr') * 0 + pair('cheek', 'cheek-inner-decr') * .5,
    'eyes': pair('eyes', 'eye-scale-incr') * .7, 'brow': tgt('forehead/forehead-nubian-decr') * .7 + tgt('forehead/forehead-trans-forward') * .2, 'ears': pair('ears', 'ear-scale-incr') * .6 + pair('ears', 'ear-wing-incr') * .4,
    'round': tgt('head/head-round') * .9 + tgt('head/head-fat-incr') * .5, 'long': tgt('head/head-rectangular') * .7 + tgt('head/head-oval') * .4, 'age': tgt('head/head-age-incr') * .9, 'smile': tgt('mouth/mouth-angles-up') * .8 + tgt('mouth/mouth-laugh-lines-in') * .5,
}
FACE = ['african', 'caucasian', 'jaw', 'chin', 'noseW', 'noseL', 'lips', 'cheek', 'eyes', 'brow', 'ears', 'round', 'long', 'age', 'smile']
# --- skeleton ---------------------------------------------------------------------------------
def skeleton(X):
    j = mh.joints(X, F, G); g = lambda *n: np.mean([j[k] for k in n], 0); B = [('hips', None, j['pelvis']), ('sp1', 'hips', j['spine-4']), ('sp2', 'sp1', g('spine-2')), ('sp3', 'sp2', j['spine-1']), ('neck', 'sp3', j['neck']), ('head', 'neck', j['head'])]
    for s, p in (('L', 'l-'), ('R', 'r-')):
        w = j[p + 'hand']; B += [('clav' + s, 'sp3', j[p + 'clavicle']), ('arm' + s, 'clav' + s, j[p + 'shoulder']), ('fore' + s, 'arm' + s, j[p + 'elbow']), ('hand' + s, 'fore' + s, w), ('thigh' + s, 'hips', j[p + 'upper-leg']), ('shin' + s, 'thigh' + s, j[p + 'knee']), ('foot' + s, 'shin' + s, j[p + 'ankle']), ('toe' + s, 'foot' + s, j[p + 'foot-1'])]
    for s, p in (('L', 'l-'), ('R', 'r-')):
        B += [('armT' + s, 'clav' + s, j[p + 'shoulder']), ('foreT' + s, 'fore' + s, (j[p + 'elbow'] * .35 + j[p + 'hand'] * .65)), ('fin' + s, 'hand' + s, g(*[f'{p}finger-{k}-1' for k in (2, 3, 4, 5)])), ('tip' + s, 'fin' + s, g(*[f'{p}finger-{k}-2' for k in (2, 3, 4, 5)])), ('thumb' + s, 'hand' + s, j[p + 'finger-1-2']), ('hem' + s, 'hips', j[p + 'upper-leg'])]
    return B
SK = skeleton(X0); NAMES = [b[0] for b in SK]; ID = {n: i for i, n in enumerate(NAMES)}; PAR = [ID.get(b[1], -1) for b in SK]; JP = np.array([fix(b[2]) for b in SK])
def jdelta(D): return np.array([b[2] for b in skeleton(X0 + D)]) * S - np.array([b[2] for b in SK]) * S
NB = len(NAMES); W = np.zeros((len(V), NB))
def put(src, *to):
    for v, w in RAW[src]:
        for n, k in to: W[v, ID[n]] += w * k
RAW = mh.weights()
for n in RAW:
    s = n[-1] if n[-2:] in ('.L', '.R') else ''; b = n[:-2] if s else n
    if b in ('root',): put(n, ('hips', 1))
    elif b == 'pelvis': put(n, ('hips', .62), ('thigh' + s, .38))
    elif b == 'spine05': put(n, ('hips', .35), ('sp1', .65))
    elif b == 'spine04': put(n, ('sp1', .8), ('sp2', .2))
    elif b == 'spine03': put(n, ('sp2', .85), ('sp1', .15))
    elif b in ('spine02',): put(n, ('sp3', .7), ('sp2', .3))
    elif b in ('spine01', 'breast'): put(n, ('sp3', 1))
    elif b in ('neck01',): put(n, ('neck', .75), ('sp3', .25))
    elif b == 'neck02': put(n, ('neck', 1))
    elif b == 'neck03': put(n, ('neck', .5), ('head', .5))
    elif b == 'clavicle': put(n, ('clav' + s, 1))
    elif b == 'shoulder01': put(n, ('clav' + s, .45), ('armT' + s, .55))
    elif b == 'upperarm01': put(n, ('armT' + s, 1))
    elif b == 'upperarm02': put(n, ('arm' + s, 1))
    elif b == 'lowerarm01': put(n, ('fore' + s, 1))
    elif b == 'lowerarm02': put(n, ('foreT' + s, 1))
    elif b.startswith('wrist') or b.startswith('metacarpal'): put(n, ('hand' + s, 1))
    elif b.startswith('finger1'): put(n, ('hand' + s, 1) if b.endswith('-1') else ('thumb' + s, 1))
    elif b.startswith('finger'): put(n, ('fin' + s, 1) if b.endswith('-1') else ('tip' + s, 1))
    elif b.startswith('upperleg'): put(n, ('thigh' + s, 1))
    elif b.startswith('lowerleg'): put(n, ('shin' + s, 1))
    elif b == 'foot': put(n, ('foot' + s, 1))
    elif b.startswith('toe'): put(n, ('toe' + s, 1))
    else: put(n, ('head', 1))
for s, k in (('L', 'helper-l-eye'), ('R', 'helper-r-eye')): W[np.unique(F[G == k])] = np.eye(NB)[ID['head']]
W /= W.sum(1, keepdims=True) + 1e-9
P = fix(X0); MD = {k: d * S for k, d in M.items()}
# --- mesh helpers ------------------------------------------------------------------------------
def normals(P, Q):
    Tt = np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]]); n = np.cross(P[Tt[:, 1]] - P[Tt[:, 0]], P[Tt[:, 2]] - P[Tt[:, 0]]); N = np.zeros_like(P)
    for k in range(3): np.add.at(N, Tt[:, k], n)
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)
Nm = normals(P, F[body])
def adjacency(Q, n):
    e = np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]]); e = e[e[:, 0] != e[:, 1]]; A = sparse.coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (n, n)).tocsr(); A.data[:] = 1; return A
def smooth(x, A, it, lam=.5, keep=None):
    d = np.asarray(A.sum(1)).ravel(); d[d == 0] = 1
    for _ in range(it):
        y = x + lam * ((A @ x) / (d[:, None] if x.ndim > 1 else d) - x)
        if keep is not None: y[keep] = x[keep]
        x = y
    return x
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
J = {n: JP[i] for n, i in ID.items()}
# --- regions -----------------------------------------------------------------------------------
Q = F[body]; QT = FT[body]; uvc = T[QT].mean(1); cen = P[Q].mean(1)
armW = W[:, [ID[n + s] for n in ('arm', 'armT', 'fore', 'foreT', 'hand', 'fin', 'tip', 'thumb') for s in 'LR']].sum(1)
from scipy.sparse.csgraph import connected_components
e_ = np.concatenate([QT[:, [i, (i + 1) % 4]] for i in range(4)]); nc, lab = connected_components(sparse.coo_matrix((np.ones(len(e_)), (e_[:, 0], e_[:, 1])), (len(T), len(T))), False); fl_ = lab[QT[:, 0]]   # faces joined in the original unwrap belong to one part
isl = np.full(len(Q), 'body', dtype=object)
for c_ in np.unique(fl_):
    m_ = fl_ == c_; u_, v_ = uvc[m_].mean(0); y_ = cen[m_, 1].mean(); isl[m_] = 'head' if u_ > .7 and v_ > .3 else 'mouth' if u_ > .75 else 'ear' if u_ < .16 and v_ > .5 else 'hand' if v_ < .2 and y_ > .5 else 'foot' if v_ < .2 else 'body'
print({k: int((isl == k).sum()) for k in np.unique(isl.astype(str))})
yS = J['armL'][1]; xS = J['armL'][0]; yN = J['clavL'][1]
def cov(p):
    """Metres inside the cut of the jersey: negative past the neckline or armhole."""
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]; cx, cy = xS * 1.13, yS - .012; rx, ry = xS * .47, .152
    a = (np.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2) - 1) * .1; a = np.where((x > cx) & (y > cy - ry), -np.minimum(.08, x - cx + .03), a)
    front = ss(-.02, .05, z - J['clavL'][2] + .02); dep = .105 * front + .03 * (1 - front); top = yN + .055
    n = (np.sqrt((x / .088) ** 2 + (np.minimum(0, y - top) / dep) ** 2) - 1) * .08
    return np.minimum(a, n)
waist = J['sp1'][1] + .012; kneeY = J['shinL'][1]; HEM = .80
side = np.where(P[:, 0] >= 0, 1, -1)
def legT(p):
    out = np.zeros(len(p))
    for s, k in ((1, 'L'), (-1, 'R')):
        h, kn = J['thigh' + k], J['shin' + k]; d = kn - h; m = (p[:, 0] >= 0) == (s > 0); out[m] = ((p[m] - h) @ d) / (d @ d)
    return out
tl = legT(P); cv = cov(P)
parts = {}
def pack(name, pos, nrm, uv, quads, src, w=None, flag=None, extra=None):
    """quads index (pos, uv) corner pairs: split where a vertex has more than one uv."""
    key = np.concatenate([quads[0].reshape(-1, 1), np.round(uv.reshape(-1, 2) * 8192).astype(int)], 1); u, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1, 4)
    v = u[:, 0]; tri = np.concatenate([inv[:, [0, 1, 2]], inv[:, [0, 2, 3]]]); tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
    parts.setdefault(name, []).append(dict(pos=pos[v], nrm=nrm[v], uv=uv.reshape(-1, 2)[first], tri=tri, src=src[v], w=(w if w is not None else W[src])[v], flag=np.full(len(v), flag or 0) if np.isscalar(flag) or flag is None else flag[v], dm=None if extra is None else {k: d[v] for k, d in extra.items()}))
ALL = np.arange(len(V)); PS = P.copy()
for s_, k_ in ((1, 'L'), (-1, 'R')):
    hj, kj = J['thigh' + k_], J['shin' + k_]; d_ = (kj - hj) / np.linalg.norm(kj - hj); m_ = ((P[:, 0] >= 0) == (s_ > 0)) & (armW < .1) & (P[:, 1] < J['sp1'][1]) & (P[:, 1] > kneeY - .02); r_ = P[m_] - hj; ax_ = hj + (r_ @ d_)[:, None] * d_; PS[m_] = ax_ + (P[m_] - ax_) * (1 - .30 * ss(HEM + .04, HEM - .16, tl[m_]))[:, None]
# atlas rectangles in a 1024 x 768 sheet: x, y, w, h (v measured downwards)
AT = dict(head=(0, 0, 384, 744), armL=(384, 0, 192, 480), armR=(576, 0, 192, 480), legL=(768, 0, 128, 320), legR=(896, 0, 128, 320), chest=(768, 320, 256, 192), handL=(384, 484, 180, 200), handR=(570, 484, 180, 200), shoe=(768, 516, 256, 244), eye=(700, 690, 64, 64), band=(384, 690, 300, 60))
WRAP = .94   # wrapped parts use this much of their rectangle; the rest repeats the start so the seam matches
def rect(n, u, v, pad=3): x, y, w, h = AT[n]; return np.stack([(x + pad + u * (w - 2 * pad)) / 1024, (y + pad + v * (h - 2 * pad)) / 768], -1)
REG = dict(head=1, arm=2, leg=3, chest=4, hand=5, shoe=6, eye=7)
# head and ears: the original unwrap, straightened up
hq = (isl == 'head') | (isl == 'ear'); uvh = T[QT[hq]].copy(); eh = isl[hq] == 'ear'
hu, hv = uvh[..., 1], uvh[..., 0]; A = np.stack([(hu - .145) / (.825 - .145), (hv - .635) / (1.0 - .635)], -1)   # u across the face, v from crown to neck
E = uvh[eh]; cx = np.where(E[..., 0].mean(1) < .08, .043, .121)[:, None]; A[eh] = np.stack([np.where(cx < .08, .07, .93) + (E[..., 0] - cx) * 1.5, .955 + (E[..., 1] - .59) * .9], -1)
A[..., 0] = np.clip(A[..., 0], 0, 1); A[..., 1] = np.clip(A[..., 1], 0, 1); pack('skin', P, Nm, rect('head', A[..., 0], A[..., 1]), (Q[hq],), ALL, flag=REG['head'])
def cyl(faces, ax, ref, name, reg, lens=None):
    """Wraps faces around a bent line. u runs round the limb with the seam opposite `ref`."""
    p = P[Q[faces]]; L = [0]; 
    for a, b in zip(ax[:-1], ax[1:]): L.append(L[-1] + np.linalg.norm(b - a))
    best = np.full(p.shape[:2], 1e9); t = np.zeros(p.shape[:2]); ang = np.zeros(p.shape[:2])
    for i, (a, b) in enumerate(zip(ax[:-1], ax[1:])):
        d = (b - a) / np.linalg.norm(b - a); q = p - a; s = q @ d; lo = -1e9 if i == 0 else 0; hi = 1e9 if i == len(ax) - 2 else L[i + 1] - L[i]; sc = np.clip(s, lo, hi); r = q - sc[..., None] * d; e = np.linalg.norm(r, axis=-1); rr = ref - (ref @ d) * d; rr /= np.linalg.norm(rr); u2 = np.cross(d, rr); m = e < best; best[m] = e[m]; t[m] = (L[i] + sc)[m]; rad = q - s[..., None] * d; ang[m] = np.arctan2(rad @ u2, rad @ rr)[m]
    lo, hi = lens; u = ang / (2 * np.pi) + .5; c = u[:, :1]; u = np.where(u - c > .5, u - 1, np.where(u - c < -.5, u + 1, u)); m = u.mean(1, keepdims=True); u = np.where(m < 0, u + 1, np.where(m > 1, u - 1, u)); v = (t - lo) / (hi - lo)
    pack('skin', PS, Nm, rect(name, np.clip(np.where(u.min(1, keepdims=True) < 0, u + 1, u) * WRAP, 0, 1), np.clip(v, 0, 1)), (Q[faces],), ALL, flag=reg); return lo, hi
bod = isl == 'body'; af = armW[Q].mean(1) > .5; INFO = {}
for s, sg in (('L', 1), ('R', -1)):
    sel = np.where(bod & af & (np.sign(cen[:, 0]) == sg))[0]; a = [J['arm' + s], J['fore' + s], J['hand' + s]]; LL = np.linalg.norm(a[1] - a[0]) + np.linalg.norm(a[2] - a[1]); cyl(sel, a, np.array([sg * .75, .55, .35]), 'arm' + s, REG['arm'], (-.07, LL + .03)); INFO['armLen'] = LL
    sel = np.where((bod | ((isl == 'foot') & (cen[:, 1] > .062))) & (cen[:, 1] < kneeY + .2) & (tl[Q].min(1) > HEM - .34) & (np.sign(cen[:, 0]) == sg))[0]; a = [J['thigh' + s], J['shin' + s], J['foot' + s]]; l1 = np.linalg.norm(a[1] - a[0]); l2 = np.linalg.norm(a[2] - a[1]); cyl(sel, a, np.array([0, 0, 1.]), 'leg' + s, REG['leg'], (l1 * (HEM - .34), l1 + l2 + .03)); INFO['leg'] = [l1, l2]
    hs = (isl == 'hand') & (np.sign(cen[:, 0]) == sg); uh = T[QT[hs]]; lo, hi = uh.reshape(-1, 2).min(0), uh.reshape(-1, 2).max(0); k = (uh - lo) / (hi - lo); pack('skin', P, Nm, rect('hand' + s, k[..., 0], 1 - k[..., 1]), (Q[hs],), ALL, flag=REG['hand'])
    e = G == f'helper-{s.lower()}-eye'; eq = F[e]; c = P[np.unique(eq)].mean(0); r = np.abs(P[np.unique(eq), 2] - c[2]).max(); en = np.zeros_like(P); en[np.unique(eq)] = (P[np.unique(eq)] - c) / r; eu = .5 + (P[eq] - c)[..., 0] / r * .42; ev = .5 - (P[eq] - c)[..., 1] / r * .42; k = (P[eq] - c)[..., 2].mean(1) > r * .1; pack('skin', P, en, rect('eye', eu[k], ev[k], 2), (eq[k],), ALL, flag=REG['eye']); INFO['eye' + s] = c.tolist()
tor = np.where(bod & ~af & (cen[:, 1] > J['sp3'][1] - .2) & (cv[Q].max(1) < 9) & (cv[Q].min(1) < .045))[0]; p = P[Q[tor]]; th = np.arctan2(p[..., 0], p[..., 2] - J['neck'][2]); c = th[:, :1]; th = np.where(th - c > np.pi, th - 2 * np.pi, np.where(th - c < -np.pi, th + 2 * np.pi, th)); lo = J['sp3'][1] - .22; hi = J['neck'][1] + .06; pack('skin', P, Nm, rect('chest', np.clip(th / (2 * np.pi) + .5, 0, 1), np.clip((hi - p[..., 1]) / (hi - lo), 0, 1)), (Q[tor],), ALL, flag=REG['chest'])
# --- jersey and shorts ---------------------------------------------------------------------------
KIT = dict(jersey=(0, 0, 1024, 640), shorts=(0, 644, 1024, 376)); ax0 = np.array([0, 0, J['sp2'][2] + .012])
def krect(n, u, v): x, y, w, h = KIT[n]; return np.stack([(x + u * w) / 1024, (y + v * h) / 1024], -1)
def compact(q):
    u, inv = np.unique(q, return_inverse=True); return u, inv.reshape(q.shape)
jf = np.where(bod & (armW[Q].max(1) < .97) & (cv[Q].max(1) > -.02) & (cen[:, 1] > waist - .07))[0]; vs, jq = compact(Q[jf]); A_ = adjacency(jq, len(vs)); p = P[vs].copy(); n = smooth(Nm[vs], A_, 4); n /= np.linalg.norm(n, axis=1, keepdims=True)
h = p[:, 1]; off = .007 + .012 * ss(yS + .05, yS - .1, h) + .012 * ss(yS - .15, waist + .12, h) - .018 * ss(waist + .07, waist - .01, h); q = p + n * off[:, None]
ang = np.arctan2(q[:, 0], q[:, 2] - ax0[2]); rad = np.hypot(q[:, 0], q[:, 2] - ax0[2]); new = rad.copy(); low = h < yS - .06
for i in np.where(low)[0]:   # cloth hangs from the chest and shoulder blades instead of hugging the waist
    da = np.abs((ang - ang[i] + np.pi) % (2 * np.pi) - np.pi); m = low & (da < .22) & (h > h[i]) & (h < h[i] + .34)
    if m.any(): new[i] = max(rad[i], (rad[m] - (h[m] - h[i]) * .13).max())
k = ss(waist + .015, waist + .11, h); new = rad + (new - rad) * k; q[:, 0] = np.sin(ang) * new; q[:, 2] = np.cos(ang) * new + ax0[2]
q = smooth(q, A_, 5, .45); gap = ((q - p) * n).sum(1); q += n * np.maximum(0, .0055 - gap)[:, None]
arc = np.linspace(-np.pi, np.pi, 721); ex = .21 * np.sin(arc); ez = .135 * np.cos(arc); cum = np.r_[0, np.cumsum(np.hypot(np.diff(ex), np.diff(ez)))]; cum /= cum[-1]
top = yN + .075; bot = waist - .075
def kuv(pts, name, top, bot):
    th = np.arctan2(pts[..., 0], pts[..., 2] - ax0[2]); c = th[:, :1]; th = np.where(th - c > np.pi, th - 2 * np.pi, np.where(th - c < -np.pi, th + 2 * np.pi, th)); u = np.interp((th + np.pi) % (2 * np.pi) - np.pi, arc, cum); u = np.where(u - u[:, :1] > .5, u - 1, np.where(u - u[:, :1] < -.5, u + 1, u)); m = u.mean(1, keepdims=True); u = np.where(u.min(1, keepdims=True) < 0, u + 1, u); return krect(name, np.clip(u * WRAP, 0, 1), np.clip((top - pts[..., 1]) / (top - bot), 0, 1))
dsm = lambda D, v, A, it=6: smooth(D[v], A, it)
pack('kit', q, normals(q, jq), kuv(q[jq], 'jersey', top, bot), (jq,), vs, w=smooth(W[vs], A_, 2), flag=1, extra={k: dsm(d, vs, A_) for k, d in MD.items()}); INFO['jersey'] = [float(top), float(bot)]
sf = np.where((bod | (isl == 'body')) & (armW[Q].max(1) < .5) & (cen[:, 1] < waist + .02) & (tl[Q].min(1) < HEM) & (cen[:, 1] > kneeY - .05))[0]; vs, sq = compact(Q[sf]); A_ = adjacency(sq, len(vs)); p = P[vs].copy(); n = smooth(Nm[vs], A_, 6); n /= np.linalg.norm(n, axis=1, keepdims=True); t = tl[vs]; sd = side[vs]; q = p + n * .012
hw = .018 * ss(waist - .02, waist - .12, p[:, 1]); q += n * hw[:, None]
for s, k in ((1, 'L'), (-1, 'R')):
    m = sd == s; hj, kj = J['thigh' + k], J['shin' + k]; d = kj - hj; L1 = np.linalg.norm(d); d /= L1; tt = np.minimum(t[m], HEM); c = hj + tt[:, None] * L1 * d; r = p[m] - hj - t[m][:, None] * L1 * d; rl = np.linalg.norm(r, axis=1, keepdims=True); rn = r / (rl + 1e-9)
    R = .128 + .012 * np.cos(2 * np.arctan2(r[:, 2], r[:, 0] * s)); g = ss(-.05, .55, t[m])[:, None]; tr = np.maximum(rl + .018, rl + .018 + (R[:, None] - rl - .018) * ss(.02, .8, t[m])[:, None]); tgt_ = c + rn * tr; q[m] = q[m] * (1 - g) + tgt_ * g
q[:, 0] = np.where((t > .02) & (q[:, 0] * sd < .005), .005 * sd, q[:, 0]); edge = t > HEM - .004; edge |= p[:, 1] > waist + .005
q = smooth(q, A_, 4, .45, keep=edge); up = p[:, 1] > waist + .0; q[up, 1] = waist + .012
w = smooth(W[vs], A_, 3); hk = ss(.12, .7, t) * .9
for s, k in ((1, 'L'), (-1, 'R')):
    m = sd == s; w[m, ID['hem' + k]] = w[m, ID['thigh' + k]] * hk[m]; w[m, ID['thigh' + k]] *= 1 - hk[m]; other = ID['thigh' + ('R' if k == 'L' else 'L')]; w[m, ID['hips']] += w[m, other]; w[m, other] = 0; w[m, ID['hips']] += w[m, ID['shin' + k]] * 0; w[m, ID['hem' + k]] += w[m, ID['shin' + k]]; w[m, ID['shin' + k]] = 0
w /= w.sum(1, keepdims=True); pts = q[sq]; uvq = np.zeros(sq.shape + (2,))
for i, f in enumerate(sq):     # each leg gets half the sheet, side seam in the middle of its half
    s = 1 if p[f, 0].mean() > 0 else -1; k = 'L' if s > 0 else 'R'; hj, kj = J['thigh' + k], J['shin' + k]; c = hj + np.clip(t[f], 0, 1)[:, None] * (kj - hj); leg = ss(0, .25, t[f]); c[:, 0] *= leg * 1 + (1 - leg) * .55; r = pts[i] - c; a = np.arctan2(r[:, 2], r[:, 0] * s); a = np.where(a - a[0] > np.pi, a - 2 * np.pi, np.where(a - a[0] < -np.pi, a + 2 * np.pi, a)); u = .5 + a / (2 * np.pi); u = (u + 1 if u.min() < 0 else u) * WRAP; hemy = hj[1] + HEM * (kj[1] - hj[1]); uvq[i] = np.stack([(0 if s > 0 else .5) + .5 * np.clip(u, 0, 1), np.clip((waist + .012 - pts[i][:, 1]) / (waist + .012 - hemy), 0, 1)], -1)
pack('kit', q, normals(q, sq), krect('shorts', uvq[..., 0], uvq[..., 1]), (sq,), vs, w=w, flag=2, extra={k: dsm(d, vs, A_) for k, d in MD.items()}); INFO['shorts'] = [float(waist + .012), float(J['thighL'][1] + HEM * (J['shinL'][1] - J['thighL'][1]))]
# --- shoes -------------------------------------------------------------------------------------------
fv = np.unique(Q[isl == 'foot']); fl = fv[P[fv, 0] > 0]; fp = P[fl]; ank = J['footL']; z0, z1 = fp[:, 2].min() - .008, fp[:, 2].max() + .014; cx0 = lambda z: np.interp(z, zz, mid)
zz = np.linspace(fp[:, 2].min() + .004, fp[:, 2].max() - .004, 14); lo_ = []; hi_ = []; tp = []
for z in zz:
    m = np.abs(fp[:, 2] - z) < .012; m &= fp[:, 1] < .075; lo_.append(fp[m, 0].min()); hi_.append(fp[m, 0].max()); tp.append(fp[np.abs(fp[:, 2] - z) < .012, 1].max())
lo_, hi_, tp = map(lambda a: np.convolve(np.pad(a, 1, 'edge'), [.25, .5, .25], 'valid'), (lo_, hi_, tp)); mid = (lo_ + hi_) / 2; half = (hi_ - lo_) / 2 + .006
NS, NA = 17, 15; zs = z0 + (z1 - z0) * (1 - np.cos(np.linspace(0, np.pi, NS))) / 2; zs = .55 * zs + .45 * np.linspace(z0, z1, NS); pos = []; uv = []; az = ank[2]
for i, z in enumerate(zs):
    e = (z - z0) / (z1 - z0); round_ = min(1, np.sqrt(max(0, 1 - max(0, 1 - e / .16) ** 2)) + .0) * min(1, np.sqrt(max(0, 1 - max(0, (e - .72) / .28) ** 2.3)) + .0); hw_ = np.interp(z, zz, half) * max(round_, .02); xm = np.interp(z, zz, mid)
    col = ank[1] + .050; H = np.interp(z, [z0, z0 + .012, az + .03, az + .052, az + .085, az + .125, z1 - .055, z1], [col - .012, col, col - .006, .116, .094, .078, .060, .046])
    nn = np.interp(z, [az + .03, az + .1], [5.5, 2.5]); taper = np.interp(z, [az + .05, az + .12], [.80, 1.])
    for a in np.linspace(-1, 1, NA):
        th = (a * .5 + .5) * np.pi; cx_, sy = np.cos(th), np.sin(th); y = np.sign(sy) * abs(sy) ** (2 / nn); x = -np.sign(cx_) * abs(cx_) ** (2 / nn); yy = .030 + (H - .030) * y; f_ = 1 - (1 - taper) * ss(.03, .1, yy); pos.append([xm + x * hw_ * f_, yy, z]); uv.append([(a + 1) / 2, .36 + .64 * (1 - e)])
up_ = np.array(pos); ring = []; su = []
for y, k, vv in ((.032, 1.075, .30), (.018, 1.11, .2), (.0, 1.05, .08)):
    for i, z in enumerate(zs):
        for sgn, a in ((0, 0), (1, NA - 1)):
            b = up_[i * NA + a]; xm = np.interp(z, zz, mid); ez = (z - (z0 + z1) / 2) * (1 + (k - 1) * .5) + (z0 + z1) / 2; spring = .010 * ss(.8, 1, (z - z0) / (z1 - z0)); ring.append([xm + (b[0] - xm) * k, y + spring * (1 if y < .03 else .6), ez]); su.append([.5 * sgn + .5 * (i / (NS - 1)) * (1 if sgn == 0 else 1), vv])
pos = np.concatenate([up_, np.array(ring)]); uv = np.concatenate([np.array(uv), np.array(su)]); quads = []; quv = []
def addq(a, b, c, d): quads.append([a, b, c, d]); quv.append([uv[a], uv[b], uv[c], uv[d]])
for i in range(NS - 1):
    for a in range(NA - 1): addq(i * NA + a, i * NA + a + 1, (i + 1) * NA + a + 1, (i + 1) * NA + a)
R0 = NS * NA; rg = lambda r, i, s: R0 + r * NS * 2 + i * 2 + s
for r in range(2):
    for i in range(NS - 1): addq(rg(r, i, 0), rg(r, i + 1, 0), rg(r + 1, i + 1, 0), rg(r + 1, i, 0)); addq(rg(r, i + 1, 1), rg(r, i, 1), rg(r + 1, i, 1), rg(r + 1, i + 1, 1))
for i in range(NS - 1): addq(rg(2, i, 0), rg(2, i + 1, 0), rg(2, i + 1, 1), rg(2, i, 1)); addq(i * NA, (i + 1) * NA, rg(0, i + 1, 0), rg(0, i, 0)); addq((i + 1) * NA + NA - 1, i * NA + NA - 1, rg(0, i, 1), rg(0, i + 1, 1))
for i, fl_ in ((NS - 1, 1), (0, 0)):   # close the toe and the heel
    for r in range(2): q_ = (rg(r, i, 0), rg(r, i, 1), rg(r + 1, i, 1), rg(r + 1, i, 0)); addq(*(q_ if fl_ else q_[::-1]))
    q_ = (i * NA, i * NA + NA - 1, rg(0, i, 1), rg(0, i, 0)); addq(*(q_ if fl_ else q_[::-1]))
    for a in range(NA // 2): q_ = (i * NA + a, i * NA + a + 1, i * NA + NA - 2 - a, i * NA + NA - 1 - a); addq(*(q_[::-1] if fl_ else q_))
quads = np.array(quads); quv = np.array(quv); nsh = normals(pos, quads); inside = ((pos - [np.interp(0.5, [0, 1], [mid.mean()] * 2), .05, pos[:, 2].mean()]) * nsh).sum(1).mean()
if inside < 0: quads = quads[:, ::-1]; quv = quv[:, ::-1]; nsh = -nsh
near = cKDTree(P[fl]).query(pos)[1]
for s, sg in (('L', 1), ('R', -1)):
    ps = pos * [sg, 1, 1]; ns = nsh * [sg, 1, 1]; qs = quads if sg > 0 else quads[:, ::-1]; us = quv if sg > 0 else quv[:, ::-1]; w = np.zeros((len(ps), NB)); tz = J['toeL'][2]; tw = ss(tz - .025, tz + .03, ps[:, 2]); sw = .45 * ss(ank[1] + .01, ank[1] + .06, ps[:, 1]) * (1 - tw); w[:, ID['toe' + s]] = tw; w[:, ID['shin' + s]] = sw; w[:, ID['foot' + s]] = 1 - tw - sw
    ja = ID['foot' + s]; ex = {k: np.repeat(jdelta(M[k])[ja][None] * [1, 0, 1], len(ps), 0) for k in M}; pack('skin', ps, ns, rect('shoe', us[..., 0], us[..., 1], 2), (qs,), np.full(len(ps), fl[0]), w=w, flag=REG['shoe'], extra=ex)
# --- hair shell -------------------------------------------------------------------------------------
eyeY = INFO['eyeL'][1]; hc = np.array([0, eyeY + .035, J['head'][2] + .012]); INFO['headC'] = hc.tolist()
def hairline(p):
    d = p - hc; az_ = np.degrees(np.abs(np.arctan2(d[:, 0], d[:, 2]))); y = np.interp(az_, [0, 25, 42, 55, 66, 74, 84, 98, 116, 130, 150, 180], [.068, .066, .058, .046, .012, -.016, -.016, .026, .022, -.028, -.052, -.060]); return p[:, 1] - (eyeY + y)
hl = hairline(P); INFO['hairline'] = [[0, 25, 42, 55, 66, 74, 84, 98, 116, 130, 150, 180], [.068, .066, .058, .046, .012, -.016, -.016, .026, .022, -.028, -.052, -.060]]
hf = np.where((isl == 'head') & (hl[Q].max(1) > -.004))[0]; vs, hq_ = compact(Q[hf]); A_ = adjacency(hq_, len(vs)); nh = smooth(Nm[vs], A_, 10); nh /= np.linalg.norm(nh, axis=1, keepdims=True); d = P[vs] - hc; uvh_ = np.stack([np.arctan2(d[:, 0], d[:, 2]) / (2 * np.pi) + .5, np.clip(hl[vs] / .2 + .1, 0, 1)], -1)
q4 = uvh_[hq_]; q4[..., 0] = np.where(q4[..., 0] - q4[:, :1, 0] > .5, q4[..., 0] - 1, np.where(q4[..., 0] - q4[:, :1, 0] < -.5, q4[..., 0] + 1, q4[..., 0])); pack('hair', P[vs], nh, np.zeros_like(q4), (hq_,), vs, flag=0); parts['hair'][-1]['uv'] = uvh_[:len(parts['hair'][-1]['pos'])] if len(parts['hair'][-1]['pos']) == len(uvh_) else parts['hair'][-1]['uv']
# --- cavity and ambient shade -----------------------------------------------------------------------
Ab = adjacency(Q, len(V)); lap = ((Ab @ P) / np.maximum(1, np.asarray(Ab.sum(1))) - P); el = np.asarray(Ab.sum(1)).ravel(); cav = (lap * Nm).sum(1); cav = smooth(cav, Ab, 2); cav = np.clip(-cav / .0016, -1, 1)
ao = np.load(os.path.join(os.path.dirname(__file__), 'ao.npy')) / 255. # soft shade in creases, worked out once by casting rays from every vertex
# --- lighter copy for phones ---------------------------------------------------------------------------
import subprocess, tempfile
LOW = dict(skin=8200, kit=2600); SIMP = os.environ.get('SIMP', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'simplify.mjs'))
def lighter(pos, tri, n):
    d = tempfile.mkdtemp(); q = np.round(pos * 10000) / 10000; open(f'{d}/i', 'wb').write(np.array([len(pos), len(tri)], '<u4').tobytes() + q.astype('<f4').tobytes() + tri.astype('<u4').tobytes()); subprocess.run(['node', SIMP, f'{d}/i', f'{d}/o', str(n)], check=True, capture_output=True, cwd=os.path.dirname(SIMP)); return np.frombuffer(open(f'{d}/o', 'rb').read(), '<u4').reshape(-1, 3)
# --- write -------------------------------------------------------------------------------------------
buf = bytearray(); meta = dict(bones=NAMES, parent=PAR, joints=np.round(JP, 5).tolist(), jointMorph={k: np.round(jdelta(d), 5).tolist() for k, d in M.items()}, face=FACE, atlas=AT, kit=KIT, wrap=WRAP, reg=REG, info=INFO, hem=HEM, parts={})
def add(a):
    while len(buf) % 4: buf.append(0)
    o = len(buf); buf.extend(a.tobytes()); return o
for name, ps in parts.items():
    off = 0; C = {k: [] for k in ('pos', 'nrm', 'uv', 'src', 'w', 'flag')}; tri = []; dm = {k: [] for k in M}
    for p_ in ps:
        for k in C: C[k].append(p_[k])
        tri.append(p_['tri'] + off); off += len(p_['pos'])
        for k in M: dm[k].append(p_['dm'][k] if p_['dm'] is not None else MD[k][p_['src']])
    C = {k: np.concatenate(v) for k, v in C.items()}; tri = np.concatenate(tri); dm = {k: np.concatenate(v) for k, v in dm.items()}; n = len(C['pos']); print(name, n, 'verts', len(tri), 'tris')
    o = np.argsort(-C['w'], axis=1)[:, :4]; ww = np.take_along_axis(C['w'], o, 1); ww = ww / ww.sum(1, keepdims=True); wi = np.round(ww * 255).astype(int); wi[:, 0] += 255 - wi.sum(1)
    m = dict(n=n, t=len(tri), pos=add(np.round(C['pos'] * 10000).astype('<i2')), nrm=add(np.round(C['nrm'] * 127).astype('i1')), uv=add(np.round(np.clip(C['uv'], 0, 1) * 65535).astype('<u2')), idx=add(o.astype('u1')), wgt=add(wi.astype('u1')), flag=add(C['flag'].astype('u1')), ao=add(np.round(np.clip(ao[C['src']], 0, 1) * 255).astype('u1')), cav=add(np.round(cav[C['src']] * 127).astype('i1')), tri=add(tri.astype('<u2')), morph={})
    lo = lighter(C['pos'], tri, LOW[name]) if name in LOW else tri; m['lowT'] = len(lo); m['low'] = add(lo.astype('<u2')); print('   light version', len(lo), 'tris')
    for k in M:
        d = dm[k]; d = np.where(np.abs(d) < 2e-4, 0, d); hit = np.where(np.abs(d).max(1) > 0)[0]
        if not len(hit): continue
        a, b = hit.min(), hit.max() + 1; sc = np.abs(d).max() / 127; m['morph'][k] = [int(a), int(b), float(sc), add(np.round(d[a:b] / sc).astype('i1'))]
    meta['parts'][name] = m
js = json.dumps(meta, separators=(',', ':')).encode(); js += b' ' * ((4 - len(js) % 4) % 4); out = os.path.join(os.path.dirname(__file__), '../src/sim/assets/body.bin'); os.makedirs(os.path.dirname(out), exist_ok=True)
open(out, 'wb').write(np.array([len(js)], '<u4').tobytes() + js + bytes(buf)); print('bytes', 4 + len(js) + len(buf))
if os.environ.get('CHECK'):
    hit = np.zeros(len(Q), bool); print('unassigned near the neck')
    used = set(map(tuple, np.sort(Q[tor], 1))) | set(map(tuple, np.sort(Q[hq], 1)))
    for s_ in 'LR': pass
    near = (cen[:, 1] > yS - .02) & (cen[:, 1] < yN + .12) & (np.abs(cen[:, 0]) < .17); miss = [i for i in np.where(near)[0] if tuple(np.sort(Q[i])) not in used and not af[i]]; print(len(miss), {str(isl[i]) for i in miss}, np.round(cen[miss][:8], 3).tolist(), np.round(cv[Q[miss]].min(1)[:8], 3))
