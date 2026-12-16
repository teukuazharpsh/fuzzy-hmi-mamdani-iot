import { renderMembershipSvg, renderAggregationSvg } from '../components/fuzzySvg.js';

const SUHU_ORDER = ['dingin', 'normal', 'panas'];
const HUM_ORDER = ['kering', 'normal', 'lembap'];

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Halaman Fuzzy sesuai mockup:
 * - 2 kartu kurva fungsi keanggotaan (Suhu & Kelembapan)
 * - Matriks aturan 3x3 (sel ungu aktif, sel putih redup) & Kurva agregasi + centroid
 * - 3 kartu perbandingan terpusat di bawah (PWM ESP32, Hitungan backend, Selisih)
 */
export function renderFuzzyPage(container) {
  let tolerance = Number(localStorage.getItem('hmi-fuzzy-tolerance') || 5);
  if (!Number.isFinite(tolerance) || tolerance <= 0) tolerance = 5;

  container.innerHTML = `
    <div class="grid-2-equal">
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">Suhu <span id="fz-suhu-now">-- °C</span></h2>
        </div>
        <div id="fz-suhu-svg"></div>
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="card-title">Kelembapan <span id="fz-hum-now">-- %</span></h2>
        </div>
        <div id="fz-hum-svg"></div>
      </section>
    </div>

    <div class="grid-2-equal">
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">Matriks aturan</h2>
        </div>
        <div id="fz-matrix"></div>
        <p class="meta-time" style="margin-top:10px;">Baris adalah suhu, kolom adalah kelembapan. Sel ungu adalah aturan yang menyala.</p>
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="card-title">Agregasi dan centroid</h2>
          <span id="fz-ver-badge" class="badge badge-neutral">v-</span>
        </div>
        <div id="fz-agg-svg"></div>
      </section>
    </div>

    <div class="grid-3">
      <section class="card" style="text-align:center;">
        <div id="fz-esp-val" class="metric-big" style="color:var(--purple);">-- %</div>
        <div class="meta-time" style="margin-top:4px;">PWM dari ESP32</div>
      </section>

      <section class="card" style="text-align:center;">
        <div id="fz-backend-val" class="metric-big">-- %</div>
        <div class="meta-time" style="margin-top:4px;">Hitungan backend</div>
      </section>

      <section class="card" style="text-align:center;">
        <div id="fz-diff-val" class="metric-big" style="color:var(--green);">-- %</div>
        <div id="fz-diff-status" class="meta-time" style="margin-top:4px;">Selisih, belum ada data</div>
        <div class="meta-time" style="margin-top:4px;">
          Toleransi (%): <input id="fz-tolerance" class="input-inline" type="number" min="0.5" max="50" step="0.5" value="${tolerance}" />
        </div>
      </section>
    </div>
  `;

  const espVal = document.getElementById('fz-esp-val');
  const verBadge = document.getElementById('fz-ver-badge');
  const backendVal = document.getElementById('fz-backend-val');
  const diffVal = document.getElementById('fz-diff-val');
  const diffStatus = document.getElementById('fz-diff-status');
  const tolInput = document.getElementById('fz-tolerance');

  const suhuNow = document.getElementById('fz-suhu-now');
  const suhuSvg = document.getElementById('fz-suhu-svg');
  const humNow = document.getElementById('fz-hum-now');
  const humSvg = document.getElementById('fz-hum-svg');
  const matrixEl = document.getElementById('fz-matrix');
  const aggSvg = document.getElementById('fz-agg-svg');

  let lastState = null;

  tolInput.addEventListener('change', () => {
    const val = Number(tolInput.value);
    if (Number.isFinite(val) && val > 0) {
      tolerance = val;
      localStorage.setItem('hmi-fuzzy-tolerance', String(val));
      if (lastState) update(lastState);
    }
  });

  function renderMatrix(rules, firing) {
    const firingMap = new Map();
    if (Array.isArray(firing)) {
      firing.forEach((f) => firingMap.set(`${f.suhu}|${f.kelembapan}`, f));
    }
    const ruleMap = new Map();
    rules.forEach((r) => ruleMap.set(`${r.suhu}|${r.kelembapan}`, r));

    const headerHtml = `<div></div>` + HUM_ORDER.map((h) => `<div class="matrix-hdr">${cap(h)}</div>`).join('');
    const rowsHtml = SUHU_ORDER.map((s) => {
      const cells = HUM_ORDER.map((h) => {
        const key = `${s}|${h}`;
        const f = firingMap.get(key);
        const r = ruleMap.get(key);
        const strength = f?.strength ?? 0;
        const output = cap(r?.output ?? f?.output ?? '-');
        const active = strength > 0;
        return `
          <div class="matrix-cell ${active ? 'active' : ''}">
            <div>${output}</div>
            ${active ? `<div style="font-size:0.78rem;">${strength.toFixed(2)}</div>` : ''}
          </div>
        `;
      }).join('');
      return `<div class="matrix-row-lbl">${cap(s)}</div>${cells}`;
    }).join('');

    matrixEl.innerHTML = `<div class="matrix-grid">${headerHtml}${rowsHtml}</div>`;
  }

  function update(data) {
    lastState = data;
    const { fuzzyConfig, telemetry, shadowFuzzy } = data;
    if (!fuzzyConfig?.definisi) return;

    const def = fuzzyConfig.definisi;
    verBadge.textContent = `v${fuzzyConfig.versi}`;

    const stale = !telemetry || Boolean(telemetry.stale || telemetry.quality === 'stale');
    const espPwm = telemetry?.pwm_kipas ?? null;
    const backendPwm = shadowFuzzy?.output ?? null;

    if (espPwm !== null) {
      espVal.textContent = `${espPwm.toFixed(1)} %`;
      espVal.className = `metric-big ${stale ? 'is-stale' : ''}`;
    }

    if (backendPwm !== null) {
      backendVal.textContent = `${backendPwm.toFixed(1)} %`;
      backendVal.className = `metric-big ${stale ? 'is-stale' : ''}`;
    }

    if (espPwm !== null && backendPwm !== null) {
      const diff = Math.abs(espPwm - backendPwm);
      diffVal.textContent = `${diff.toFixed(1)} %`;
      let col = 'var(--green)';
      let msg = 'Selisih, dalam toleransi';
      if (diff > tolerance * 2) {
        col = 'var(--red)';
        msg = 'Selisih melebihi 2× toleransi';
      } else if (diff > tolerance) {
        col = 'var(--yellow)';
        msg = 'Selisih melebihi toleransi';
      }
      diffVal.style.color = col;
      diffStatus.textContent = msg;
    }

    const suhuVal = telemetry?.suhu ?? null;
    const humVal = telemetry?.kelembapan ?? null;
    suhuNow.textContent = suhuVal !== null ? `${suhuVal.toFixed(1)} °C${stale ? ' (stale)' : ''}` : '-- °C';
    humNow.textContent = humVal !== null ? `${humVal.toFixed(1)} %${stale ? ' (stale)' : ''}` : '-- %';

    suhuSvg.innerHTML = renderMembershipSvg(
      def.variables.suhu,
      suhuVal,
      shadowFuzzy?.membership?.suhu,
      stale
    );
    humSvg.innerHTML = renderMembershipSvg(
      def.variables.kelembapan,
      humVal,
      shadowFuzzy?.membership?.kelembapan,
      stale
    );

    renderMatrix(def.rules, shadowFuzzy?.firing);

    aggSvg.innerHTML = renderAggregationSvg(
      def.variables.pwm_kipas,
      shadowFuzzy?.aggregation,
      shadowFuzzy?.centroid ?? null,
      stale
    );
  }

  return {
    update,
    destroy() {},
  };
}
