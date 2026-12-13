// Reads settings from the environment. Secrets are never sent to the browser.
export function readConfig(env = process.env) {
  return {
    port: Number(env.LAB_PORT) || 5200,
    // "docker": DocXtractor is simulated next to a real ELO and a real SQL Server.
    mode: env.LAB_MODE === 'docker' ? 'docker' : '',
    eloPublicUrl: env.ELO_PUBLIC_URL ?? '',
    services: String(env.LAB_SERVICES ?? '').split(',').map((s) => s.trim().split(/=(.*)/s).slice(0, 2)).filter(([name, url]) => name && url),
    dbSeed: env.DB_SEED !== 'false',
    vmName: env.VM_NAME ?? '',
    vmUser: env.VM_USER ?? '',
    vmPassword: env.VM_PASSWORD ?? '',
    dxRoot: env.DX_ROOT || 'C:\\DocXtractorII_6',
    eloUrl: env.ELO_IX_URL ?? '',
    eloUser: env.ELO_USER ?? '',
    eloPassword: env.ELO_PASSWORD ?? '',
    eloParentId: env.ELO_TEST_PARENT_ID || '1',
    dbServer: env.DB_SERVER || 'SRV01',
    dbUser: env.DB_USER ?? '',
    dbPassword: env.DB_PASSWORD ?? '',
  };
}

export function publicConfig(c) {
  return {
    mode: c.mode ?? '',
    vmName: c.vmName,
    dxRoot: c.dxRoot,
    vmUserSet: Boolean(c.vmUser && c.vmPassword),
    eloUrl: c.eloUrl,
    eloUser: c.eloUser,
    eloReady: Boolean(c.eloUrl && c.eloUser && c.eloPassword),
    dbServer: c.dbServer,
    dbUser: c.dbUser,
    dbPasswordSet: Boolean(c.dbPassword),
  };
}

// LLM used by the simulator. Keys stay on the server.
// Where Ollama answers: this computer, seen from inside the container in Docker mode.
export const ollamaUrl = (mode, env = process.env) => env.OLLAMA_URL || (mode === 'docker' ? 'http://host.docker.internal:11434' : 'http://127.0.0.1:11434');

export function llmSettingsFromEnv(env = process.env) {
  const provider = env.LLM_PROVIDER || 'rules';
  const apiKey = provider === 'anthropic' ? env.ANTHROPIC_API_KEY : provider === 'openai' ? env.OPENAI_API_KEY : '';
  return { provider, model: env.LLM_MODEL || '', baseUrl: env.LLM_BASE_URL || '', apiKey: apiKey || '' };
}
