/**
 * Repositori untuk membaca dan memperbarui status perangkat edge di tabel devices.
 */
export class DeviceRepository {
  constructor(db) {
    this.db = db;
    this.upsertStmt = this.db.prepare(`
      INSERT INTO devices (device_id, nama, firmware, rssi_terakhir, ts_terlihat_terakhir, status)
      VALUES (?, ?, ?, ?, ?, 'online')
      ON CONFLICT(device_id) DO UPDATE SET
        firmware = COALESCE(excluded.firmware, devices.firmware),
        rssi_terakhir = COALESCE(excluded.rssi_terakhir, devices.rssi_terakhir),
        ts_terlihat_terakhir = excluded.ts_terlihat_terakhir,
        status = 'online'
    `);

    this.statusStmt = this.db.prepare(`
      INSERT INTO devices (device_id, nama, ts_terlihat_terakhir, status)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(device_id) DO UPDATE SET
        status = excluded.status,
        ts_terlihat_terakhir = CASE
          WHEN excluded.status = 'online' THEN excluded.ts_terlihat_terakhir
          ELSE devices.ts_terlihat_terakhir
        END
    `);

    this.listStmt = this.db.prepare('SELECT * FROM devices ORDER BY device_id ASC');
    this.getStmt = this.db.prepare('SELECT * FROM devices WHERE device_id = ?');
  }

  upsertFromTelemetry({ device_id, firmware = null, rssi = null, ts_server }) {
    this.upsertStmt.run(device_id, device_id, firmware, rssi, ts_server);
  }

  updateStatus(deviceId, status, ts = new Date().toISOString()) {
    this.statusStmt.run(deviceId, deviceId, ts, status);
  }

  list() {
    return this.listStmt.all();
  }

  getById(deviceId) {
    return this.getStmt.get(deviceId) ?? null;
  }
}
