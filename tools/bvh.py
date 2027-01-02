"""Reads a BVH file and returns joint names, parents, offsets and world transforms for every frame."""
import numpy as np

def parse(path):
    names, parents, offs, chans = [], [], [], []
    stack, cur, end = [], -1, False
    lines = open(path).read().split('\n'); i = 0
    while i < len(lines):
        t = lines[i].split(); i += 1
        if not t: continue
        if t[0] in ('ROOT', 'JOINT'):
            names.append(t[1]); parents.append(cur); offs.append([0, 0, 0]); chans.append([]); stack.append(cur); cur = len(names) - 1
        elif t[0] == 'End':
            names.append(names[cur] + '_end'); parents.append(cur); offs.append([0, 0, 0]); chans.append([]); stack.append(cur); cur = len(names) - 1
        elif t[0] == '}': cur = stack.pop()
        elif t[0] == 'OFFSET': offs[cur] = [float(x) for x in t[1:4]]
        elif t[0] == 'CHANNELS': chans[cur] = t[2:]
        elif t[0] == 'MOTION': break
    n = int(lines[i].split()[1]); dt = float(lines[i + 1].split()[2])
    data = np.array([[float(x) for x in l.split()] for l in lines[i + 2:i + 2 + n] if l.strip()])
    return names, np.array(parents), np.array(offs, float), chans, data, dt

def rot(axis, a):
    c, s, o, z = np.cos(a), np.sin(a), np.ones_like(a), np.zeros_like(a)
    m = {'X': [o, z, z, z, c, -s, z, s, c], 'Y': [c, z, s, z, o, z, -s, z, c], 'Z': [c, -s, z, s, c, z, z, z, o]}[axis]
    return np.stack(m, -1).reshape(a.shape + (3, 3))

def world(path):
    names, par, off, ch, data, dt = parse(path)
    F = len(data); J = len(names); R = np.zeros((F, J, 3, 3)); P = np.zeros((F, J, 3)); k = 0
    for j in range(J):
        loc = np.broadcast_to(np.eye(3), (F, 3, 3)).copy(); t = np.broadcast_to(off[j], (F, 3)).copy()
        for c in ch[j]:
            v = data[:, k]; k += 1
            if c.endswith('position'): t[:, 'XYZ'.index(c[0])] = v + off[j]['XYZ'.index(c[0])]
            else: loc = loc @ rot(c[0], np.radians(v))
        if par[j] < 0: R[:, j], P[:, j] = loc, t
        else:
            p = par[j]; R[:, j] = R[:, p] @ loc; P[:, j] = P[:, p] + np.einsum('fab,fb->fa', R[:, p], t)
    return names, par, off, R, P, dt
