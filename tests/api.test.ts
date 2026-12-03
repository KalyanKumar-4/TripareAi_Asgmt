import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { deduplicateOffers } from '../src/services/dedupe.service';
import { HotelCache } from '../src/services/redis.service';
import { SUPPLIER_A_HOTELS, SUPPLIER_B_HOTELS } from '../src/suppliers/mockData';
import { resetSupplierState } from '../src/suppliers/routes';
import { HotelOrchestrator } from '../src/temporal/client';
import { HotelOffer, PriceFilter, SupplierHealth, SupplierName } from '../src/types';

class InMemoryCache implements HotelCache {
  private store = new Map<string, HotelOffer[]>();

  async isCityHydrated(city: string): Promise<boolean> {
    return this.store.has(city.toLowerCase());
  }

  async saveOffers(city: string, offers: HotelOffer[]): Promise<void> {
    this.store.set(city.toLowerCase(), offers);
  }

  async getOffersByPriceRange(city: string, filter: PriceFilter): Promise<HotelOffer[]> {
    const offers = this.store.get(city.toLowerCase()) ?? [];
    return offers.filter((offer) => {
      if (filter.minPrice !== undefined && offer.price < filter.minPrice) return false;
      if (filter.maxPrice !== undefined && offer.price > filter.maxPrice) return false;
      return true;
    });
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {}
}

describe('Hotel Offer Orchestrator API', () => {
  let cache: InMemoryCache;
  let orchestratorCallCount: number;
  let mockOrchestrator: HotelOrchestrator;

  beforeEach(() => {
    resetSupplierState();
    cache = new InMemoryCache();
    orchestratorCallCount = 0;

    mockOrchestrator = {
      searchHotels: async (city: string) => {
        orchestratorCallCount += 1;
        const a = SUPPLIER_A_HOTELS.filter((h) => h.city === city);
        const b = SUPPLIER_B_HOTELS.filter((h) => h.city === city);
        const deduped = deduplicateOffers(a, b);
        await cache.saveOffers(city, deduped);
        return deduped;
      },
      checkConnection: async () => true,
      close: async () => {},
    };
  });

  it('validates missing city and invalid price range query parameters', async () => {
    const app = createApp({ cache, orchestrator: mockOrchestrator });

    const noCity = await request(app).get('/api/hotels');
    expect(noCity.status).toBe(400);

    const invalidRange = await request(app).get('/api/hotels?city=delhi&minPrice=7000&maxPrice=4000');
    expect(invalidRange.status).toBe(400);

    const negativePrice = await request(app).get('/api/hotels?city=delhi&minPrice=-10');
    expect(negativePrice.status).toBe(400);
  });

  it('aggregates and deduplicates offers, then serves price-filtered queries from Redis cache', async () => {
    const app = createApp({ cache, orchestrator: mockOrchestrator });

    const allRes = await request(app).get('/api/hotels?city=delhi');
    expect(allRes.status).toBe(200);
    expect(orchestratorCallCount).toBe(1);

    const holtin = allRes.body.find((h: HotelOffer) => h.name === 'Holtin');
    const radison = allRes.body.find((h: HotelOffer) => h.name === 'Radison');
    expect(holtin).toEqual({
      name: 'Holtin',
      price: 5340,
      supplier: 'Supplier B',
      commissionPct: 20,
    });
    expect(radison).toEqual({
      name: 'Radison',
      price: 5900,
      supplier: 'Supplier A',
      commissionPct: 13,
    });

    // Cached price range query should not re-trigger orchestration
    const filteredRes = await request(app).get('/api/hotels?city=delhi&minPrice=5000&maxPrice=6000');
    expect(filteredRes.status).toBe(200);
    expect(orchestratorCallCount).toBe(1);
    expect(filteredRes.body).toEqual([holtin, radison]);
  });

  it('hydrates cache automatically if price-filtered endpoint is called on a cold cache', async () => {
    const app = createApp({ cache, orchestrator: mockOrchestrator });

    const res = await request(app).get('/api/hotels?city=delhi&minPrice=5000&maxPrice=6000');
    expect(res.status).toBe(200);
    expect(orchestratorCallCount).toBe(1);
    expect(res.body).toHaveLength(2);
  });

  it('supports mock supplier endpoints and toggling simulated downtime', async () => {
    const app = createApp({ cache, orchestrator: mockOrchestrator });

    const supARes = await request(app).get('/supplierA/hotels?city=delhi');
    expect(supARes.status).toBe(200);
    expect(supARes.body.length).toBeGreaterThan(0);

    const toggleDown = await request(app)
      .post('/supplierB/status')
      .send({ up: false });
    expect(toggleDown.status).toBe(200);

    const supBDown = await request(app).get('/supplierB/hotels?city=delhi');
    expect(supBDown.status).toBe(503);

    const supBFailQuery = await request(app).get('/supplierA/hotels?city=delhi&fail=true');
    expect(supBFailQuery.status).toBe(503);
  });

  it('reports supplier and infrastructure health on /health', async () => {
    const healthyProbe = async (name: SupplierName): Promise<SupplierHealth> => ({
      name,
      status: 'up',
      latencyMs: 2,
    });

    const app = createApp({
      cache,
      orchestrator: mockOrchestrator,
      probeSupplier: healthyProbe,
    });

    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.suppliers.supplierA.status).toBe('up');
    expect(res.body.suppliers.supplierB.status).toBe('up');

    const degradedProbe = async (name: SupplierName): Promise<SupplierHealth> =>
      name === 'Supplier B'
        ? { name, status: 'down', latencyMs: 12, error: 'HTTP 503' }
        : { name, status: 'up', latencyMs: 3 };

    const degradedApp = createApp({
      cache,
      orchestrator: mockOrchestrator,
      probeSupplier: degradedProbe,
    });

    const degradedRes = await request(degradedApp).get('/health');
    expect(degradedRes.status).toBe(200);
    expect(degradedRes.body.status).toBe('degraded');
    expect(degradedRes.body.suppliers.supplierB.status).toBe('down');
  });
});
