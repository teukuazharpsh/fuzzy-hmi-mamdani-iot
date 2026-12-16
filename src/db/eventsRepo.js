/**
 * Repositori untuk mencatat dan membaca penanda peristiwa (events) pada grafik Tren.
 */
export class EventsRepository {
  constructor(db) {
    this.db = db;
    this.insertStmt = this.db.prepare(`
      INSERT INTO events (ts, device_id, jenis, detail)
      VALUES (?, ?, ?, ?)
    `);
    this.queryStmt = this.db.prepare(`
      SELECT id, ts, device_id, jenis, detail
      FROM events
      WHERE ts >= ? AND ts <= ?
      ORDER BY ts ASC
      LIMIT 500
    `);
  }

  record({ ts = new Date().toISOString(), device_id, jenis, detail = {} }) {
    const detailJson = typeof detail === 'string' ? detail : JSON.stringify(detail);
    this.insertStmt.run(ts, device_id, jenis, detailJson);
  }

  list({ from, to }) {
    return this.queryStmt.all(from, to).map((row) => ({
      ...row,
      detail: JSON.parse(row.detail),
    }));
  }
}
