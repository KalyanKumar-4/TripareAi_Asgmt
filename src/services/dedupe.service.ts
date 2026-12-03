import { HotelOffer, SupplierHotel, SupplierName } from '../types';

function toHotelOffer(hotel: SupplierHotel, supplier: SupplierName): HotelOffer {
  return {
    name: hotel.name.trim(),
    price: hotel.price,
    supplier,
    commissionPct: hotel.commissionPct,
  };
}

function isBetterOffer(candidate: HotelOffer, current: HotelOffer): boolean {
  if (candidate.price !== current.price) {
    return candidate.price < current.price;
  }
  // Prefer higher commission when prices are tied
  return candidate.commissionPct > current.commissionPct;
}

export function deduplicateOffers(
  supplierAOffers: SupplierHotel[],
  supplierBOffers: SupplierHotel[]
): HotelOffer[] {
  const bestByName = new Map<string, HotelOffer>();

  const consider = (hotels: SupplierHotel[], supplier: SupplierName) => {
    for (const hotel of hotels) {
      const normalizedName = hotel.name.trim().toLowerCase();
      if (!normalizedName) continue;

      const candidate = toHotelOffer(hotel, supplier);
      const existing = bestByName.get(normalizedName);

      if (!existing || isBetterOffer(candidate, existing)) {
        bestByName.set(normalizedName, candidate);
      }
    }
  };

  consider(supplierAOffers, 'Supplier A');
  consider(supplierBOffers, 'Supplier B');

  return Array.from(bestByName.values()).sort((a, b) => a.price - b.price);
}
