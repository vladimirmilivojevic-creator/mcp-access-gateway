// Vercel entry point: Vercel detects a Hono app exported from src/index.ts.
import { Hono } from 'hono';
import { createGateway } from './gateway.js';
import { loadConfig } from './config.js';

const app = new Hono();
app.route('/', createGateway(loadConfig()).app);

export default app;
