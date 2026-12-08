// Copies the real flag-icons art for the 46 playable codes into public/flags/.
// CH and VA are square and use the 1x1 variants; everything else is 4x3.
// The files are committed, so the app works offline with no flag-icons at runtime.
import { copyFileSync, mkdirSync } from 'node:fs';

const PLAYABLE = new Set(
  'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA'.split(
    ' ',
  ),
);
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
