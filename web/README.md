# Web console

Next.js console for the MCP Access Gateway: sign in as a demo person, run search, fetch and invoke
through the gateway, watch the token narrowing and the live audit feed, and issue tokens for AI clients.

```bash
npm install
NEXT_PUBLIC_API_URL=http://localhost:8080 npm run dev   # gateway must run on :8080
npm run e2e                                            # starts the gateway and the console itself
```

See the [main README](../README.md) for the architecture.
