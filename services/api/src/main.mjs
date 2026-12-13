import { createApiServer } from './server.mjs';

const port = parseInt(process.env.PORT || '8787', 10);
const host = process.env.HOST || '127.0.0.1';

const server = createApiServer();
server.listen(port, host, () => {
  console.log(`[EditGo API] Phase 3 Cloud Sync & AI server listening at http://${host}:${port}`);
});
