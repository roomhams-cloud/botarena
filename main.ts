// BotArena entrypoint (Node 22, standard library only).
//
// What it does: copies this repository's game/ (the BotArena app, plain
// static files) and screenshots/ (four real renders of the app) into the
// output directory, then writes /output/dossier.json with make.fun's game
// library (vendor/makefun-game.ts, shipped unchanged). The dossier is the
// summary the gate and the judge read: the game's files, their outline,
// and the screenshots.
//
// Run it locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// In the grader it runs with no MAKEFUN_OUTPUT_DIR set, so it writes to
// /output. It needs no network and installs nothing.

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DossierError,
  type DossierCaps,
} from './vendor/makefun-game.ts';

// The repository root is the directory this file lives in.
const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Caps from the kit (kit.json): the dossier's source text is capped at
// 160 KiB, at most 4 screenshots of 256 KiB each, game/ at most 993 files
// and directories and 48 MiB, paths at most 1000 bytes.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTree(source: string, target: string): void {
  mkdirSync(target, { recursive: true });
  cpSync(source, target, { recursive: true });
}

function fail(message: string): never {
  console.error(`main.ts: ${message}`);
  process.exit(1);
}

// 1. Hand in the game exactly as it is in this repository.
const gameDir = join(repoRoot, 'game');
if (!existsSync(join(gameDir, 'index.html'))) {
  fail('game/index.html is missing, so there is no app to hand in.');
}
copyTree(gameDir, join(outDir, 'game'));

// 2. Hand in the screenshots: 3 or 4 real renders, the first by name the cover.
const shotsDir = join(repoRoot, 'screenshots');
if (!existsSync(shotsDir)) fail('screenshots/ is missing.');
const shots = readdirSync(shotsDir)
  .filter((name) => !name.startsWith('.'))
  .sort();
if (shots.length < 3 || shots.length > 4) {
  fail(`screenshots/ holds ${shots.length} images, but the entry needs 3 or 4.`);
}
for (const name of shots) {
  const size = statSync(join(shotsDir, name)).size;
  if (size > 262144) fail(`screenshots/${name} is ${size} bytes, over the 256 KiB cap.`);
}
copyTree(shotsDir, join(outDir, 'screenshots'));

// 3. Write the dossier. buildDossier refuses (throws DossierError) when a
// cap above is broken; print its reason and stop with exit code 1.
try {
  writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, caps));
} catch (err) {
  if (err instanceof DossierError) fail(`no dossier.json written: ${err.message}`);
  throw err;
}

console.log(`BotArena handed in: game/ + ${shots.length} screenshots + dossier.json -> ${outDir}`);
