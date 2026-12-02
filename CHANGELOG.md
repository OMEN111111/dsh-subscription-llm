# 更新日志

## 0.4.8

### 修复

- **彻底定位 429 根因**：将实际 DSH 系统提示通过 ACP `systemPrompt.append` 发送时，Antigravity 会返回 `RESOURCE_EXHAUSTED (429)`；改用精简的通用系统提示后，同一账号、同一模型、同一用户消息可正常推理。
- 不再把 DSH 的完整工具/MCP/策略系统提示正文转发给 Antigravity ACP；模型行为由用户消息和精简身份提示驱动。

## 0.4.7

### 修复

- Antigravity 授权 flow 升级为 `acp-default`：旧的私有 profile 凭据不再被沿用，避免卡片显示的账号与实际默认 CLI profile 不一致；升级后需重新登录一次。

## 0.4.6

### 修复

- Antigravity ACP 进程改用用户默认的 `~/.gemini` 官方 CLI profile，不再用 `--gemini-dir` 创建独立插件 profile；`dsh-chat` no-tools agent 改放在插件工作目录的 `.agents/agents/`，避免登录账号、模型发现和正式推理落在不同 profile。
- 此项修复针对“卡片显示的账号/订阅与实际 429 不一致”的根因；默认 profile 中已有可用的 Google AI Pro 账号会直接复用。

## 0.4.5

### 修复与优化

- **ACP 模型目录改为以 `session/new` 实际返回的 `models` / `configOptions` 为准**：不再用默认 profile 的 `agy models` 结果做模型发现，避免发现、probe、正式推理使用不同认证环境。
- **session 复用修复**：DSH 每轮动态系统提示变化不再强制关闭并重建 ACP session；只有历史回退/压缩等真实会话不连续时才重建，减少额外 `session/new` 和请求压力。
- `model` / `thought_level` 只使用当前 ACP session 公布的选项值，未确认的 fallback 模型会被拒绝。
- probe 使用模型默认思考等级，并明确通过 `session/prompt` 执行真实推理。
- 保留脱敏 ACP 错误诊断字段（`status`、`quotaMetric`、`quotaId`、`retryDelay`、`requestId` 等），并把 `RESOURCE_EXHAUSTED`/429 映射为独立 `QUOTA` 失败码，不再混同 `SERVER`。

## 0.4.4

### 修复

- 账号邮箱识别同时兼容官方 CLI 的 `applyAuthResult: email=…` 与 `authenticated successfully as …` 两种日志格式，登录后更可靠地显示实际账号。

## 0.4.3

### 修复

- Antigravity 登录改为启动官方 `agy acp --login` 终端授权流程：浏览器打开 Google 账号选择/授权页，支持粘贴授权码，不再静默复用默认 keyring 账号。
- 登录 URL 强制 `select_account consent`，确保用户可以选择要使用的 Google 账号；登录后从官方 CLI 日志读取并显示实际账号邮箱（日志不可用时显示账号等级或 Antigravity CLI）。
- ACP 调用账号身份可见，便于确认使用的是哪个账号，避免用错账号触发 429/额度异常。

## 0.4.2

### 修复

- **降低 429 风险**：DSH 会话标题请求改由本地生成，不再为标题额外启动一条 Antigravity ACP 会话；同一账号的 ACP 模型轮次串行执行，避免主对话与辅助请求并发触发 `RESOURCE_EXHAUSTED`。
- 会话标题本地生成不依赖 Antigravity 请求预算，主对话启动更快。

## 0.4.1

### 修复

- 修复添加 Antigravity 渠道时登录等待提示一闪即消失、错误被界面吞掉的问题：登录失败时保留添加账号面板并显示实际错误，不再自动关闭。
- Antigravity 的等待文案改为「正在连接官方 Antigravity CLI…」，不再误报为浏览器登录。
- 增强 `agy` 自动探测：除标准安装目录与 PATH 外，兼容本地工具缓存中的官方版本化 `agy.exe`；本机无需手填 `antigravityCliPath` 即可识别官方 CLI。
- 同步更新 README / DETAIL 的版本说明。

## 0.4.0

### 变更

- **Google Antigravity 渠道改用官方 Antigravity CLI（`agy acp`）的 ACP 模式**：插件不再使用 Antigravity 客户端的 OAuth client / client secret，不再直接调用 Cloud Code Assist `v1internal` 私有接口，也不再携带伪造的 Antigravity Hub UA。
- **完全移除旧 OAuth 反编译路径**：删除 `googleClientId` / `googleClientSecret` / `antigravityHost` 配置与相关登录、刷新、Cloud Code 项目开通代码。
- 新增 `src/antigravity/cli.js`：定位官方 `agy`、维护插件专用 `antigravityGeminiDir`、写入 `tools: []` 的 `dsh-chat` 辅助 agent、解析 `agy models` 模型目录。
- 新增 `src/antigravity/acp.js`：ACP v1 客户端、进程管理、session 映射、系统提示注入、文本/思考/图片流、usage 与 stopReason 映射。
- 模型目录改为账号真实目录（`agy models` / ACP `availableModels`）；支持模型切换、思考等级（low/medium/high/xhigh）、图片输入与多轮会话。
- 登录改为官方 CLI 登录：ACP `authenticate` 复用操作系统 keyring；首次可用 `agy` 或 `agy acp --login` 完成浏览器授权；CLI 路径可通过 `antigravityCliPath` 覆盖。
- 启动 `agy` 时设置 `AGY_CLI_DISABLE_AUTO_UPDATE=true`，避免 CLI 自更新与请求并发。

### 说明

- Antigravity 通过 no-tools 辅助 agent 接入，模型只负责文本/图片回答，不会执行 DSH 工具；需要 Antigravity 自身文件/命令/浏览器工具能力时应使用独立的 agent 工作流。
- 新增 Antigravity 单元测试（模型目录、ACP 用量/停止原因、no-tools 辅助 agent），并完成本机真实 CLI 的登录检测、ACP 文本流、图片与多轮会话验证。

## 0.3.3

### 适配

- 适配 DSH **0.2.2-rc.5**：失败码改用该版本定义的词汇——上游错误 `SERVER`、网络断流 `TRANSPORT`、未知路由 `NO_ADAPTER`，不再使用 rc.5 未定义的 `PROVIDER_ERROR` / `NETWORK`。
- `package.json` 声明 `engines.dsh: ">=0.2.2-rc.5 <0.3.0"`，供插件管理器校验兼容范围。
- 在 rc.5 隔离实例验证：插件加载、账号卡片、模型分组、检查更新、目录接口均正常。

## 0.3.2

### 修复

- ChatGPT 流式响应收到 `response.completed` 后立即停止读取并释放响应体，代理在尾包后复位连接不再把成功响应误判为 `terminated / STREAM_CLOSED`。
- `response.failed`、`response.incomplete` 与 `error` 事件不再被当作正常完成；保留错误代码、消息、参数与请求 ID（含嵌套错误结构）。
- 适配器保证每次请求只有一个最终状态：先收到 `finish` 后不会再写入，也不会重复发送。
- 区分上游错误（PROVIDER_ERROR / RATE_LIMIT / QUOTA）、网络断流（NETWORK）、流被截断（STREAM_CLOSED）与用户/宿主取消（ABORTED），保留原始异常文本。
- 新增安全诊断日志：仅记录 HTTP 状态、request ID、SSE 事件类型、终止状态与耗时，不含令牌、提示词或模型输出。
- 新增 9 项流式回归测试（完成后复位、断流、嵌套错误、failed、incomplete、单次 finish、取消、工具调用、无终止事件）。

## 0.3.1

- 开发目录（含 .git）的「立即更新」改为执行 git pull --ff-only，不再只提示手动更新；失败时显示 git 的具体错误。
- 自动更新失败时在设置页展示失败原因。

## 0.3.0

### 新增

- **检查更新**：设置 → 模型 → 第三方订阅渠道底部新增「检查更新」，读取 GitHub 最新发布版本（优先 Release，回退 `main` 分支的 `package.json`），发现新版本时可一键下载并覆盖安装，提示重启 DSH 生效。
- **账号重命名**：每张账号卡片新增「重命名」。默认显示浏览器登录账号的名字（`id_token.name`），可改成自定义名称；「恢复默认」回到账号名字。胶囊体里的账号分组名同步变化。
- **添加账号面板**：默认只显示「添加账号」；点击后选择 ChatGPT / Claude / Google Antigravity，再进入对应渠道的登录流程。一个账号一张卡片。

### 修复

- 登录时凭据写入报 `payload holds a value JSON cannot represent`：提交前递归剔除 `undefined` 字段，修复浏览器显示成功但插件未新增账号的问题。
- 退出登录后卡片保留旧名字：退出会删除该注册，卡片消失并恢复默认状态；其他账号不受影响。
- 未登录的渠道占位卡片会在没有账号时出现：现在只展示已登录账号。
- 模型目录首次读取时自动请求 `/v1/models`（凭证过期会先刷新），不再停留在静态旧模型表。
- 「恢复默认模型」改为按账号重新发现模型，新发布的模型（如 6.2 系列）会恢复出来。

### 说明

- OpenAI 授权页填写的“智能体名称”不会通过回调或令牌返回，因此无法直接读取；账号默认名使用经过验签的账号资料名，需要其它名称时请用「重命名」。
- 开发目录（含 `.git`）拒绝自动覆盖，请用 `git pull` 更新。

## 0.2.11

- 每个 ChatGPT 账号成为独立 provider：独立路由、独立模型目录、独立卡片；胶囊体按账号分组，不再混合模型。
- 账号目录与推理路由一一对应，切换账号不再影响其他账号。

## 0.2.10

- 修复首次登录报 `the sign-in callback carried no issued client id`：回环回调将 `client_id` 归一化为 `clientId`。

## 0.2.9

- 图片输入打通：按模型能力声明 `input_modalities`，附件可进入官方 Responses 请求；真实账号发送 PNG 验证通过。
- 模型目录带入 `context_window`、推理档位（含 Max）与默认档位。

## 0.2.8

- 账号列表自动命名、显示 `client=…` 前缀，支持逐个退出账号。

## 0.2.7

- 设置页支持切换当前账号；移除旧 Codex 接入路径。

## 0.2.2 – 0.2.6

- 接入官方 **Sign in with ChatGPT**：动态注册、ID Token 验签、计划权限校验、`/v1/responses` 契约、刷新轮换与撤销。
- 凭据按签发 `client_id` 隔离；并发刷新单飞；真实账号工具调用与断流/额度错误回归。
