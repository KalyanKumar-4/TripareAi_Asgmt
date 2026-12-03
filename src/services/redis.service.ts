import Redis from 'ioredis';
import { config } from '../config/env';
import { HotelOffer, PriceFilter } from '../types';
import { logger } from '../utils/logger';

export interface HotelCache {
  isCityHydrated(city: string): Promise<boolean>;
  saveOffers(city: string, offers: HotelOffer[]): Promise<void>;
  getOffersByPriceRange(city: string, filter: PriceFilter): Promise<HotelOffer[]>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export class RedisHotelCache implements HotelCache {
  private readonly client: Redis;
  private readonly ttlSeconds: number;

  constructor(client?: Redis, ttlSeconds = config.redis.cacheTtlSeconds) {
    this.ttlSeconds = ttlSeconds;
    this.client =
      client ??
      new Redis({
        host: config.redis.host,
        port: config.redis.port,
        maxRetriesPerRequest: 3,
        lazyConnect: true,
      });

    this.client.on('error', (err) => {
      logger.error('Redis connection error', { error: err.message });
    });
  }

  private normalizeCity(city: string): string {
    return city.trim().toLowerCase();
  }

  private keysForCity(city: string) {
    const normalized = this.normalizeCity(city);
    return {
      pricesKey: `hotels:${normalized}:prices`,
      offersKey: `hotels:${normalized}:offers`,
      hydratedKey: `hotels:${normalized}:hydrated`,
    };
  }

  async isCityHydrated(city: string): Promise<boolean> {
    const { hydratedKey } = this.keysForCity(city);
    const exists = await this.client.exists(hydratedKey);
    return exists === 1;
  }

  async saveOffers(city: string, offers: HotelOffer[]): Promise<void> {
    const { pricesKey, offersKey, hydratedKey } = this.keysForCity(city);
    const pipeline = this.client.multi();

    pipeline.del(pricesKey, offersKey);

    for (const offer of offers) {
      const member = offer.name.trim().toLowerCase();
      pipeline.zadd(pricesKey, offer.price, member);
      pipeline.hset(offersKey, member, JSON.stringify(offer));
    }

    if (offers.length > 0) {
      pipeline.expire(pricesKey, this.ttlSeconds);
      pipeline.expire(offersKey, this.ttlSeconds);
    }

    // Track hydration separately so empty cities don't miss cache repeatedly
    pipeline.set(hydratedKey, '1', 'EX', this.ttlSeconds);

    await pipeline.exec();
    logger.info('Saved deduplicated offers to Redis', {
      city: this.normalizeCity(city),
      count: offers.length,
    });
  }

  async getOffersByPriceRange(city: string, filter: PriceFilter): Promise<HotelOffer[]> {
    const { pricesKey, offersKey } = this.keysForCity(city);
    const min = filter.minPrice !== undefined ? String(filter.minPrice) : '-inf';
    const max = filter.maxPrice !== undefined ? String(filter.maxPrice) : '+inf';

    const members = await this.client.zrangebyscore(pricesKey, min, max);
    if (members.length === 0) {
      return [];
    }

    const rawOffers = await this.client.hmget(offersKey, ...members);
    const parsed: HotelOffer[] = [];

    for (const raw of rawOffers) {
      if (!raw) continue;
      parsed.push(JSON.parse(raw) as HotelOffer);
    }

    return parsed;
  }

  async ping(): Promise<boolean> {
    try {
      const response = await this.client.ping();
      return response === 'PONG';
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.client.quit();
  }
}

export const redisHotelCache = new RedisHotelCache();
