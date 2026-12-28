/** Runs the open Kokoro voice model in a background thread so new sentences can be spoken without a server. */
import { KokoroTTS, env } from 'kokoro-js';
// The runtime ships with the site, so only the voice model itself comes from Hugging Face.
import mjs from '../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url';
import wasm from '../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url';
(env as { wasmPaths: unknown }).wasmPaths = { mjs: new URL(mjs, self.location.href).href, wasm: new URL(wasm, self.location.href).href };
let tts: KokoroTTS | null = null; const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
self.onmessage = async (e: MessageEvent) => {
  const m = e.data as { type: 'load' } | { type: 'say'; id: number; text: string; voice: string; speed: number };
  if (m.type === 'load') { try { const seen = new Map<string, number>(); tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'wasm', progress_callback: (p: { status: string; file?: string; loaded?: number }) => { if (p.status === 'progress' && p.file) { seen.set(p.file, p.loaded ?? 0); post({ type: 'progress', bytes: [...seen.values()].reduce((a, b) => a + b, 0) }); } } }); post({ type: 'ready' }); } catch (x) { post({ type: 'failed', message: (x as Error).message }); } return; }
  try { const a = await tts!.generate(m.text, { voice: m.voice as 'am_michael', speed: m.speed }); const pcm = a.audio as Float32Array; post({ type: 'audio', id: m.id, pcm, rate: a.sampling_rate }, [pcm.buffer]); } catch (x) { post({ type: 'audio', id: m.id, error: (x as Error).message }); }
};
