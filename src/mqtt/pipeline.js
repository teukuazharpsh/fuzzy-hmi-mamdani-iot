import { parseTelemetryPayload, statusPayloadSchema } from './schemas.js';

/**
 * Mengelola alur pesan MQTT masuk: validasi payload, buffer telemetri,
 * pembaruan status perangkat, dan pelacakan metrik komunikasi.
 */
export function createMqttPipeline({
  topicRoot,
  telemetryBuffer,
  deviceRepo,
  logger,
  onTelemetryAccepted = null,
  onStatusChanged = null,
  onDeviceAlarm = null,
  onCmdAck = null,
}) {
  const defaultDeviceId = topicRoot.split('/').filter(Boolean).pop() || 'fuzzy01';

  const stats = {
    validCount: 0,
    rejectedCount: 0,
    lastLatencyMs: null,
    lastTelemetryAt: null,
    recentTimestamps: [],
  };

  function recordMessageTimestamp(nowMs) {
    stats.recentTimestamps.push(nowMs);
    const cutoff = nowMs - 60_000;
    while (stats.recentTimestamps.length > 0 && stats.recentTimestamps[0] < cutoff) {
      stats.recentTimestamps.shift();
    }
  }

  function handleMessage(topic, rawPayload) {
    const now = new Date();
    const tsServer = now.toISOString();

    if (topic === `${topicRoot}/telemetry`) {
      const parsed = parseTelemetryPayload(rawPayload, defaultDeviceId);
      if (!parsed.ok) {
        stats.rejectedCount += 1;
        if (logger) {
          logger.warn({ topic, reason: parsed.error }, 'Payload telemetri ditolak');
        }
        return { accepted: false, reason: parsed.error };
      }

      const d = parsed.data;
      const deviceTimeMs = Date.parse(d.ts);
      if (Number.isFinite(deviceTimeMs)) {
        stats.lastLatencyMs = Math.max(0, now.getTime() - deviceTimeMs);
      }
      stats.validCount += 1;
      stats.lastTelemetryAt = tsServer;
      recordMessageTimestamp(now.getTime());

      const row = {
        ts_device: d.ts,
        ts_server: tsServer,
        suhu: d.input.suhu,
        kelembapan: d.input.kelembapan,
        pwm_kipas: d.output.pwm_kipas,
        setpoint_suhu: d.setpoint.suhu,
        mode: d.mode,
        quality: d.quality,
        controller: d.controller,
        device_id: d.device_id,
      };

      telemetryBuffer.push(row);
      deviceRepo.upsertFromTelemetry({
        device_id: d.device_id,
        firmware: d.firmware ?? null,
        rssi: d.rssi ?? null,
        ts_server: tsServer,
      });

      if (onTelemetryAccepted) {
        onTelemetryAccepted({ ...row, fuzzy: d.fuzzy ?? null, rssi: d.rssi ?? null });
      }
      return { accepted: true, row };
    }

    if (topic === `${topicRoot}/status`) {
      const text = (Buffer.isBuffer(rawPayload) ? rawPayload.toString('utf8') : String(rawPayload)).trim();
      const parsed = statusPayloadSchema.safeParse(text);
      if (!parsed.success) {
        stats.rejectedCount += 1;
        if (logger) {
          logger.warn({ topic, payload: text }, 'Payload status tidak valid');
        }
        return { accepted: false, reason: 'Status harus online atau offline' };
      }
      deviceRepo.updateStatus(defaultDeviceId, parsed.data, tsServer);
      if (onStatusChanged) {
        onStatusChanged({ device_id: defaultDeviceId, status: parsed.data, ts: tsServer });
      }
      return { accepted: true, status: parsed.data };
    }

    if (topic === `${topicRoot}/alarm`) {
      try {
        const text = Buffer.isBuffer(rawPayload) ? rawPayload.toString('utf8') : String(rawPayload);
        const alarmData = JSON.parse(text);
        if (onDeviceAlarm) {
          onDeviceAlarm(alarmData);
        }
        return { accepted: true };
      } catch (err) {
        stats.rejectedCount += 1;
        if (logger) {
          logger.warn({ topic, err: err.message }, 'Payload alarm perangkat tidak valid');
        }
        return { accepted: false, reason: err.message };
      }
    }

    if (topic === `${topicRoot}/cmd/ack`) {
      try {
        const text = Buffer.isBuffer(rawPayload) ? rawPayload.toString('utf8') : String(rawPayload);
        const ackData = JSON.parse(text);
        if (onCmdAck) {
          onCmdAck(ackData);
        }
        return { accepted: true };
      } catch {
        return { accepted: false, reason: 'Ack bukan JSON valid' };
      }
    }

    return { accepted: false, reason: 'Topik tidak dikenali' };
  }

  function getStats() {
    const nowMs = Date.now();
    const cutoff = nowMs - 60_000;
    const recent = stats.recentTimestamps.filter((t) => t >= cutoff);
    return {
      validCount: stats.validCount,
      rejectedCount: stats.rejectedCount,
      lastLatencyMs: stats.lastLatencyMs,
      lastTelemetryAt: stats.lastTelemetryAt,
      messagesPerMin: recent.length,
    };
  }

  return {
    handleMessage,
    getStats,
  };
}
