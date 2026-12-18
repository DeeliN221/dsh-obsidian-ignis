/**
 * DSH Web client entry for the Obsidian/Ignis right-sidebar panel.
 *
 * This module is the whole browser bundle. scripts/build.mjs bundles it with
 * esbuild into dist/client.js and wraps the CJS output in the DSH lazy
 * __ModuleLoader__ factory, so `react` stays an external require and the CSS is
 * injected by replacing the style placeholder with src/client.css.
 */
import * as React from 'react';
import { createPanelController } from './panel.ts';
import { DEFAULT_VAULT, initialConfig, resolveInitialConfig } from './frame.ts';
import { stringValue } from './url.ts';
import type { IgnisConfig, MigrationConfig, SavedUrlMigration, StoredConfig } from './frame.ts';
import type { ConfigInput, PanelStatus } from './panel.ts';

declare global {
  // eslint-disable-next-line no-var
  var __DSH_IGNIS_CONFIG__: ConfigInput | undefined;
}

const PACKAGE_ID = 'dsh-obsidian-ignis';
const TAB_ID = PACKAGE_ID;
const TAB_KIND = PACKAGE_ID;
const TAB_TITLE = 'Obsidian';
const STORAGE_KEY = 'dsh-obsidian-ignis.config';
const STYLE_TEXT = '__IGNIS_CSS_PLACEHOLDER__';
const INJECT = ['slots'];

type CreateElement = (type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]) => React.ReactElement;
const h = React.createElement as unknown as CreateElement;

/** The browser receives the Host's volatile migration reference in apply(). */
interface SyncedConfig {
  migration?: { get: () => MigrationConfig | undefined };
}

interface PanelRegistration {
  id: string;
  kind: string;
  keepMounted: boolean;
  title: () => string;
  guide: Array<{
    id: string;
    order: number;
    title: () => string;
    description: () => string;
    icon: unknown;
  }>;
}

interface InjectedServices {
  effect(callback: () => unknown): void;
  sidebarRightTabs: {
    register(registration: PanelRegistration): unknown;
  };
}

interface PanelSlots {
  inject(name: string, callback: () => void): void;
  register(options: { name: string; key: string }, component: unknown): unknown;
}

interface DshPanelContext {
  inject(names: string[], callback: (inner: InjectedServices) => void): void;
  slots: PanelSlots;
}

function readStoredConfig(): StoredConfig {
  if (typeof window === 'undefined') return {};
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
    return value && typeof value === 'object' ? value as StoredConfig : {};
  } catch {
    return {};
  }
}

function saveStoredConfig(config: ConfigInput): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
      url: stringValue(config.url),
      vault: stringValue(config.vault)
    }));
  } catch {
    // A restrictive storage policy must not block the panel.
  }
}

function IgnisIcon({ size = 18 }: { size?: number }): React.ReactElement {
  return h('svg', {
    'data-dsh-panel-entry': PACKAGE_ID,
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true
  },
  h('path', { d: 'M5 4.5h10l4 4v11H5z' }),
  h('path', { d: 'M15 4.5v4h4M8 13h8M8 16.5h5' }));
}

function statusText(status: PanelStatus): string {
  if (status === 'loaded') return '如内容未显示，请点击重新载入。';
  if (status === 'timeout') return '加载较慢，请重新载入或在新标签页打开。';
  if (status === 'error') return '暂时无法载入，请重新载入或在新标签页打开。';
  if (status === 'invalid') return 'Ignis 地址不可用。';
  return '正在载入 Ignis…';
}

function ObsidianPanel({ migration }: { migration?: MigrationConfig }): React.ReactElement {
  const controllerRef = React.useRef<ReturnType<typeof createPanelController> | null>(null);
  const pendingMigration = React.useRef<SavedUrlMigration | undefined>(undefined);
  if (!controllerRef.current) {
    const selection = resolveInitialConfig({
      search: window.location.search,
      origin: window.location.origin,
      runtime: globalThis.__DSH_IGNIS_CONFIG__,
      stored: readStoredConfig(),
      migration
    });
    pendingMigration.current = selection.savedUrlMigration;
    controllerRef.current = createPanelController({
      document: window.document,
      initial: selection.config,
      defaults: initialConfig({ search: '', origin: window.location.origin, runtime: {}, stored: {} })
    });
  }
  const controller = controllerRef.current;
  const snapshot = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [draft, setDraft] = React.useState<IgnisConfig>({ url: snapshot.config.url, vault: snapshot.config.vault });
  const [formError, setFormError] = React.useState('');

  React.useEffect(() => {
    const update = pendingMigration.current;
    pendingMigration.current = undefined;
    if (update) {
      const stored = readStoredConfig();
      // Another tab may have saved a new URL while the panel was mounting.
      if (stringValue(stored.url) === update.previousUrl) {
        saveStoredConfig({ ...stored, url: update.url });
      }
    }
    controller.mount(containerRef.current);
    return () => controller.dispose();
  }, []);

  function update(field: 'url' | 'vault', event: React.ChangeEvent<HTMLInputElement>): void {
    setDraft({ ...draft, [field]: event.target.value });
    setFormError('');
  }

  function save(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const result = controller.setConfig({ url: draft.url, vault: draft.vault });
    if (result.ok) {
      saveStoredConfig(result.config);
      setDraft(result.config);
      setSettingsOpen(false);
      setFormError('');
    } else {
      setFormError(result.error || '未知错误。');
    }
  }

  function reset(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    saveStoredConfig({});
    const next = controller.reset();
    setDraft(next);
    setSettingsOpen(false);
    setFormError('');
  }

  function reload(): void {
    controller.reload();
  }

  const source = snapshot.source;
  const error = snapshot.error;
  const status = snapshot.status;
  const label = statusText(status);

  return h('section', {
    className: 'ignis-panel',
    'data-dsh-obsidian-panel': '1',
    'data-ignis-generation': String(snapshot.generation)
  },
  h('style', null, STYLE_TEXT),
  h('header', { className: 'ignis-toolbar' },
    h('div', { className: 'ignis-title' },
      h('span', { className: 'ignis-mark' }, h(IgnisIcon, { size: 16 })),
      h('span', { className: 'ignis-name' }, 'Obsidian'),
      h('span', { className: 'ignis-mode', title: '右侧工作区 · 直连 ' + snapshot.config.url }, '右侧工作区')),
    h('div', { className: 'ignis-actions' },
      h('button', {
        type: 'button',
        className: 'ignis-button',
        onClick: reload,
        'aria-label': '重新载入 Obsidian'
      }, '重新载入'),
      source.href ? h('a', {
        className: 'ignis-button ignis-link',
        href: source.href,
        target: '_blank',
        rel: 'noopener noreferrer',
        'aria-label': '在新标签页打开 Ignis'
      }, '新标签打开') : null,
      h('button', {
        type: 'button',
        className: 'ignis-button',
        'aria-expanded': settingsOpen ? 'true' : 'false',
        onClick: () => setSettingsOpen(!settingsOpen)
      }, '设置'))),
  settingsOpen ? h('form', { className: 'ignis-settings', onSubmit: save },
    h('label', { className: 'ignis-field' },
      h('span', null, 'Ignis 地址（仅 https）'),
      h('input', {
        type: 'url',
        inputMode: 'url',
        autoComplete: 'url',
        spellCheck: false,
        placeholder: snapshot.config.url,
        value: draft.url,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => update('url', event)
      })),
    h('label', { className: 'ignis-field' },
      h('span', null, '笔记库（留空跟随地址/默认）'),
      h('input', {
        type: 'text',
        placeholder: DEFAULT_VAULT,
        value: draft.vault,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => update('vault', event)
      })),
    formError ? h('p', { className: 'ignis-form-error', role: 'alert' }, formError) : null,
    h('div', { className: 'ignis-settings-actions' },
      h('button', { type: 'submit', className: 'ignis-button ignis-button--primary' }, '保存并载入'),
      h('button', { type: 'button', className: 'ignis-button', onClick: reset }, '恢复默认'))) : null,
  h('div', { className: 'ignis-frame-wrap' },
    h('div', {
      className: 'ignis-frame-container' + (error ? ' ignis-frame-container--hidden' : ''),
      ref: containerRef
    }),
    error ? h('div', { className: 'ignis-error', role: 'alert' },
      h('h2', null, 'Ignis 地址不可用'),
      h('p', null, error)) : null,
    !error ? h('p', { className: 'ignis-status', role: 'status', title: label }, label) : null,
    !error && (status === 'timeout' || status === 'error')
      ? h('div', { className: 'ignis-hint', role: 'status' },
          h('span', null, '使用当前 DSH 登录。若仍无法显示，可在新标签页打开以检查连接。'),
          source.href ? h('a', { href: source.href, target: '_blank', rel: 'noopener noreferrer' }, '在新标签页打开') : null)
      : null));
}

export const name = PACKAGE_ID;

export const inject = INJECT;

export function apply(ctx: DshPanelContext, config?: SyncedConfig): void {
  ctx.inject(['sidebarRightTabs'], (inner) => {
    inner.effect(() => {
      inner.sidebarRightTabs.register({
        id: TAB_ID,
        kind: TAB_KIND,
        keepMounted: true,
        title: () => TAB_TITLE,
        guide: [{
          id: TAB_ID,
          order: 20,
          title: () => TAB_TITLE,
          description: () => '在右侧打开 Obsidian，使用当前 DSH 登录。',
          icon: IgnisIcon
        }]
      });
    });
  });
  ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: TAB_ID
  }, () => h(ObsidianPanel, { migration: config?.migration?.get?.() })));
}
