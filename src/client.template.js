window.__ModuleLoader__.load({
  id: 'dsh-obsidian-ignis',
  factory: (require) => {
    const module = { exports: {} };
    const React = require('react');
    const h = React.createElement;

    /*__URL_HELPERS__*/
    /*__FRAME_HELPERS__*/
    /*__PANEL_HELPERS__*/

    const PACKAGE_ID = 'dsh-obsidian-ignis';
    const TAB_ID = PACKAGE_ID;
    const TAB_KIND = PACKAGE_ID;
    const TAB_TITLE = 'Obsidian';
    const STORAGE_KEY = 'dsh-obsidian-ignis.config';
    const STYLE_TEXT = '__IGNIS_CSS_PLACEHOLDER__';
    const INJECT = ['slots'];

    function readStoredConfig() {
      if (typeof window === 'undefined') return {};
      try {
        const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
        return value && typeof value === 'object' ? value : {};
      } catch (error) {
        return {};
      }
    }

    function saveStoredConfig(config) {
      if (typeof window === 'undefined') return;
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
          url: stringValue(config.url),
          vault: stringValue(config.vault)
        }));
      } catch (error) {
        // A restrictive storage policy must not block the panel.
      }
    }

    function IgnisIcon({ size = 18 }) {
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

    function FooterAction({ wide, open }) {
      return h('button', {
        type: 'button',
        className: 'ignis-footer-action' + (wide ? '' : ' ignis-footer-action--rail'),
        title: '在右侧工作区打开 Obsidian（Ignis）',
        'aria-label': '在右侧工作区打开 Obsidian（Ignis）',
        onClick: () => { try { open(); } catch (error) { /* no on-screen session */ } }
      }, h(IgnisIcon, { size: 16 }), wide ? h('span', { className: 'ignis-footer-label' }, 'Obsidian') : null);
    }

    function statusText(status) {
      if (status === 'loaded') return '浏览器已报告 iframe 载入；这不代表 Ignis 登录或编辑成功。';
      if (status === 'timeout') return '等待超时：可能未登录、被 CSP 阻止或网络不可达。';
      if (status === 'error') return 'iframe 报告载入错误；请在新标签页核对。';
      if (status === 'invalid') return 'Ignis 地址不可用。';
      return '正在载入 Ignis…';
    }

    function ObsidianPanel() {
      const controllerRef = React.useRef(null);
      if (!controllerRef.current) {
        controllerRef.current = createPanelController({
          document: window.document,
          initial: initialConfig({
            search: window.location.search,
            runtime: globalThis.__DSH_IGNIS_CONFIG__,
            stored: readStoredConfig()
          }),
          defaults: initialConfig({ search: '', runtime: {}, stored: {} })
        });
      }
      const controller = controllerRef.current;
      const snapshot = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot);
      const containerRef = React.useRef(null);
      const [settingsOpen, setSettingsOpen] = React.useState(false);
      const [draft, setDraft] = React.useState({ url: snapshot.config.url, vault: snapshot.config.vault });
      const [formError, setFormError] = React.useState('');

      React.useEffect(() => {
        controller.mount(containerRef.current);
        return () => controller.dispose();
      }, []);

      function update(field, event) {
        setDraft({ ...draft, [field]: event.target.value });
        setFormError('');
      }

      function save(event) {
        event.preventDefault();
        const result = controller.setConfig({ url: draft.url, vault: draft.vault });
        if (result.ok) {
          saveStoredConfig(result.config);
          setDraft(result.config);
          setSettingsOpen(false);
          setFormError('');
        } else {
          setFormError(result.error);
        }
      }

      function reset(event) {
        event.preventDefault();
        saveStoredConfig({});
        const next = controller.reset();
        setDraft(next);
        setSettingsOpen(false);
        setFormError('');
      }

      function reload() {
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
          h('span', { className: 'ignis-mode', title: '右侧工作区 · 直连 ' + DEFAULT_PUBLIC_URL }, '右侧工作区')),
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
            placeholder: DEFAULT_PUBLIC_URL,
            value: draft.url,
            onChange: (event) => update('url', event)
          })),
        h('label', { className: 'ignis-field' },
          h('span', null, '笔记库（留空跟随地址/默认）'),
          h('input', {
            type: 'text',
            placeholder: DEFAULT_VAULT,
            value: draft.vault,
            onChange: (event) => update('vault', event)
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
              h('span', null, '请在新标签页完成 Ignis/Authelia 登录后回到此面板；iframe 载入事件不代表登录成功。'),
              source.href ? h('a', { href: source.href, target: '_blank', rel: 'noopener noreferrer' }, '在新标签页打开') : null)
          : null));
    }

    function openObsidian(ctx) {
      const service = typeof ctx.get === 'function' ? ctx.get('sidebarRight') : ctx.sidebarRight;
      if (service && typeof service.openTab === 'function') service.openTab(TAB_KIND);
    }

    function apply(ctx) {
      ctx.inject(['sidebarRightTabs'], (inner) => {
        inner.effect(() => inner.sidebarRightTabs.register({
          id: TAB_ID,
          kind: TAB_KIND,
          keepMounted: true,
          title: () => TAB_TITLE,
          guide: [{
            id: TAB_ID,
            order: 20,
            title: () => TAB_TITLE,
            description: () => '在右侧工作区打开 Obsidian（Ignis），复用现有 https://ob.xbugs.site/ 登录。',
            icon: IgnisIcon
          }]
        }));
      });
      ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: TAB_ID
      }, ObsidianPanel));
      ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
        name: 'sidebar.footer.action',
        id: TAB_ID,
        inject: () => ({ open: () => openObsidian(ctx) })
      }, FooterAction));
    }

    module.exports = {
      name: PACKAGE_ID,
      inject: INJECT,
      apply
    };
    return module.exports;
  }
});