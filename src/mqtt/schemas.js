import { z } from 'zod';

// Skema validasi payload telemetri JSON dari ESP32
export const telemetryPayloadSchema = z.object({
  ts: z.string().datetime({ offset: true }),
  device_id: z.string().min(1).max(64).optional(),
  input: z.object({
    suhu: z.number().finite(),
    kelembapan: z.number().finite(),
  }),
  output: z.object({
    pwm_kipas: z.number().finite().min(0).max(100),
  }),
  setpoint: z.object({
    suhu: z.number().finite(),
  }),
  mode: z.enum(['auto', 'manual', 'failsafe']),
  quality: z.enum(['good', 'bad', 'stale']),
  controller: z.enum(['fuzzy', 'onoff', 'pid']),
  rssi: z.number().int().finite().optional(),
  firmware: z.string().min(1).max(64).optional(),
  fuzzy: z
    .object({
      membership: z.record(z.string(), z.record(z.string(), z.number().finite())).optional(),
      firing: z.array(z.number().finite()).optional(),
    })
    .optional(),
});

// Skema payload status perangkat (LWT atau retained)
export const statusPayloadSchema = z.enum(['online', 'offline']);

/**
 * Mem-parse dan memvalidasi payload telemetri mentah (Buffer atau string).
 * Mengembalikan { ok: true, data } atau { ok: false, error } tanpa melempar exception.
 */
export function parseTelemetryPayload(rawMessage, defaultDeviceId = 'fuzzy01') {
  let parsedJson;
  try {
    const text = Buffer.isBuffer(rawMessage) ? rawMessage.toString('utf8') : String(rawMessage);
    parsedJson = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `JSON tidak valid: ${err.message}` };
  }

  const result = telemetryPayloadSchema.safeParse(parsedJson);
  if (!result.success) {
    return {
      ok: false,
      error: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    };
  }

  return {
    ok: true,
    data: {
      ...result.data,
      device_id: result.data.device_id ?? defaultDeviceId,
    },
  };
}
