// Fails when en and bn translation files differ in keys or {{placeholders}}.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../src/locales/', import.meta.url).pathname;
const flatten = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([key, value]) =>
    typeof value === 'object' && value !== null
      ? flatten(value, `${prefix}${key}.`)
      : [[`${prefix}${key}`, String(value)]],
  );
const placeholders = (text) => [...text.matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]).sort().join(',');

let problems = 0;
const namespaces = new Set([...readdirSync(join(root, 'en')), ...readdirSync(join(root, 'bn'))]);
for (const file of namespaces) {
  const read = (lang) => {
    try {
      return new Map(flatten(JSON.parse(readFileSync(join(root, lang, file), 'utf8'))));
    } catch (error) {
      console.error(`${lang}/${file}: ${error.message}`);
      problems += 1;
      return new Map();
    }
  };
  const en = read('en');
  const bn = read('bn');
  for (const [key, text] of en) {
    if (!bn.has(key)) {
      console.error(`bn/${file}: missing "${key}"`);
      problems += 1;
    } else if (placeholders(text) !== placeholders(bn.get(key))) {
      console.error(`bn/${file}: placeholders differ for "${key}"`);
      problems += 1;
    }
  }
  for (const key of bn.keys()) {
    if (!en.has(key)) {
      console.error(`bn/${file}: extra key "${key}"`);
      problems += 1;
    }
  }
}
if (problems) {
  console.error(`\n${problems} locale problem(s)`);
  process.exit(1);
}
console.log('Locales OK');
