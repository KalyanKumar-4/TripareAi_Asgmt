export type SupplierName = 'Supplier A' | 'Supplier B';

export interface SupplierHotel {
  hotelId: string;
  name: string;
  price: number;
  city: string;
  commissionPct: number;
}

export interface HotelOffer {
  name: string;
  price: number;
  supplier: SupplierName;
  commissionPct: number;
}

export interface PriceFilter {
  minPrice?: number;
  maxPrice?: number;
}

export interface SupplierHealth {
  name: SupplierName;
  status: 'up' | 'down';
  latencyMs: number;
  error?: string;
}
