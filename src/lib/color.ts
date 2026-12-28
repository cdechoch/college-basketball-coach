type RGB = [number, number, number];
const parse = (h: string): RGB => { const s = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) || 0) as RGB; };
const hex = (c: RGB) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const lin = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const L = (c: RGB) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
export const contrast = (a: string, b: string) => { const x = L(parse(a)), y = L(parse(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const onColor = (bg: string) => (contrast(bg, '#ffffff') >= 3.6 ? '#ffffff' : '#14171a');
/** Walks a school color toward black or white until it reads as text on `bg`. */
export function readable(color: string, bg: string, min = 4.6): string { let c = parse(color); const up = L(parse(bg)) < 0.3; for (let i = 0; i < 40 && contrast(hex(c), bg) < min; i++) c = c.map((v) => (up ? v + (255 - v) * 0.09 : v * 0.92)) as RGB; return hex(c); }
export function applyTheme(color: string, alt: string, dark: boolean) {
  const r = document.documentElement; r.dataset.theme = dark ? 'dark' : 'light'; const panel = dark ? '#191c20' : '#ffffff'; const c = parse(color); const washed = L(c) > 0.82 || (dark && L(c) < 0.004); const base = washed && contrast(alt, '#ffffff') > 1.5 ? alt : color; const accent = readable(base, panel); r.style.setProperty('--accent', accent); r.style.setProperty('--on', onColor(accent)); const paint = L(c) > 0.86 ? alt : color; r.style.setProperty('--paint', paint); r.style.setProperty('--onpaint', onColor(paint));
}
