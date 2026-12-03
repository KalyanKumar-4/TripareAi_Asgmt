import { Request, Response, Router } from 'express';
import { HotelCache } from '../services/redis.service';
import { HotelOrchestrator } from '../temporal/client';
import { PriceFilter } from '../types';
import { logger } from '../utils/logger';

function parsePriceParam(raw: unknown, label: string): { value?: number; error?: string } {
  if (raw === undefined) {
    return {};
  }
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { error: `Query parameter "${label}" must be a valid number` };
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    return { error: `Query parameter "${label}" must be a non-negative number` };
  }
  return { value: num };
}

export function createHotelsRouter(
  cache: HotelCache,
  orchestrator: HotelOrchestrator
): Router {
  const router = Router();

  router.get('/', async (req: Request, res: Response) => {
    const rawCity = req.query.city;
    if (typeof rawCity !== 'string' || rawCity.trim() === '') {
      res.status(400).json({ error: 'Query parameter "city" is required' });
      return;
    }

    const minResult = parsePriceParam(req.query.minPrice, 'minPrice');
    if (minResult.error) {
      res.status(400).json({ error: minResult.error });
      return;
    }

    const maxResult = parsePriceParam(req.query.maxPrice, 'maxPrice');
    if (maxResult.error) {
      res.status(400).json({ error: maxResult.error });
      return;
    }

    if (
      minResult.value !== undefined &&
      maxResult.value !== undefined &&
      minResult.value > maxResult.value
    ) {
      res.status(400).json({ error: '"minPrice" cannot be greater than "maxPrice"' });
      return;
    }

    const city = rawCity.trim().toLowerCase();
    const hasPriceFilter = minResult.value !== undefined || maxResult.value !== undefined;

    try {
      if (hasPriceFilter) {
        const hydrated = await cache.isCityHydrated(city);
        if (!hydrated) {
          logger.info('Cache miss for price-filtered search, triggering Temporal workflow', { city });
          await orchestrator.searchHotels(city);
        }

        const filter: PriceFilter = {
          minPrice: minResult.value,
          maxPrice: maxResult.value,
        };
        const filtered = await cache.getOffersByPriceRange(city, filter);
        res.json(filtered);
        return;
      }

      const offers = await orchestrator.searchHotels(city);
      res.json(offers);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected orchestration failure';
      logger.error('Failed to process /api/hotels request', { city, error: message });
      res.status(502).json({
        error: 'Unable to aggregate hotel offers at this time',
        details: message,
      });
    }
  });

  return router;
}
