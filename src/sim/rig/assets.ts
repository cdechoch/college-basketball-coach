/** Loads the packed body and motion files once and hands out typed views of them. */
import bodyUrl from '../assets/body.bin?url';
import motionUrl from '../assets/motion.bin?url';

export interface PartMeta { n: number; t: number; pos: number; nrm: number; uv: number; idx: number; wgt: number; flag: number; ao: number; cav: number; tri: number; low: number; lowT: number; /** start, end, scale, offset */ morph: Record<string, [number, number, number, number]> }
export type Rect = [number, number, number, number];
export interface BodyMeta { bones: string[]; parent: number[]; joints: [number, number, number][]; jointMorph: Record<string, [number, number, number][]>; face: string[]; atlas: Record<string, Rect>; kit: Record<string, Rect>; reg: Record<string, number>; info: { armLen: number; leg: [number, number]; eyeL: number[]; eyeR: number[]; headC: number[]; hairline: [number[], number[]]; jersey: [number, number]; shorts: [number, number] }; hem: number; wrap: number; parts: Record<'skin' | 'kit' | 'hair', PartMeta> }
export interface MotionMeta { bones: string[]; fps: number; clips: Record<string, [number, number, number, number, number, number, number, number[]]> }
export interface Pack<T> { meta: T; buf: ArrayBuffer; base: number }

function open<T>(raw: ArrayBuffer): Pack<T> { const n = new DataView(raw).getUint32(0, true); return { meta: JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, n))) as T, buf: raw, base: 4 + n }; }
const get = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error(`Could not load ${u}`); return r.arrayBuffer(); };
export let body: Pack<BodyMeta>; export let motion: Pack<MotionMeta>;
let busy: Promise<void> | null = null;
export const loadRigAssets = () => (busy ??= Promise.all([get(bodyUrl), get(motionUrl)]).then(([b, m]) => { body = open<BodyMeta>(b); motion = open<MotionMeta>(m); }).catch((e) => { busy = null; throw e; }));
/** Tests read the files from disk instead of fetching them. */
export function useRigAssets(b: ArrayBuffer, m: ArrayBuffer) { body = open<BodyMeta>(b); motion = open<MotionMeta>(m); busy = Promise.resolve(); }
