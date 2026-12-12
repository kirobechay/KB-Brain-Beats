import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';

const AUDIO = new Set(['.mp3', '.wav', '.flac', '.m4a', '.ogg', '.aac', '.aiff', '.aif']);
const SECRET = [
  /AIza[0-9A-Za-z\-_]{20,}/,
  /ya29\.[0-9A-Za-z\-_]+/,
  /GOCSPX-[0-9A-Za-z\-_]+/,
  /-----BEGIN [A-Z ]+PRIVATE KEY-----/,
  /apps\.googleusercontent\.com/,
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
];
const SKIP = new Set(['node_modules', '.git', 'dist', 'coverage']);
const MAX_BYTES = 1_000_000;

const failures = [];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      await walk(path);
      continue;
    }
    const extension = extname(entry.name).toLowerCase();
    if (AUDIO.has(extension)) failures.push(`${path} is an audio file`);
    const info = await stat(path);
    const allowedBulk = extension === '.png' || entry.name === 'package-lock.json';
    if (info.size > MAX_BYTES && !allowedBulk) failures.push(`${path} is ${info.size} bytes`);
    if (extension === '.png' || entry.name === 'package-lock.json') continue;
    const text = await readFile(path, 'utf8').catch(() => '');
    for (const pattern of SECRET) {
      if (pattern.test(text)) failures.push(`${path} matched ${pattern}`);
    }
  }
}

await walk(new URL('..', import.meta.url).pathname);
if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('privacy scan ok');
