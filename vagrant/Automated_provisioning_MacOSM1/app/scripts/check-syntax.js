'use strict';

/**
 * Dependency-free syntax gate used by `npm run lint` and the Jenkins pipeline:
 * every .js file under the app (excluding node_modules) must parse.
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['node_modules', '.git', 'public']);

function walk(dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(full));
    else if (entry.name.endsWith('.js')) found.push(full);
  }
  return found;
}

const files = walk(ROOT);
let failures = 0;
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (error) {
    failures += 1;
    console.error(`syntax error in ${path.relative(ROOT, file)}`);
    console.error(error.stderr ? error.stderr.toString() : error.message);
  }
}

console.log(`checked ${files.length} files, ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
