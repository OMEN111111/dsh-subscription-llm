# 第三方订阅渠道

在 **设置 → 模型** 页面，现有「第三方模型提供商」和「自定义模型 API」之后新增一个入口 **第三方订阅渠道**：登录你已有的订阅账号，然后直接使用账号里自带的模型，不需要另买 API Key。

## 支持的渠道

| 渠道 | 登录方式 | 使用的能力 |
| --- | --- | --- |
| ChatGPT 订阅 | 官方 Sign in with ChatGPT（动态注册 + PKCE） | 账号内 `visibility: list` 的模型；计划额度由授权页决定 |
| Google Antigravity | 官方 Antigravity CLI（`agy acp`，复用操作系统 keyring；首次 `agy` / `agy acp --login`） | Antigravity 账号内的模型 |
| Claude 订阅（Pro / Max） | 浏览器 OAuth（PKCE）或粘贴授权码 | 账号内的 Claude 系列模型 |

## 使用步骤

1. 打开 **设置 → 模型**，在「添加模型提供商」下方点击 **第三方订阅渠道**。
2. 在要使用的渠道上点击 **登录**：
   - ChatGPT / Claude：按卡片提示打开浏览器登录页（或粘贴授权码）。
   - Google Antigravity：先安装官方 Antigravity CLI；卡片会启动 `agy acp --login`，打开 Google 账号选择/授权页，登录完成后显示实际账号邮箱（若 CLI 日志提供）。也可以在终端手动运行 `agy` 或 `agy acp --login`。
3. 授权完成后该渠道显示为「已登录」，账号内的模型随即出现在输入框的模型选择器里。
4. 不再使用时点 **退出登录**，本地保存的插件凭据会被删除，对应模型从选择器里消失。Antigravity 的官方 CLI 登录状态不会被退出，如需彻底退出请运行 `agy` 的 `/logout`。

## 模型目录与检测

登录后点渠道卡片上的 **编辑** 打开 **模型目录**（与 DSH 自带「自定义模型 API」面板同构）：

- 每行：拖动排序、模型 ID、显示名称、展开、删除；删除立即从编辑器移除。**获取可用模型** 弹窗列出可用模型（默认勾选被移除项），确认后加回；**恢复默认模型** 清掉全部改动。
- 展开 **模型选项**：上下文窗口、最大输出 token 数（`131072` / `256K` / `1M`）、输入类型（文本 / 图片）、推理等级（开关 + 档位/API 参数值，可增删档位）；`+ 添加模型` 可加入账号目录外的模型 ID。
- 行内 `检测` 或头部 `检测全部` 发起一次最小真实请求，给出可用与延迟，或失败原因（授权失效、额度用尽、限流、模型不存在、上游异常、超时、网络错误）。
- 目录与改动保存在 `<DSH_HOME>/subscription-channels/catalog.json`；删除只影响选择器，已有会话仍可继续。

## 说明与限制

- ChatGPT / Claude 的令牌保存在 DSH 的凭据库中（记录键为 `dsh-subscription-channels/<渠道>`），不会写入配置文件或日志。Google Antigravity 不保存任何 Google token：官方 CLI 把登录令牌放在操作系统 keyring，插件只保存 `cliPath` 与插件工作目录（存放 `.agents/agents/dsh-chat`）。
- Google Antigravity 通过官方 CLI 的 ACP 模式接入。插件启动 `agy acp`，并写入一个 `tools: []` 的 `dsh-chat` 辅助 agent，因此 Antigravity 模型只负责文本/图片回答，不会执行 DSH 的工具，也不会自行读写文件或跑命令；如果需要 Antigravity 自身的工具能力，应使用独立的 agent 工作流。
- Antigravity ACP 的 `systemPrompt.append` 对完整 DSH 系统提示（工具/MCP/策略正文）会返回上游 429；插件只发送精简的通用系统提示，不转发完整系统提示正文。
- Claude 渠道仍使用 Claude Code 的 OAuth 客户端与非公开接口，属于非官方公开接口，上游随时可能调整；请自行评估账号风险。
- 图片输入只在把模型输入类型勾选「图片」后转发；文件附件仍不转发。
- Antigravity 的模型目录以 `agy models` / ACP `availableModels` 为准；不同账号等级看到的内容可能不同。
