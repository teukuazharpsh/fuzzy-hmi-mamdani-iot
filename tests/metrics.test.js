import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeStepMetrics } from '../src/metrics/stepMetrics.js';

describe('Perhitungan Metrik Uji Step', () => {
  it('menghitung IAE, ISE, overshoot, rise time, dan settling time serta mengabaikan data non-good', () => {
    const t0 = Date.parse('2026-12-16T08:00:00.000Z');
    // Step dari 30°C ke 25°C (pendinginan, step = -5, pita 2% = 0.1°C)
    const values = [30, 29.5, 28, 26, 24.5, 24.8, 25.05, 25.02, 25.0];
    const samples = values.map((suhu, idx) => ({
      ts_server: new Date(t0 + idx * 1000).toISOString(),
      suhu,
      quality: 'good',
    }));

    // Sisipkan sampel bad yang seharusnya diabaikan
    samples.splice(3, 0, {
      ts_server: new Date(t0 + 2500).toISOString(),
      suhu: 99,
      quality: 'bad',
    });

    const m = computeStepMetrics(samples, { setpointAwal: 30, setpointAkhir: 25 });
    assert.equal(m.sampleCount, 9);
    assert.ok(m.iae > 0);
    assert.ok(m.ise > 0);
    // Puncak overshoot pendinginan di 24.5 -> (25 - 24.5)/5 * 100 = 10%
    assert.equal(m.overshootPct, 10);
    assert.ok(m.riseTimeSec !== null && m.riseTimeSec > 0);
    // Terakhir di luar pita (24.8 di t=5s -> |24.8 - 25| = 0.2 > 0.1), t=6..8 di dalam pita
    assert.equal(m.settlingTimeSec, 5);
  });

  it('mengembalikan metrik null jika sampel good kurang dari 2', () => {
    const m = computeStepMetrics(
      [{ ts_server: '2026-12-16T08:00:00.000Z', suhu: 28, quality: 'bad' }],
      { setpointAwal: 30, setpointAkhir: 25 }
    );
    assert.equal(m.sampleCount, 0);
    assert.equal(m.iae, null);
  });
});
