/**
 * Menghitung metrik kinerja respons step (hanya memakai sampel quality === 'good').
 * Pita penetapan (settling band) adalah ±2% dari besar step.
 */
export function computeStepMetrics(samples, { setpointAwal, setpointAkhir }) {
  const good = samples.filter((s) => s.quality === 'good');
  if (good.length < 2) {
    return {
      sampleCount: good.length,
      iae: null,
      ise: null,
      overshootPct: null,
      riseTimeSec: null,
      settlingTimeSec: null,
    };
  }

  const stepSize = setpointAkhir - setpointAwal;
  const absStep = Math.abs(stepSize);
  const band = absStep > 0 ? absStep * 0.02 : 0.02;
  const t0Ms = Date.parse(good[0].ts_server || good[0].ts_device);

  let iae = 0;
  let ise = 0;
  let t10 = null;
  let t90 = null;
  let maxVal = -Infinity;
  let minVal = Infinity;
  let lastOutsideBandSec = null;

  for (let i = 0; i < good.length; i++) {
    const s = good[i];
    const tSec = (Date.parse(s.ts_server || s.ts_device) - t0Ms) / 1000;
    const y = s.suhu;
    const err = setpointAkhir - y;

    if (y > maxVal) maxVal = y;
    if (y < minVal) minVal = y;

    if (i > 0) {
      const prev = good[i - 1];
      const prevSec = (Date.parse(prev.ts_server || prev.ts_device) - t0Ms) / 1000;
      const dt = Math.max(0, tSec - prevSec);
      const prevErr = setpointAkhir - prev.suhu;
      iae += ((Math.abs(err) + Math.abs(prevErr)) / 2) * dt;
      ise += ((err * err + prevErr * prevErr) / 2) * dt;
    }

    if (absStep > 0) {
      const progress = (y - setpointAwal) / stepSize;
      if (t10 === null && progress >= 0.1) t10 = tSec;
      if (t90 === null && progress >= 0.9) t90 = tSec;
    }

    if (Math.abs(y - setpointAkhir) > band) {
      lastOutsideBandSec = tSec;
    }
  }

  let overshootPct = 0;
  if (absStep > 0) {
    if (stepSize > 0) {
      overshootPct = Math.max(0, ((maxVal - setpointAkhir) / absStep) * 100);
    } else {
      overshootPct = Math.max(0, ((setpointAkhir - minVal) / absStep) * 100);
    }
  }

  const riseTimeSec = t10 !== null && t90 !== null ? Math.max(0, t90 - t10) : null;
  const totalSec = (Date.parse(good[good.length - 1].ts_server || good[good.length - 1].ts_device) - t0Ms) / 1000;
  const settlingTimeSec =
    lastOutsideBandSec === null
      ? 0
      : lastOutsideBandSec < totalSec
        ? lastOutsideBandSec
        : null;

  return {
    sampleCount: good.length,
    iae: Number(iae.toFixed(3)),
    ise: Number(ise.toFixed(3)),
    overshootPct: Number(overshootPct.toFixed(2)),
    riseTimeSec: riseTimeSec !== null ? Number(riseTimeSec.toFixed(2)) : null,
    settlingTimeSec: settlingTimeSec !== null ? Number(settlingTimeSec.toFixed(2)) : null,
  };
}
