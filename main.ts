// Harborlight Grand Prix — entry program (Node 22, standard library only).
// The game is this directory's game/ folder: plain static files a desktop
// browser loads offline (index.html + style.css + game.js, no library, no
// network). This program hands it in: it copies game/ and screenshots/ from
// beside this file to /output and writes /output/dossier.json with the
// vendored make.fun library. Outside the grader, MAKEFUN_OUTPUT_DIR stands
// in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play locally with `node serve.ts`, then open http://localhost:8080.

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
// Pre-flight the same caps the gate enforces, so a bad hand-in fails here
// with a readable reason instead of inside the grader.
const problems: string[] = [];
if (!existsSync(join(here, 'game', 'index.html'))) problems.push('game/index.html is missing');
const shots = existsSync(join(here, 'screenshots'))
  ? readdirSync(join(here, 'screenshots')).filter((f) => /\.(png|jpe?g)$/i.test(f))
  : [];
if (shots.length < 3 || shots.length > caps.screenshots.max) {
  problems.push(`screenshots/ holds ${shots.length} images (want 3-${caps.screenshots.max})`);
}
for (const shot of shots) {
  const bytes = statSync(join(here, 'screenshots', shot)).size;
  if (bytes > caps.screenshots.max_bytes) problems.push(`screenshots/${shot} is ${bytes} bytes (max ${caps.screenshots.max_bytes})`);
}
if (problems.length) {
  console.error(`Harborlight Grand Prix NOT handed in:\n  - ${problems.join('\n  - ')}`);
  process.exit(1);
}

try {
  const dossier = buildDossier(out, caps);
  if (dossier.length > 1572864) {
    console.error(`dossier.json would be ${dossier.length} bytes, over the 1.5 MiB cap`);
    process.exit(1);
  }
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`Harborlight Grand Prix handed in: game/ + ${shots.length} screenshots copied, dossier.json ${dossier.length} bytes -> ${out}`);
} catch (err) {
  console.error(`buildDossier refused the hand-in: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
