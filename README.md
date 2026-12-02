# 第三方订阅渠道 · dsh-subscription-channels

> 用你已有的 **ChatGPT / Google Antigravity / Claude 订阅账号**里的模型，直接在 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）里对话 —— 不需要另外购买 API Key。

这是 DSH 的一个插件（bundle）。它在 **设置 → 模型** 页面新增一个 **第三方订阅渠道** 入口：登录你已有的订阅账号，账号内附带的模型会立刻以独立提供商出现在输入框的模型选择器里；退出登录后立即消失。

![设置 → 模型 中的第三方订阅渠道](docs/screenshot-settings.png)

![模型选择器中的 ChatGPT 订阅](docs/screenshot-model-menu.png)

![模型目录与逐模型检测](docs/screenshot-catalog.png)

## 功能

- **一个入口**：紧跟官方「添加模型提供商」之后，与「第三方模型提供商」「自定义模型 API」并列，不替换官方界面。
- **三种渠道**：ChatGPT 订阅（官方 Sign in with ChatGPT）、Claude 订阅（Pro / Max）、Google Antigravity（官方 Antigravity CLI / ACP）。
- **账号即 provider**：一个账号一张卡片、一个胶囊体分组；默认显示登录账号名，可在卡片内重命名或恢复默认。
- **检查更新**：设置页「第三方订阅渠道」底部可检查 GitHub 最新版本并一键更新（开发目录请用 git pull）。
- **登录方式**：ChatGPT / Claude 使用 OAuth + PKCE（本机回环回调自动完成，回调端口被占用或无法回调时可在卡片里粘贴授权码）；Google Antigravity 使用官方 `agy acp --login`，强制 Google 账号选择并显示实际账号邮箱。
- **凭据安全**：令牌只写入 DSH 凭据库（记录键 `dsh-subscription-channels/<渠道>`），不写入配置文件、不打印到日志、不返回给浏览器；面板只显示账号邮箱与到期时间。
- **自动续期**：访问令牌快过期时用刷新令牌换取新令牌；上游返回 401 时撤销对应模型并清掉失效记录。
- **模型目录**：每个渠道内可查看/删除/恢复模型，删除后不再出现在输入框的模型选择器；「获取可用模型」把账号侧可用模型重新并入目录。
- **逐模型检测**：勾选模型即可发起一次最小真实请求，返回「可用 + 延迟」或失败原因（授权失效、额度用尽、限流、模型不可用、上游异常、超时、网络错误）。
- **逐模型自定义**：上下文窗口、最大输出 token 数、推理等级、输入类型（文本/图片）都可单独覆盖，交互与 DSH 自带「自定义模型 API」面板一致。
- **可覆盖参数**：Antigravity CLI 路径、插件专用工作目录、登录超时等都可以在插件配置里改。

## 安装

要求：DeepSeek Harness **0.2.2-rc.3** 及以上的 desktop / web profile。

### 方式一：插件管理器（推荐）

1. 打开 **设置 → 插件 → 添加插件**。
2. 在「包名或地址」填入本仓库地址：

   ```text
   github:OMEN111111/dsh-subscription-llm
   ```

3. 点「安装」，然后到 **设置 → 模型** 使用。

### 方式二：命令行

```bash
dsh plugin --profile <你的 profile 名> add github:OMEN111111/dsh-subscription-llm
```

随后在 DSH 的 **设置 → 插件** 里启用这个 bundle（CLI 只安装依赖；`dsh.profile.bundles` 的选择由插件管理器完成）。

### 方式三：本地目录

把仓库克隆到任意目录，在 **设置 → 插件 → 添加插件** 里填该目录的绝对路径；这种方式会以链接方式安装，改动代码后刷新页面即生效。

## 使用

1. 打开 **设置 → 模型**，点「添加模型提供商」下方的 **第三方订阅渠道**。
2. 在需要的渠道上点 **登录**：
   - ChatGPT：浏览器打开 `auth.openai.com` 授权页；授权后会自动回到本机 1455 端口。
   - Claude：浏览器打开 `claude.ai` 授权页；回环 53692 端口，或按提示粘贴 `code#state`。
   - Google Antigravity：先安装官方 Antigravity CLI（`agy`）；在卡片点登录后，插件会启动 `agy acp --login` 并打开 Google 账号选择/授权页，登录完成后显示实际账号邮箱（若 CLI 日志提供）。也可在终端手动完成同一流程。
3. 授权成功后行内显示 **已登录 · 账号邮箱**，模型立刻可选。
4. 不再使用时点 **退出登录**（需要再点一次「确认退出」）。

### 模型目录与检测

登录后点渠道卡片上的 **编辑** 打开 **模型目录**（与 DSH 自带「自定义模型 API」面板同构）：

- 每个账号一张卡片、一份目录：删除/改名/排序只影响该账号，不会串到其他账号。
- 每行：拖动排序、模型 ID、显示名称、展开、删除。删除会立即把该行从编辑器里移除，同时不再出现在模型选择器。
- **获取可用模型** 弹出可用模型列表（默认勾选当前被移除的模型），确认后把勾选项加回目录；**恢复默认模型** 清掉全部改动。
- 展开一行的 **模型选项**：上下文窗口、最大输出 token 数（均支持 `131072` / `256K` / `1M`）、输入类型（文本 / 图片）、推理等级。
- 推理等级按模型实际支持列出（例如 `gpt-6.1-sol` 为 轻度 / 中 / 高 / 极高 / Ultra），每行都是「档位 + API 参数值」两列，**API 参数值可直接编辑**，也可以增删档位。
- `+ 添加模型` 可以手动加入账号目录里没有的模型 ID。
- **检测**：行内 `检测` 或头部 `检测全部` 发起一次最小真实请求，显示 `可用 · 320ms` 或 `不可用 · 原因`（授权失效、额度用尽、限流、模型不存在、上游异常、超时、网络错误）。
- 目录与改动保存在 `<DSH_HOME>/subscription-channels/catalog.json`；删除只影响选择器，已有会话仍可继续。

## 支持的渠道

| 渠道 | DSH 提供商 id | 登录 | 上游接口 | 内置模型（v0.2.0） |
| --- | --- | --- | --- | --- |
| ChatGPT 订阅 | `chatgpt-sub` | 官方 Sign in with ChatGPT（动态注册 + PKCE，回环 127.0.0.1:1455 / 粘贴） | `https://api.openai.com/v1/responses`（`store:false` / `stream:true`） | 账号内 `/v1/models` 返回的模型；静态表仅作离线兜底 |
| Claude 订阅 | `claude-sub` | OAuth（PKCE，回环 53692 / 粘贴 `code#state`） | Anthropic Messages | Claude Opus 5.5 / Sonnet 5.5 / Opus 5 / Sonnet 5 / Opus 4.8 / Sonnet 4.6 / Haiku 4.5 |
| Google Antigravity | `google-antigravity` | 官方 Antigravity CLI（`agy acp`，复用 OS keyring；首次 `agy` / `agy acp --login`） | 官方 ACP（本地 `agy acp` 子进程） | 以 `agy models` 返回的账号模型目录为准（本机当前 20 个：Gemini 4 Neon/Carbon/Hydrogen、Orchestrator、Claude Opus/Sonnet 5.5） |

模型目录与账号等级相关，登录后以账号实际返回为准。

## 配置

写在 bundle patch 里该行的 `config` 下（全部可选，均有默认值）：

```yaml
- id: subscription-channels
  name: 'dsh-subscription-channels'
  config:
    lang: zh                       # 提供商显示名与提示语言：zh / en
    siwcAgentName: DeepSeek Harness # 官方授权页展示的应用名
    openBrowser: true              # 无头环境设为 false，改为手动打开卡片里的链接
    antigravityCliPath: ''          # 可选：官方 agy 可执行文件或所在目录；默认自动探测
    antigravityGeminiDir: ''        # 可选：插件专用工作目录（存放 .agents/agents/dsh-chat）；默认 <DSH_HOME>/subscription-channels/antigravity-cli
    loginTimeoutMs: 600000
```

### Antigravity 的官方 CLI

Antigravity 渠道不再使用插件内置的 OAuth 客户端，也不再需要 client secret。它会启动本机的官方 Antigravity CLI（`agy acp`）并通过官方 CLI 的登录状态访问模型：

1. 安装官方 CLI（Windows：`irm https://antigravity.google/cli/install.ps1 | iex`；macOS/Linux：`curl -fsSL https://antigravity.google/cli/install.sh | bash`）。Windows 默认位置是 `%LOCALAPPDATA%\agy\bin\agy.exe`。
2. 在卡片点登录后，插件会启动 `agy acp --login`，打开 Google 账号选择/授权页并提示粘贴授权码；也可以在终端手动运行 `agy` 或 `agy acp --login`。登录完成后卡片显示实际账号邮箱（若 CLI 日志提供），便于确认使用了哪个账号。
3. 插件会在 `antigravityGeminiDir` 下写入 `.agents/agents/dsh-chat/agent.md`（`tools: []`），确保 Antigravity 只回答问题，不自行执行文件、命令或浏览器工具；登录与模型请求使用用户默认的 `~/.gemini` 官方 CLI profile。
4. 如果 CLI 不在 PATH，请设置 `antigravityCliPath`（可执行文件或目录均可），或设置 `DSH_ANTIGRAVITY_CLI_PATH` / `AGY_PATH` 环境变量。

官方 CLI 会在后台更新自身；插件启动 `agy` 时会设置 `AGY_CLI_DISABLE_AUTO_UPDATE=true`，避免更新与请求并发。缺少 CLI 时，卡片会直接提示安装方式。ChatGPT 与 Claude 渠道无需任何额外配置。

## 工作原理

- **Host 半**（[index.js](index.js)、[src/](src)）：注册三条 `ctx.authorization` 登录流程；用 `ctx.credentials` 存取授权；按渠道注册 LLM adapter（[src/adapter.js](src/adapter.js)），实现 `providerInfo / listModels / resolveModel / stream`；ChatGPT / Claude 走 HTTP 线路，Antigravity 通过本地 ACP 客户端连接官方 `agy acp` 子进程（[src/antigravity/acp.js](src/antigravity/acp.js)）。
- **浏览器半**（[client.js](client.js)）：注册到官方槽位 `settings.models.footer`，用插件自己的 `/api/dsh-subscription-channels/*` 精确路由与 Host 通信；这些路由只对 owner principal 开放，浏览器拿不到令牌。
- **状态同步**：凭据库激活、记录变化、登录/退出都会重新同步路由注册，因此外部写入的登录态也能被识别。

## 测试

仓库带有 78 项单元/集成测试，覆盖三条线路的流解析与请求体构造、ACP 配置选项与错误诊断、模型目录与用量映射、no-tools 辅助 agent、会话标题本地生成、图片序列化、令牌轮换、路由同步、超时结算、目录覆盖与可见性、检测结果分类：

```bash
npm test        # 等价于 node --test test/wire.test.mjs test/service.test.mjs test/antigravity.test.mjs ...
```

开发时另外在**隔离的 DSH 环境**（独立 `DSH_HOME`、`web` 模板 profile、独立端口）里验证过：插件启动、`/api/.../state`、错误分支、设置页卡片、登录面板、取消与退出登录、模型选择器出现「ChatGPT 订阅」分组。本轮 Antigravity 官方 CLI 已用真实账号完成 ACP 登录检测、文本流、图片输入与多轮会话验证；ChatGPT / Claude 的真实 OAuth 授权仍需账号本人完成。

## 已知限制与风险

- ChatGPT 渠道使用官方文档化的 Sign in with ChatGPT 与公开 Responses 接口；Google Antigravity 渠道使用官方 Antigravity CLI 的 ACP 模式（`agy acp`），插件不再接触 Antigravity OAuth client / client secret。Claude 渠道仍在调用 Claude Code 的 OAuth 客户端与非公开接口，可能随时调整，请自行评估账号风险。
- Antigravity 通过 `tools: []` 的 no-tools 辅助 agent 接入：模型只负责文本/图片回答，不会执行 DSH 的工具；如果需要 Antigravity 自身的文件/命令/浏览器工具能力，应使用独立的 agent 工作流，而不是把它当作模型 provider。
- Antigravity ACP 的 `systemPrompt.append` 对上送完整的 DSH 系统提示（含工具/MCP/策略文本）会触发上游 `RESOURCE_EXHAUSTED (429)`；插件只发送精简的通用系统提示，不转发完整系统提示正文。模型仍按用户消息回答。
- 图片输入仅在把某模型的**输入类型**勾选「图片」后转发（ChatGPT / Claude / Antigravity 各自使用官方图片块）；文件附件仍不转发。
- ChatGPT / Claude 的令牌与账号信息保存在本机 DSH 凭据库中；Antigravity 的登录令牌由官方 CLI 保存在操作系统 keyring 中，插件只保存 CLI 路径与配置目录。插件不向任何第三方服务器上报数据。

## 版本

- **v0.4.8**：彻底定位并修复 Antigravity 429：完整 DSH 系统提示经 ACP `systemPrompt.append` 会触发上游 429；改为发送精简通用系统提示。
- **v0.4.7**：Antigravity 授权 flow 升级为 `acp-default`，旧私有 profile 凭据需重新登录，确保卡片账号与实际默认 CLI profile 一致。
- **v0.4.6**：Antigravity ACP 改用默认 `~/.gemini` 官方 CLI profile，helper agent 放入插件工作目录 `.agents/`，修复账号/profile 不一致导致的 429。
- **v0.4.5**：ACP 模型目录以实际 `session/new` 配置为准，修复 session 重建与模型探测不一致；补充脱敏 429/QUOTA 诊断。
- **v0.4.4**：账号邮箱识别兼容官方 CLI 的两种登录日志格式，登录后更可靠地显示实际账号。
- **v0.4.3**：Antigravity 登录改为官方 `agy acp --login`，强制 Google 账号选择并显示实际账号邮箱；ACP 调用账号身份可见可控。
- **v0.4.2**：降低 Antigravity 429 风险——会话标题本地生成，不再额外发起 ACP 请求；同一账号的 ACP 模型轮次串行执行。
- **v0.4.1**：修复添加 Antigravity 渠道时登录等待提示一闪即消失、错误不显示的问题；登录失败保留面板并显示错误；等待文案改为官方 CLI；增强本地工具缓存中的 `agy` 自动探测。
- **v0.4.0**：Google Antigravity 渠道改用官方 Antigravity CLI（`agy acp`）的 ACP 模式；完全移除旧 OAuth client / client secret / Cloud Code 直连；新增 no-tools `dsh-chat` 辅助 agent、CLI 模型发现、ACP 流式文本/思考/图片与多轮会话支持；本机真实 CLI 验证通过。
- **v0.3.3**：适配 DSH 0.2.2-rc.5（失败码与引擎范围），并验证加载、账号卡片与模型分组。
- **v0.3.2**：修复流式响应误报 `STREAM_CLOSED`，完善失败/断流/取消区分与安全诊断日志。
- **v0.3.1**：开发目录的「立即更新」改用 git pull --ff-only，并展示失败原因。
- **v0.3.0**：新增「检查更新」；账号默认使用登录账号名并支持重命名/恢复默认；默认只显示「添加账号」并选择渠道登录；修复凭据 undefined 序列化导致登录失败、退出后卡片残留名字等问题。
- **v0.2.11**：**一个账号一个 provider**——每个 ChatGPT 注册拥有独立卡片、独立目录与独立路由；胶囊体按账号分组，模型不混合；「恢复默认模型」改为向账号重新拉取 /v1/models。
- **v0.2.10**：修复首次登录报「the sign-in callback carried no issued client id」——回环回调把 client_id 归一化为 clientId，粘贴回调同样适用。
- **v0.2.9**：图片输入打通（模型按 /v1/models 的 input_modalities 声明，未声明时静态表兜底；已用真实账号发送 PNG 验证）；模型目录同时带入 context_window、推理档位与默认档位。
- **v0.2.8**：账号列表自动命名（邮箱前缀）并显示 client=… 前缀；支持逐个退出账号（两步确认），退出当前账号后自动切到仍可用的账号。
- **v0.2.7**：移除旧 Codex 接入路径（遗留 grant 视为未登录）；设置页新增 ChatGPT 账号列表，可切换当前账号。
- **v0.2.6**：真实账号回归（工具调用 + 第二轮历史、额度/断流错误映射、并发刷新）。
- **v0.2.5**：ChatGPT 渠道行显示当前账号，并提供「添加账号」（走新注册，不覆盖已保存账号）；账号切换界面留待后续版本。
- **v0.2.4**：同一注册的并发请求共享一次令牌刷新（单飞），避免轮换令牌互相作废；跨进程并发仍以最后写入为准。
- **v0.2.3**：凭据记录改为「按签发 client_id 隔离的注册集合 + 当前账号」，旧单条记录自动升级；登出保留注册关系与主机 ID，其他账号不受影响。
- **v0.2.2**：ChatGPT 渠道改用官方 **Sign in with ChatGPT**（动态注册、ID Token 验签、计划权限校验、/v1/responses 契约、刷新轮换与撤销）；模型目录改由 /v1/models 提供。
- **v0.2.1**：渠道目录收进「编辑」；获取可用模型 改为弹窗选择；删除即时生效；推理档位按模型真实支持并支持自定义 API 参数值；修复 Windows 打开登录页时 URL 被 & 截断导致 missing_required_parameter / 缺少 client_id；去掉与退出登录重复的「重新登录」。
- **v0.2.0**：新增模型目录（删除 / 恢复 / 排序 / 添加模型 / 获取可用模型）、逐模型检测与失败原因、逐模型自定义（上下文窗口、最大输出、推理等级、输入类型），并支持图片输入；界面与 DSH 自带模型编辑面板一致。
- **v0.1.0**：首个版本。三个渠道的登录、模型注册、退出登录、错误处理与中英文文案。

## 许可证

[MIT](LICENSE)

---

**English**: A DeepSeek Harness plugin that adds a *subscription channels* entry to Settings → Models, letting you sign in to existing ChatGPT, Google Antigravity, or Claude subscriptions and use their models directly. Google Antigravity runs through the official Antigravity CLI over ACP (`agy acp`); ChatGPT uses Sign in with ChatGPT; Claude remains an unofficial Claude Code endpoint. MIT licensed.














