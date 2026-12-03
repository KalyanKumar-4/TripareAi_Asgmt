import { ApplicationFailure, log, proxyActivities } from '@temporalio/workflow';
import type * as activities from './activities';
import { deduplicateOffers } from '../services/dedupe.service';
import { HotelOffer, SupplierHotel } from '../types';

// Keep supplier retries bounded so synchronous HTTP callers degrade gracefully
const { fetchSupplierA, fetchSupplierB } = proxyActivities<typeof activities>({
  startToCloseTimeout: '5 seconds',
  retry: {
    initialInterval: '300ms',
    backoffCoefficient: 2,
    maximumAttempts: 2,
  },
});

const { saveOffersToCache } = proxyActivities<typeof activities>({
  startToCloseTimeout: '5 seconds',
  retry: {
    initialInterval: '250ms',
    maximumAttempts: 3,
  },
});

export async function hotelOfferOrchestratorWorkflow(city: string): Promise<HotelOffer[]> {
  log.info('Starting hotel offer orchestration', { city });

  const [resultA, resultB] = await Promise.allSettled([
    fetchSupplierA(city),
    fetchSupplierB(city),
  ]);

  let offersA: SupplierHotel[] = [];
  let offersB: SupplierHotel[] = [];
  let failedCount = 0;

  if (resultA.status === 'fulfilled') {
    offersA = resultA.value;
  } else {
    failedCount += 1;
    log.warn('Supplier A failed during orchestration', {
      city,
      reason: String(resultA.reason),
    });
  }

  if (resultB.status === 'fulfilled') {
    offersB = resultB.value;
  } else {
    failedCount += 1;
    log.warn('Supplier B failed during orchestration', {
      city,
      reason: String(resultB.reason),
    });
  }

  if (failedCount === 2) {
    throw ApplicationFailure.nonRetryable(
      'Both hotel suppliers failed to respond',
      'SUPPLIERS_UNAVAILABLE'
    );
  }

  const bestOffers = deduplicateOffers(offersA, offersB);
  await saveOffersToCache(city, bestOffers);

  log.info('Completed hotel offer orchestration', {
    city,
    supplierACount: offersA.length,
    supplierBCount: offersB.length,
    deduplicatedCount: bestOffers.length,
  });

  return bestOffers;
}
