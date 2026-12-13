// Token Launch Radar — entry program (Node 22, standard library only).
//
// Reads the sealed snapshot (/input/snapshot.json in the grader; --input locally), scores every
// protocol that records no token with the model in lib/model.ts, and writes to /output
// (MAKEFUN_OUTPUT_DIR locally):
//   board.json      the ranked board, implied value descending, farm plan on every row
//   data.js         the same radar as window.RADAR for the dashboard page
//   dashboard/      the static page (no network, no framework)
//   screenshots/    board, detail and filtered views of that page
//   dossier.json    buildDossier output over dashboard/ + screenshots/, written last
//
// Nothing is written outside the output directory, and the output is a pure function of the
// snapshot bytes, so the grader's two runs agree byte for byte.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));

function flag(name: string): string | null {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === `--${name}` && i + 1 < args.length) return args[i + 1]!;
    if (args[i]!.startsWith(`--${name}=`)) return args[i]!.slice(name.length + 3);
  }
  return null;
}

const inputArg = flag('input') ?? '/input';
const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  console.error(`radar: snapshot not found at ${snapshotPath} (pass --input <snapshot.json|dir>)`);
  process.exit(2);
}
const outDir = flag('output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  console.error(`radar: refusing to write an invalid board: ${issue}`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ as_of: snapshot.as_of, rows: board }, null, 1)}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

function copyTree(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    if (!statSync(src).isFile()) continue;
    copyFileSync(src, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashFiles = copyTree(join(repoRoot, 'dashboard'), join(outDir, 'dashboard'));
const shots = copyTree(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3) {
  console.error(`radar: screenshots/ holds ${shots.length} images, need 3 (board, detail, filtered)`);
  process.exit(1);
}

writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, {
    text_max_bytes: 65_536,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

console.log(
  `radar: scanned ${snapshot.protocols.length} protocols, board ${board.length} rows ` +
  `(${String(radar.meta.core_rows)} core, ${String(radar.meta.adjacent_rows)} adjacent, ` +
  `watchlist ${String(radar.meta.watchlist_covered)}/${String(radar.meta.watchlist_total)}, ` +
  `${String(radar.meta.live_set_aside)} token-live set aside)`,
);
console.log(`radar: wrote board.json, data.js, dashboard/ (${dashFiles.length} files), screenshots/ (${shots.length}), dossier.json to ${outDir}`);
