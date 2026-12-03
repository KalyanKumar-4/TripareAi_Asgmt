import { Request, Response, Router } from 'express';
import { config } from '../config/env';
import { HotelCache } from '../services/redis.service';
import { HotelOrchestrator } from '../temporal/client';
import { SupplierHealth, SupplierName } from '../types';

export type SupplierProbeFn = (name: SupplierName, baseUrl: string) => Promise<SupplierHealth>;

export async function probeSupplierEndpoint(
  name: SupplierName,
  baseUrl: string
): Promise<SupplierHealth> {
  const startedAt = Date.now();
  try {
    const url = new URL(baseUrl);
    url.searchParams.set('city', '__healthcheck__');

    const response = await fetch(url.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(config.suppliers.timeoutMs),
    });

    const latencyMs = Date.now() - startedAt;
    if (!response.ok) {
      return {
        name,
        status: 'down',
        latencyMs,
        error: `HTTP ${response.status}`,
      };
    }

    return { name, status: 'up', latencyMs };
  } catch (err) {
    return {
      name,
      status: 'down',
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function createHealthRouter(
  cache: HotelCache,
  orchestrator: HotelOrchestrator,
  probeFn: SupplierProbeFn = probeSupplierEndpoint
): Router {
  const router = Router();

  router.get('/', async (_req: Request, res: Response) => {
    const [supplierA, supplierB, redisOk, temporalOk] = await Promise.all([
      probeFn('Supplier A', config.suppliers.supplierAUrl),
      probeFn('Supplier B', config.suppliers.supplierBUrl),
      cache.ping(),
      orchestrator.checkConnection(),
    ]);

    const bothSuppliersDown = supplierA.status === 'down' && supplierB.status === 'down';
    const anySupplierDown = supplierA.status === 'down' || supplierB.status === 'down';
    const infraDown = !redisOk || !temporalOk;

    let overallStatus: 'ok' | 'degraded' | 'down' = 'ok';
    let httpStatus = 200;

    if (infraDown || bothSuppliersDown) {
      overallStatus = 'down';
      httpStatus = 503;
    } else if (anySupplierDown) {
      overallStatus = 'degraded';
      httpStatus = 200;
    }

    res.status(httpStatus).json({
      status: overallStatus,
      timestamp: new Date().toISOString(),
      suppliers: {
        supplierA: {
          status: supplierA.status,
          latencyMs: supplierA.latencyMs,
          ...(supplierA.error ? { error: supplierA.error } : {}),
        },
        supplierB: {
          status: supplierB.status,
          latencyMs: supplierB.latencyMs,
          ...(supplierB.error ? { error: supplierB.error } : {}),
        },
      },
      dependencies: {
        redis: redisOk ? 'up' : 'down',
        temporal: temporalOk ? 'up' : 'down',
      },
    });
  });

  return router;
}
