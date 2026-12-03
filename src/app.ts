import express, { Application, NextFunction, Request, Response } from 'express';
import { createHealthRouter, SupplierProbeFn } from './routes/health';
import { createHotelsRouter } from './routes/hotels';
import { HotelCache, redisHotelCache } from './services/redis.service';
import { supplierARouter, supplierBRouter } from './suppliers/routes';
import { HotelOrchestrator, temporalOrchestrator } from './temporal/client';
import { logger } from './utils/logger';

export interface AppDependencies {
  cache?: HotelCache;
  orchestrator?: HotelOrchestrator;
  probeSupplier?: SupplierProbeFn;
}

export function createApp(deps: AppDependencies = {}): Application {
  const app = express();
  const cache = deps.cache ?? redisHotelCache;
  const orchestrator = deps.orchestrator ?? temporalOrchestrator;

  app.use(express.json());

  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = Date.now();
    res.on('finish', () => {
      logger.info('HTTP request', {
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: Date.now() - start,
      });
    });
    next();
  });

  app.use('/health', createHealthRouter(cache, orchestrator, deps.probeSupplier));
  app.use('/api/hotels', createHotelsRouter(cache, orchestrator));
  app.use('/supplierA', supplierARouter);
  app.use('/supplierB', supplierBRouter);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Route not found' });
  });

  return app;
}
