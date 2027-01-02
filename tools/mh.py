"""Loads the CC0 MakeHuman base mesh, its shape targets and skin weights."""
import numpy as np, json, os, functools
ROOT = os.environ.get('MH_DATA', 'makehuman/makehuman/data')

def load_base():
    V, T, F, FT, G = [], [], [], [], []; g = ''
    for l in open(f'{ROOT}/3dobjs/base.obj'):
        t = l.split()
        if not t: continue
        if t[0] == 'v': V.append([float(x) for x in t[1:4]])
        elif t[0] == 'vt': T.append([float(x) for x in t[1:3]])
        elif t[0] == 'g': g = t[1]
        elif t[0] == 'f':
            a = [x.split('/') for x in t[1:]]; F.append([int(x[0]) - 1 for x in a]); FT.append([int(x[1]) - 1 for x in a]); G.append(g)
    return np.array(V), np.array(T), np.array([f if len(f) == 4 else f + [f[-1]] for f in F]), np.array([f if len(f) == 4 else f + [f[-1]] for f in FT]), np.array(G)

@functools.lru_cache(None)
def target(name, n=19158):
    D = np.zeros((n, 3))
    for l in open(f'{ROOT}/targets/{name}.target'):
        if l[0] == '#' or not l.strip(): continue
        t = l.split(); D[int(t[0])] = [float(x) for x in t[1:4]]
    return D

def macro(african=1/3, asian=1/3, caucasian=1/3, muscle=0.5, weight=0.5, height=0.5, ideal=0.5):
    """Same mixing rule MakeHuman uses for a young adult man."""
    tri = lambda v: {'min': max(0, 1 - 2 * v), 'average': 1 - abs(2 * v - 1), 'max': max(0, 2 * v - 1)}
    D = african * target('macrodetails/african-male-young') + asian * target('macrodetails/asian-male-young') + caucasian * target('macrodetails/caucasian-male-young')
    for m, a in tri(muscle).items():
        for w, b in tri(weight).items():
            if a * b == 0: continue
            k = f'{m}muscle-{w}weight'; D = D + a * b * target(f'macrodetails/universal-male-young-{k}')
            h = 'maxheight' if height > 0.5 else 'minheight'; hv = abs(2 * height - 1)
            if hv: D = D + a * b * hv * target(f'macrodetails/height/male-young-{k}-{h}')
            p = 'idealproportions' if ideal > 0.5 else 'uncommonproportions'; pv = abs(2 * ideal - 1)
            if pv: D = D + a * b * pv * target(f'macrodetails/proportions/male-young-{k}-{p}')
    return D

def joints(V, F, G):
    return {g[6:]: V[np.unique(F[G == g])].mean(0) for g in np.unique(G) if g.startswith('joint-')}

def weights():
    return json.load(open(f'{ROOT}/rigs/default_weights.mhw'))['weights']
