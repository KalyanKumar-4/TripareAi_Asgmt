import path from 'path';
import { NativeConnection, Worker } from '@temporalio/worker';
import { config } from './config/env';
import { redisHotelCache } from './services/redis.service';
import * as activities from './temporal/activities';
import { logger } from './utils/logger';

async function connectWithRetry(address: string, maxAttempts = 20, delayMs = 3000): Promise<NativeConnection> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      logger.info('Connecting Temporal worker', { address, attempt });
      return await NativeConnection.connect({ address });
    } catch (err) {
      lastError = err;
      logger.warn('Temporal server not ready yet, retrying', {
        attempt,
        maxAttempts,
        error: err instanceof Error ? err.message : String(err),
      });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastError;
}

async function runWorker(): Promise<void> {
  const connection = await connectWithRetry(config.temporal.address);

  const worker = await Worker.create({
    connection,
    namespace: config.temporal.namespace,
    taskQueue: config.temporal.taskQueue,
    workflowsPath: path.resolve(__dirname, 'temporal/workflows'),
    activities,
  });

  const shutdown = async (signal: string) => {
    logger.info('Shutting down Temporal worker', { signal });
    worker.shutdown();
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  logger.info('Temporal worker listening', {
    taskQueue: config.temporal.taskQueue,
    namespace: config.temporal.namespace,
  });

  try {
    await worker.run();
  } finally {
    await connection.close();
    await redisHotelCache.close().catch(() => undefined);
  }
}

runWorker().catch((err) => {
  logger.error('Fatal error in Temporal worker', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
