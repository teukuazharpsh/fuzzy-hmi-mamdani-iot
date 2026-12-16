import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { createTelemetryRouter } from './routes/telemetry.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createAuthRouter } from './routes/auth.js';
import { createCmdRouter } from './routes/cmd.js';
import { createAlarmsRouter } from './routes/alarms.js';
import { createTestRunsRouter } from './routes/testRuns.js';
import { createConfigRouter } from './routes/config.js';
import { createAdminRouter } from './routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../../public');

/**
 * Membangun aplikasi Express beserta rute publik awal (/api/health, /api/overview, /api/fuzzy/state).
 */
export function createApp({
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
  onRestart,
}) {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          upgradeInsecureRequests: null,
        },
      },
      crossOriginOpenerPolicy: false,
      originAgentCluster: false,
    })
  );
  app.use(express.json({ limit: '256kb' }));
  app.use(express.static(PUBLIC_DIR));

  if (config && auditRepo) {
    const authMiddleware = createAuthMiddleware({ db, jwtSecret: config.JWT_SECRET });
    app.use('/api/auth', createAuthRouter({ db, config, auditRepo, authMiddleware }));
    if (eventsRepo) {
      app.use(
        '/api',
        createCmdRouter({
          authMiddleware,
          mqttClient,
          auditRepo,
          eventsRepo,
          topicRoot: config.TOPIC_ROOT,
        })
      );
    }
    if (alarmManager) {
      app.use('/api', createAlarmsRouter({ alarmManager, authMiddleware, auditRepo }));
    }
    if (testRunManager) {
      app.use('/api', createTestRunsRouter({ testRunManager, authMiddleware }));
    }
    app.use(
      '/api',
      createConfigRouter({
        db,
        runtimeState,
        alarmManager,
        authMiddleware,
        auditRepo,
        eventsRepo,
        topicRoot: config.TOPIC_ROOT,
      })
    );
    app.use('/api', createAdminRouter({ db, deviceRepo, authMiddleware, auditRepo, onRestart }));
  }

  if (telemetryRepo && eventsRepo) {
    app.use('/api', createTelemetryRouter({ telemetryRepo, eventsRepo }));
  }

  // Pemeriksaan kesehatan sistem (MQTT, SQLite, memori, uptime, metrik pesan)
  app.get('/api/health', (_req, res) => {
    const mem = process.memoryUsage();
    let dbOk = false;
    try {
      const row = db.prepare('SELECT 1 AS ok').get();
      dbOk = row?.ok === 1;
    } catch {
      dbOk = false;
    }

    const mqttStats = pipeline.getStats();
    const bufferStats = telemetryBuffer.getStats();

    let disk = null;
    try {
      if (typeof fs.statfsSync === 'function') {
        const st = fs.statfsSync(process.cwd());
        const totalMB = Math.round((st.blocks * st.bsize) / 1024 / 1024);
        const freeMB = Math.round((st.bavail * st.bsize) / 1024 / 1024);
        disk = { totalMB, freeMB, usedPct: totalMB > 0 ? Math.round(((totalMB - freeMB) / totalMB) * 100) : 0 };
      }
    } catch {
      disk = null;
    }

    res.json({
      ok: dbOk,
      uptimeSec: Math.round(process.uptime()),
      mqtt: {
        connected: mqttClient.isConnected(),
        validMessages: mqttStats.validCount,
        rejectedMessages: mqttStats.rejectedCount,
        messagesPerMin: mqttStats.messagesPerMin,
        lastLatencyMs: mqttStats.lastLatencyMs,
        lastTelemetryAt: mqttStats.lastTelemetryAt,
      },
      database: {
        connected: dbOk,
        bufferedRows: bufferStats.bufferedCount,
        flushedTotal: bufferStats.flushedTotal,
        lastFlushAt: bufferStats.lastFlushAt,
      },
      memoryMB: {
        rss: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
        heapUsed: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
        heapTotal: Math.round((mem.heapTotal / 1024 / 1024) * 10) / 10,
      },
      disk,
    });
  });

  // Ringkasan untuk halaman Overview
  app.get('/api/overview', (_req, res) => {
    const snapshot = runtimeState.getLatestSnapshot();
    const devices = deviceRepo.list();
    const topAlarm =
      db
        .prepare(
          `SELECT * FROM alarms
           WHERE status IN ('active', 'acknowledged')
           ORDER BY CASE prioritas
             WHEN 'critical' THEN 1
             WHEN 'high' THEN 2
             WHEN 'medium' THEN 3
             ELSE 4
           END, ts_raised DESC
           LIMIT 1`
        )
        .get() ?? null;

    const activeAlarmCount =
      db.prepare("SELECT COUNT(*) AS count FROM alarms WHERE status IN ('active', 'acknowledged')").get()?.count ?? 0;

    res.json({
      ...snapshot,
      devices,
      mqttConnected: mqttClient.isConnected(),
      topAlarm,
      activeAlarmCount,
    });
  });

  // Keadaan Fuzzy Mamdani terkini (konfigurasi aktif + hasil shadow + perbandingan ESP32)
  app.get('/api/fuzzy/state', (_req, res) => {
    const snapshot = runtimeState.getLatestSnapshot();
    const espPwm = snapshot.telemetry?.pwm_kipas ?? null;
    const backendPwm = snapshot.shadowFuzzy?.output ?? null;
    const diff =
      espPwm !== null && backendPwm !== null
        ? Math.round(Math.abs(espPwm - backendPwm) * 100) / 100
        : null;

    res.json({
      fuzzyConfig: snapshot.fuzzyConfig,
      telemetry: snapshot.telemetry,
      shadowFuzzy: snapshot.shadowFuzzy,
      comparison: {
        espPwm,
        backendPwm,
        diff,
      },
    });
  });

  return app;
}
