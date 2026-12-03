# Hotel Offer Orchestrator

Aggregates overlapping hotel offers from two supplier APIs using **Temporal.io**, deduplicates offers by hotel name to keep the lowest price, and caches results in **Redis** with native price-range filtering.

## Architecture Overview

```text
Client
  │
  ▼
Express API (:3000)
  ├── GET /api/hotels?city=delhi
  │     └── Temporal Client ──► Temporal Server (:7233) ──► Temporal Worker
  │                                                           ├── fetchSupplierA(city) ──► /supplierA/hotels
  │                                                           ├── fetchSupplierB(city) ──► /supplierB/hotels
  │                                                           ├── deduplicateOffers()
  │                                                           └── saveOffersToCache()  ──► Redis (:6379)
  │
  ├── GET /api/hotels?city=delhi&minPrice=5000&maxPrice=6000
  │     └── Redis ZRANGEBYSCORE (hotels:<city>:prices) + HMGET (hotels:<city>:offers)
  │
  └── GET /health
        └── Probes Supplier A, Supplier B, Redis, and Temporal
```

## Key Design Decisions

1. **Redis-Side Price Filtering (`ZSET` + `HASH`):**
   - Each city stores a Redis Sorted Set (`hotels:<city>:prices`) scored by hotel price and a Hash (`hotels:<city>:offers`) keyed by normalized hotel name.
   - When `minPrice` / `maxPrice` are provided, filtering runs directly inside Redis via `ZRANGEBYSCORE` followed by `HMGET`, avoiding full-list deserialization in Node.js.
   - If a price-filtered request arrives before the city is cached (`hotels:<city>:hydrated` missing), the API triggers the Temporal workflow to hydrate Redis first, then executes the Redis range query.

2. **Graceful Degradation in Temporal:**
   - The workflow calls `fetchSupplierA` and `fetchSupplierB` concurrently using `Promise.allSettled`.
   - Activity retries are bounded (`maximumAttempts: 2`, `startToCloseTimeout: 5s`) so synchronous API callers don't hang if one supplier is unreachable. If only one supplier fails, offers from the healthy supplier are still returned; if both fail, the workflow raises a non-retryable `ApplicationFailure`.

3. **Deterministic Tie-Breaking:**
   - Hotel names are matched case-insensitively after trimming whitespace.
   - When both suppliers quote the exact same price, the offer with the higher `commissionPct` is selected.

4. **Worker Startup Resilience:**
   - `temporalio/auto-setup` takes several seconds to initialize its PostgreSQL schema on cold start. The worker retries Temporal gRPC connections with backoff instead of crash-looping under Docker Compose.

## Setup & Running with Docker Compose

### Prerequisites
- Docker & Docker Compose v2

### Start the Stack
```bash
docker compose up --build
```

Services exposed locally:
- **API & Mock Suppliers:** `http://localhost:3000`
- **Temporal Server:** `localhost:7233`
- **Temporal Web UI:** `http://localhost:8080`
- **Redis:** `localhost:6379`

Allow ~20–30 seconds on first boot for Temporal auto-setup to finish initializing Postgres before hitting `/api/hotels`.

## Local Development (Without Docker for App Processes)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy environment config:
   ```bash
   cp .env.example .env
   ```
3. Ensure Redis (`6379`) and Temporal (`7233`) are running, then start API and Worker in separate terminals:
   ```bash
   npm run dev:api
   npm run dev:worker
   ```

## Testing & Verification

Run unit and API integration tests:
```bash
npm test
npm run typecheck
npm run build
```

## API Usage Examples

**Check overall & supplier health:**
```bash
curl http://localhost:3000/health
```

**Fetch deduplicated offers for Delhi (runs Temporal workflow & caches in Redis):**
```bash
curl "http://localhost:3000/api/hotels?city=delhi"
```

**Filter cached Delhi offers by price range inside Redis:**
```bash
curl "http://localhost:3000/api/hotels?city=delhi&minPrice=5000&maxPrice=6000"
```

**Simulate Supplier B outage and verify fallback:**
```bash
curl -X POST http://localhost:3000/supplierB/status \
  -H "Content-Type: application/json" \
  -d '{"up": false}'

curl http://localhost:3000/health
curl "http://localhost:3000/api/hotels?city=delhi"

# Restore Supplier B
curl -X POST http://localhost:3000/supplierB/status \
  -H "Content-Type: application/json" \
  -d '{"up": true}'
```

## Postman Collection

Import [`postman_collection.json`](./postman_collection.json) into Postman to run all verification scenarios:
- Health check for both suppliers, Redis, and Temporal
- Valid city with overlapping hotels (`city=delhi`)
- Price-range filtering via Redis (`minPrice=5000&maxPrice=6000`)
- City with no offers (`city=jaipur`)
- Simulated Supplier B outage and graceful degradation
