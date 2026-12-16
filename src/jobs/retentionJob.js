/**
 * Tugas harian retensi dan agregasi untuk melindungi eMMC STB:
 * 1. Agregasi telemetri mentah > rawRetentionDays ke telemetry_1m
 * 2. Hapus telemetri mentah > rawRetentionDays
 * 3. Hapus telemetry_1m > aggRetentionDays
 * 4. Jalankan wal_checkpoint dan optimize
 */
export function runRetentionJob(
  db,
  { rawRetentionDays = 14, aggRetentionDays = 365, now = new Date(), logger = null } = {}
) {
  const rawCutoff = new Date(now.getTime() - rawRetentionDays * 86400_000).toISOString();
  const aggCutoff = new Date(now.getTime() - aggRetentionDays * 86400_000).toISOString();

  let aggregatedBuckets = 0;
  let deletedRaw = 0;
  let deletedAgg = 0;

  db.exec('BEGIN');
  try {
    const aggInfo = db
      .prepare(
        `INSERT OR IGNORE INTO telemetry_1m (
           bucket_ts, device_id,
           suhu_avg, suhu_min, suhu_max,
           kelembapan_avg, kelembapan_min, kelembapan_max,
           pwm_avg, pwm_min, pwm_max,
           sample_count, bad_count
         )
         SELECT
           strftime('%Y-%m-%dT%H:%M:00.000Z', ts_server) AS bucket_ts,
           device_id,
           ROUND(AVG(suhu), 2), MIN(suhu), MAX(suhu),
           ROUND(AVG(kelembapan), 2), MIN(kelembapan), MAX(kelembapan),
           ROUND(AVG(pwm_kipas), 2), MIN(pwm_kipas), MAX(pwm_kipas),
           COUNT(*),
           SUM(CASE WHEN quality = 'bad' THEN 1 ELSE 0 END)
         FROM telemetry
         WHERE ts_server < ?
         GROUP BY device_id, strftime('%Y-%m-%dT%H:%M:00.000Z', ts_server)`
      )
      .run(rawCutoff);
    aggregatedBuckets = Number(aggInfo.changes || 0);

    const delRawInfo = db.prepare('DELETE FROM telemetry WHERE ts_server < ?').run(rawCutoff);
    deletedRaw = Number(delRawInfo.changes || 0);

    const delAggInfo = db.prepare('DELETE FROM telemetry_1m WHERE bucket_ts < ?').run(aggCutoff);
    deletedAgg = Number(delAggInfo.changes || 0);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA optimize;');

  const summary = { aggregatedBuckets, deletedRaw, deletedAgg, rawCutoff, aggCutoff };
  if (logger) {
    logger.info(summary, 'Tugas retensi harian database selesai');
  }
  return summary;
}
