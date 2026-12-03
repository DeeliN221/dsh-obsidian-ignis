# dsh-obsidian-ignis 0.2.7

仓库：[DeeliN221/dsh-obsidian-ignis](https://github.com/DeeliN221/dsh-obsidian-ignis)。安装：`dsh plugin --profile web add ./dsh-obsidian-ignis-0.2.7.tgz`（Release 产物），或从 GitHub Packages 装私有 scope 包 `@deelin221/dsh-obsidian-ignis@0.2.7`。

DSH Web 右侧栏的 Obsidian/Ignis 面板。此版本将当前实例的客户端热补丁纳入源码版本：移除左侧底部重复入口，默认通过 `https://dsh.nas.xbugs.site/_ignis/` 打开 `notes`，使用该站点现有登录。

0.2.7 是**已经发布并在运行**的版本：home 的两台 DSH 实例（`profiles/web`）装的都是 `@deelin221/dsh-obsidian-ignis@0.2.7`；本仓库在 0.2.6 源码之上只对齐了版本号，生成客户端字节与发布包一致（见下）。默认地址是当前维护实例的部署地址，不会自动适配另一台 DSH；其他实例应显式设置 HTTPS 地址与 vault。

## 部署前提

插件仅注册客户端面板，Host `apply()` 为空；安装本包不会部署反向代理或修复 Ignis 服务。默认入口必须已经由外部网关提供，并对首页、资源、API、文件和 WebSocket 统一执行当前站点认证与用户映射。

Ignis 的脚本并不原生支持子路径。外部部署还需负责资源、API、文件及 WebSocket 的前缀兼容，以及所使用 Obsidian 版本的 Ignis Electron 兼容层。当前部署的启动兼容修复由外部 Ignis 脚本承担，**不包含在这个 DSH 面板包里**。不能把单纯安装本包或收到 iframe `load` 当作编辑器启动成功。

本仓库不收录网关配置、认证材料或用户笔记。共享登录不等于取消鉴权，也不应让未认证请求访问 Vault。插件本身不转发 Cookie/Authorization，不修改安全响应头；`experimental/` 仅保留历史未交付实验，未被生产代码导入且不进入 npm 包。

## 入口与生命周期

只注册原生右栏 tab 类型与 `sidebar.right.pane.tab` 面板，通过右栏“开始”页打开；不再注册 `sidebar.footer.action`，也不替换对话主界面。

`keepMounted` 保持收起、切换 tab、切换会话时的 iframe。关闭 tab 会卸载它。显式重新载入或有效地址改变时创建新 iframe，并用递增 generation 忽略旧导航的迟到事件。非法地址可以从设置恢复，错误层不破坏稳定的挂载容器。

iframe 保留 sandbox，不授予顶层导航。由于允许同源与脚本，部署方必须将同域 Ignis 视为受信任应用；这不是对恶意同源脚本的强隔离边界。

## 配置与旧默认迁移

URL 优先级：DSH 页面参数 `ignisUrl`、`globalThis.__DSH_IGNIS_CONFIG__.url`、浏览器保存设置、默认地址。Vault 优先级：`ignisVault`、所选 URL 自带的 `vault`、runtime vault、保存的 vault、默认 `notes`。

只处理精确的旧出厂值：保存的 URL 等于 `https://ob.xbugs.site/` 时改用新默认地址；只有该 URL 同时搭配旧试验库 `zz-tasknotes-p1-20261119` 时，vault 才改为 `notes`。自定义 vault 保留；不同 URL、路径、查询和哈希不匹配这个迁移条件；显式 query/runtime 设置仍优先。

表单显式 vault 优先于表单 URL 的 vault。生成 iframe 地址时保留其他参数、文件深链和哈希；不新增 `ignisFile` 接口。保存仅在配置校验成功后写入 localStorage，恢复默认会清空保存值。存储不可用时仍可导航。

## 构建与验证

```sh
npm run build
npm run check
npm test
npm pack
```

构建只拼接受控源码，不注入包版本，因此此版本的生成客户端应与整合时的生产客户端字节相同。`dist/` 是生成物，不入 Git，但必须出现在发布 tarball 中。发布或安装前先构建并验证包内容。

## 已发布产物（0.2.7）

本仓库发布到 GitHub Packages 的私有 scope 包由 `dsh-nas-stack/scripts/publish-fork.sh` 从本树打包，tarball 与本仓库不是同一棵树。逐文件比对 `@deelin221/dsh-obsidian-ignis@0.2.7` 的安装副本与「本树 + 该脚本」，差异只有发布期变换：

| 发布包路径 | 来源 | 是否入库 |
| --- | --- | --- |
| `dist/client.js` | `node scripts/build.mjs` 产物（`.gitignore` 忽略 `dist/`） | 否，构建产物 |
| `src/`、`scripts/`、`lib/index.mjs`、`cordis.patch.yml`、`icon.svg`、`LICENSE`、`README.md` | 本树原样 | 是 |
| `client.js` | `dist/client.js` 外面包一层 `typeof window` guard（首行 `/* dsh-root-mirror:window-guard */`） | 否，发布期根镜像 |
| `index.js` | `export * from './lib/index.mjs'` 根镜像 | 否，发布期根镜像 |
| `dist/client.js` 第 3 行 | `id: 'dsh-obsidian-ignis'` → `id: '@deelin221/dsh-obsidian-ignis'`（+11 B），脚本只重打这一处注册 id | 否 |
| `cordis.patch.yml` | 行 `id:` 保持扁平（YAML 里 scoped 值要引号，`id` 留扁平），只有 `name:` 改成 scope 名 | 是，扁平 |
| `package.json` | name/version/publishConfig 重写，`scripts` 与 `@deepseek-ai/cordis` peer 删除，`react` peer 标 optional，`files`/`main`/`exports` 按 staging 重算 | 是，扁平 |

复现方式（不发布）：

```sh
git archive HEAD | tar -x -C /tmp/ignis-src
( cd /tmp/ignis-src && node scripts/build.mjs )   # sha256 c4bd2162ef0e13bb3414b98b37196c37a5d2504834ec9ac09af5b344cbfdb9a1
publish-fork.sh /tmp/ignis-src @deelin221/dsh-obsidian-ignis 0.2.7 --dry-run --skip-build
```

对 0.2.7 已发布的安装副本做 `diff -r`：**16/16 文件完全相同**。构建产物 `dist/client.js` 的 sha256 `c4bd2162…` 与 `verification.json` 里 0.2.5 记录的 `sourceSha256` 一致，说明生成客户端没有随版本漂移。

测试覆盖配置优先级、精确迁移与自定义值保护、HTTPS 和 sandbox 边界、深链保留、右栏注册/禁止重复 footer、挂载恢复、load/error/timeout 代次隔离、实际模板的保存/重置和存储异常。测试中的 `notes` 仅是字符串；Node 测试不连接 Vault、不读写笔记。

额外的真实 Host/SDK 检查可设置 `DSH_TARGET_BOOT`（见测试文件规定格式）和 `DSH_SLOTS_MODULE`；未提供目标环境时相应测试明确 skip。Node 测试、SDK 契约检查和资源字节匹配均不替代真实登录、WebSocket、编辑保存的在线验收。安装前仍需核对目标 Host 的实际 `__DSH_BOOT__.entries` 与 manifest inject id。

`scripts/check.mjs` 同时适用于源码树与发布包：源码树存在历史 experimental 文件时校验其未交付声明；发布包没有该文件是预期行为。生产 Host 无网络代码、客户端无认证材料、包不包含实验代理等检查仍保留。

## 版本范围

0.2.7 只是把仓库版本号对齐到已发布并已部署的 `@deelin221/dsh-obsidian-ignis@0.2.7`（生成客户端与 0.2.6 源码完全相同，见上节）；0.2.6 补齐标准 DSH 插件清单字段、仓库链接与专用图标，0.2.5 收录现部署客户端的同源默认、旧设置迁移、重复入口移除和提示文字，并更新源码验收。早期 0.2.3/0.2.4 修复 renderer/sidebar-right 依赖声明与 footer 槽位身份；footer 已按当前需求移除，右栏注册继续保留。

### Modern Web Guidance

- **security**：我保留 HTTPS、无顶层导航的 iframe sandbox 和无凭据转发的客户端边界，并明确同源脚本的信任限制。网关鉴权与安全响应头由部署方管理，包测试没有通过删除这些检查来适配新入口。
