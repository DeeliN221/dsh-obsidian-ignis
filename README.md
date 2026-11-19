# Obsidian Ignis DSH Web Client 原型

这是一个只包含浏览器侧代码的 DSH Web Client 原型。它提供一个侧栏入口和 `main` 面板，用来展示、保存并打开配置的 Ignis URL。

本目录是唯一写入范围：`/data/workspace/state/obsidian-ignis-dsh/candidate/client`。本原型没有 Host 半侧、Cordis patch、profile 修改、Vault 写入或生产安装步骤。

## 功能

- 通过 `dsh.client.platform: "web"` 和 `./client` 导出接入 DSH Web Client。
- 注册 `sidebar.panellist` 侧栏入口以及对应的 root `main` 面板。
- 通过 `URL` 和 `URLSearchParams` 构造链接，不接受 `javascript:`, `data:` 或 `file:` 等协议。
- 为笔记库链接附加 `vault` 查询参数，为当前文件链接附加 `vault` 和 `file` 查询参数；已有查询参数和 hash 会保留。
- 提供浏览器本地配置保存、顶层新标签页打开，以及可选的 iframe 兼容性试验。
- iframe 试验默认采用 sandbox，并且始终显示顶层打开回退。载入事件只表示浏览器报告了载入，不代表 CSP、Cookie、登录态或 WebSocket 已兼容。
- `pnpm run lint`、`pnpm run typecheck`、`pnpm run build` 均使用 Node.js 内置能力，不要求在生产 profile 安装依赖。

## 配置来源

面板会按以下顺序读取非空值：当前 DSH 页面查询参数、`globalThis.__DSH_IGNIS_CONFIG__`、浏览器 `localStorage`。

```js
globalThis.__DSH_IGNIS_CONFIG__ = {
  url: 'https://ignis.example/',
  vault: '我的笔记库',
  currentFile: 'Projects/今天.md'
}
```

也支持在 DSH 页面 URL 中预填：

- `ignisUrl`：Ignis 基础 URL。
- `ignisVault`：笔记库名称。
- `ignisFile`：当前文件路径。

面板中的保存按钮只写浏览器本地存储，不写 DSH Host profile。不要把用户名、密码或长期凭据放进 URL。

## URL 参数约定

当前 Ignis URL 参数是原型约定，尚未由 Ignis 服务端 API 文档确认：

- 笔记库：`<ignis-url>?vault=<encoded-vault>`。
- 当前文件：`<ignis-url>?vault=<encoded-vault>&file=<encoded-path>`。

如果 Ignis 实际使用不同的路由或参数名，需要在确认接口后调整 `src/url.mjs`，不会自动猜测服务端行为。

## 构建

```sh
pnpm run lint
pnpm run typecheck
pnpm run build
```

构建产物是 `dist/client.js`，它是 DSH 惰性 CJS 浏览器 bundle：执行脚本时只注册 `window.__ModuleLoader__.load(...)`，真正的模块副作用在 materialize 时发生。`package.json` 的 `exports["./client"]` 指向该产物。

`typecheck` 在没有 TypeScript 依赖的候选目录中执行 JavaScript 语法、manifest contract 和 URL contract 检查；它不是对 DSH Host 的运行时集成证明。

## 已知阻塞和未验证项

1. 当前 runtime 中没有找到 `@deepseek-ai/dsh-client-ui-slots` 包目录；已核对 `/app/runtime/node_modules/.pnpm` 及 layout consumer 的依赖链接。manifest 仍按现有 `dsh-task-center` 客户端约定声明该注入项，但完整 DSH 激活需要 Host 提供该 Slots 模块。
2. 当前没有已核实的 Ignis URL 路由/参数合同，因此 `vault` 与 `file` 是可替换的原型约定；不能据此宣称已连通真实 Ignis。
3. DSH 当前已核实的浏览器客户端 API 没有提供“当前 Obsidian 文件”的通用上下文来源。本原型通过配置、页面查询参数或面板输入接收当前文件，不会假设 `ctx` 内存在 Obsidian/Vault 服务。
4. iframe 的跨源行为无法仅由客户端判断。CSP `frame-ancestors`、Cookie `SameSite`、认证重定向和 WebSocket policy 都可能让嵌入失败；失败或空白时请使用面板显示的顶层 URL。
5. 本目录没有修改 DSH Host candidate、真实 Vault、`/data/dsh/profiles`、NAS 服务或生产 profile，也没有启动替代 Web server。

## 文件

- `package.json`：DSH Web manifest、导出和本地检查脚本。
- `src/client.template.js`：侧栏、面板、顶层链接和 iframe 实验入口。
- `src/url.mjs`：协议校验与 Ignis URL 参数构造。
- `src/client.css`：响应式、焦点、错误状态和 iframe 预览样式。
- `scripts/build.mjs`：将 URL helper 和 CSS 内联到 `dist/client.js`。
- `scripts/typecheck.mjs`：Node 语法、manifest 和 URL contract 检查。
- `scripts/lint.mjs`：客户端边界、可访问性入口和危险模式检查。
