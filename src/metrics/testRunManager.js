import { computeStepMetrics } from './stepMetrics.js';

/**
 * Mengelola orkestrasi uji step (fuzzy, onoff, pid), perekaman jendela data,
 * perhitungan metrik, dan ekspor laporan.
 */
export class TestRunManager {
  constructor({ db, mqttClient, telemetryBuffer, runtimeState, auditRepo, eventsRepo, topicRoot }) {
    this.db = db;
    this.mqttClient = mqttClient;
    this.telemetryBuffer = telemetryBuffer;
    this.runtimeState = runtimeState;
    this.auditRepo = auditRepo;
    this.eventsRepo = eventsRepo;
    this.deviceId = topicRoot.split('/').filter(Boolean).pop() || 'fuzzy01';
    this.activeTimer = null;
    this.activeRunId = null;
  }

  async startRun({ nama, metode, setpointAwal, setpointAkhir, durationSec = 120, user, ip = '-' }) {
    if (this.activeRunId !== null) {
      throw new Error('Masih ada uji step yang sedang berjalan');
    }

    const activeCfg = this.runtimeState.getActiveFuzzyConfig();
    const tsMulai = new Date().toISOString();

    await this.mqttClient.publishCommand('mode', { mode: 'auto' });
    await this.mqttClient.publishCommand('controller', { controller: metode });
    await this.mqttClient.publishCommand('setpoint', { setpoint: setpointAkhir });

    const info = this.db
      .prepare(
        `INSERT INTO test_runs (nama, ts_mulai, metode, versi_config, setpoint_awal, setpoint_akhir)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(nama, tsMulai, metode, activeCfg.versi, setpointAwal, setpointAkhir);

    const runId = Number(info.lastInsertRowid);
    this.activeRunId = runId;

    if (this.auditRepo) {
      this.auditRepo.record({
        ts: tsMulai,
        user,
        aksi: 'test_run_start',
        detail: { runId, nama, metode, setpointAwal, setpointAkhir, durationSec },
        alamat_ip: ip,
      });
    }
    if (this.eventsRepo) {
      this.eventsRepo.record({
        ts: tsMulai,
        device_id: this.deviceId,
        jenis: 'controller_change',
        detail: { controller: metode, test_run_id: runId },
      });
    }

    this.activeTimer = setTimeout(() => {
      try {
        this.stopRun(runId, 'system', '-');
      } catch {
        // Abaikan bila sudah dihentikan manual
      }
    }, durationSec * 1000);
    if (typeof this.activeTimer.unref === 'function') this.activeTimer.unref();

    return this.getRun(runId);
  }

  stopRun(id, user = 'system', ip = '-') {
    const run = this.db.prepare('SELECT * FROM test_runs WHERE id = ?').get(id);
    if (!run) return null;
    if (run.ts_selesai) return this.formatRun(run);

    if (this.activeRunId === id) {
      if (this.activeTimer) {
        clearTimeout(this.activeTimer);
        this.activeTimer = null;
      }
      this.activeRunId = null;
    }

    // Pastikan seluruh sampel di buffer masuk ke SQLite sebelum hitung metrik
    if (this.telemetryBuffer) {
      this.telemetryBuffer.flush();
    }

    const tsSelesai = new Date().toISOString();
    const samples = this.db
      .prepare(
        `SELECT ts_server, suhu, kelembapan, pwm_kipas, setpoint_suhu, quality
         FROM telemetry
         WHERE ts_server >= ? AND ts_server <= ?
         ORDER BY ts_server ASC`
      )
      .all(run.ts_mulai, tsSelesai);

    const metrik = computeStepMetrics(samples, {
      setpointAwal: run.setpoint_awal,
      setpointAkhir: run.setpoint_akhir,
    });

    this.db
      .prepare('UPDATE test_runs SET ts_selesai = ?, metrik = ? WHERE id = ?')
      .run(tsSelesai, JSON.stringify(metrik), id);

    if (this.auditRepo && user !== 'system') {
      this.auditRepo.record({
        ts: tsSelesai,
        user,
        aksi: 'test_run_stop',
        detail: { runId: id },
        alamat_ip: ip,
      });
    }

    return this.getRun(id);
  }

  formatRun(row) {
    if (!row) return null;
    return {
      ...row,
      metrik: row.metrik ? JSON.parse(row.metrik) : null,
      running: this.activeRunId === row.id,
    };
  }

  listRuns() {
    return this.db
      .prepare('SELECT * FROM test_runs ORDER BY id DESC LIMIT 100')
      .all()
      .map((r) => this.formatRun(r));
  }

  getRun(id) {
    const row = this.db.prepare('SELECT * FROM test_runs WHERE id = ?').get(id);
    if (!row) return null;
    const formatted = this.formatRun(row);
    const endTs = row.ts_selesai || new Date().toISOString();
    const t0Ms = Date.parse(row.ts_mulai);

    const samples = this.db
      .prepare(
        `SELECT ts_server, suhu, kelembapan, pwm_kipas, setpoint_suhu, quality
         FROM telemetry
         WHERE ts_server >= ? AND ts_server <= ?
         ORDER BY ts_server ASC`
      )
      .all(row.ts_mulai, endTs)
      .map((s) => ({
        ...s,
        tSec: Math.round(((Date.parse(s.ts_server) - t0Ms) / 1000) * 10) / 10,
      }));

    return { ...formatted, samples };
  }

  compareRuns(ids) {
    return ids.map((id) => this.getRun(id)).filter(Boolean);
  }

  exportRunCsv(id) {
    const run = this.getRun(id);
    if (!run) return null;
    const header = 't_sec,ts_server,suhu,kelembapan,pwm_kipas,setpoint_suhu,quality';
    const lines = run.samples.map(
      (s) => `${s.tSec},${s.ts_server},${s.suhu},${s.kelembapan},${s.pwm_kipas},${s.setpoint_suhu},${s.quality}`
    );
    return [
      `# Uji: ${run.nama} | Metode: ${run.metode} | Versi Fuzzy: ${run.versi_config ?? '-'}`,
      `# IAE=${run.metrik?.iae ?? '-'}, ISE=${run.metrik?.ise ?? '-'}, Overshoot=${run.metrik?.overshootPct ?? '-'}%, RiseTime=${run.metrik?.riseTimeSec ?? '-'}s, SettlingTime=${run.metrik?.settlingTimeSec ?? '-'}s`,
      header,
      ...lines,
    ].join('\n');
  }
}
