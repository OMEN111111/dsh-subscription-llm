/** Plugin configuration: every value the channel wirings may need to override. */

/**
 * Resolve the raw row config into the values the plugin uses.
 * @param raw - `config` supplied by the bundle patch, if any.
 * @returns a complete settings object with defaults applied.
 */
export function normalizeConfig(raw) {
  const config = raw !== null && typeof raw === 'object' ? raw : {}
  return {
    /** Display language for provider names: `zh` (default) or `en`. */
    lang: config.lang === 'en' ? 'en' : 'zh',
    /** The app name the official Sign in with ChatGPT consent screen shows. */
    siwcAgentName: typeof config.siwcAgentName === 'string' && config.siwcAgentName.length > 0 ? config.siwcAgentName : 'DeepSeek Harness',
    /** This installation's stable Sign in with ChatGPT host id; filled from the catalog document. */
    hostId: typeof config.hostId === 'string' ? config.hostId : undefined,
    /** Path to the official Antigravity CLI (`agy`); auto-detected when omitted. */
    antigravityCliPath: typeof config.antigravityCliPath === 'string' && config.antigravityCliPath.trim().length > 0
      ? config.antigravityCliPath.trim()
      : undefined,
    /** Plugin-owned Gemini config directory holding the no-tools bridge agent. */
    antigravityGeminiDir: typeof config.antigravityGeminiDir === 'string' && config.antigravityGeminiDir.trim().length > 0
      ? config.antigravityGeminiDir.trim()
      : undefined,
    /** Whether a sign-in opens the user's default browser; headless hosts turn this off and read the URL instead. */
    openBrowser: config.openBrowser !== false,
    /** How long a sign-in may stay open before it is abandoned. */
    loginTimeoutMs: Number.isFinite(config.loginTimeoutMs) && config.loginTimeoutMs > 0 ? config.loginTimeoutMs : 10 * 60 * 1000,
  }
}
