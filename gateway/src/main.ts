// Local and container entry point: a plain Node.js HTTP server.
import { serve } from '@hono/node-server';
import { createGateway } from './gateway.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const { app, ready } = createGateway(config);
await ready();
serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(
    `mcp-access-gateway listening on http://localhost:${info.port} (public URL ${config.publicUrl})`,
  );
});
