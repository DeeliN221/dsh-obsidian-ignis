# dsh-obsidian-ignis（候选 0.2.4）

0.2.4 继续修复左侧按钮：`sidebar.footer.action` 是 list 槽位，注册必须带
稳定 `id`。0.2.3 修复依赖后，真实浏览器已能从原生右栏“开始”页打开面板；
footer 注册缺 id 导致左侧按钮仍未出现。新增实际 SlotCore 契约验收，不能用
只执行回调的 mock 代替。独立复核与浏览器证据由主管记录。


2026-11-20：修复现用 DSH 已登录但没有 Obsidian 入口。0.2.2 的
`dsh.client.inject` 错把服务名 slots 当成独立包 `dsh-client-ui-slots`；
现用启动图没有该模块。slots 实际由 `dsh-client-ui-renderer` 提供。
依赖现在声明实际存在的 renderer 与 sidebar-right，浏览器插件仍注入 slots 服务。
修复前已通过既有 Camofox、ZZL 私有监听和正常 DSH 启动令牌在真实网页复现；
未复制 Cookie、未新建服务。G1 编辑与刷新仍单独验收。

安装前必须对照目标 Host 实际 `__DSH_BOOT__.entries` 核实全部 inject id；
构建/字符串检查不会证明依赖可用。修复使用隔离分支，原 owner 工作树未改。

DSH Web 右侧工作区里的 Obsidian/Ignis 面板。直接嵌入既有的
`https://ob.xbugs.site/` 入口，复用浏览器当前的 Ignis/Authelia 会话；
不启动代理、不访问内部 Ignis 地址、不改变上游认证或安全响应头。

> 本目录是候选交付，未安装到任何 profile。实机登录、CSP、WebSocket 与
> 真实编辑验收由主管在维护窗口联合完成；本轮不声称 G1 通过。

## 右侧工作区与生命周期

聊天保留。面板注册为 DSH 右侧栏的真实 tab：

- `ctx.sidebarRightTabs.register({ id, kind, keepMounted: true, ... })`
- `sidebar.right.pane.tab` 注册面板本体
- 左侧栏底部 `sidebar.footer.action` 按钮调用
  `ctx.sidebarRight.openTab(kind)`，把 Obsidian 打开在聊天右侧

不注册 `main`、不注册 `sidebar.panellist`，不会替换对话主面板。

生命周期按 DSH 右侧栏实际 SDK 行为区分：

- **收起右栏 / 切到别的 tab / 聊天 A→B→A**：`keepMounted` 让 body 保持挂载、
  仅隐藏，现有 iframe 保留，不重建。
- **显式点击 tab 的 X**：tab 记录移除，panel 卸载，iframe 销毁；重新打开是
  新 iframe。这不是保活，文档不把它描述成保活。
- **有效地址真实改变 / 用户显式“重新载入”**：控制器创建新 iframe，并绑定
  单调 `generation`；旧 iframe 的 load/error/timeout 回调因 generation 不匹配
  被忽略，不能清掉新导航的计时器或改新状态。
- **每个会话有自己的 rightbar**：不是全局一个 frame；不同会话的 tab 各自
  独立。

面板内部的 `createPanelController` 把上述规则做成可测试的状态机；
React 组件只是它的薄视图。

## 配置优先级（F2）

初始配置从高到低：

1. DSH 页面 URL 参数 `ignisVault` / `ignisUrl`
2. 所选 `ignisUrl` 自身携带的 `vault`
3. `globalThis.__DSH_IGNIS_CONFIG__` 的 `vault` / `url`
4. 面板保存到浏览器 `localStorage` 的配置
5. 候选默认：`https://ob.xbugs.site/` + `zz-tasknotes-p1-20261119`

表单保存时：**表单里显式填写的 vault 优先于表单 URL 自带的 vault**；
表单 vault 留空则跟随 URL 的 vault，再没有才用候选默认。

深链保留规则：只管理 `vault` 参数，`file`、其它 query 参数和 `#hash` 原样
保留。例如：

`https://ob.xbugs.site/?vault=explicit-vault&file=Projects%2FProbe.md&x=1#anchor`

在未显式给 `ignisVault` 时使用 `explicit-vault`，并保留 `file`、`x`、`#anchor`；
显式 `ignisVault=second` 时只把 `vault` 覆盖为 `second`，文件定位仍保留。
本轮**不新增** `ignisFile` 接口：文件定位只按 URL 里已有的 `file` 原样传递，
未支持的字段明确声明为未支持。

## 错误恢复（F1）

面板始终渲染稳定的 `ignis-frame-container`；非法地址时错误面板是独立层，
容器保留在 DOM 中（仅隐藏），不会出现“先 mount(null)、修正后只 setSource
永不重新挂载”的空白。

- 初始非法 URL → 保存有效 HTTPS 或“恢复默认” → 控制器创建并挂载 iframe。
- 已有有效 frame 时误填非法 URL → 错误层显示，原 frame 保留；改回同一
  有效地址时复用原 frame，不重建。
- 有效地址改变或显式 reload → 新 frame + 新 generation。

## 配置持久化与同源状态（A/B）

- 保存：只有控制器 `setConfig` 返回 `ok` 才写 `localStorage`；非法表单只显示
  formError，不写 storage、不破坏已提交 frame/计时。
- 重置：清空保存配置（`saveStoredConfig({})`），新面板回到候选默认；storage
  受限时 save/reset 仍能完成当前导航，`setItem` 异常被 try/catch 吞掉。
- 同源保存/恢复默认：只更新配置，不伪造 `loaded`；loading/timeout/error 保留
  真实状态和 timer；只有匹配代次的 iframe load 事件才置 loaded。
- 初始非法 URL 仍可从设置恢复并挂载（F1 保持）。
- 回归测试执行**实际构建后的 client 模板**的 save/reset 回调（最小 React/DOM
  harness，不是浏览器），验证同 storage 新建面板恢复 URL/vault/file/hash、
  reset 清空、storage 受限仍导航，以及只有 iframe load 才显示 loaded。

## 安全边界

- host 半侧 `lib/index.mjs` 是空 `apply()`：没有 HTTP 路由、WebSocket
  upgrade、代理或服务，不形成新的信任边界。
- 不转发 DSH 的 Cookie/Authorization，不读取内部 Ignis 端口。
- 不剥离 Ignis 的 CSP/X-Frame-Options/Origin；iframe 直接走现有
  Authelia 入口。
- iframe 使用 `sandbox` 且不授予 top navigation；只允许脚本、表单、
  弹窗、下载、同源存储与剪贴板能力。
- iframe 载入事件只表示浏览器报告 load，不代表 Ignis 登录或编辑成功；
  超时/错误时提示用“新标签打开”完成登录。

## 构建与测试

```sh
npm run build   # 生成 dist/client.js（惰性 CJS DSH client bundle）
npm run check   # manifest、direct-only、空 host、rightbar、controller、bundle 静态检查
npm test        # build + node:test（25 个用例）
```

覆盖：

- R0：只注册 `sidebar.right.pane.tab` / `sidebarRightTabs` /
  `sidebar.footer.action`，不注册 `main` / `sidebar.panellist`。
- R1：tab 类型声明 `keepMounted: true`；`createStableFrame` 在重复 mount
  与 source 变化后仍是同一个 iframe 元素。
- R2：load 清计时器；source 变化重挂；旧 token 的迟到 load 不清新计时器；
  load 不被当作登录成功。
- F1：控制器级 invalid→valid/reset 回归；稳定容器；错误态独立；非法编辑
  保留已挂载 frame。
- F2：`ignisVault` > URL vault > runtime > storage > 默认；深链 `file`/
  query/hash 保留；表单 vault > 表单 URL vault。
- F3：新 frame 只在有效 source 改变或显式 reload 时创建；旧 frame 的
  load/error/timeout 不能改新状态；收起/切 tab/A→B→A 保留；关闭 X 销毁。
- A/B：save 成功才持久化、reset 清空、storage 受限仍导航；同源 save/reset 保留
  真实导航状态；非法表单只 formError；只有匹配 load 才 loaded。
- R4/R5：仅 https 直连；无 proxy/upstream；host 无网络；client bundle 无
  Authorization/Cookie/CSP/XFO 处理；experimental 代理源码标记
  NOT DELIVERED 且不交付。

## 打包、安装与回退

本轮只做本地包：

```sh
npm pack --pack-destination /data/workspace/state/obsidian-ignis-dsh/ui-integration
```

安装（由主管在维护窗口按 profile 写锁执行，本轮不执行）：

1. 将 tarball 放入 `/data/dsh/plugins`，在 web profile 以 `file:` 依赖安装；
2. 把 `dsh-obsidian-ignis` 加入 `dsh.profile.bundles`；
3. 按既有流程重载/重启，刷新 `https://dsh.nas.xbugs.site/`；
4. 从左侧栏底部打开 Obsidian，在右侧栏确认 tab，再用独立合成库完成
   登录/编辑验收。

回退：从 `dsh.profile.bundles` 移除该 bundle、移除依赖并重载；不涉及 Vault
数据。host 半侧为空，没有需要清理的 HTTP/WS 路由。上一轮 0.1.0 的安装与
旧路由残留由主管处理，本候选不修改已安装包或 profile。

## 限制与未验证

- 跨域 iframe 内部状态不可由 DSH 读取，面板只能展示 load/timeout，不能
  证明登录、CSP、WebSocket 或编辑成功。
- 本轮未安装、未登录、未打开真实编辑器/文件树、未做合成笔记、未截图；
  实机验收由主管联合完成。
- 默认库 `zz-tasknotes-p1-20261119` 需在 Ignis 侧存在；不存在时显示
  Vault Manager，不静默回落到 `notes`。
- Ignis 的 vault 切换会尝试导航父页；sandbox 阻止 top navigation，因此
  候选按 URL 直达单个独立测试库。
- `experimental/proxy-unsupported.mjs` 仅为审计保留，不导入、不打包、
  不得启用。