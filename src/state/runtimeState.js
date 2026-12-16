import { evaluateMamdani } from '../fuzzy/engine.js';
import { INITIAL_FUZZY_DEFINITION } from '../db/seed.js';

/**
 * Menyimpan keadaan langsung (in-memory) untuk Overview, shadow fuzzy,
 * deteksi data basi (stale), dan buffer tren 10 menit terakhir.
 */
export function createRuntimeState({ db, staleThresholdMs = 10_000 }) {
  let activeFuzzyConfig = loadActiveFuzzyConfig();
  let latestTelemetry = null;
  let latestShadowFuzzy = null;
  let lastReceivedAtMs = 0;
  const recentTrend = []; // Maksimal ~600 titik (10 menit @ 1Hz)

  function loadActiveFuzzyConfig() {
    const row = db
      .prepare('SELECT id, versi, definisi, dibuat_oleh, ts FROM fuzzy_config WHERE aktif = 1 ORDER BY versi DESC LIMIT 1')
      .get();
    if (!row) {
      return {
        versi: 1,
        definisi: INITIAL_FUZZY_DEFINITION,
        dibuat_oleh: 'system',
        ts: new Date().toISOString(),
      };
    }
    return {
      ...row,
      definisi: JSON.parse(row.definisi),
    };
  }

  function reloadFuzzyConfig() {
    activeFuzzyConfig = loadActiveFuzzyConfig();
    if (latestTelemetry) {
      latestShadowFuzzy = evaluateMamdani(
        activeFuzzyConfig.definisi,
        latestTelemetry.suhu,
        latestTelemetry.kelembapan
      );
    }
    return activeFuzzyConfig;
  }

  function pushTelemetry(telemetry) {
    lastReceivedAtMs = Date.now();
    latestTelemetry = telemetry;
    latestShadowFuzzy = evaluateMamdani(
      activeFuzzyConfig.definisi,
      telemetry.suhu,
      telemetry.kelembapan
    );

    recentTrend.push({
      ts: telemetry.ts_server,
      suhu: telemetry.suhu,
      kelembapan: telemetry.kelembapan,
      pwm_kipas: telemetry.pwm_kipas,
      setpoint_suhu: telemetry.setpoint_suhu,
      quality: telemetry.quality,
    });
    if (recentTrend.length > 600) {
      recentTrend.shift();
    }

    return {
      telemetry: latestTelemetry,
      shadowFuzzy: latestShadowFuzzy,
    };
  }

  function isStale(nowMs = Date.now()) {
    if (!latestTelemetry || lastReceivedAtMs === 0) return true;
    return nowMs - lastReceivedAtMs > staleThresholdMs;
  }

  function getLatestSnapshot() {
    const stale = isStale();
    const telemetry = latestTelemetry
      ? {
          ...latestTelemetry,
          quality: stale ? 'stale' : latestTelemetry.quality,
          stale,
        }
      : null;

    return {
      telemetry,
      stale,
      fuzzyConfig: activeFuzzyConfig,
      shadowFuzzy: latestShadowFuzzy,
      recentTrend: recentTrend.slice(),
    };
  }

  return {
    reloadFuzzyConfig,
    pushTelemetry,
    isStale,
    getLatestSnapshot,
    getActiveFuzzyConfig: () => activeFuzzyConfig,
  };
}
