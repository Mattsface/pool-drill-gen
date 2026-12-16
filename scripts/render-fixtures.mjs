// Render every core fixture drill to an SVG file for eyeballing.
//
// Writes to renders/ (gitignored). Uses the compiled renderer, so build
// first — `pnpm render:fixtures` does. File I/O lives here, never in the
// renderer itself.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderDrillSvg } from '../packages/svg/dist/index.js';

const source = 'packages/core/test/fixtures';
const output = 'renders';
mkdirSync(output, { recursive: true });
const names = readdirSync(source)
  .filter((name) => name.endsWith('.pooldrill.json'))
  .sort();
for (const name of names) {
  const drill = JSON.parse(readFileSync(join(source, name), 'utf8'));
  const file = join(output, name.replace(/\.pooldrill\.json$/, '.svg'));
  writeFileSync(file, renderDrillSvg(drill));
  console.log(`wrote ${file}`);
}
