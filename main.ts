import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const equal = process.argv.find((value) => value.startsWith(`--${name}=`));
  return equal === undefined ? fallback : equal.slice(name.length + 3);
}

const input = arg('input', '/input');
const inputFile = input.endsWith('.json') ? input : join(input, 'snapshot.json');
const output = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

if (!existsSync(inputFile)) {
  process.stderr.write(`Token Radar: snapshot not found at ${inputFile}. Pass --input <snapshot.json|directory>.\n`);
  process.exit(2);
}

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`Token Radar: invalid board: ${issue}\n`);
  process.exit(1);
}

mkdirSync(output, { recursive: true });
writeFileSync(join(output, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(output, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    const source = join(from, name);
    if (name.startsWith('.') || !statSync(source).isFile()) continue;
    copyFileSync(source, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(output, 'dashboard'));
const screenshots = copyFiles(join(here, 'screenshots'), join(output, 'screenshots'));
if (screenshots.length < 3 || screenshots.length > 4) {
  process.stderr.write(`Token Radar: expected 3 or 4 screenshots, found ${screenshots.length}.\n`);
  process.exit(1);
}

writeFileSync(
  join(output, 'dossier.json'),
  buildDossier(output, {
    text_max_bytes: 65_536,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

process.stdout.write(
  `Token Radar: ${snapshot.protocols.length} protocols analyzed; ${snapshot.watchlist.length} watchlist protocols covered; ` +
  `${board.length} pre-token protocols ranked and ${radar.live_size} live-token comparables shown separately.\n`,
);
