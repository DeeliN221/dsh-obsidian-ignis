window.__ModuleLoader__.load({
  id: 'obsidian-ignis-dsh',
  factory: (require) => {
    const module = { exports: {} };
    const React = require('react');
    const h = React.createElement;

    /*__URL_HELPERS__*/

    const PACKAGE_ID = 'obsidian-ignis-dsh';
    const STORAGE_KEY = 'obsidian-ignis-dsh.config';
    const RUNTIME_CONFIG_KEY = '__DSH_IGNIS_CONFIG__';
    const STYLE_TEXT = '__IGNIS_CSS_PLACEHOLDER__';
    const INJECT = ['slots'];

    function errorMessage(error) {
      if (error instanceof Error && error.message) return error.message;
      return typeof error === 'string' && error ? error : '未知错误。';
    }

    function stringValue(value) {
      return typeof value === 'string' ? value.trim() : '';
    }

    function objectValue(value) {
      return value && typeof value === 'object' ? value : {};
    }

    function firstValue(...values) {
      return values.map(stringValue).find(Boolean) || '';
    }

    function readStoredConfig() {
      if (typeof window === 'undefined') return {};
      try {
        const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
        return objectValue(value);
      } catch {
        return {};
      }
    }

    function readInitialConfig() {
      const stored = readStoredConfig();
      const runtime = objectValue(typeof globalThis === 'undefined' ? undefined : globalThis[RUNTIME_CONFIG_KEY]);
      const query = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search);
      return {
        url: firstValue(query.get('ignisUrl'), runtime.url, stored.url),
        vault: firstValue(query.get('ignisVault'), runtime.vault, stored.vault),
        currentFile: firstValue(query.get('ignisFile'), runtime.currentFile, stored.currentFile)
      };
    }

    function saveConfig(config) {
      if (typeof window === 'undefined') return;
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
          url: stringValue(config.url),
          vault: stringValue(config.vault),
          currentFile: stringValue(config.currentFile)
        }));
      } catch {
        // Private browsing or a restrictive storage policy should not block links.
      }
    }

    function targetUrls(config) {
      const url = stringValue(config.url);
      if (!url) {
        return {
          libraryUrl: '',
          fileUrl: '',
          error: '请先填写 Ignis URL。',
          urlError: '请先填写 Ignis URL。',
          fileError: ''
        };
      }

      let libraryUrl;
      try {
        libraryUrl = buildIgnisUrl(url, { vault: config.vault, target: 'library' });
      } catch (error) {
        return { libraryUrl: '', fileUrl: '', error: errorMessage(error), urlError: errorMessage(error), fileError: '' };
      }

      const currentFile = stringValue(config.currentFile);
      if (!currentFile) {
        return { libraryUrl, fileUrl: '', error: '', urlError: '', fileError: '' };
      }

      try {
        return {
          libraryUrl,
          fileUrl: buildIgnisUrl(url, { vault: config.vault, currentFile, target: 'file' }),
          error: '',
          urlError: '',
          fileError: ''
        };
      } catch (error) {
        return { libraryUrl, fileUrl: '', error: errorMessage(error), urlError: '', fileError: errorMessage(error) };
      }
    }

    function PanelLink({ href, children, primary = false }) {
      if (!href) return null;
      return h('a', {
        className: `ignis-link${primary ? ' ignis-link--primary' : ''}`,
        href,
        target: '_blank',
        rel: 'noopener noreferrer'
      }, children);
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
        'aria-hidden': true
      },
      h('path', { d: 'M5 4.5h10l4 4v11H5z' }),
      h('path', { d: 'M15 4.5v4h4M8 13h8M8 16.5h5' }));
    }

    class PanelBoundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { error: '' };
      }

      static getDerivedStateFromError(error) {
        return { error: errorMessage(error) };
      }

      render() {
        if (this.state.error) {
          return h('section', { className: 'ignis-card ignis-message--error', role: 'alert' },
            h('h2', null, 'Ignis 面板无法显示'),
            h('p', null, this.state.error));
        }
        return this.props.children;
      }
    }

    function IgnisPanel() {
      const [draft, setDraft] = React.useState(readInitialConfig);
      const [status, setStatus] = React.useState({ kind: '', message: '' });
      const [previewTarget, setPreviewTarget] = React.useState('library');
      const [frameOpen, setFrameOpen] = React.useState(false);
      const [frameUrl, setFrameUrl] = React.useState('');
      const [frameState, setFrameState] = React.useState('idle');
      const frameTimer = React.useRef(null);
      const urlInput = React.useRef(null);
      const targets = React.useMemo(() => targetUrls(draft), [draft]);
      const effectivePreviewTarget = previewTarget === 'file' && targets.fileUrl ? 'file' : 'library';
      const previewUrl = effectivePreviewTarget === 'file' ? targets.fileUrl : targets.libraryUrl;

      React.useEffect(() => () => {
        if (frameTimer.current !== null && typeof window !== 'undefined') window.clearTimeout(frameTimer.current);
      }, []);

      React.useEffect(() => {
        if (!frameOpen || !frameUrl || typeof window === 'undefined') return undefined;
        if (frameTimer.current !== null) window.clearTimeout(frameTimer.current);
        frameTimer.current = window.setTimeout(() => setFrameState('timeout'), 8000);
        return () => {
          if (frameTimer.current !== null) window.clearTimeout(frameTimer.current);
          frameTimer.current = null;
        };
      }, [frameOpen, frameUrl]);

      function update(field, event) {
        setDraft((current) => ({ ...current, [field]: event.target.value }));
        setStatus({ kind: '', message: '' });
      }

      function save(event) {
        event.preventDefault();
        try {
          parseIgnisUrl(draft.url);
          const next = {
            url: stringValue(draft.url),
            vault: stringValue(draft.vault),
            currentFile: stringValue(draft.currentFile)
          };
          saveConfig(next);
          setDraft(next);
          setStatus({ kind: 'success', message: '配置已保存到当前浏览器；不会写入 DSH Host profile。' });
        } catch (error) {
          setStatus({ kind: 'error', message: errorMessage(error) });
          urlInput.current?.focus();
        }
      }

      function startFrame() {
        if (!previewUrl) {
          setStatus({ kind: 'error', message: targets.error || '当前预览目标还没有可用 URL。' });
          return;
        }
        setFrameUrl(previewUrl);
        setFrameState('loading');
        setFrameOpen(true);
      }

      function frameLoaded() {
        if (frameTimer.current !== null && typeof window !== 'undefined') window.clearTimeout(frameTimer.current);
        frameTimer.current = null;
        setFrameState('loaded');
      }

      function frameFailed() {
        if (frameTimer.current !== null && typeof window !== 'undefined') window.clearTimeout(frameTimer.current);
        frameTimer.current = null;
        setFrameState('error');
      }

      const frameStatus = frameState === 'loaded'
        ? '浏览器已报告 iframe 载入；这不代表 CSP、Cookie、登录态或 WebSocket 已兼容。'
        : frameState === 'timeout'
          ? 'iframe 在等待时间内没有完成载入；请使用下方顶层打开回退。'
          : frameState === 'error'
            ? '浏览器报告 iframe 载入失败；请使用下方顶层打开回退。'
            : '正在等待浏览器报告 iframe 载入结果。';

      return h('article', { className: 'ignis-panel', 'data-dsh-ignis-panel': '1' },
        h('style', null, STYLE_TEXT),
        h('div', { className: 'ignis-shell' },
          h('header', { className: 'ignis-header' },
            h('h2', null, 'Obsidian Ignis'),
            h('p', { className: 'ignis-muted' }, '从 DSH Web 面板打开配置的 Ignis 笔记库或当前文件。')),
          h('section', { className: 'ignis-card', 'aria-labelledby': 'ignis-config-title' },
            h('h3', { id: 'ignis-config-title' }, '连接配置'),
            h('form', { className: 'ignis-form', 'aria-labelledby': 'ignis-config-title', onSubmit: save },
              h('div', { className: 'ignis-fields' },
                h('div', { className: 'ignis-field' },
                  h('label', { htmlFor: 'ignis-url' }, 'Ignis URL'),
                  h('input', {
                    id: 'ignis-url',
                    name: 'ignis-url',
                    type: 'url',
                    inputMode: 'url',
                    autoComplete: 'url',
                    autoCorrect: 'off',
                    autoCapitalize: 'none',
                    spellCheck: false,
                    ref: urlInput,
                    required: true,
                    value: draft.url,
                    'aria-invalid': Boolean(targets.urlError),
                    'aria-describedby': targets.urlError ? 'ignis-url-help ignis-url-error' : 'ignis-url-help',
                    onChange: (event) => update('url', event)
                  }),
                  h('p', { className: 'ignis-help', id: 'ignis-url-help' }, '只接受 http:// 或 https://；请不要在 URL 中放用户名或密码。'),
                  targets.urlError ? h('p', { className: 'ignis-help ignis-frame-status--error', id: 'ignis-url-error' }, targets.urlError) : null),
                h('div', { className: 'ignis-field' },
                  h('label', { htmlFor: 'ignis-vault' }, '笔记库名称（可选）'),
                  h('input', {
                    id: 'ignis-vault',
                    name: 'ignis-vault',
                    type: 'text',
                    value: draft.vault,
                    'aria-describedby': 'ignis-vault-help',
                    onChange: (event) => update('vault', event)
                  }),
                  h('p', { className: 'ignis-help', id: 'ignis-vault-help' }, '会作为 vault 查询参数传给 Ignis；留空则不附加。')),
                h('div', { className: 'ignis-field' },
                  h('label', { htmlFor: 'ignis-file' }, '当前文件路径（可选）'),
                  h('input', {
                    id: 'ignis-file',
                    name: 'ignis-file',
                    type: 'text',
                    value: draft.currentFile,
                    'aria-describedby': 'ignis-file-help',
                    onChange: (event) => update('currentFile', event)
                  }),
                  h('p', { className: 'ignis-help', id: 'ignis-file-help' }, '例如 Projects/读书笔记.md；会作为 file 查询参数传给 Ignis。'))),
              targets.error ? h('p', { className: 'ignis-message ignis-message--error' }, targets.error) : null,
              status.message ? h('p', {
                className: `ignis-message ignis-message--${status.kind === 'error' ? 'error' : 'success'}`,
                role: status.kind === 'error' ? 'alert' : 'status',
                'aria-live': status.kind === 'error' ? 'assertive' : 'polite'
              }, status.message) : null,
              h('div', { className: 'ignis-actions' },
                h('button', { className: 'ignis-button ignis-button--primary', type: 'submit' }, '保存配置')))),
          h('section', { className: 'ignis-card', 'aria-labelledby': 'ignis-open-title' },
            h('h3', { id: 'ignis-open-title' }, '顶层打开'),
            h('p', { className: 'ignis-muted' }, '顶层链接是可靠回退；它不要求 Ignis 允许被 iframe 嵌入。'),
            h('dl', { className: 'ignis-targets' },
              h('div', { className: 'ignis-target' },
                h('dt', null, '笔记库 URL'),
                h('dd', null, targets.libraryUrl ? h('code', null, targets.libraryUrl) : h('span', { className: 'ignis-muted' }, '填写并校验 Ignis URL 后生成'))),
              h('div', { className: 'ignis-target' },
                h('dt', null, '当前文件 URL'),
                h('dd', null, targets.fileUrl ? h('code', null, targets.fileUrl) : h('span', { className: 'ignis-muted' }, '填写当前文件路径后生成')))),
            h('div', { className: 'ignis-actions' },
              h(PanelLink, { href: targets.libraryUrl, primary: true }, '顶层打开笔记库'),
              targets.fileUrl ? h(PanelLink, { href: targets.fileUrl }, '顶层打开当前文件') : null)),
          h('section', { className: 'ignis-card', 'aria-labelledby': 'ignis-frame-title' },
            h('h3', { id: 'ignis-frame-title' }, 'iframe 兼容性试验'),
            h('p', { className: 'ignis-muted' }, '这是可选试验，不代表 Ignis 的 CSP、Cookie、登录态或 WebSocket 已支持嵌入。'),
            h('div', { className: 'ignis-preview-actions' },
              h('div', { className: 'ignis-field' },
                h('label', { htmlFor: 'ignis-preview-target' }, '试验目标'),
                h('select', {
                  id: 'ignis-preview-target',
                  name: 'ignis-preview-target',
                  value: effectivePreviewTarget,
                  onChange: (event) => setPreviewTarget(event.target.value)
                },
                h('option', { value: 'library' }, '笔记库'),
                targets.fileUrl ? h('option', { value: 'file' }, '当前文件') : null)),
              h('button', {
                className: 'ignis-button',
                type: 'button',
                disabled: !previewUrl,
                onClick: startFrame
              }, '在面板内尝试 iframe'),
              h(PanelLink, { href: previewUrl }, '顶层打开当前试验目标')),
            frameOpen && frameUrl ? h('div', { className: 'ignis-frame-wrap' },
              h('p', {
                className: `ignis-frame-status${frameState === 'error' || frameState === 'timeout' ? ' ignis-frame-status--error' : ''}`,
                role: frameState === 'error' || frameState === 'timeout' ? 'alert' : 'status',
                'aria-live': 'polite'
              }, frameStatus),
              h('iframe', {
                className: 'ignis-frame',
                title: `Ignis ${effectivePreviewTarget === 'file' ? '当前文件' : '笔记库'}嵌入预览`,
                src: frameUrl,
                width: '100%',
                height: 560,
                loading: 'lazy',
                referrerPolicy: 'no-referrer',
                sandbox: 'allow-forms allow-modals allow-popups allow-scripts',
                onLoad: frameLoaded,
                onError: frameFailed
              }),
              h('p', { className: 'ignis-frame-note' }, 'iframe 没有可可靠读取跨源 CSP、Cookie 或 WebSocket 状态；空白、登录失败或实时功能异常时，请使用顶层打开。'),
              h('div', { className: 'ignis-frame-actions' },
                h(PanelLink, { href: frameUrl, primary: true }, '回退：顶层打开此 URL'),
                h('span', { className: 'ignis-frame-url' }, frameUrl))) : null)));
    }

    function apply(ctx) {
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PACKAGE_ID,
        inject: () => ({ ctx })
      }, ({ ctx: panelContext }) => h(PanelBoundary, null, h(IgnisPanel, { ctx: panelContext }))));
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PACKAGE_ID,
        order: 12,
        label: () => 'Ignis'
      }, IgnisIcon));
    }

    module.exports = {
      name: PACKAGE_ID,
      inject: INJECT,
      apply,
      __test: { parseIgnisUrl, buildIgnisUrl, targetUrls }
    };
    return module.exports;
  }
});
