// Runtime configuration, read once from the environment.

export interface Config {
  /** Public base URL of this gateway, e.g. https://mcp-access-gateway-api.vercel.app */
  publicUrl: string;
  /** postgres://... for PostgreSQL, memory:// or file://path for embedded PGlite (local dev and tests). */
  databaseUrl: string;
  /** Browser origins allowed to call the REST API (the web console). */
  consoleOrigins: string[];
  /** Secret of the confidential client allowed to call /oauth/token over HTTP. Empty disables the endpoint. */
  gatewayClientSecret: string;
  port: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? 8080);
  const vercelUrl = env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`
    : undefined;
  return {
    publicUrl: trimSlash(env.PUBLIC_URL ?? vercelUrl ?? `http://localhost:${port}`),
    databaseUrl: env.DATABASE_URL ?? 'memory://',
    consoleOrigins: (env.CONSOLE_ORIGINS ?? 'http://localhost:3000')
      .split(',')
      .map((origin) => trimSlash(origin.trim()))
      .filter(Boolean),
    gatewayClientSecret: env.GATEWAY_CLIENT_SECRET ?? '',
    port,
  };
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}
