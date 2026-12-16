/**
 * Mesin inferensi Fuzzy Mamdani murni (tanpa efek samping).
 * Operator: AND = min, Implikasi = min, Agregasi = max, Defuzzifikasi = centroid.
 */

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function round4(value) {
  return Math.round(value * 10000) / 10000;
}

/**
 * Menghitung derajat keanggotaan fungsi trapesium/segitiga dengan titik [a, b, c, d].
 * Nilai di luar [a, d] menghasilkan 0.
 */
export function evaluateMembership(x, points) {
  const [a, b, c, d] = points;
  if (x < a || x > d) return 0;
  if (x >= b && x <= c) return 1;
  if (x > a && x < b) {
    return b === a ? 1 : (x - a) / (b - a);
  }
  if (x > c && x < d) {
    return d === c ? 1 : (d - x) / (d - c);
  }
  return 0;
}

/**
 * Menjalankan inferensi Fuzzy Mamdani penuh pada definisi konfigurasi dan masukan suhu/kelembapan.
 */
export function evaluateMamdani(definition, suhu, kelembapan) {
  const { suhu: suhuVar, kelembapan: humVar, pwm_kipas: outVar } = definition.variables;

  const muSuhu = {};
  for (const [name, setDef] of Object.entries(suhuVar.sets)) {
    muSuhu[name] = round4(evaluateMembership(suhu, setDef.points));
  }

  const muKelembapan = {};
  for (const [name, setDef] of Object.entries(humVar.sets)) {
    muKelembapan[name] = round4(evaluateMembership(kelembapan, setDef.points));
  }

  // Evaluasi 9 aturan: AND = min
  const firing = definition.rules.map((rule, index) => {
    const strength = round4(Math.min(muSuhu[rule.suhu] ?? 0, muKelembapan[rule.kelembapan] ?? 0));
    return {
      index,
      suhu: rule.suhu,
      kelembapan: rule.kelembapan,
      output: rule.output,
      strength,
    };
  });

  // Agregasi & defuzzifikasi centroid
  const [outMin, outMax] = outVar.universe;
  const resolution = definition.defuzzification.resolution;
  const aggregation = [];
  let numerator = 0;
  let denominator = 0;

  // Gunakan langkah indeks integer agar bebas akumulasi galat floating-point
  const steps = Math.round((outMax - outMin) / resolution);
  for (let i = 0; i <= steps; i++) {
    const x = Math.min(outMax, outMin + i * resolution);
    let maxMu = 0;

    for (const rule of firing) {
      if (rule.strength <= 0) continue;
      const outPoints = outVar.sets[rule.output].points;
      const muOut = evaluateMembership(x, outPoints);
      const clipped = Math.min(rule.strength, muOut);
      if (clipped > maxMu) {
        maxMu = clipped;
      }
    }

    const y = round4(maxMu);
    aggregation.push({ x: Math.round(x * 100) / 100, y });
    numerator += x * y;
    denominator += y;
  }

  const allZero = denominator === 0;
  const rawCentroid = allZero ? 0 : numerator / denominator;
  const clamped = clamp(rawCentroid, 0, 100);
  const centroid = Math.round(clamped * 100) / 100;

  return {
    membership: {
      suhu: muSuhu,
      kelembapan: muKelembapan,
    },
    firing,
    aggregation,
    centroid,
    output: centroid,
    allZero,
  };
}
