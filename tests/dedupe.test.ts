import { describe, expect, it } from 'vitest';
import { deduplicateOffers } from '../src/services/dedupe.service';
import { SupplierHotel } from '../src/types';

describe('deduplicateOffers', () => {
  it('picks the cheaper price for overlapping hotel names and preserves unique ones', () => {
    const supplierA: SupplierHotel[] = [
      { hotelId: 'a1', name: 'Holtin', price: 6000, city: 'delhi', commissionPct: 10 },
      { hotelId: 'a2', name: 'Radison', price: 5900, city: 'delhi', commissionPct: 13 },
      { hotelId: 'a4', name: 'Lemon Tree', price: 4200, city: 'delhi', commissionPct: 12 },
    ];

    const supplierB: SupplierHotel[] = [
      { hotelId: 'b1', name: 'Holtin', price: 5340, city: 'delhi', commissionPct: 20 },
      { hotelId: 'b2', name: 'Radison', price: 6400, city: 'delhi', commissionPct: 15 },
      { hotelId: 'b4', name: 'ITC Maurya', price: 11200, city: 'delhi', commissionPct: 16 },
    ];

    const result = deduplicateOffers(supplierA, supplierB);

    expect(result).toEqual([
      { name: 'Lemon Tree', price: 4200, supplier: 'Supplier A', commissionPct: 12 },
      { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
      { name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 },
      { name: 'ITC Maurya', price: 11200, supplier: 'Supplier B', commissionPct: 16 },
    ]);
  });

  it('normalizes whitespace and casing when matching hotel names and breaks price ties by higher commission', () => {
    const supplierA: SupplierHotel[] = [
      { hotelId: 'a1', name: '  Holtin ', price: 5500, city: 'delhi', commissionPct: 10 },
    ];
    const supplierB: SupplierHotel[] = [
      { hotelId: 'b1', name: 'holtin', price: 5500, city: 'delhi', commissionPct: 18 },
    ];

    const result = deduplicateOffers(supplierA, supplierB);

    expect(result).toEqual([
      { name: 'holtin', price: 5500, supplier: 'Supplier B', commissionPct: 18 },
    ]);
  });

  it('returns empty array when both suppliers return no results', () => {
    expect(deduplicateOffers([], [])).toEqual([]);
  });
});
