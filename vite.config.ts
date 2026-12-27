import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// Wrangler serves the finished pages together with the API. While working on
// the pages alone, `npm run dev:pages` reloads them instantly and passes API
// calls on to `npm run dev`.
const api = 'http://localhost:5199';

/** The English reading data must be at a fixed address, because Tesseract builds the file name itself. */
function readingData(): Plugin {
  const file = createRequire(import.meta.url).resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz');
  return {
    name: 'reading-data',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'ocr/eng.traineddata.gz', source: readFileSync(file) });
    },
    configureServer(server) {
      server.middlewares.use('/ocr/eng.traineddata.gz', (_, reply) => {
        reply.setHeader('Content-Type', 'application/gzip');
        reply.end(readFileSync(file));
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), readingData()],
  build: { target: ['es2022', 'safari16'] },
  server: { proxy: { '/api': api, '/o': api } },
});
