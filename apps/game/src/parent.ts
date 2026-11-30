// «Родительский уголок» (T17): hold-to-enter gate plus a multiplication question; text-only (Q29).
import { importBackup, type BreakMinutes } from '@fluffy/game-session';
import type { App } from './app.js';
import { downloadText } from './app.js';
import { button, h } from './dom.js';
import { credits } from './credits.js';
import { displayName, LANG_TAG, LOCALES, msg, NATIVE_NAME } from './i18n/index.js';
import { packLocale } from './offline.js';

const HOLD_MS = 3000;

export function renderParentGate(app: App, close: () => HTMLElement): HTMLElement {
  const gate = (app.ui.gate as { a: number; b: number } | undefined) ?? null;
  if (gate) {
    const input = h('input', {
      type: 'text',
      inputmode: 'numeric',
      id: 'gate-answer',
      autocomplete: 'off',
      'data-key': 'gate-answer',
      'data-primary': '',
    });
    const error = h('p', { class: 'field-error', role: 'alert' });
    const check = async () => {
      if (Number(input.value.trim()) === gate.a * gate.b) {
        app.ui.gate = undefined;
        await app.setOverlay('parent');
      } else {
        error.textContent = msg('parent.gate.wrong');
        input.value = '';
        input.focus();
      }
    };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') void check();
    });
    return h(
      'div',
      { class: 'parent-gate' },
      close(),
      h('h2', null, app.labels('parent.enter').text),
      h('label', { for: 'gate-answer' }, msg('parent.gate.question', { a: gate.a, b: gate.b })),
      input,
      error,
      button({ label: msg('parent.gate.enter'), key: 'gate-ok', class: 'primary' }, check),
    );
  }
  const hold = h(
    'button',
    { type: 'button', class: 'hold primary', 'data-key': 'gate-hold', 'data-primary': '' },
    h('span', { class: 'hold-fill', 'aria-hidden': 'true' }),
    h('span', { class: 'label' }, app.labels('parent.hold').text),
  );
  let timer: number | undefined;
  const start = (event: Event) => {
    if (
      event instanceof KeyboardEvent &&
      (event.repeat || (event.key !== ' ' && event.key !== 'Enter'))
    )
      return;
    event.preventDefault();
    if (timer !== undefined) return;
    hold.classList.add('holding');
    timer = window.setTimeout(() => {
      timer = undefined;
      const random = new Uint8Array(2);
      crypto.getRandomValues(random);
      app.ui.gate = { a: 12 + (random[0]! % 88), b: 2 + (random[1]! % 8) };
      app.render();
    }, HOLD_MS);
  };
  const stop = () => {
    hold.classList.remove('holding');
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
  };
  hold.addEventListener('pointerdown', start);
  hold.addEventListener('keydown', start);
  for (const type of ['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur'])
    hold.addEventListener(type, stop);
  hold.addEventListener('contextmenu', (event) => event.preventDefault());
  return h(
    'div',
    { class: 'parent-gate' },
    close(),
    h('h2', null, app.labels('parent.enter').text),
    h('p', null, msg('parent.gate.hold')),
    hold,
  );
}

/** Offline pack names for parents; a translation's narration pack is named after its shared pack. */
function packName(id: string): string {
  const own = packLocale(id);
  if (own) return msg('parent.pack.voices', { pack: packName(id.slice(own.length + 1)) });
  const caseNo = /^case0*(\d+)$/.exec(id)?.[1];
  if (caseNo) return msg('parent.pack.case', { n: caseNo });
  if (id === 'shell') return msg('parent.pack.shell');
  if (id === 'prologue') return msg('parent.pack.prologue');
  if (id === 'cozy') return msg('parent.pack.cozy');
  return id;
}

export function renderParentCorner(app: App, close: () => HTMLElement): HTMLElement {
  const device = app.device;
  const section = (title: string, ...children: (Node | null)[]) =>
    h('section', { class: 'parent-section' }, h('h3', null, title), ...children);
  const volume = (key: 'narration' | 'music' | 'effects', label: string) => {
    const input = h('input', {
      type: 'range',
      min: 0,
      max: 100,
      step: 10,
      value: Math.round(device.volumes[key] * 100),
      'data-key': `pc-vol-${key}`,
    });
    input.addEventListener(
      'change',
      () =>
        void app.updateDevice((d) => {
          d.volumes[key] = Number(input.value) / 100;
        }),
    );
    return h('label', { class: 'setting' }, h('span', null, label), input);
  };
  const breaks: BreakMinutes[] = [0, 15, 20, 30, 45];
  const status = h(
    'p',
    { class: 'parent-status', role: 'status' },
    String(app.ui.parentStatus ?? ''),
  );
  const say = (text: string) => {
    app.ui.parentStatus = text;
    status.textContent = text;
  };
  const fileInput = h('input', {
    type: 'file',
    accept: 'application/json',
    id: 'backup-file',
    'data-key': 'backup-file',
  });
  const profiles = device.profiles.map((profile) => {
    const name = profile.name ? displayName(profile.name) : msg('parent.profile.noName');
    return h(
      'li',
      { class: 'parent-profile' },
      h('strong', null, name),
      h(
        'span',
        { class: 'progress', dataset: { profile: profile.id } },
        progressText(app, profile.id),
      ),
      h(
        'div',
        { class: 'row' },
        button(
          {
            label: msg('parent.profile.exportLabel', { name }),
            key: `pc-export-${profile.id}`,
            content: msg('parent.profile.export'),
          },
          async () => {
            const text = await exportProfile(app, profile.id);
            if (text) {
              downloadText(`fluffy-bureau-${name}.json`, text);
              say(msg('parent.profile.exported', { name }));
            } else say(msg('parent.profile.noSave'));
          },
        ),
        button(
          {
            label: msg('parent.profile.importLabel', { name }),
            key: `pc-import-${profile.id}`,
            content: msg('parent.profile.import'),
          },
          async () => {
            const file = fileInput.files?.[0];
            if (!file) {
              say(msg('parent.profile.chooseFile'));
              return;
            }
            if (file.size > 4 * 1024 * 1024) {
              say(msg('parent.profile.tooBig'));
              return;
            }
            if (!confirm(msg('parent.profile.importConfirm', { name }))) return;
            if (app.session?.profileId === profile.id) await app.closeSession();
            try {
              await importBackup(
                {
                  storage: app.storage,
                  profileId: profile.id,
                  library: app.library,
                  engineRevision: '17ed4bebd329',
                },
                await file.text(),
              );
              say(msg('parent.profile.imported', { name }));
            } catch (error) {
              say(
                msg('parent.profile.importFailed', {
                  error: error instanceof Error ? error.message : String(error),
                }),
              );
            }
            app.render();
          },
        ),
        button(
          {
            label: msg('parent.profile.resetLabel', { name }),
            key: `pc-reset-${profile.id}`,
            content: msg('parent.profile.reset'),
          },
          async () => {
            if (!confirm(msg('parent.profile.resetConfirm', { name }))) return;
            await app.resetProfile(profile.id);
            say(msg('parent.profile.resetDone', { name }));
          },
        ),
        button(
          {
            label: msg('parent.profile.deleteLabel', { name }),
            key: `pc-delete-${profile.id}`,
            content: msg('parent.profile.delete'),
          },
          async () => {
            if (!confirm(msg('parent.profile.deleteConfirm', { name }))) return;
            await app.deleteProfile(profile.id);
            say(msg('parent.profile.deleted', { name }));
          },
        ),
      ),
    );
  });
  const offline = app.offline.status;
  const offlineText =
    offline.state === 'ready'
      ? offline.update === 'installed-next-launch'
        ? msg('parent.offline.update')
        : offline.background
          ? msg('parent.offline.background')
          : msg('parent.offline.ready')
      : offline.state === 'installing'
        ? msg('parent.offline.installing', { done: offline.done, total: offline.total })
        : offline.state === 'unsupported'
          ? msg('parent.offline.unsupported', { reason: offline.reason })
          : offline.state === 'failed'
            ? msg('parent.offline.failed', { reason: offline.reason })
            : offline.state === 'missing'
              ? msg('parent.offline.missing')
              : msg('parent.offline.checking');
  void loadProgress(app);
  return h(
    'div',
    { class: 'parent-corner' },
    close(),
    h('h2', null, msg('parent.title')),
    status,
    section(
      msg('parent.language.title'),
      h(
        'div',
        { class: 'segmented', role: 'group', 'aria-label': msg('parent.language.title') },
        ...LOCALES.map((locale) =>
          button(
            {
              label: NATIVE_NAME[locale],
              key: `pc-lang-${locale}`,
              pressed: app.locale === locale,
              lang: LANG_TAG[locale],
            },
            () => app.setLanguage(locale),
          ),
        ),
      ),
      h('p', { class: 'note' }, msg('parent.language.note')),
    ),
    section(
      msg('parent.volume.title'),
      volume('narration', msg('parent.volume.voice')),
      volume('music', msg('parent.volume.music')),
      volume('effects', msg('parent.volume.effects')),
    ),
    section(
      msg('parent.break.title'),
      h('p', null, msg('parent.break.body')),
      h(
        'div',
        { class: 'segmented', role: 'group', 'aria-label': msg('parent.break.interval') },
        ...breaks.map((minutes) =>
          button(
            {
              label: minutes
                ? msg('parent.break.minutes', { n: minutes })
                : msg('parent.break.off'),
              key: `pc-break-${minutes}`,
              pressed: device.breakMinutes === minutes,
            },
            () => app.updateDevice((d) => void (d.breakMinutes = minutes)),
          ),
        ),
      ),
    ),
    section(
      msg('parent.profiles.title'),
      h('ul', { class: 'parent-profiles' }, ...profiles),
      h('label', { for: 'backup-file' }, msg('parent.profiles.file')),
      fileInput,
      h('p', { class: 'note' }, msg('parent.profiles.note')),
    ),
    section(
      msg('parent.offline.title'),
      h('p', { dataset: { testid: 'offline-status' } }, offlineText),
      app.offline.packs.length
        ? h(
            'ul',
            { class: 'offline-packs', dataset: { testid: 'offline-packs' } },
            ...app.offline.packs.map((pack) => {
              const stored = app.offline.installed.has(pack.id);
              const downloading = offline.state === 'ready' && offline.background?.pack === pack.id;
              return h(
                'li',
                {
                  dataset: {
                    pack: pack.id,
                    state: stored ? 'stored' : downloading ? 'downloading' : 'waiting',
                  },
                },
                msg('parent.offline.pack', {
                  pack: packName(pack.id),
                  mb: Math.max(1, Math.round(pack.bytes / 2 ** 20)),
                }),
                stored
                  ? msg('parent.offline.stored')
                  : downloading
                    ? msg('parent.offline.downloading')
                    : msg('parent.offline.waiting'),
              );
            }),
          )
        : null,
      button({ label: msg('parent.offline.install'), key: 'pc-install' }, async () => {
        say(msg('parent.offline.checkingInstall'));
        try {
          await app.offline.install();
          say(msg('parent.offline.done'));
        } catch (error) {
          say(
            msg('parent.offline.error', {
              error: error instanceof Error ? error.message : String(error),
            }),
          );
        }
        app.render();
      }),
    ),
    section(
      msg('parent.credits.title'),
      h(
        'ul',
        { class: 'credits' },
        ...credits().map((item) =>
          h('li', null, h('strong', null, item.name), ` — ${item.detail}`),
        ),
      ),
      h('p', { class: 'note' }, msg('parent.credits.privacy')),
    ),
  );
}

async function exportProfile(app: App, profileId: string): Promise<string | null> {
  if (app.session?.profileId === profileId) {
    try {
      return await app.session.exportBackup();
    } catch {
      return null;
    }
  }
  const history = await app.storage.read({ gameId: 'fluffy-bureau', profileId });
  return history.current?.payload ?? null;
}

const progressCache = new Map<string, string>();
function progressText(_app: App, profileId: string): string {
  return progressCache.get(profileId) ?? '…';
}

async function loadProgress(app: App): Promise<void> {
  for (const profile of app.device.profiles) {
    const history = await app.storage.read({ gameId: 'fluffy-bureau', profileId: profile.id });
    let text = msg('parent.progress.none');
    if (history.current) {
      try {
        const envelope = JSON.parse(history.current.payload) as {
          state: {
            world: {
              resources: Record<
                string,
                { completed?: string[]; buttons?: number; hearts?: number }
              >;
            };
          };
        };
        const state = envelope.state.world.resources['aegis.runtime.state'];
        const done = state?.completed ?? [];
        const names = done.map((id) => {
          if (id === 'prologue') return msg('parent.progress.prologue');
          const match = /^case0*(\d+)-l(\d)$/.exec(id);
          return match ? msg('parent.progress.case', { n: match[1]!, level: match[2]! }) : id;
        });
        text = `${names.length ? msg('parent.progress.done', { list: names.join(', ') }) : msg('parent.progress.started')} ${msg('parent.progress.wallet', { buttons: state?.buttons ?? 0, hearts: state?.hearts ?? 0 })}`;
      } catch {
        text = msg('parent.progress.unreadable');
      }
    }
    if (progressCache.get(profile.id) !== text) {
      progressCache.set(profile.id, text);
      const node = app.root.querySelector(`[data-profile="${profile.id}"]`);
      if (node) node.textContent = text;
    }
  }
}
