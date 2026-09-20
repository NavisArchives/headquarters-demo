import { readFileSync } from 'node:fs';
import { validateRegistry } from '../src/shared/registry.js';

const registry = JSON.parse(readFileSync(new URL('../projects.json', import.meta.url), 'utf8'));
const errors = validateRegistry(registry);

if (errors.length) {
  console.error('projects.json is invalid:');
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
console.log(`projects.json is valid (${registry.length} projects)`);
