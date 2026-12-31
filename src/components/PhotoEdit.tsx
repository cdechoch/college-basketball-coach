/** Add, change or remove the picture on a player or coach page. */
import { useMemo, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { useGame } from '../career/store';
import type { GameState } from '../career/types';
import { classOf } from '../career/recruiting';
import { nameKey, photoOf, removePhoto, setPhoto, usePhotos, type Person } from './photos';
import { Portrait, type Who } from './Face';
import { Button } from './ui';
import { toast } from './control';

/** Everyone in this career who can have a picture. */
export function peopleOf(s: GameState): Person[] {
  const out: Person[] = [{ name: s.coach.name, tid: s.uid }]; s.teams.forEach((t, tid) => t.roster.forEach((p) => out.push({ name: p.name, home: p.home, tid }))); s.off?.portal.forEach((x) => out.push({ name: x.p.name, home: x.p.home, tid: x.from }));
  const has = new Set(out.map((p) => `${nameKey(p.name)}|${p.home}`)); const add = (p: Person) => { const k = `${nameKey(p.name)}|${p.home}`; if (!has.has(k)) { has.add(k); out.push(p); } };
  s.coaches?.forEach((c) => add({ name: c.name, home: c.home, tid: c.t })); for (const n of [0, 1, 2]) for (const r of classOf(s, s.season + n)) add({ name: r.name, home: r.home, tid: s.signed[r.id] ?? -1 }); return out;
}
export function PhotoEdit({ who, size = 112 }: { who: Who; size?: number }) {
  const s = useGame(); usePhotos(); const [open, setOpen] = useState(false); const [link, setLink] = useState(''); const [err, setErr] = useState(''); const pick = useRef<HTMLInputElement>(null); const has = !!photoOf(who.name, who.home); const me: Person = { name: who.name, home: who.home, tid: who.tid };
  const shared = useMemo(() => (open ? peopleOf(s).filter((p) => nameKey(p.name) === nameKey(who.name)).length > 1 : false), [open, s, who.name]); const save = async (v: File | string) => { const e = await setPhoto(me, v, shared); if (e) return setErr(e); setErr(''); setLink(''); setOpen(false); toast('Photo saved on this device'); };
  return <div className="shrink-0" style={{ width: Math.max(size, open ? 240 : 0) }}><div className="leading-none"><Portrait who={who} size={size} /></div><button aria-expanded={open} onClick={() => setOpen(!open)} className="mt-1.5 inline-flex items-center gap-1.5 min-h-7 text-[13px] text-ink2 hover:text-ink"><Camera size={14} strokeWidth={1.5} />{has ? 'Change photo' : 'Add photo'}</button>
    {open && <div className="mt-1 grid gap-2"><Button size="sm" onClick={() => pick.current?.click()}>Choose a file</Button><form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (link.trim()) void save(link); }}><input className="field h-8! text-[13px]" inputMode="url" placeholder="Paste an image link" aria-label="Image link" value={link} onChange={(e) => setLink(e.target.value)} /><Button size="sm" type="submit" disabled={!link.trim()}>Use</Button></form>{has && <Button size="sm" kind="quiet" onClick={() => { void removePhoto(me); setOpen(false); }}>Remove photo</Button>}{err && <p className="text-bad text-[13px]">{err}</p>}<input ref={pick} hidden type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void save(f); e.target.value = ''; }} /></div>}</div>;
}
