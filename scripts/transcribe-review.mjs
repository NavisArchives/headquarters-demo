#!/usr/bin/env node
// Turns a review session file (Quick personalization, « ● Record ») into notes per
// card, on this Mac: ffmpeg + whisper-cpp, no internet, no paid service.
//
//   node scripts/transcribe-review.mjs "<Review 2026-11-13 15h20 B1-B40.json>" [--lang fr|en|nl|auto]
//
// Writes « … notes.md » and « … notes.json » next to the file: each card's code,
// name and what was said while its site was open.
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { assignSegments } from '../src/public/assets/cull-session.js';

const [file, ...rest] = process.argv.slice(2);
if (!file) { console.error('usage: node scripts/transcribe-review.mjs <session file> [--lang auto]'); process.exit(1); }
const lang = rest.includes('--lang') ? rest[rest.indexOf('--lang') + 1] : 'auto';
const session = JSON.parse(readFileSync(file, 'utf8'));
if (session.kind !== 'hq-review') { console.error('not a review session file'); process.exit(1); }

const dir = mkdtempSync(join(tmpdir(), 'hq-review-'));
const ext = /mp4/.test(session.audio.mime) ? 'm4a' : 'webm';
writeFileSync(join(dir, `audio.${ext}`), Buffer.from(session.audio.base64, 'base64'));
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.status !== 0) { console.error(`${cmd} failed:\n${r.stderr.slice(-800)}`); process.exit(1); }
};
run('ffmpeg', ['-v', 'error', '-y', '-i', join(dir, `audio.${ext}`), '-ar', '16000', '-ac', '1', join(dir, 'audio.wav')]);
const models = join(homedir(), '.cache', 'whisper');
const model = lang === 'en' && existsSync(join(models, 'ggml-base.en.bin')) ? join(models, 'ggml-base.en.bin') : join(models, 'ggml-base.bin');
// Word by word (-ml 1 -sow): a sentence started just before a click is split at the click.
run('whisper-cli', ['-m', model, '-l', lang, '-ml', '1', '-sow', '-oj', '-of', join(dir, 'out'), '-f', join(dir, 'audio.wav')]);

const raw = JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8'));
const segments = (raw.transcription ?? []).map((s) => ({ fromMs: s.offsets?.from ?? 0, toMs: s.offsets?.to ?? 0, text: s.text }));
const { before, cards } = assignSegments(session.events, segments);

const base = file.replace(/\.json$/i, '');
const md = [
  `# ${base.split('/').pop()}`,
  `${session.events.length} sites · reviewer ${session.reviewer || '—'}`,
  '',
  ...(before ? [`Before the first site: ${before}`, ''] : []),
  ...cards.map((c) => `- **${c.code}** ${c.name}: ${c.text || '(nothing said)'}`),
].join('\n');
writeFileSync(`${base} notes.md`, `${md}\n`);
writeFileSync(`${base} notes.json`, JSON.stringify({ before, cards }, null, 2));
console.log(`${cards.length} cards, ${cards.filter((c) => c.text).length} with notes → ${base} notes.md`);
