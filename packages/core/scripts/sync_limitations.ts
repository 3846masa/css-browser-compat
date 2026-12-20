import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const packageRoot = path.resolve(import.meta.dirname, '..');
const testsRoot = path.join(packageRoot, 'tests');
const check = process.argv.includes('--check');

const files: string[] = [];
(function walk(directory: string): void {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name === 'test.spec.ts') files.push(full);
  }
})(testsRoot);

const acceptOnly = new Set<string>();
for (const file of files) {
  const bcd = path.relative(testsRoot, path.dirname(file)).split(path.sep).join('.');
  if (!/messages\.(?:partiallySupported|rejected)\(/.test(fs.readFileSync(file, 'utf8'))) acceptOnly.add(bcd);
}

type LimitationsTarget = {
  countPattern: RegExp;
  formatCount: (count: number) => string;
  heading: string;
  missingHeading: string;
  path: string;
};

const targets: LimitationsTarget[] = [
  {
    countPattern: /All (\d+) entries/,
    formatCount: (count) => `All ${String(count)} entries`,
    heading: '## Features covered by accept tests only',
    missingHeading: '### Other features without a rejecting case',
    path: path.join(packageRoot, 'LIMITATIONS.md'),
  },
  {
    countPattern: /全 (\d+) 件/,
    formatCount: (count) => `全 ${String(count)} 件`,
    heading: '## accept テストのみでカバーしている機能',
    missingHeading: '### reject ケースのないその他の機能',
    path: path.join(packageRoot, 'LIMITATIONS.ja.md'),
  },
];

let failed = false;

for (const target of targets) {
  const relativePath = path.relative(packageRoot, target.path);
  if (!fs.existsSync(target.path)) {
    if (check) {
      failed = true;
      console.error(`Missing limitations file: ${relativePath}`);
    }
    continue;
  }

  const text = fs.readFileSync(target.path, 'utf8');
  const start = text.indexOf(target.heading);
  if (start === -1) throw new Error(`${target.heading} section not found in ${relativePath}`);
  const nextHeading = text.indexOf('\n## ', start + 4);
  const end = nextHeading === -1 ? text.length : nextHeading;
  const section = text.slice(start, end);

  const kept: string[] = [];
  for (const line of section.split('\n')) {
    const id = /^- `([^`]+)`$/.exec(line)?.[1];
    if (id == null || acceptOnly.has(id)) kept.push(line);
  }

  const listed = new Set<string>();
  for (const line of kept) {
    const id = /^- `([^`]+)`$/.exec(line)?.[1];
    if (id != null) listed.add(id);
  }

  const missing = [...acceptOnly].filter((id) => !listed.has(id)).sort();
  const stale = [...listed].filter((id) => !acceptOnly.has(id)).sort();
  const expectedCount = target.countPattern.exec(section)?.[1];

  if (check) {
    if (missing.length > 0) {
      failed = true;
      console.error(`Missing from ${relativePath}:\n${missing.map((id) => `  - ${id}`).join('\n')}`);
    }
    if (stale.length > 0) {
      failed = true;
      console.error(`Stale in ${relativePath}:\n${stale.map((id) => `  - ${id}`).join('\n')}`);
    }
    if (expectedCount != null && Number(expectedCount) !== acceptOnly.size) {
      failed = true;
      console.error(
        `Expected "${target.formatCount(acceptOnly.size)}", found "${target.formatCount(Number(expectedCount))}" in ${relativePath}.`,
      );
    }
  } else {
    let nextSection = kept.join('\n').replace(target.countPattern, target.formatCount(acceptOnly.size));
    if (missing.length > 0) {
      nextSection += `\n${target.missingHeading}\n\n${missing.map((id) => `- \`${id}\``).join('\n')}\n`;
    }
    fs.writeFileSync(target.path, text.slice(0, start) + nextSection + text.slice(end));
    console.log(
      `${relativePath}: accept-only: ${String(acceptOnly.size)}, added: ${String(missing.length)}, removed: ${String(stale.length)}`,
    );
  }
}

if (check) {
  if (failed) {
    console.error('\nRun `node packages/core/scripts/sync_limitations.ts` to update the lists.');
    process.exitCode = 1;
  } else {
    console.log('LIMITATIONS files are in sync with the accept-only specs.');
  }
}
