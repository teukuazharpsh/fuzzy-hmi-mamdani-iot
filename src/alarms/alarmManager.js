/**
 * Manajer Alarm mengacu ISA-18.2:
 * - Prioritas (low, medium, high, critical)
 * - Penundaan (on-delay) dan histeresis (deadband)
 * - Anti-duplikat saat alarm sama masih aktif/diakui
 * - Siklus active -> acknowledged -> cleared
 */
export class AlarmManager {
  constructor({ db, eventsRepo = null, onAlarmChange = null }) {
    this.db = db;
    this.eventsRepo = eventsRepo;
    this.onAlarmChange = onAlarmChange;
    this.pendingSince = new Map(); // key: `${deviceId}|${kode}` -> firstSeenMs
    this.lastTelemetryMs = 0;
    this.config = this.loadConfig();
  }

  loadConfig() {
    const rows = this.db.prepare('SELECT kunci, nilai FROM alarm_config').all();
    const map = {
      suhu_high_limit: 35,
      suhu_low_limit: 22,
      suhu_approaching_margin: 2,
      deadband: 0.5,
      on_delay_sec: 5,
      stale_threshold_sec: 10,
      alarms_per_hour_ref: 5,
      saturation_delay_sec: 60,
    };
    for (const r of rows) {
      map[r.kunci] = r.nilai;
    }
    this.config = map;
    return map;
  }

  getActiveByCode(deviceId, kode) {
    return (
      this.db
        .prepare(
          "SELECT * FROM alarms WHERE device_id = ? AND kode = ? AND status IN ('active', 'acknowledged') LIMIT 1"
        )
        .get(deviceId, kode) ?? null
    );
  }

  raiseAlarm({ deviceId, kode, prioritas, pesan, nilaiPemicu, batas, ts }) {
    const existing = this.getActiveByCode(deviceId, kode);
    if (existing) return null;

    const info = this.db
      .prepare(
        `INSERT INTO alarms (ts_raised, device_id, kode, prioritas, pesan, nilai_pemicu, batas, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`
      )
      .run(ts, deviceId, kode, prioritas, pesan, nilaiPemicu, batas);

    if (this.eventsRepo) {
      this.eventsRepo.record({
        ts,
        device_id: deviceId,
        jenis: 'alarm_raised',
        detail: { kode, prioritas, pesan, nilai_pemicu: nilaiPemicu, batas },
      });
    }

    const created = this.db.prepare('SELECT * FROM alarms WHERE id = ?').get(info.lastInsertRowid);
    if (this.onAlarmChange) this.onAlarmChange({ type: 'raised', alarm: created });
    return created;
  }

  clearAlarm(deviceId, kode, ts) {
    const existing = this.getActiveByCode(deviceId, kode);
    if (!existing) return null;

    this.db
      .prepare("UPDATE alarms SET status = 'cleared', ts_cleared = ? WHERE id = ?")
      .run(ts, existing.id);

    if (this.eventsRepo) {
      this.eventsRepo.record({
        ts,
        device_id: deviceId,
        jenis: 'alarm_cleared',
        detail: { kode, alarm_id: existing.id },
      });
    }

    const updated = this.db.prepare('SELECT * FROM alarms WHERE id = ?').get(existing.id);
    if (this.onAlarmChange) this.onAlarmChange({ type: 'cleared', alarm: updated });
    return updated;
  }

  evaluateCondition({
    deviceId,
    kode,
    prioritas,
    pesan,
    isTripped,
    isCleared,
    delayMs,
    nilaiPemicu,
    batas,
    nowMs,
    ts,
  }) {
    const key = `${deviceId}|${kode}`;
    const active = this.getActiveByCode(deviceId, kode);

    if (active) {
      if (isCleared) {
        this.pendingSince.delete(key);
        this.clearAlarm(deviceId, kode, ts);
      }
      return;
    }

    if (isTripped) {
      const startMs = this.pendingSince.get(key);
      if (startMs === undefined) {
        this.pendingSince.set(key, nowMs);
        if (delayMs <= 0) {
          this.pendingSince.delete(key);
          this.raiseAlarm({ deviceId, kode, prioritas, pesan, nilaiPemicu, batas, ts });
        }
      } else if (nowMs - startMs >= delayMs) {
        this.pendingSince.delete(key);
        this.raiseAlarm({ deviceId, kode, prioritas, pesan, nilaiPemicu, batas, ts });
      }
    } else {
      this.pendingSince.delete(key);
    }
  }

  evaluateTelemetry(telemetry, nowMs = Date.now()) {
    this.lastTelemetryMs = nowMs;
    const ts = telemetry.ts_server || new Date(nowMs).toISOString();
    const deviceId = telemetry.device_id || 'fuzzy01';
    const c = this.config;
    const onDelayMs = c.on_delay_sec * 1000;
    const satDelayMs = c.saturation_delay_sec * 1000;

    // Bersihkan alarm komunikasi hilang bila sebelumnya aktif
    this.clearAlarm(deviceId, 'COMM_LOST', ts);

    // 1. Suhu tinggi
    this.evaluateCondition({
      deviceId,
      kode: 'SUHU_HIGH',
      prioritas: 'high',
      pesan: 'Suhu melebihi batas atas',
      isTripped: telemetry.suhu >= c.suhu_high_limit,
      isCleared: telemetry.suhu <= c.suhu_high_limit - c.deadband,
      delayMs: onDelayMs,
      nilaiPemicu: telemetry.suhu,
      batas: c.suhu_high_limit,
      nowMs,
      ts,
    });

    // 2. Suhu rendah
    this.evaluateCondition({
      deviceId,
      kode: 'SUHU_LOW',
      prioritas: 'medium',
      pesan: 'Suhu di bawah batas bawah',
      isTripped: telemetry.suhu <= c.suhu_low_limit,
      isCleared: telemetry.suhu >= c.suhu_low_limit + c.deadband,
      delayMs: onDelayMs,
      nilaiPemicu: telemetry.suhu,
      batas: c.suhu_low_limit,
      nowMs,
      ts,
    });

    // 3. Suhu mendekati batas atas
    const approachingLimit = c.suhu_high_limit - c.suhu_approaching_margin;
    this.evaluateCondition({
      deviceId,
      kode: 'SUHU_APPROACHING_HIGH',
      prioritas: 'low',
      pesan: 'Suhu mendekati batas atas',
      isTripped: telemetry.suhu >= approachingLimit && telemetry.suhu < c.suhu_high_limit,
      isCleared: telemetry.suhu <= approachingLimit - c.deadband || telemetry.suhu >= c.suhu_high_limit,
      delayMs: onDelayMs,
      nilaiPemicu: telemetry.suhu,
      batas: approachingLimit,
      nowMs,
      ts,
    });

    // 4. Sensor bad quality
    this.evaluateCondition({
      deviceId,
      kode: 'SENSOR_BAD_QUALITY',
      prioritas: 'high',
      pesan: 'Kualitas pembacaan sensor buruk (bad)',
      isTripped: telemetry.quality === 'bad',
      isCleared: telemetry.quality === 'good',
      delayMs: onDelayMs,
      nilaiPemicu: null,
      batas: null,
      nowMs,
      ts,
    });

    // 5. Output saturasi terlalu lama
    const saturated = telemetry.pwm_kipas >= 99.5 || telemetry.pwm_kipas <= 0.5;
    this.evaluateCondition({
      deviceId,
      kode: 'OUTPUT_SATURATION',
      prioritas: 'medium',
      pesan: 'Output PWM kipas saturasi terlalu lama',
      isTripped: saturated,
      isCleared: !saturated,
      delayMs: satDelayMs,
      nilaiPemicu: telemetry.pwm_kipas,
      batas: telemetry.pwm_kipas >= 99.5 ? 99.5 : 0.5,
      nowMs,
      ts,
    });
  }

  checkStale(deviceId = 'fuzzy01', nowMs = Date.now()) {
    if (this.lastTelemetryMs === 0) return;
    const elapsedSec = (nowMs - this.lastTelemetryMs) / 1000;
    if (elapsedSec > this.config.stale_threshold_sec) {
      this.raiseAlarm({
        deviceId,
        kode: 'COMM_LOST',
        prioritas: 'critical',
        pesan: 'Komunikasi telemetri terputus (data stale)',
        nilaiPemicu: Math.round(elapsedSec),
        batas: this.config.stale_threshold_sec,
        ts: new Date(nowMs).toISOString(),
      });
    }
  }

  acknowledge(id, username) {
    const alarm = this.db.prepare('SELECT * FROM alarms WHERE id = ?').get(id);
    if (!alarm) return { ok: false, reason: 'Alarm tidak ditemukan', status: 404 };
    if (alarm.status === 'cleared') return { ok: false, reason: 'Alarm sudah kembali normal', status: 400 };
    if (alarm.status === 'acknowledged') return { ok: true, alarm };

    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE alarms SET status = 'acknowledged', ts_ack = ?, acked_by = ? WHERE id = ?")
      .run(now, username, id);

    const updated = this.db.prepare('SELECT * FROM alarms WHERE id = ?').get(id);
    if (this.onAlarmChange) this.onAlarmChange({ type: 'acknowledged', alarm: updated });
    return { ok: true, alarm: updated };
  }

  list({ status = '', priority = '', search = '' } = {}) {
    const clauses = [];
    const params = [];
    if (status) {
      clauses.push('status = ?');
      params.push(status);
    }
    if (priority) {
      clauses.push('prioritas = ?');
      params.push(priority);
    }
    if (search) {
      clauses.push('(pesan LIKE ? OR kode LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db
      .prepare(`SELECT * FROM alarms ${where} ORDER BY ts_raised DESC LIMIT 300`)
      .all(...params);
  }

  getSummary() {
    const rows = this.db
      .prepare(
        `SELECT prioritas, COUNT(*) AS c
         FROM alarms
         WHERE status IN ('active', 'acknowledged')
         GROUP BY prioritas`
      )
      .all();
    const counts = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const r of rows) {
      counts[r.prioritas] = r.c;
    }
    return counts;
  }

  getHourlyStats(hours = 12) {
    const now = new Date();
    const buckets = [];
    for (let i = hours - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 3600_000);
      d.setUTCMinutes(0, 0, 0);
      buckets.push({ hourIso: d.toISOString().slice(0, 13), label: `${String(d.getHours()).padStart(2, '0')}:00`, count: 0 });
    }

    const since = new Date(now.getTime() - hours * 3600_000).toISOString();
    const rows = this.db.prepare('SELECT ts_raised FROM alarms WHERE ts_raised >= ?').all(since);
    for (const r of rows) {
      const key = r.ts_raised.slice(0, 13);
      const b = buckets.find((x) => x.hourIso === key);
      if (b) b.count += 1;
    }

    return {
      hours,
      reference: this.config.alarms_per_hour_ref,
      buckets,
    };
  }
}
