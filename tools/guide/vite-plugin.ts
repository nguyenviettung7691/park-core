/*
 * Puts the user guide's PDFs at /guide/ (#3): the development server reads them from docs/guide,
 * and the build copies them into dist before the offline file list is made.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { GUIDE_FILES, guideUrl, type GuideLang } from '../../src/guide-files.ts';

const LANGS = Object.keys(GUIDE_FILES) as GuideLang[];

export function guidePdfs(): Plugin {
  let root = '';
  const read = (lang: GuideLang) => readFileSync(resolve(root, 'docs/guide', GUIDE_FILES[lang]));
  return {
    name: 'park-core-guide-pdfs',
    configResolved(config) { root = config.root; },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?')[0];
        const lang = LANGS.find((candidate) => guideUrl(candidate) === path);
        if (!lang) { next(); return; }
        response.setHeader('Content-Type', 'application/pdf');
        response.end(read(lang));
      });
    },
    generateBundle() {
      for (const lang of LANGS) {
        this.emitFile({ type: 'asset', fileName: `guide/${GUIDE_FILES[lang]}`, source: read(lang) });
      }
    },
  };
}
