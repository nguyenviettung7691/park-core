import { createServer, type Server, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

/**
 * Serves the production build as release 1 or 2, the way GitHub Pages does (#4).
 * Release 2 is the same build with every content fingerprint in sw.js changed, as new file
 * contents would. Every response carries `x-release`; saved responses keep their headers,
 * so a page can tell which release a saved file came from.
 */
export interface ReleaseServer {
  /** http://127.0.0.1:<free port>/ */
  readonly url: string;
  publish(release: 1 | 2): void;
  /** Matching paths answer 503; null serves everything again. */
  failOn(pattern: RegExp | null): void;
  /** Matching paths wait for their answer until a later call no longer matches them; null answers all. */
  hold(pattern: RegExp | null): void;
  /** Paths requested so far, in order. */
  readonly requests: readonly string[];
  /** Goes offline: closes the server and its open connections. */
  stop(): Promise<void>;
}

const DIST = 'dist';
const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.pdf': 'application/pdf',
};

/** Release 2's sw.js: every 32-hex revision changes, as if every stable-named file changed. */
export function releaseTwoWorker(source: string): string {
  return source.replace(/revision:"([0-9a-f]{32})"/g, (_, revision: string) =>
    `revision:"${revision.slice(0, 31)}${revision.endsWith('2') ? '3' : '2'}"`);
}

export async function startReleaseServer(): Promise<ReleaseServer> {
  let release: 1 | 2 = 1;
  let failing: RegExp | null = null;
  let held: RegExp | null = null;
  let waiting: { readonly path: string; answer(): void }[] = [];
  const requests: string[] = [];
  const server: Server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    requests.push(path);
    const answer = () => respond(path, response);
    if (held?.test(path)) waiting.push({ path, answer });
    else answer();
  });
  function respond(path: string, response: ServerResponse) {
    if (failing?.test(path)) {
      response.writeHead(503).end();
      return;
    }
    const file = path === '/' ? '/index.html' : path;
    const absolute = join(DIST, normalize(file));
    if (!absolute.startsWith(DIST)) {
      response.writeHead(404).end();
      return;
    }
    void readFile(absolute).then((bytes) => {
      const body = file === '/sw.js' && release === 2
        ? Buffer.from(releaseTwoWorker(bytes.toString('utf8')))
        : bytes;
      response.writeHead(200, {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'max-age=600',
        'x-release': String(release),
      }).end(body);
    }, () => response.writeHead(404).end());
  }
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Release server has no port');
  return {
    url: `http://127.0.0.1:${address.port}/`,
    publish(next) { release = next; },
    failOn(pattern) { failing = pattern; },
    hold(pattern) {
      held = pattern;
      const free = waiting.filter(({ path }) => !held?.test(path));
      waiting = waiting.filter(({ path }) => held?.test(path));
      for (const { answer } of free) answer();
    },
    requests,
    stop: () => new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}
