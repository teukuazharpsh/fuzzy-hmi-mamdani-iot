// Migrasi awal skema database (10 tabel + indeks + pemicu append-only audit_log)
export const migration001 = {
  version: 1,
  name: '001_initial_schema',
  up(db) {
    db.exec(`
      -- 1. Data telemetri mentah
      CREATE TABLE IF NOT EXISTS telemetry (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts_device TEXT NOT NULL,
        ts_server TEXT NOT NULL,
        suhu REAL NOT NULL,
        kelembapan REAL NOT NULL,
        pwm_kipas REAL NOT NULL,
        setpoint_suhu REAL NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('auto', 'manual', 'failsafe')),
        quality TEXT NOT NULL CHECK (quality IN ('good', 'bad', 'stale')),
        controller TEXT NOT NULL CHECK (controller IN ('fuzzy', 'onoff', 'pid')),
        device_id TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_telemetry_device_ts
        ON telemetry (device_id, ts_server);

      -- 2. Agregasi telemetri per menit
      CREATE TABLE IF NOT EXISTS telemetry_1m (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        bucket_ts TEXT NOT NULL,
        device_id TEXT NOT NULL,
        suhu_avg REAL NOT NULL,
        suhu_min REAL NOT NULL,
        suhu_max REAL NOT NULL,
        kelembapan_avg REAL NOT NULL,
        kelembapan_min REAL NOT NULL,
        kelembapan_max REAL NOT NULL,
        pwm_avg REAL NOT NULL,
        pwm_min REAL NOT NULL,
        pwm_max REAL NOT NULL,
        sample_count INTEGER NOT NULL,
        bad_count INTEGER NOT NULL DEFAULT 0,
        UNIQUE (device_id, bucket_ts)
      );

      -- 3. Penanda peristiwa untuk grafik Tren
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts TEXT NOT NULL,
        device_id TEXT NOT NULL,
        jenis TEXT NOT NULL CHECK (
          jenis IN (
            'setpoint_change',
            'mode_change',
            'alarm_raised',
            'alarm_cleared',
            'config_applied',
            'controller_change'
          )
        ),
        detail TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_events_device_ts
        ON events (device_id, ts);

      -- 4. Manajemen alarm (ISA-18.2)
      CREATE TABLE IF NOT EXISTS alarms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts_raised TEXT NOT NULL,
        ts_ack TEXT,
        ts_cleared TEXT,
        device_id TEXT NOT NULL,
        kode TEXT NOT NULL,
        prioritas TEXT NOT NULL CHECK (prioritas IN ('low', 'medium', 'high', 'critical')),
        pesan TEXT NOT NULL,
        nilai_pemicu REAL,
        batas REAL,
        status TEXT NOT NULL CHECK (status IN ('active', 'acknowledged', 'cleared')),
        acked_by TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_alarms_status_ts
        ON alarms (status, ts_raised);

      -- 5. Konfigurasi ambang alarm
      CREATE TABLE IF NOT EXISTS alarm_config (
        kunci TEXT PRIMARY KEY,
        nilai REAL NOT NULL,
        versi INTEGER NOT NULL DEFAULT 1,
        diubah_oleh TEXT NOT NULL,
        ts TEXT NOT NULL
      );

      -- 6. Pengguna dan peran
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('viewer', 'operator', 'engineer')),
        aktif INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
        dibuat_pada TEXT NOT NULL
      );

      -- 7. Audit log (hanya boleh ditambah)
      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts TEXT NOT NULL,
        user TEXT NOT NULL,
        aksi TEXT NOT NULL,
        detail TEXT NOT NULL,
        alamat_ip TEXT NOT NULL
      );

      CREATE TRIGGER IF NOT EXISTS trg_audit_log_no_update
      BEFORE UPDATE ON audit_log
      BEGIN
        SELECT RAISE(ABORT, 'audit_log hanya boleh ditambah');
      END;

      CREATE TRIGGER IF NOT EXISTS trg_audit_log_no_delete
      BEFORE DELETE ON audit_log
      BEGIN
        SELECT RAISE(ABORT, 'audit_log hanya boleh ditambah');
      END;

      -- 8. Konfigurasi fuzzy Mamdani berversi (versi lama tidak pernah ditimpa)
      CREATE TABLE IF NOT EXISTS fuzzy_config (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        versi INTEGER NOT NULL UNIQUE,
        aktif INTEGER NOT NULL DEFAULT 0 CHECK (aktif IN (0, 1)),
        definisi TEXT NOT NULL,
        dibuat_oleh TEXT NOT NULL,
        ts TEXT NOT NULL
      );

      -- 9. Status perangkat edge
      CREATE TABLE IF NOT EXISTS devices (
        device_id TEXT PRIMARY KEY,
        nama TEXT NOT NULL,
        firmware TEXT,
        rssi_terakhir INTEGER,
        ts_terlihat_terakhir TEXT,
        status TEXT NOT NULL DEFAULT 'offline' CHECK (status IN ('online', 'offline'))
      );

      -- 10. Catatan uji step evaluasi metode kontrol
      CREATE TABLE IF NOT EXISTS test_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nama TEXT NOT NULL,
        ts_mulai TEXT NOT NULL,
        ts_selesai TEXT,
        metode TEXT NOT NULL CHECK (metode IN ('fuzzy', 'onoff', 'pid')),
        versi_config INTEGER,
        setpoint_awal REAL NOT NULL,
        setpoint_akhir REAL NOT NULL,
        metrik TEXT
      );
    `);
  },
};
