import { IndexedDbSaveStorage } from '@aegis/browser/indexeddb';
import { deviceStore } from '@fluffy/game-session';
import { App } from './app.js';
import { Assets } from './assets.js';
import { msg, resolveLocale, setLocale } from './i18n/index.js';
import { loadAssetManifest, loadContent } from './loader.js';

declare const FLUFFY_DEV: boolean;

function meta(name: string): string {
  return document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? '';
}

async function boot(): Promise<void> {
  const root = document.querySelector<HTMLElement>('#app');
  if (!root) return;
  const base = meta('fluffy-base') || '/';
  const baseUrl = new URL(base, location.origin).href;
  const storage = new IndexedDbSaveStorage('fluffy-bureau');
  const device = await deviceStore(storage)
    .load()
    .catch(() => null);
  const locale = resolveLocale({
    param: new URLSearchParams(location.search).get('lang'),
    saved: device?.locale,
    hasProfiles: Boolean(device?.profiles.length),
    languages: navigator.languages?.length ? navigator.languages : [navigator.language],
  });
  setLocale(locale);
  if (locale !== 'ru') {
    document.title = msg('app.title');
    document
      .querySelector('meta[name="apple-mobile-web-app-title"]')
      ?.setAttribute('content', msg('app.shortName'));
    document
      .querySelector('link[rel="manifest"]')
      ?.setAttribute('href', `./manifest.${locale}.webmanifest`);
    const loading = root.querySelector('.boot');
    if (loading) loading.textContent = msg('boot.loading');
  }
  try {
    const [{ library, packs }, manifest] = await Promise.all([
      loadContent(baseUrl, locale),
      loadAssetManifest(baseUrl),
    ]);
    const assets = new Assets(manifest, baseUrl, locale);
    await assets.loadCues();
    const app = new App({
      root,
      baseUrl,
      buildId: meta('fluffy-build'),
      channel: FLUFFY_DEV ? 'dev' : meta('fluffy-channel') || 'release',
      library,
      packs,
      assets,
      storage,
      locale,
    });
    await app.start();
  } catch (error) {
    root.removeAttribute('aria-busy');
    const message = document.createElement('p');
    message.setAttribute('role', 'alert');
    message.textContent = msg('boot.failed');
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = msg('boot.retry');
    retry.addEventListener('click', () => location.reload());
    root.replaceChildren(message, retry);
    if (FLUFFY_DEV) console.error(error);
  }
}

void boot();
