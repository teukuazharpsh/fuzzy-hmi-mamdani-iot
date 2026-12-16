import 'dotenv/config';
import { z } from 'zod';

// Skema validasi konfigurasi lingkungan aplikasi
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DB_PATH: z.string().min(1).default('./data/fuzzy_hmi.db'),
  TOPIC_ROOT: z.string().min(1).default('polindo/lab1/zona1/fuzzy01'),
  MQTT_URL: z.string().min(1).default('mqtt://broker.hivemq.com:1883'),
  MQTT_USERNAME: z.string().optional().default(''),
  MQTT_PASSWORD: z.string().optional().default(''),
  MQTT_CA_PATH: z.string().optional().default(''),
  MQTT_REJECT_UNAUTHORIZED: z
    .enum(['true', 'false'])
    .optional()
    .default('true')
    .transform((v) => v === 'true'),
  JWT_SECRET: z.string().min(16).default('dev_jwt_secret_ganti_saat_produksi_minimal_32'),
  JWT_EXPIRES_IN: z.string().min(1).default('8h'),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .default('false')
    .transform((v) => v === 'true'),
  BATCH_INTERVAL_MS: z.coerce.number().int().min(500).max(60000).default(5000),
  BATCH_MAX_ROWS: z.coerce.number().int().min(10).max(5000).default(200),
  STALE_THRESHOLD_MS: z.coerce.number().int().min(2000).max(120000).default(10000),
  RAW_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(14),
  AGG_RETENTION_DAYS: z.coerce.number().int().min(7).max(3650).default(365),
  SEED_VIEWER_PASS: z.string().min(6).default('viewer123'),
  SEED_OPERATOR_PASS: z.string().min(6).default('operator123'),
  SEED_ENGINEER_PASS: z.string().min(6).default('engineer123'),
});

/**
 * Memuat dan memvalidasi konfigurasi dari variabel lingkungan.
 */
export function loadConfig(env = process.env) {
  return envSchema.parse(env);
}

export const config = loadConfig();
