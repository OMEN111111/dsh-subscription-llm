/** User-facing sign-in copy, in the two languages the plugin ships. */

const TABLE = {
  zh: {
    openChatgpt: '打开 ChatGPT 登录页完成授权。',
    openClaude: '打开 Claude 登录页完成授权。',
    openAntigravity: '在浏览器中选择要使用的 Google 账号完成登录。',
    antigravityPastePrompt: '在浏览器完成 Google 登录后，把授权码或回调地址粘贴到这里。',
    antigravityCodePlaceholder: '授权码或回调地址',
    pastePrompt: '等待浏览器完成授权；如果浏览器无法回到本地端口，把回调地址粘贴到这里。',
    pastePromptClaude: '等待浏览器完成授权；如果 Claude 只给你一段授权码，粘贴到这里（code#state 亦可）。',
    pasteRetry: '（授权码不匹配，请重试）',
    loopbackBusy: '本地端口 %PORT% 被占用；请粘贴回调地址继续。',
    stateMismatch: '回调地址与本次登录不匹配。',
    noCode: '对方没有返回授权码；请粘贴完整的回调地址。',
    succeeded: '登录成功，账号模型已加入模型选择器。',
    timedOut: '登录超时，请点击重新登录。',
    testOk: '可用',
    testAuth: '授权失效或账号无权限',
    testQuota: '额度或用量已达上限',
    testRate: '触发上游限流',
    testMissing: '模型不存在或当前账号不可用',
    testServer: '上游服务异常',
    testTimeout: '请求超时',
    testNetwork: '网络错误',
    testRejected: '上游拒绝请求',
    testCancelled: '检测已取消',
    siwcHostMissing: '这台机器还没有 Sign in with ChatGPT 的主机标识，请重启 DSH 后重试。',
    siwcPlanRequired: '该账号没有授权使用 ChatGPT 计划额度（缺少 chatgpt.tokens.use.direct 权限），请在授权页勾选使用 ChatGPT 计划。',
    antigravityCliMissing: '未找到官方 Antigravity CLI（agy）。请先安装官方 CLI（Windows: irm https://antigravity.google/cli/install.ps1 | iex），或在插件配置里填 antigravityCliPath。',
    antigravityChecking: '正在通过官方 Antigravity CLI 检查登录状态…',
    antigravityLoginNeeded: 'Antigravity CLI 尚未登录。请先在终端运行 agy 或 agy acp --login 完成 Google 登录，再回到设置页重试。',
    antigravityNoModels: 'Antigravity CLI 没有返回可用模型，请确认账号已登录且有可用额度。',
    antigravityCliFailed: 'Antigravity CLI 调用失败（%ERROR%）。',
    openLabel: '打开登录页面',
  },
  en: {
    openChatgpt: 'Open the ChatGPT sign-in page to authorize DeepSeek Harness.',
    openClaude: 'Open the Claude sign-in page to authorize DeepSeek Harness.',
    openAntigravity: 'Choose the Google account to use in the browser and finish signing in.',
    antigravityPastePrompt: 'After signing in with Google in the browser, paste the authorization code or callback URL here.',
    antigravityCodePlaceholder: 'Authorization code or callback URL',
    pastePrompt: 'Waiting for the browser sign-in. If it cannot return to localhost, paste the callback URL here.',
    pastePromptClaude: 'Waiting for the browser sign-in. If Claude only shows you a code, paste it here (code#state is fine).',
    pasteRetry: ' (the code did not match; try again)',
    loopbackBusy: 'Loopback port %PORT% is unavailable; paste the callback URL instead.',
    stateMismatch: 'The callback state did not match this sign-in attempt.',
    noCode: 'The provider returned no authorization code; paste the full callback URL instead.',
    succeeded: 'Signed in. The account models are now available in the model selector.',
    timedOut: 'The sign-in timed out; start it again from Settings.',
    testOk: 'Available',
    testAuth: 'The authorization is invalid or the account lacks access',
    testQuota: 'Quota or credits exhausted',
    testRate: 'Rate limited by the provider',
    testMissing: 'The model does not exist or is not available to this account',
    testServer: 'The provider failed',
    testTimeout: 'The request timed out',
    testNetwork: 'Network error',
    testRejected: 'The provider rejected the request',
    testCancelled: 'Probe cancelled',
    siwcHostMissing: 'This host has no Sign in with ChatGPT host id yet; restart DSH and try again.',
    siwcPlanRequired: 'The account did not grant ChatGPT plan usage (chatgpt.tokens.use.direct), so this sign-in cannot pay with the plan.',
    antigravityCliMissing: 'The official Antigravity CLI (agy) was not found. Install it first (Windows: irm https://antigravity.google/cli/install.ps1 | iex), or set antigravityCliPath in the plugin config.',
    antigravityChecking: 'Checking the official Antigravity CLI sign-in…',
    antigravityLoginNeeded: 'Antigravity CLI is not signed in. Run agy or agy acp --login in a terminal to complete Google sign-in, then retry from Settings.',
    antigravityNoModels: 'Antigravity CLI returned no models. Check that the account is signed in and has available quota.',
    antigravityCliFailed: 'The Antigravity CLI call failed (%ERROR%).',
    openLabel: 'Open sign-in page',
  },
}

/**
 * One localized message.
 * @param lang - `zh` or `en`.
 * @param key - table key.
 * @param values - `%NAME%` replacements.
 * @returns the rendered string; an unknown key renders as the key itself.
 */
export function message(lang, key, values = {}) {
  const table = TABLE[lang === 'en' ? 'en' : 'zh']
  const template = table[key]
  if (template === undefined) return key
  return template.replace(/%([A-Z_]+)%/gu, (_match, name) => String(values[name] ?? name))
}
