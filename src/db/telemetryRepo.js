/**
 * Repositori kueri historis telemetri (otomatis memilih mentah atau 1 menit,
 * dibatasi maksimal ~2000 titik), statistik, dan ekspor CSV.
 */
export class TelemetryRepository {
  constructor(db) {
    this.db = db;
  }

  query({ from, to, resolution = 'auto', maxPoints = 2000 }) {
    const fromMs = Date.parse(from);
    const toMs = Date.parse(to);
    const spanMs = Math.max(0, toMs - fromMs);

    // Gunakan resolusi 1 menit otomatis jika rentang > 6 jam
    const use1m = resolution === '1m' || (resolution === 'auto' && spanMs > 6 * 3600 * 1000);

    if (use1m) {
      let rows = this.db
        .prepare(
          `SELECT bucket_ts AS ts, suhu_avg AS suhu, kelembapan_avg AS kelembapan,
                  pwm_avg AS pwm_kipas, NULL AS setpoint_suhu, 'good' AS quality
           FROM telemetry_1m
           WHERE bucket_ts >= ? AND bucket_ts <= ?
           ORDER BY bucket_ts ASC
           LIMIT ?`
        )
        .all(from, to, maxPoints);

      // Jika telemetry_1m belum terisi (data baru), agregasi 1 menit langsung dari tabel mentah
      if (rows.length === 0) {
        rows = this.db
          .prepare(
            `SELECT strftime('%Y-%m-%dT%H:%M:00.000Z', ts_server) AS ts,
                    ROUND(AVG(suhu), 2) AS suhu,
                    ROUND(AVG(kelembapan), 2) AS kelembapan,
                    ROUND(AVG(pwm_kipas), 2) AS pwm_kipas,
                    ROUND(AVG(setpoint_suhu), 2) AS setpoint_suhu,
                    'good' AS quality
             FROM telemetry
             WHERE ts_server >= ? AND ts_server <= ?
             GROUP BY strftime('%Y-%m-%dT%H:%M:00.000Z', ts_server)
             ORDER BY ts ASC
             LIMIT ?`
          )
          .all(from, to, maxPoints);
      }

      return { resolution: '1m', points: downsample(rows, maxPoints) };
    }

    const rawRows = this.db
      .prepare(
        `SELECT ts_server AS ts, suhu, kelembapan, pwm_kipas, setpoint_suhu, mode, quality, controller
         FROM telemetry
         WHERE ts_server >= ? AND ts_server <= ?
         ORDER BY ts_server ASC`
      )
      .all(from, to);

    return {
      resolution: 'raw',
      points: downsample(rawRows, maxPoints),
    };
  }

  getStats({ from, to }) {
    const row = this.db
      .prepare(
        `SELECT
           MIN(suhu) AS suhu_min,
           MAX(suhu) AS suhu_max,
           AVG(suhu) AS suhu_avg,
           AVG(pwm_kipas) AS pwm_avg,
           COUNT(*) AS sample_count,
           SUM(CASE WHEN quality = 'bad' THEN 1 ELSE 0 END) AS bad_count
         FROM telemetry
         WHERE ts_server >= ? AND ts_server <= ?`
      )
      .get(from, to);

    return {
      suhuMin: row.suhu_min !== null ? Number(row.suhu_min.toFixed(2)) : null,
      suhuMax: row.suhu_max !== null ? Number(row.suhu_max.toFixed(2)) : null,
      suhuAvg: row.suhu_avg !== null ? Number(row.suhu_avg.toFixed(2)) : null,
      pwmAvg: row.pwm_avg !== null ? Number(row.pwm_avg.toFixed(2)) : null,
      sampleCount: row.sample_count ?? 0,
      badCount: row.bad_count ?? 0,
    };
  }

  exportCsv({ from, to }) {
    const rows = this.db
      .prepare(
        `SELECT ts_device, ts_server, device_id, suhu, kelembapan, pwm_kipas, setpoint_suhu, mode, quality, controller
         FROM telemetry
         WHERE ts_server >= ? AND ts_server <= ?
         ORDER BY ts_server ASC
         LIMIT 50000`
      )
      .all(from, to);

    const header = 'ts_device,ts_server,device_id,suhu,kelembapan,pwm_kipas,setpoint_suhu,mode,quality,controller';
    const lines = rows.map(
      (r) =>
        `${r.ts_device},${r.ts_server},${r.device_id},${r.suhu},${r.kelembapan},${r.pwm_kipas},${r.setpoint_suhu},${r.mode},${r.quality},${r.controller}`
    );
    return [header, ...lines].join('\n');
  }
}

function downsample(rows, maxPoints) {
  if (rows.length <= maxPoints) return rows;
  const step = rows.length / maxPoints;
  const result = [];
  for (let i = 0; i < maxPoints; i++) {
    result.push(rows[Math.floor(i * step)]);
  }
  return result;
}
