import { Request, Response, Router } from 'express';
import { SupplierHotel, SupplierName } from '../types';
import { SUPPLIER_A_HOTELS, SUPPLIER_B_HOTELS } from './mockData';
import { logger } from '../utils/logger';

const supplierState: Record<SupplierName, boolean> = {
  'Supplier A': process.env.SUPPLIER_A_DOWN !== 'true',
  'Supplier B': process.env.SUPPLIER_B_DOWN !== 'true',
};

function createSupplierRouter(name: SupplierName, dataset: SupplierHotel[]): Router {
  const router = Router();

  router.get('/hotels', (req: Request, res: Response) => {
    const forceFail = req.query.fail === 'true';
    if (!supplierState[name] || forceFail) {
      logger.warn('Mock supplier simulated outage', { supplier: name });
      res.status(503).json({
        error: `${name} is temporarily unavailable`,
      });
      return;
    }

    const cityParam = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : '';
    const results = cityParam
      ? dataset.filter((hotel) => hotel.city.toLowerCase() === cityParam)
      : dataset;

    res.json(results);
  });

  // Helper endpoint to toggle simulated supplier health during manual or Postman testing
  router.post('/status', (req: Request, res: Response) => {
    const { up } = req.body as { up?: boolean };
    if (typeof up !== 'boolean') {
      res.status(400).json({ error: 'Request body must include boolean field "up"' });
      return;
    }

    supplierState[name] = up;
    logger.info('Updated mock supplier availability', { supplier: name, up });
    res.json({ supplier: name, status: up ? 'up' : 'down' });
  });

  return router;
}

export function resetSupplierState(): void {
  supplierState['Supplier A'] = process.env.SUPPLIER_A_DOWN !== 'true';
  supplierState['Supplier B'] = process.env.SUPPLIER_B_DOWN !== 'true';
}

export const supplierARouter = createSupplierRouter('Supplier A', SUPPLIER_A_HOTELS);
export const supplierBRouter = createSupplierRouter('Supplier B', SUPPLIER_B_HOTELS);
