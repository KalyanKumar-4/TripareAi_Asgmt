import { describe, expect, it } from 'vitest';
import type Redis from 'ioredis';
import { RedisHotelCache } from '../src/services/redis.service';
import { HotelOffer } from '../src/types';

class FakeRedisClient {
  private zsets = new Map<string, Map<string, number>>();
  private hashes = new Map<string, Map<string, string>>();
  private strings = new Map<string, string>();

  on() {
    return this;
  }

  async ping() {
    return 'PONG';
  }

  async exists(key: string) {
    return this.strings.has(key) ? 1 : 0;
  }

  async zrangebyscore(key: string, min: string, max: string) {
    const zset = this.zsets.get(key);
    if (!zset) return [];
    const minVal = min === '-inf' ? -Infinity : Number(min);
    const maxVal = max === '+inf' ? Infinity : Number(max);

    return Array.from(zset.entries())
      .filter(([, score]) => score >= minVal && score <= maxVal)
      .sort((a, b) => a[1] - b[1])
      .map(([member]) => member);
  }

  async hmget(key: string, ...fields: string[]) {
    const hash = this.hashes.get(key);
    return fields.map((field) => hash?.get(field) ?? null);
  }

  multi() {
    const ops: Array<() => void> = [];
    const chain = {
      del: (...keys: string[]) => {
        ops.push(() => {
          for (const k of keys) {
            this.zsets.delete(k);
            this.hashes.delete(k);
            this.strings.delete(k);
          }
        });
        return chain;
      },
      zadd: (key: string, score: number, member: string) => {
        ops.push(() => {
          if (!this.zsets.has(key)) this.zsets.set(key, new Map());
          this.zsets.get(key)!.set(member, score);
        });
        return chain;
      },
      hset: (key: string, field: string, value: string) => {
        ops.push(() => {
          if (!this.hashes.has(key)) this.hashes.set(key, new Map());
          this.hashes.get(key)!.set(field, value);
        });
        return chain;
      },
      expire: () => chain,
      set: (key: string, value: string) => {
        ops.push(() => {
          this.strings.set(key, value);
        });
        return chain;
      },
      exec: async () => {
        for (const op of ops) op();
        return [];
      },
    };
    return chain;
  }

  async quit() {
    return 'OK';
  }
}

describe('RedisHotelCache', () => {
  it('stores offers and filters by price range inside the sorted set', async () => {
    const fakeRedis = new FakeRedisClient();
    const cache = new RedisHotelCache(fakeRedis as unknown as Redis, 300);

    const offers: HotelOffer[] = [
      { name: 'Lemon Tree', price: 4200, supplier: 'Supplier A', commissionPct: 12 },
      { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
      { name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 },
      { name: 'Taj Palace', price: 9200, supplier: 'Supplier B', commissionPct: 18 },
    ];

    await cache.saveOffers('Delhi', offers);

    expect(await cache.isCityHydrated('delhi')).toBe(true);
    expect(await cache.isCityHydrated('mumbai')).toBe(false);

    const midRange = await cache.getOffersByPriceRange('delhi', { minPrice: 5000, maxPrice: 6000 });
    expect(midRange).toEqual([
      { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
      { name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 },
    ]);

    const upperOnly = await cache.getOffersByPriceRange('delhi', { maxPrice: 5500 });
    expect(upperOnly).toHaveLength(2);

    const lowerOnly = await cache.getOffersByPriceRange('delhi', { minPrice: 9000 });
    expect(lowerOnly).toHaveLength(1);
    expect(lowerOnly[0].name).toBe('Taj Palace');
  });
});
