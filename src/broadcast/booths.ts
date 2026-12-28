/** Two invented networks. Rename them in Settings; a logo pack can add marks. */
export type Network = 'MIDWEEK' | 'WEEKEND'; export type Role = 'pbp' | 'color' | 'sideline';
export type Emotion = 'CALM' | 'ANALYTICAL' | 'LIVE' | 'HYPE' | 'BUZZER_BEATER' | 'UPSET_SHOCK' | 'HUSHED';
export interface Booth { id: Network; name: string; short: string; crew: Partial<Record<Role, string>>; voice: Partial<Record<Role, string>>; theme: string; ink: string; bar: string; accent: string }
const NAMES = 'cbb.networks'; const read = (): Partial<Record<Network, [string, string]>> => { try { return JSON.parse(localStorage.getItem(NAMES) ?? '{}'); } catch { return {}; } };
export const BOOTHS: Record<Network, Booth> = {
  MIDWEEK: { id: 'MIDWEEK', name: 'Midweek Hoops', short: 'MWH', crew: { pbp: 'Cal Brandt', color: 'Ray Dobbins', sideline: 'Tess Marlowe' }, voice: { pbp: 'am_michael', color: 'am_puck', sideline: 'af_bella' }, theme: 'midweek', ink: '#ffffff', bar: '#15171b', accent: '#d8412f' },
  WEEKEND: { id: 'WEEKEND', name: 'Weekend Tip', short: 'WKT', crew: { pbp: 'Vic Tarrant', color: 'Joanna Pike' }, voice: { pbp: 'am_fenrir', color: 'af_heart' }, theme: 'weekend', ink: '#ffffff', bar: '#0d2a4d', accent: '#f2b632' },
};
export const booth = (n: Network): Booth => { const o = read()[n]; return o ? { ...BOOTHS[n], name: o[0] || BOOTHS[n].name, short: (o[1] || BOOTHS[n].short).slice(0, 5) } : BOOTHS[n]; };
export function renameNetwork(n: Network, name: string, short: string) { const a = read(); a[n] = [name.trim(), short.trim()]; try { localStorage.setItem(NAMES, JSON.stringify(a)); } catch { /* names last for this visit */ } }
/** Friday to Sunday and every tournament game get the weekend crew. */
export const networkFor = (weekday: number, type: number): Network => (type === 1 || type === 2 || weekday === 6 || weekday === 0 || weekday === 5 ? 'WEEKEND' : 'MIDWEEK');
