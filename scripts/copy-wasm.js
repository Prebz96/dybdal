// Kopierer web-ifc sin .wasm-fil til public/wasm/ slik at nettleseren finner den.
import { mkdirSync, copyFileSync } from 'node:fs';

mkdirSync('public/wasm', { recursive: true });
for (const f of ['web-ifc.wasm', 'web-ifc-mt.wasm']) {
  copyFileSync(`node_modules/web-ifc/${f}`, `public/wasm/${f}`);
}
console.log('web-ifc wasm kopiert til public/wasm/');
