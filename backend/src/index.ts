import http from 'http';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './lib/prisma';
import { redis } from './lib/redis';
import { initSocket } from './socket';
import { startWorkers } from './workers';

async function main() {
  await prisma.$connect();
  try {
    await redis.connect();
  } catch {
    console.warn('[redis] unavailable at boot — running without cache/pubsub');
  }

  const app = createApp();
  const server = http.createServer(app);
  initSocket(server);
  startWorkers();

  server.listen(env.PORT, () => {
    console.log(`[featurepulse] API listening on http://localhost:${env.PORT}`);
    console.log(`[featurepulse] env=${env.NODE_ENV} socket.io path=/socket.io`);
  });

  const shutdown = async () => {
    server.close();
    await prisma.$disconnect();
    redis.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[featurepulse] fatal:', err);
  process.exit(1);
});
