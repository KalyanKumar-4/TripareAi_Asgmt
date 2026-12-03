import 'dotenv/config';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  redis: {
    host: string;
    port: number;
    cacheTtlSeconds: number;
  };
  temporal: {
    address: string;
    namespace: string;
    taskQueue: string;
  };
  suppliers: {
    supplierAUrl: string;
    supplierBUrl: string;
    timeoutMs: number;
  };
}

function parseIntOrDefault(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

export function loadConfig(): AppConfig {
  const port = parseIntOrDefault(process.env.PORT, 3000);
  return {
    port,
    nodeEnv: process.env.NODE_ENV ?? 'development',
    redis: {
      host: process.env.REDIS_HOST ?? 'localhost',
      port: parseIntOrDefault(process.env.REDIS_PORT, 6379),
      cacheTtlSeconds: parseIntOrDefault(process.env.HOTEL_CACHE_TTL_SECONDS, 300),
    },
    temporal: {
      address: process.env.TEMPORAL_ADDRESS ?? 'localhost:7233',
      namespace: process.env.TEMPORAL_NAMESPACE ?? 'default',
      taskQueue: process.env.TEMPORAL_TASK_QUEUE ?? 'hotel-offers',
    },
    suppliers: {
      supplierAUrl: process.env.SUPPLIER_A_URL ?? `http://localhost:${port}/supplierA/hotels`,
      supplierBUrl: process.env.SUPPLIER_B_URL ?? `http://localhost:${port}/supplierB/hotels`,
      timeoutMs: parseIntOrDefault(process.env.SUPPLIER_TIMEOUT_MS, 3000),
    },
  };
}

export const config = loadConfig();
