// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { GUIDE_FILES, guideUrl } from '../guide-files';
import { guidePdfs } from '../../tools/guide/vite-plugin';

const root = fileURLToPath(new URL('../..', import.meta.url));
const pdf = (lang) => readFileSync(join(root, 'docs/guide', GUIDE_FILES[lang]));

function started() {
  const plugin = guidePdfs();
  plugin.configResolved({ root });
  return plugin;
}

/** What the development server's middleware does with one request. */
function request(url) {
  let handle;
  started().configureServer({ middlewares: { use: (middleware) => { handle = middleware; } } });
  const headers = {};
  const response = { setHeader: (name, value) => { headers[name.toLowerCase()] = value; }, end: vi.fn() };
  const next = vi.fn();
  handle({ url }, response, next);
  return { headers, body: response.end.mock.calls[0]?.[0], next };
}

describe('guidePdfs', () => {
  it.each(['vi', 'en'])('serves the %s PDF in development', (lang) => {
    const { headers, body, next } = request(`${guideUrl(lang)}?again=1`);
    expect(headers['content-type']).toBe('application/pdf');
    expect(body.equals(pdf(lang))).toBe(true);
    expect(next).not.toHaveBeenCalled();
  });

  it.each(['/', '/guide/', '/guide/guide.lock.json', '/guide/LICENSE', '/guide/../package.json',
    `/docs/guide/${GUIDE_FILES.vi}`])('leaves %s to the server', (url) => {
    const { body, next } = request(url);
    expect(body).toBeUndefined();
    expect(next).toHaveBeenCalledOnce();
  });

  it('adds both PDFs to the build', () => {
    const emitFile = vi.fn();
    started().generateBundle.call({ emitFile });
    expect(emitFile.mock.calls.map(([file]) => [file.type, file.fileName])).toEqual([
      ['asset', `guide/${GUIDE_FILES.vi}`], ['asset', `guide/${GUIDE_FILES.en}`],
    ]);
    expect(emitFile.mock.calls[0][0].source.equals(pdf('vi'))).toBe(true);
  });
});
