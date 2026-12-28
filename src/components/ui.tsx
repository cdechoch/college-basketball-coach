import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Star, X } from 'lucide-react';
import { TEAMS } from '../data/loader';
import { onColor } from '../lib/color';
import { letter } from '../sim/ratings';
import type { GameState } from '../career/types';
import { rankTag } from '../career/league';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');
export function Button({ kind = 'plain', size = 'md', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'plain' | 'quiet'; size?: 'sm' | 'md' }) {
  return <button type="button" {...p} className={cx('inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-45', size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-4', kind === 'primary' ? 'bg-accent text-on hover:bg-[color-mix(in_srgb,var(--accent)_86%,var(--ink))]' : kind === 'plain' ? 'bg-raise border border-line hover:bg-[color-mix(in_srgb,var(--ink)_9%,var(--panel))]' : 'text-ink2 hover:bg-raise hover:text-ink', className)} />;
}
export function Panel({ title, right, children, className, flush }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return <section className={cx('bg-panel rounded-xl border border-line min-w-0', className)}>{title != null && <header className="flex items-center justify-between gap-3 px-4 min-h-12 border-b border-line"><h2 className="font-medium text-[15px] py-2">{title}</h2>{right}</header>}<div className={flush ? '' : 'p-4'}>{children}</div></section>;
}
/** Lane hash marks: the one meter used across the game. */
export function Ticks({ value, max = 100, n = 10, tone }: { value: number; max?: number; n?: number; tone?: 'good' | 'bad' }) {
  const on = Math.round((Math.max(0, Math.min(max, value)) / max) * n); return <span className="inline-flex items-end gap-[3px] h-3.5 border-b border-ink2/50" role="img" aria-label={`${Math.round(value)} of ${max}`}>{Array.from({ length: n }, (_, i) => <i key={i} className={cx('w-[4px] block', i < on ? (tone === 'good' ? 'bg-good' : tone === 'bad' ? 'bg-bad' : 'bg-accent') : 'bg-ink/15')} style={{ height: i % 5 === 4 ? 13 : 9 }} />)}</span>;
}
export function Mark({ id, size = 'md' }: { id: number; size?: 'sm' | 'md' | 'lg' }) {
  const t = TEAMS[id]; if (!t) return <span className="inline-block w-11 text-center text-mute text-xs">NAIA</span>; const s = size === 'lg' ? 'h-12 min-w-20 text-xl rounded-md' : size === 'sm' ? 'h-5 min-w-11 text-[11px] rounded-[4px]' : 'h-6 min-w-12 text-xs rounded-[5px]';
  return <span className={cx('inline-flex items-center justify-center px-1.5 font-bold shrink-0', s)} style={{ background: t.color, color: onColor(t.color), boxShadow: 'inset 0 0 0 1px rgb(128 128 128 / .28)' }} aria-hidden>{t.abbr}</span>;
}
export function TeamName({ s, id, rank = true, full }: { s: GameState; id: number; rank?: boolean; full?: boolean }) { const r = rank && id < 1000 ? rankTag(s, id) : 0; return <span className="inline-flex items-baseline gap-1.5 min-w-0">{r > 0 && <span className="text-mute text-xs num">{r}</span>}<span className="truncate">{id >= 1000 ? s.others[id - 1000] : full ? TEAMS[id].name : TEAMS[id].short}</span></span>; }
export function Stars({ n }: { n: number }) { return <span className="inline-flex gap-px align-middle" role="img" aria-label={`${n}-star`}>{Array.from({ length: 5 }, (_, i) => <Star key={i} size={12} strokeWidth={1.5} className={i < n ? 'text-warn' : 'text-ink/20'} fill={i < n ? 'currentColor' : 'none'} />)}</span>; }
export const Grade = ({ v }: { v: number }) => <span className="font-medium num inline-block w-7">{letter(v)}</span>;
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (t: T) => void }) {
  return <div role="tablist" className="flex gap-1 overflow-x-auto scroll -mx-4 px-4 sm:mx-0 sm:px-0 pb-px">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={k === value} onClick={() => onChange(k)} className={cx('h-9 px-3 rounded-lg whitespace-nowrap font-medium transition-colors', k === value ? 'bg-panel border border-line text-ink' : 'border border-transparent text-ink2 hover:text-ink')}>{l}</button>)}</div>;
}
export function Modal({ title, onClose, children, wide, footer }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null); const close = useRef(onClose); close.current = onClose; useEffect(() => { const was = document.activeElement as HTMLElement | null; ref.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); }; window.addEventListener('keydown', k); const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { window.removeEventListener('keydown', k); document.body.style.overflow = o; was?.focus?.(); }; }, []);
  return <div className="fixed inset-0 z-40 bg-black/55 flex items-end sm:items-center justify-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div ref={ref} tabIndex={-1} role="dialog" aria-modal className={cx('rise bg-panel border border-line w-full rounded-t-2xl sm:rounded-2xl max-h-[92dvh] flex flex-col outline-none', wide ? 'sm:max-w-5xl' : 'sm:max-w-xl')}><header className="flex items-center justify-between gap-4 px-5 min-h-14 border-b border-line shrink-0"><h2 className="font-medium text-base">{title}</h2><button aria-label="Close" onClick={onClose} className="size-9 -mr-2 grid place-items-center rounded-lg text-ink2 hover:bg-raise"><X size={18} strokeWidth={1.5} /></button></header><div className="overflow-auto scroll p-5">{children}</div>{footer && <footer className="px-5 py-3 border-t border-line flex gap-2 justify-end flex-wrap shrink-0">{footer}</footer>}</div></div>;
}
export function Stat({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: 'good' | 'bad' }) { return <div className="min-w-0"><div className="text-mute text-[13px]">{label}</div><div className={cx('text-2xl num tracking-[-.01em] mt-0.5', tone === 'good' && 'text-good', tone === 'bad' && 'text-bad')}>{value}</div>{note != null && <div className="text-ink2 text-[13px] mt-0.5">{note}</div>}</div>; }
export const Empty = ({ children }: { children: ReactNode }) => <p className="text-ink2 py-8 px-4 text-center">{children}</p>;
export const heightText = (h: number) => `${Math.floor(h / 12)}-${h % 12}`;
export const CLASS_NAMES = ['', 'Fr', 'So', 'Jr', 'Sr', '5th']; export const yearText = (p: { yr: number; rs: number }) => (p.rs ? 'RS ' : '') + CLASS_NAMES[p.yr];
export const ord = (n: number) => n + (['th', 'st', 'nd', 'rd'][(n % 100 >> 3) ^ 1 && n % 10] || 'th');
