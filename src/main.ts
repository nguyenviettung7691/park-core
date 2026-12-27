import './ui/theme.css';
import './style.css';
import './views/picture-frames.css';
import './benchmark/style.css';
import { createApp } from './app';
import { dispatchAppObservation } from './app-observation';
import { createOffline, type OfflineController } from './pwa/offline';
import { createInstall } from './pwa/install';

// Installation (#4): listen as soon as the app script runs, before the page's load event,
// which is when Chrome normally offers installation.
const install = import.meta.env.PROD ? createInstall(window) : undefined;

/** Offline use and updates (#4): production only; the dev server never registers a worker. */
function productionOffline(): OfflineController | undefined {
  if (!import.meta.env.PROD) return undefined;
  let container: ServiceWorkerContainer | null = null;
  try {
    container = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
  } catch {
    // Some privacy settings make reading it throw: the app works online as before.
  }
  const offline = createOffline(container, () => window.location.reload());
  // Download after the app has loaded so saving never delays the menu or a drive.
  const start = () => { void offline.start(); };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
  return offline;
}

const root = document.getElementById('app');
if (!root) throw new Error('Application root missing');
const app = createApp(root, import.meta.env.DEV
  ? { onObservation: dispatchAppObservation }
  : { offline: productionOffline(), install });
if (import.meta.hot) import.meta.hot.dispose(() => app.dispose());
