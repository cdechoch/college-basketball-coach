// Reduces a mesh: node simplify.mjs <in> <out> <triangles>
import { MeshoptSimplifier as S } from 'meshoptimizer'; import fs from 'fs'; await S.ready;
const b = fs.readFileSync(process.argv[2]); const nv = b.readUInt32LE(0), nt = b.readUInt32LE(4); const P = new Float32Array(b.buffer.slice(b.byteOffset + 8, b.byteOffset + 8 + nv * 12)), T = new Uint32Array(b.buffer.slice(b.byteOffset + 8 + nv * 12, b.byteOffset + 8 + nv * 12 + nt * 12));
const [out, err] = (S.simplify(T, P, 3, +process.argv[4] * 3, 1, [])); console.log(out.length / 3, err); fs.writeFileSync(process.argv[3], Buffer.from(Uint32Array.from(out).buffer));
