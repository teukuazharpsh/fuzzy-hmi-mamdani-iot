/**
 * Penyangga memori untuk penulisan telemetri secara berkelompok (batch)
 * ke SQLite guna meminimalkan keausan eMMC.
 */
export class TelemetryBuffer {
  constructor(db, options = {}) {
    this.db = db;
    this.flushIntervalMs = options.flushIntervalMs ?? 5000;
    this.maxRows = options.maxRows ?? 200;
    this.logger = options.logger ?? null;
    this.queue = [];
    this.timer = null;
    this.flushedTotal = 0;
    this.lastFlushAt = null;

    this.insertStmt = this.db.prepare(`
      INSERT INTO telemetry (
        ts_device, ts_server, suhu, kelembapan, pwm_kipas,
        setpoint_suhu, mode, quality, controller, device_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  }

  /**
   * Memulai timer periodik untuk flush batch.
   */
  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.flush();
    }, this.flushIntervalMs);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  /**
   * Menghentikan timer dan mengosongkan sisa buffer ke database (mis. saat SIGTERM).
   */
  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    return this.flush();
  }

  /**
   * Menambahkan satu baris telemetri ke buffer; otomatis flush jika mencapai batas baris.
   */
  push(row) {
    this.queue.push(row);
    if (this.queue.length >= this.maxRows) {
      return this.flush();
    }
    return 0;
  }

  /**
   * Menulis seluruh isi buffer dalam satu transaksi SQLite.
   */
  flush() {
    if (this.queue.length === 0) return 0;

    const batch = this.queue.splice(0, this.queue.length);
    this.db.exec('BEGIN');
    try {
      for (const item of batch) {
        this.insertStmt.run(
          item.ts_device,
          item.ts_server,
          item.suhu,
          item.kelembapan,
          item.pwm_kipas,
          item.setpoint_suhu,
          item.mode,
          item.quality,
          item.controller,
          item.device_id
        );
      }
      this.db.exec('COMMIT');
      this.flushedTotal += batch.length;
      this.lastFlushAt = new Date().toISOString();
      return batch.length;
    } catch (err) {
      this.db.exec('ROLLBACK');
      // Kembalikan batch ke antrean depan agar tidak hilang bila gagal sementara
      this.queue.unshift(...batch);
      if (this.logger) {
        this.logger.error({ err, count: batch.length }, 'Gagal flush batch telemetri');
      }
      throw err;
    }
  }

  getStats() {
    return {
      bufferedCount: this.queue.length,
      flushedTotal: this.flushedTotal,
      lastFlushAt: this.lastFlushAt,
    };
  }
}
