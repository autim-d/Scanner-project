/* global console, process */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(scriptDir, '..', 'src');

function walk(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...walk(full));
    } else if (full.endsWith('.tsx') && !full.endsWith('.test.tsx')) {
      results.push(full);
    }
  }
  return results;
}

const files = walk(srcDir);
const violations = [];

// Check for hardcoded literal text inside JSX tags (>text<) or user-facing attributes (placeholder="...", aria-label="...", title="...")
const jsxTextRegex = />\s*([A-Za-z\u0600-\u06FF][^<>{}\n]*[A-Za-z\u0600-\u06FF])\s*</g;
const attrRegex = /\b(?:placeholder|aria-label|title)=["']([^"']+)["']/g;

for (const file of files) {
  const content = readFileSync(file, 'utf8');
  const lines = content.split('\n');
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) {
      return;
    }
    let m;
    jsxTextRegex.lastIndex = 0;
    while ((m = jsxTextRegex.exec(line)) !== null) {
      const upToGt = line.slice(0, m.index + 1);
      // Skip TypeScript arrow return types such as `=> Promise<void>`
      if (/=>\s*$/.test(upToGt)) {
        continue;
      }
      violations.push(`${path.relative(srcDir, file)}:${idx + 1} hardcoded JSX text: "${m[1]}"`);
    }
    attrRegex.lastIndex = 0;
    while ((m = attrRegex.exec(line)) !== null) {
      violations.push(`${path.relative(srcDir, file)}:${idx + 1} hardcoded attribute: "${m[1]}"`);
    }
  });
}

if (violations.length > 0) {
  console.error('Hardcoded user-facing strings found:\n' + violations.join('\n'));
  process.exit(1);
}

console.log(`check-i18n passed across ${files.length} TSX files (0 hardcoded strings).`);
