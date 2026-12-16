import http from 'node:http';
import { config } from './config/index.js';
import { logger } from './utils/logger.js';
import { openDatabase } from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { TelemetryBuffer } from './db/telemetryBuffer.js';
import { DeviceRepository } from './db/deviceRepo.js';
import { TelemetryRepository } from './db/telemetryRepo.js';
import { EventsRepository } from './db/eventsRepo.js';
import { AuditRepository } from './db/auditRepo.js';
import { AlarmManager } from './alarms/alarmManager.js';
import { TestRunManager } from './metrics/testRunManager.js';
import { runRetentionJob } from './jobs/retentionJob.js';
import { createRuntimeState } from './state/runtimeState.js';
import { createMqttPipeline } from './mqtt/pipeline.js';
import { createMqttClient } from './mqtt/client.js';
import { createRealtimeServer } from './realtime/socket.js';
import { createApp } from './api/app.js';

function bootstrap() {
  const db = openDatabase(config.DB_PATH);
  runMigrations(db);

  const telemetryBuffer = new TelemetryBuffer(db, {
    flushIntervalMs: config.BATCH_INTERVAL_MS,
    maxRows: config.BATCH_MAX_ROWS,
    logger,
  });
  telemetryBuffer.start();

  const deviceRepo = new DeviceRepository(db);
  const telemetryRepo = new TelemetryRepository(db);
  const eventsRepo = new EventsRepository(db);
  const auditRepo = new AuditRepository(db);
  const runtimeState = createRuntimeState({
    db,
    staleThresholdMs: config.STALE_THRESHOLD_MS,
  });

  let prevTelemetry = null;
  let realtime = null;
  const alarmManager = new AlarmManager({
    db,
    eventsRepo,
    onAlarmChange(payload) {
      if (realtime) {
        const summary = alarmManager.getSummary();
        const activeAlarmCount = summary.critical + summary.high + summary.medium + summary.low;
        realtime.emitAlarmUpdate({ ...payload, summary, activeAlarmCount });
      }
    },
  });
  const pipeline = createMqttPipeline({
    topicRoot: config.TOPIC_ROOT,
    telemetryBuffer,
    deviceRepo,
    logger,
    onTelemetryAccepted(telemetry) {
      // Catat peristiwa otomatis bila setpoint, mode, atau controller berubah
      if (prevTelemetry) {
        if (prevTelemetry.setpoint_suhu !== telemetry.setpoint_suhu) {
          eventsRepo.record({
            ts: telemetry.ts_server,
            device_id: telemetry.device_id,
            jenis: 'setpoint_change',
            detail: { from: prevTelemetry.setpoint_suhu, to: telemetry.setpoint_suhu },
          });
        }
        if (prevTelemetry.mode !== telemetry.mode) {
          eventsRepo.record({
            ts: telemetry.ts_server,
            device_id: telemetry.device_id,
            jenis: 'mode_change',
            detail: { from: prevTelemetry.mode, to: telemetry.mode },
          });
        }
        if (prevTelemetry.controller !== telemetry.controller) {
          eventsRepo.record({
            ts: telemetry.ts_server,
            device_id: telemetry.device_id,
            jenis: 'controller_change',
            detail: { from: prevTelemetry.controller, to: telemetry.controller },
          });
        }
      }
      prevTelemetry = telemetry;
      alarmManager.evaluateTelemetry(telemetry);

      const updated = runtimeState.pushTelemetry(telemetry);
      if (realtime) {
        realtime.emitTelemetry({
          telemetry: { ...updated.telemetry, stale: false },
          shadowFuzzy: updated.shadowFuzzy,
          espFuzzy: telemetry.fuzzy ?? null,
          devices: deviceRepo.list(),
        });
      }
    },
    onStatusChanged(statusPayload) {
      if (realtime) {
        realtime.emitDeviceStatus({
          ...statusPayload,
          devices: deviceRepo.list(),
        });
      }
    },
  });

  const mqttClient = createMqttClient({ config, logger, pipeline });
  const testRunManager = new TestRunManager({
    db,
    mqttClient,
    telemetryBuffer,
    runtimeState,
    auditRepo,
    eventsRepo,
    topicRoot: config.TOPIC_ROOT,
  });
  let shutdownFn = null;
  const app = createApp({
    db,
    config,
    runtimeState,
    deviceRepo,
    mqttClient,
    pipeline,
    telemetryBuffer,
    telemetryRepo,
    eventsRepo,
    auditRepo,
    alarmManager,
    testRunManager,
    onRestart: () => {
      if (shutdownFn) shutdownFn('GIT_PULL_RESTART');
    },
  });

  const httpServer = http.createServer(app);
  realtime = createRealtimeServer(httpServer, {
    runtimeState,
    deviceRepo,
    mqttClient,
    logger,
  });

  // Pantau status koneksi MQTT ke Socket.IO
  mqttClient.client.on('connect', () => realtime.emitMqttStatus(true));
  mqttClient.client.on('close', () => realtime.emitMqttStatus(false));

  // Deteksi data basi periodik tiap 2 detik
  let lastStaleState = true;
  const defaultDeviceId = config.TOPIC_ROOT.split('/').filter(Boolean).pop() || 'fuzzy01';
  const staleTimer = setInterval(() => {
    alarmManager.checkStale(defaultDeviceId);
    const staleNow = runtimeState.isStale();
    if (staleNow !== lastStaleState) {
      lastStaleState = staleNow;
      if (staleNow) {
        const snap = runtimeState.getLatestSnapshot();
        realtime.emitTelemetry({
          telemetry: snap.telemetry,
          shadowFuzzy: snap.shadowFuzzy,
          devices: deviceRepo.list(),
        });
      }
    }
  }, 2000);
  if (typeof staleTimer.unref === 'function') staleTimer.unref();

  // Tugas harian retensi & agregasi database (setiap 24 jam)
  const retentionTimer = setInterval(() => {
    try {
      runRetentionJob(db, {
        rawRetentionDays: config.RAW_RETENTION_DAYS,
        aggRetentionDays: config.AGG_RETENTION_DAYS,
        logger,
      });
    } catch (err) {
      logger.error({ err }, 'Gagal menjalankan tugas retensi harian');
    }
  }, 24 * 3600 * 1000);
  if (typeof retentionTimer.unref === 'function') retentionTimer.unref();

  httpServer.listen(config.PORT, () => {
    logger.info({ port: config.PORT, env: config.NODE_ENV }, 'Server HMI berjalan');
  });

  async function shutdown(signal) {
    logger.info({ signal }, 'Menutup server dengan aman...');
    clearInterval(staleTimer);
    clearInterval(retentionTimer);
    try {
      const flushed = telemetryBuffer.stop();
      logger.info({ flushed }, 'Buffer telemetri dikosongkan ke SQLite');
    } catch (err) {
      logger.error({ err }, 'Gagal flush buffer saat shutdown');
    }
    await mqttClient.close();
    httpServer.close(() => {
      db.close();
      process.exit(0);
    });
    // Pengaman batas waktu tutup
    setTimeout(() => process.exit(1), 5000).unref();
  }

  shutdownFn = shutdown;
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap();
