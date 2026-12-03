import { createApp } from './app';
import { config } from './config/env';
import { redisHotelCache } from './services/redis.service';
import { temporalOrchestrator } from './temporal/client';
import { logger } from './utils/logger';

const app = createApp();

const server = app.listen(config.port, () => {
  logger.info('Hotel Offer Orchestrator API listening', {
    port: config.port,
    env: config.nodeEnv,
  });
});

async function shutdown(signal: string): Promise<void> {
  logger.info('Graceful shutdown initiated', { signal });

  server.close(async () => {
    await Promise.allSettled([
      temporalOrchestrator.close(),
      redisHotelCache.close(),
    ]);
    logger.info('Shutdown complete');
    process.exit(0);
  });
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
