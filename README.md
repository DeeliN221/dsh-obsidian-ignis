# dsh-obsidian-ignis（候选 0.2.0）

DSH Web 右侧工作区里的 Obsidian/Ignis 面板。它直接嵌入既有的
`https://ob.xbugs.site/` 入口，复用浏览器当前的 Ignis/Authelia 会话；
不启动代理、不访问内部 Ignis 地址、不改变上游认证或安全响应头。

> 本目录是候选交付，未安装到任何 profile。实机登录、CSP、WebSocket 与
> 真实编辑验收由主管在维护窗口联合完成；本轮不声称 G1 通过。

## 为什么在右侧而不是主面板

聊天必须保留。面板注册为 DSH 右侧栏的真实 tab：

- `ctx.sidebarRightTabs.register({ id, kind, keepMounted: true, ... })`
- `sidebar.right.pane.tab` 注册面板本体
- 左侧栏底部新增 `sidebar.footer.action` 按钮，点击调用
  `ctx.sidebarRight.openTab(kind)`，把 Obsidian 打开在聊天右侧

不注册 `main`、不注册 `sidebar.panellist`，因此不会替换对话主面板。

`keepMounted: true` 是 DSH 右侧栏的官方保活契约：切到别的 tab、收起
右栏或切换会话时，body 保持挂载、仅隐藏，不销毁 iframe。面板内部再用
`createStableFrame()` 保证同一个 iframe 元素只创建一次，source 变化只改
`src`，不会重建实例。

## 配置优先级

从高到低：

1. DSH 页面 URL 参数 `ignisUrl` / `ignisVault`
2. `globalThis.__DSH_IGNIS_CONFIG__` 的 `url` / `vault`
3. 面板设置保存到浏览器 `localStorage` 的配置
4. 候选默认：`https://ob.xbugs.site/` + `zz-tasknotes-p1-20261119`

显式 `ignisVault` 一定生效；没有显式值时落到独立的候选测试库，
**不会**回落到真实库 `notes`。地址必须是 `https://`，否则设置表单报错。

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
npm run check   # manifest、direct-only、空 host、rightbar、bundle 静态检查
npm test        # build + node:test（9 个用例）
```

覆盖：

- R0：只注册 `sidebar.right.pane.tab` / `sidebarRightTabs` /
  `sidebar.footer.action`，不注册 `main` / `sidebar.panellist`。
- R1：tab 类型声明 `keepMounted: true`；`createStableFrame` 在重复 mount
  与 source 变化后仍是同一个 iframe 元素。
- R2：load 清计时器；source 变化重挂；旧 token 的迟到 load 不清新计时器；
  load 不被当作登录成功。
- R3：`ignisVault` > runtime > storage > 默认；默认独立库
  `zz-tasknotes-p1-20261119`，不回落 `notes`。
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
3. 重载/重启后刷新 `https://dsh.nas.xbugs.site/`，从左侧栏底部打开
   Obsidian，在右侧栏确认 tab。

回退：从 `dsh.profile.bundles` 移除该 bundle、移除依赖，按既有维护流程
重载；不涉及 Vault 数据。上一轮 0.1.0 的安装与旧路由残留由主管处理，
本候选不修改已安装包或 profile。

## 限制

- 跨域 iframe 内部状态不可由 DSH 读取，面板只能展示 load/timeout，不
  能证明登录、CSP、WebSocket 或编辑成功。
- Ignis 的 vault 切换会尝试导航父页；sandbox 阻止 top navigation，因此
  候选按 URL 直达单个独立测试库。
- 默认库 `zz-tasknotes-p1-20261119` 需在 Ignis 侧存在；不存在时显示
  Vault Manager，不静默回落到 `notes`。
- `experimental/proxy-unsupported.mjs` 仅为审计保留，不导入、不打包、
  不得启用。
