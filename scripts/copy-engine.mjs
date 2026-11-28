// Stockfish WASM dosyalarını public/engine altına kopyalar (npm install sonrası otomatik çalışır).
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const src = join('node_modules', 'stockfish', 'bin');
const dst = join('public', 'engine');
const files = [
  'stockfish-19-lite.js',
  'stockfish-19-lite.wasm',
  'stockfish-19-lite-single.js',
  'stockfish-19-lite-single.wasm',
];

if (!existsSync(src)) {
  console.warn('[copy-engine] stockfish paketi bulunamadı, atlanıyor.');
  process.exit(0);
}
mkdirSync(dst, { recursive: true });
for (const f of files) copyFileSync(join(src, f), join(dst, f));
console.log(`[copy-engine] ${files.length} motor dosyası public/engine altına kopyalandı.`);
