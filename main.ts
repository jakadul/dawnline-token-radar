// Dawnline, a pre-token launch radar (Node 22, standard library only).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>), fits the value and odds
// models on it (dashboard/refit.js), prices and plans every pre-token row with dashboard/model.js (the same file
// the page runs), and writes /output/board.json, /output/data.js, dashboard/ and screenshots/, then
// /output/dossier.json with the vendored make.fun library. MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSnapshot } from './lib/groups.ts';
import { boardIssue, buildRadar } from './lib/board.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const input = arg('input', '/input');
const file = input.endsWith('.json') ? input : join(input, 'snapshot.json');
if (!existsSync(file)) {
  process.stderr.write(`dawnline: no snapshot at ${file}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(file, 'utf8'));
const { board, data, groups } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`dawnline: the gate would refuse this board: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), `window.DAWN = ${JSON.stringify(data)};\n`);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names = readdirSync(from).filter((n) => !n.startsWith('.') && statSync(join(from, n)).isFile()).sort();
  for (const n of names) copyFileSync(join(from, n), join(to, n));
  return names;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`dawnline: screenshots/ holds ${shots.length} images; hand in 3 (board, detail, filtered)\n`);
  process.exit(1);
}

// Written last: the scorer rebuilds the dossier from /output, compares bytes and refuses one over 1.5 MiB.
const dossier = buildDossier(out, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } });
if (Buffer.byteLength(dossier) > 1_572_864) {
  process.stderr.write(`dawnline: dossier.json would be ${Buffer.byteLength(dossier)} bytes, over the gate's 1.5 MiB; shoot smaller screenshots\n`);
  process.exit(1);
}
writeFileSync(join(out, 'dossier.json'), dossier);

const counts = Object.entries(groups).map(([g, n]) => `${g} ${n}`).join(', ');
process.stdout.write(`dawnline: ${data.meta.protocols} protocols (${counts}); ${board.length} ranked, checksum ${data.checksum}\n`);
