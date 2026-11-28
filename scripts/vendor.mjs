// Copies the two browser libraries into web/vendor so the pages never load code from a CDN.
// Run after `npm install` or a version bump: npm run vendor
import { copyFileSync, mkdirSync } from 'node:fs';

const out = new URL('../web/vendor/', import.meta.url);
mkdirSync(out, { recursive: true });
const copy = (from, to) => copyFileSync(new URL(`../node_modules/${from}`, import.meta.url), new URL(to, out));

copy('qr-scanner/qr-scanner.min.js', 'qr-scanner.min.js');
copy('qr-scanner/qr-scanner-worker.min.js', 'qr-scanner-worker.min.js');
copy('qr-scanner/LICENSE', 'qr-scanner.LICENSE');
copy('qrcode-generator/dist/qrcode.mjs', 'qrcode.mjs'); // MIT, licence header in file
console.log('vendored into web/vendor');
