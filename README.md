# dsh-obsidian-ignis 0.2.10

0.2.10 支持通过主机同步配置，将指定的历史笔记地址精准迁移到当前设备的入口。打包前自动构建客户端，并支持 Cordis 4.2.0-alpha.3。


## 这是什么

DSH Web 右侧栏的 Obsidian/Ignis 面板：注册一个右栏 tab 类型和 `sidebar.right.pane.tab` 面板，用 iframe 嵌入同源网关提供的 Ignis/Obsidian 页面（默认取当前页面源 `https://<DSH 域名>/_ignis/`，vault `notes`；非 https 页面回退 `https://ignis.example/_ignis/`），复用该站点现有登录。

插件只做浏览器内的一层壳。Host 的 Config 发布可选迁移规则，`apply()` 为空，认证与网关服务均由外部部署承担。

## 0.2.8 变更（尚未发布）

- **默认地址改为同源推导**：面板默认指向 `window.location.origin + '/_ignis/'`，由部署网关根据当前站点和账号选择笔记库。非 https 页面（本地开发）回退 `https://ignis.example/_ignis/`。已保存的两个精确历史出厂地址会跟随当前源，自定义 URL 和 vault 不受影响。
- **源码迁到 TypeScript**：`src/url.ts`、`src/frame.ts`、`src/panel.ts`、`src/client.ts` 取代原 `.mjs`/`client.template.js`，由 `tsconfig.json` 做严格类型检查；`scripts/build.mjs` 改用 esbuild 打包并包进 `__ModuleLoader__` 工厂。生成客户端的设计与行为不变，但字节与 0.2.7 不同（0.2.7 的可复现比对只适用于 0.2.7），0.2.8 发布前需按“验证”一节重新做真机验收。
- **删除 `experimental/`**：两个历史未交付代理文件不再随仓库保留，`scripts/check.mjs` 与契约测试中对应的断言同步移除；交付边界不变（仍然只有客户端直连）。
- **删除失效的 footer 组件与 CSS**：footer 入口在 0.2.4 后已不再注册，遗留的 `FooterAction` 组件和 `.ignis-footer-*` 样式一并移除，`dist/client.js` 不再包含 footer 相关代码。
- **`verification.json` 更新**：改记 0.2.8 的工具链、测试统计与产物哈希；不再声称与已部署包逐字节相同。
- **`MAINTENANCE.md` 并入本文**（见“来源与维护”）。

## 部署前提

插件仅注册客户端面板，Host `apply()` 为空；安装本包不会部署反向代理或修复 Ignis 服务。默认入口必须已经由外部网关提供，并对首页、资源、API、文件和 WebSocket 统一执行当前站点认证与用户映射。

Ignis 的脚本并不原生支持子路径。网关可以将 `/_ignis/` 的页面导航引导至受同一登录保护的独立 HTTPS 根入口，或为资源、API、文件及 WebSocket 提供前缀兼容。部署方还需提供所使用 Obsidian 版本的 Ignis Electron 兼容层，并允许 DSH 页面嵌入该入口。安装本包和 iframe `load` 事件只验证面板入口，编辑器启动需另行现场验证。

本仓库不收录网关配置、认证材料或用户笔记。共享登录不等于取消鉴权，也不应让未认证请求访问 Vault。插件本身不转发 Cookie/Authorization，不修改安全响应头。

## 入口与生命周期

只注册原生右栏 tab 类型与 `sidebar.right.pane.tab` 面板，通过右栏“开始”页打开；不再注册 `sidebar.footer.action`，也不替换对话主界面。

`keepMounted` 保持收起、切换 tab、切换会话时的 iframe。关闭 tab 会卸载它。显式重新载入或有效地址改变时创建新 iframe，并用递增 generation 忽略旧导航的迟到事件。非法地址可以从设置恢复，错误层不破坏稳定的挂载容器。

iframe 保留 sandbox，不授予顶层导航。由于允许同源与脚本，部署方必须将同域 Ignis 视为受信任应用；这不是对恶意同源脚本的强隔离边界。

## 配置与旧默认迁移

URL 优先级：DSH 页面参数 `ignisUrl`、`globalThis.__DSH_IGNIS_CONFIG__.url`、浏览器保存设置、默认地址（当前页面源 `/_ignis/`，非 https 时用回退地址）。Vault 优先级：`ignisVault`、所选 URL 自带的 `vault`、runtime vault、保存的 vault、默认 `notes`。

已有的精确旧出厂值迁移继续生效。保存的 URL 等于 `https://legacy-ignis.example/` 或 `https://legacy-dsh.example/_ignis/` 时跟随当前默认地址；只有前者同时搭配旧试验库 `legacy-example-vault` 时，vault 才改为 `notes`。

部署方还可通过 Host-synced Config 指定允许迁移的 HTTPS 页面源和退役笔记入口（默认列表为空）。在对应插件的 `cordis.patch.yml` 条目设置以下配置，实际域名仅填写在自己的部署配置中。

```yaml
- id: dsh-obsidian-ignis
  config:
    migration:
      origins:
        - https://home.example.test
        - https://mac.example.test
        - https://work.example.test
      legacyUrls:
        - https://old-notes.example.test:8443/
        - https://old-device.example.test/
```

面板初始化时，仅当当前页面源在 `origins` 中、保存的 HTTPS 地址的源（含端口）及路径精确匹配 `legacyUrls` 时，才迁移到当前页面的 `/_ignis/`。已有 `vault`、`file` 和片段标识保留；包含其他查询项或自定义路径的地址保持原样。显式 `ignisUrl` 与 runtime URL 仍优先，其他页面源仍采用各自设置。自动迁移成功后仅保存新 URL，原有 vault 设置保留，临时 `ignisVault` 和 runtime 配置不写入浏览器存储。迁移规则由支持 volatile Config 同步的 DSH 主机提供，在面板初始化时读取。

表单显式 vault 优先于表单 URL 的 vault。生成 iframe 地址时保留其他参数、文件深链和哈希；不新增 `ignisFile` 接口。保存仅在配置校验成功后写入 localStorage，恢复默认会清空保存值。存储不可用时仍可导航。

## 源码、构建与验证

```sh
npm run typecheck   # tsc -p tsconfig.json，noEmit，只做类型检查
npm run build       # esbuild 打包 src/client.ts -> dist/client.js
npm test            # 先构建，再跑 node --test test/*.test.mjs
npm run check       # 清单、补丁、空 Host、TS-only 源码、产物标记与禁止项
npm pack
```

已有私有部署可在构建时通过 `DSH_IGNIS_BUILD_DEFAULTS` 保留过去发布的四个默认值。公开构建使用示例值；这组可选参数由部署方独立提供，且只包含 HTTPS 地址和旧试验库名称。

```sh
DSH_IGNIS_BUILD_DEFAULTS='{"fallbackUrl":"https://home.example.test/_ignis/","legacyObUrl":"https://notes.example.test/","legacyNasUrl":"https://old.example.test/_ignis/","legacyPrototypeVault":"old-vault"}' pnpm run build
```

打包私有部署时继续传入同一构建环境变量，确保自动构建和客户端注册标识沿用对应部署的发布流程。正常安装时使用 `package.json` 声明的 Schemastery 依赖。

源码职责：`src/url.ts` 只做 URL 校验与深链参数；`src/frame.ts` 是配置解析、iframe 与计时器的纯函数（DOM/计时器可注入）；`src/panel.ts` 是导航生命周期控制器，不依赖 React，可直接单测；`src/client.ts` 是 React 面板与 DSH 注册、导出 `name/inject/apply`；`src/client.css` 由构建注入 `STYLE_TEXT` 占位符。

构建链说明：`tsconfig.json` 只做类型检查（`noEmit`）；`scripts/build.mjs` 用 esbuild 把 `src/client.ts` 及其依赖打成 CJS（`react` 保持 external），再包进 `window.__ModuleLoader__.load({ id, factory })` 工厂，最后把 CSS 填入占位符。`dist/` 是生成物，不入 Git，但必须出现在发布 tarball 中。`tsconfig.json` 随 npm tarball（`npm pack`/`pnpm pack` 产物）发布，解包后的副本可直接运行 `node scripts/check.mjs` 复核交付边界；`build`/`typecheck` 需要 devDependencies。注意经 `publish-fork.sh` 处理的发布树会删除 `scripts`、把注册 id 改成 scope 名，**不能**用该 `check.mjs` 复核那种产物。重建 `dist/client.js` 请用 `pnpm install --frozen-lockfile` 固定 esbuild/TypeScript 版本：换版本会改变产物字节，使 `verification.json` 的哈希失效。

开发要求 Node **≥ 22.18**：测试直接 `import '../src/panel.ts'`，依赖 Node 原生类型剥离；运行时要求仍是 `node >= 22`。发布脚本若在没有 `node_modules` 的临时树里跑 `build`，必须先安装 devDependencies（esbuild、typescript），或在本树构建后以 `--skip-build` 打包——不要发布未经构建的旧 `dist/client.js`。

测试覆盖配置优先级、同源默认推导与回退、精确迁移与自定义值保护、HTTPS 和 sandbox 边界、深链保留、右栏注册/禁止重复 footer、挂载恢复、load/error/timeout 代次隔离、实际客户端模块（`src/client.ts`）的保存/重置和存储异常；`scripts/check.mjs` 额外校验 src 只含 TypeScript、产物不含 footer 残留。测试中的 `notes` 仅是字符串；Node 测试不连接 Vault、不读写笔记。

额外的真实 Host/SDK 检查可设置 `DSH_TARGET_BOOT`（见测试文件规定格式）和 `DSH_SLOTS_MODULE`；未提供目标环境时相应测试明确 skip。Node 测试、SDK 契约检查和资源字节匹配均不替代真实登录、WebSocket、编辑保存的在线验收。安装前仍需核对目标 Host 的实际 `__DSH_BOOT__.entries` 与 manifest inject id。

## 已发布产物（0.2.7，历史）

0.2.7 曾通过 scoped 包安装到 DSH Web profile。该版本由 `dsh-nas-stack/scripts/publish-fork.sh` 从 0.2.7 树打包，tarball 与仓库不是同一棵树，逐文件比对安装副本与「树 + 脚本」差异只有发布期变换：

| 发布包路径 | 来源 | 是否入库 |
| --- | --- | --- |
| `dist/client.js` | `node scripts/build.mjs` 产物（`.gitignore` 忽略 `dist/`） | 否，构建产物 |
| `src/`、`scripts/`、`lib/index.mjs`、`cordis.patch.yml`、`icon.svg`、`LICENSE`、`README.md` | 树中原样 | 是 |
| `client.js` | `dist/client.js` 外面包一层 `typeof window` guard（首行 `/* dsh-root-mirror:window-guard */`） | 否，发布期根镜像 |
| `index.js` | `export * from './lib/index.mjs'` 根镜像 | 否，发布期根镜像 |
| `dist/client.js` 注册行 | `id: 'dsh-obsidian-ignis'` → `id: '@deelin221/dsh-obsidian-ignis'`（+11 B），脚本只重打这一处注册 id | 否 |
| `cordis.patch.yml` | 行 `id:` 保持扁平（YAML 里 scoped 值要引号，`id` 留扁平），只有 `name:` 改成 scope 名 | 是，扁平 |
| `package.json` | name/version/publishConfig 重写，`scripts` 与 `@deepseek-ai/cordis` peer 删除，`react` peer 标 optional，`files`/`main`/`exports` 按 staging 重算 | 是，扁平 |

0.2.8 移除了 `client.template.js` 并按上述方式重写构建，生成客户端与 0.2.7 不再逐字节相同；上表只记录 0.2.7 的历史事实，0.2.8 发布前必须重新核对发布期变换（注册 id、CJS 工厂外壳、`typeof window` guard）是否仍适用。

## 版本范围

0.2.8 把源码迁到 TypeScript、换用 esbuild 构建，并把默认地址改为同源推导（旧 NAS 默认纳入迁移），产物字节与 0.2.7 不同；0.2.7 只是把仓库版本号对齐到已发布并已部署的包（生成客户端与 0.2.6 源码完全相同）；0.2.6 补齐标准 DSH 插件清单字段、仓库链接与专用图标，0.2.5 收录现部署客户端的同源默认、旧设置迁移、重复入口移除和提示文字。早期 0.2.3/0.2.4 修复 renderer/sidebar-right 依赖声明与 footer 槽位身份；footer 已按当前需求移除，右栏注册继续保留。

## 来源与维护

本私有仓库保留原始的原生 Git 历史。生产安装独立于本仓库；本仓库不部署、不改策略、不发布 npm 包。迁移时的源码提交为 `3deedf35f3c1663ec694efe2320a21021a90b259`。

ZZL 原创的 DSH/Ignis 集成采用 [MITNC-1.0](LICENSE)。第三方组件沿用各自的许可证。没有需要声明的外部上游 fork。0.2.5 源码包含当前已部署的客户端修正，已部署包的元数据仍是 0.2.4；0.2.7 之后源代码与本仓库对齐。

### Modern Web Guidance

- **security**：我保留 HTTPS、无顶层导航的 iframe sandbox 和无凭据转发的客户端边界，并明确同源脚本的信任限制。网关鉴权与安全响应头由部署方管理，包测试没有通过删除这些检查来适配新入口。

`ignis.example` 是示例地址。本地 HTTP 开发时请通过 `ignisUrl` 显式配置有效的 HTTPS Ignis 服务。
