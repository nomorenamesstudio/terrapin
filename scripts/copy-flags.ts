// Copies the real flag-icons art for every world country into public/flags/.
// CH and VA are square and use the 1x1 variants; everything else is 4x3.
// The files are committed, so the app works offline with no flag-icons at runtime.
import { copyFileSync, mkdirSync } from 'node:fs';
import { REGION_CODES } from '../src/regions.ts';

const PLAYABLE = new Set(REGION_CODES.world);
const SRC = 'node_modules/flag-icons/flags';
const DEST = 'public/flags';

mkdirSync(DEST, { recursive: true });
let copied = 0;
for (const code of PLAYABLE) {
  const aspect = code === 'CH' || code === 'VA' ? '1x1' : '4x3';
  copyFileSync(`${SRC}/${aspect}/${code.toLowerCase()}.svg`, `${DEST}/${code.toLowerCase()}.svg`);
  copied++;
}
console.log(`copied ${copied} flags to ${DEST}`);
