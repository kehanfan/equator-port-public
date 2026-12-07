#!/usr/bin/env node
// Light preview for 3D drafts: Seed3D models are 30-40 MB (500k faces + 4K textures), far more than spinning it on a page needs.
// Reduced to about 60k faces with 1024 webp textures, mesh not compressed (no meshopt, so the viewer never fetches a decoder from outside). The original stays for download and STL.
//   node tools/mesh/preview.mjs <in.glb> <out.glb> [--tris 60000] [--tex 1024]
// Dependencies: @gltf-transform, meshoptimizer and sharp from an existing install (tools/mesh/node_modules is a link to it).
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, dedup, prune, textureCompress } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const [inp, out, ...rest] = process.argv.slice(2);
const opt = {}; for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1];
const TARGET = Number(opt.tris || 60000), TEX = Number(opt.tex || 1024);
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
const tris = () => { let t = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const i = p.getIndices(), pos = p.getAttribute('POSITION'); t += (i ? i.getCount() : pos ? pos.getCount() : 0) / 3; } return Math.round(t); };
const t0 = tris();
await doc.transform(weld());
let err = 0.002;
for (let k = 0; k < 5 && tris() > TARGET * 1.15; k++) { await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, TARGET / tris()), error: err, lockBorder: false })); err *= 2.5; }
await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [TEX, TEX], quality: 84 }));
await io.write(out, doc);
console.log(JSON.stringify({ tris_in: t0, tris: tris(), bytes: fs.statSync(out).size }));
