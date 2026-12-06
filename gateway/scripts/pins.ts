// Prints the current hash of every registry action's downstream tool.
// Run after reviewing a changed tool, then copy the new value into registry.yaml.
import { createGateway } from '../src/gateway.js';
import { loadConfig } from '../src/config.js';

process.env.AUDIT_STDOUT = 'false';
const { ready } = createGateway(
  loadConfig({ ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'memory://' }),
);
const { composer } = await ready();
for (const pin of await composer.pinStatus()) {
  const status = pin.decision.allow ? 'ok     ' : 'CHANGED';
  console.log(`${status} ${pin.source}.${pin.action}  ${pin.current ?? '(tool missing)'}`);
}
process.exit(0);
