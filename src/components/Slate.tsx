/** Playing tournament games: bracket cells with Sim and Watch, and today's card. */
import { useState } from 'react';
import { CONF, TEAMS } from '../data/loader';
import { bracketEntry, heldLive, playable, postToday } from '../career/advance';
import { fmt } from '../career/calendar';
import { rankTag } from '../career/league';
import type { Game, GameState, TourneyGame } from '../career/types';
import { Button, Crest, Mark, Panel, cx } from './ui';
import { advance, go, setUi, useUi } from './control';

type T = 1 | 2 | 3 | 5;
const mineIn = (s: GameState, g: { h: number; a: number }) => g.h === s.uid || g.a === s.uid;
/** The same two choices you get in the regular season, for any tournament game on today's card. */
export function GameActions({ s, g, fill }: { s: GameState; g: Game; fill?: boolean }) {
  const ui = useUi(); if (!playable(s, g)) return null; const mine = mineIn(s, g); const who = `${TEAMS[g.a].short} and ${TEAMS[g.h].short}`;
  return <div className={cx('flex gap-1.5', fill && 'w-full')}><Button size="sm" className={cx('px-2.5!', fill && 'flex-1')} disabled={!!ui.busy} aria-label={`Sim ${who}`} onClick={(e) => { e.stopPropagation(); void advance.one(g); }}>Sim</Button><Button size="sm" kind={mine ? 'primary' : 'plain'} className={cx('px-2.5!', fill && 'flex-1')} disabled={!!ui.busy} aria-label={`Watch ${who} in 3D`} onClick={(e) => { e.stopPropagation(); setUi({ live: g }); }}>{fill ? 'Watch' : 'Watch in 3D'}</Button></div>;
}
/** One bracket line. Playable on its day, a box score once it is final. */
export function BracketGame({ s, g, t, cf }: { s: GameState; g: TourneyGame; t?: T; cf?: string }) {
  const today = t != null && g.hs == null && g.d === s.day; const e = today ? bracketEntry(s, g, t, cf) : undefined; const held = e && heldLive(s, e); const flip = e && e.h !== g.a; const sa = held ? (flip ? held.as : held.hs) : g.hs, sb = held ? (flip ? held.hs : held.as) : g.as; const over = sa != null && sb != null; const done = g.hs != null && t != null;
  const L = ({ id, seed, sc, w }: { id: number; seed: number; sc?: number; w: boolean }) => <div className={cx('flex items-center gap-2 h-7 px-2', id === s.uid && 'bg-accent/12')}><span className="text-mute text-xs num w-4 text-right">{seed || ''}</span>{id >= 0 && <Crest id={id} size={17} />}<span className={cx('truncate flex-1 text-left', over && !w && 'text-mute', over && w && 'font-medium')}>{id >= 0 ? TEAMS[id].short : ''}</span><span className="num">{sc ?? ''}</span></div>;
  const body = <><L id={g.a} seed={g.sa} sc={sa} w={over && sa! > sb!} /><L id={g.b} seed={g.sb} sc={sb} w={over && sb! > sa!} /></>; const box = 'border border-line rounded-lg overflow-hidden divide-y divide-line bg-panel w-full';
  if (done) return <button className={cx(box, 'block hover:border-ink/30')} aria-label={`Box score, ${TEAMS[g.a].short} ${g.hs}, ${TEAMS[g.b].short} ${g.as}`} onClick={() => { const x = bracketEntry(s, g, t, cf); if (x) setUi({ box: x }); }}>{body}</button>;
  return <div className={cx(box, e && !held && 'border-accent/60')}>{body}{e && (held ? <p className="px-2 py-1 text-[12px] text-ink2">Final{held.ot ? ', OT' : ''}. Moves on when the day ends</p> : <div className="p-1.5"><GameActions s={s} g={e} fill /></div>)}</div>;
}
const eventName = (g: Game) => (g.t === 1 ? CONF.get(g.cf!)!.name : g.t === 2 ? 'NCAA Tournament' : g.t === 3 ? 'NIT' : 'Basketball Crown');
/** Today's tournament games with the day's controls. */
export function TodaySlate({ s, max = 6, link }: { s: GameState; max?: number; link?: boolean }) {
  const ui = useUi(); const [all, setAll] = useState(false); const list = postToday(s); if (!list.length) return null; const left = list.filter((g) => g.hs == null && !heldLive(s, g)).length; const mine = list.find((g) => mineIn(s, g) && g.hs == null); const show = all ? list : list.slice(0, max);
  const team = (id: number, sc: number | undefined, w: boolean, over: boolean) => <span className="flex items-center gap-2 h-7 min-w-0"><Mark id={id} size="sm" /><span className={cx('truncate flex-1', over && !w && 'text-ink2', over && w && 'font-medium')}>{rankTag(s, id) ? <span className="text-mute text-xs num mr-1">{rankTag(s, id)}</span> : null}{TEAMS[id].short}</span><span className={cx('num', over && w && 'font-medium')}>{sc ?? `${s.teams[id].w}-${s.teams[id].l}`}</span></span>;
  return <Panel flush title={<span className="num">Tournament games, {fmt(s.season, s.day)}</span>} right={link ? <Button kind="quiet" size="sm" onClick={() => go('bracket', s.ncaa ? '' : 'conf')}>Open the bracket</Button> : <Button size="sm" disabled={!!ui.busy || !!mine} title={mine ? 'Play or sim your own game first' : undefined} onClick={() => void advance.nextPost()}>{left ? 'Sim the rest of today' : 'Finish the day'}</Button>}>
    <div className="overflow-hidden border-b border-line last:border-b-0"><ul className={cx('grid sm:grid-cols-2 -mr-px -mb-px', !link && 'xl:grid-cols-3')}>{show.map((g) => { const h = heldLive(s, g); const hs = g.hs ?? h?.hs, as = g.as ?? h?.as; const over = hs != null; return <li key={`${g.t}${g.cf ?? ''}${g.tg}`} className={cx('p-3 border-r border-b border-line min-w-0', mineIn(s, g) && 'bg-[color-mix(in_srgb,var(--accent)_9%,var(--panel))]')}><p className="text-ink2 text-[13px] truncate">{eventName(g)}, {g.ev}</p>{team(g.a, as, over && as! > hs!, over)}{team(g.h, hs, over && hs! > as!, over)}<div className="flex items-center justify-between gap-2 min-h-8 mt-1.5">{over ? <span className="text-mute text-[13px]">Final{(g.ot ?? h?.ot) ? ', OT' : ''}</span> : <span className="text-mute text-[13px]">{g.n ? '' : `At ${TEAMS[g.h].short}`}</span>}<GameActions s={s} g={g} /></div></li>; })}</ul></div>
    {(list.length > max || mine) && <div className="px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap"><span className="text-ink2 text-[13px]">{mine ? 'Your game is up. Play it or sim it and the day finishes with it.' : `${left} of ${list.length} still to play`}</span>{list.length > max && <Button kind="quiet" size="sm" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</Button>}</div>}</Panel>;
}
