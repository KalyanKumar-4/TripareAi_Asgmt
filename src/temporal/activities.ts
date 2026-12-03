import { Context } from '@temporalio/activity';
import { config } from '../config/env';
import { redisHotelCache } from '../services/redis.service';
import { HotelOffer, SupplierHotel, SupplierName } from '../types';
import { logger } from '../utils/logger';

async function fetchFromSupplier(
  supplierName: SupplierName,
  baseUrl: string,
  city: string
): Promise<SupplierHotel[]> {
  const activityInfo = Context.current().info;
  const url = new URL(baseUrl);
  url.searchParams.set('city', city);

  logger.info('Fetching hotels from supplier', {
    supplier: supplierName,
    city,
    attempt: activityInfo.attempt,
    url: url.toString(),
  });

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(config.suppliers.timeoutMs),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`${supplierName} responded with HTTP ${response.status}: ${body}`);
  }

  const hotels = (await response.json()) as SupplierHotel[];
  logger.info('Received hotels from supplier', {
    supplier: supplierName,
    city,
    count: hotels.length,
  });

  return hotels;
}

export async function fetchSupplierA(city: string): Promise<SupplierHotel[]> {
  return fetchFromSupplier('Supplier A', config.suppliers.supplierAUrl, city);
}

export async function fetchSupplierB(city: string): Promise<SupplierHotel[]> {
  return fetchFromSupplier('Supplier B', config.suppliers.supplierBUrl, city);
}

export async function saveOffersToCache(city: string, offers: HotelOffer[]): Promise<void> {
  await redisHotelCache.saveOffers(city, offers);
}
