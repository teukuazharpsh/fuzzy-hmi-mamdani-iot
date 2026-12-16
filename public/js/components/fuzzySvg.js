/**
 * Helper SVG buatan sendiri untuk menggambar kurva fungsi keanggotaan (isian pastel + garis hitam)
 * dan kurva agregasi + garis centroid berwarna merah.
 */

const PASTEL_FILLS = ['#93C5FD', '#86EFAC', '#FCA5A5', '#FDE68A'];
const DOT_COLORS = ['#5B5BF0', '#F97316', '#22A55E', '#DC2626'];

function evalMu(x, [a, b, c, d]) {
  if (x < a || x > d) return 0;
  if (x >= b && x <= c) return 1;
  if (x > a && x < b) return b === a ? 1 : (x - a) / (b - a);
  if (x > c && x < d) return d === c ? 1 : (d - x) / (d - c);
  return 0;
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Menggambar kurva fungsi keanggotaan trapesium/segitiga untuk satu variabel.
 */
export function renderMembershipSvg(varDef, currentValue = null, memberships = null, stale = false) {
  const [uMin, uMax] = varDef.universe;
  const W = 440;
  const H = 185;
  const pad = { left: 24, right: 24, top: 20, bottom: 32 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const toX = (val) => pad.left + ((val - uMin) / (uMax - uMin)) * plotW;
  const toY = (mu) => pad.top + (1 - mu) * plotH;

  const setEntries = Object.entries(varDef.sets);
  const paths = setEntries
    .map(([name, def], idx) => {
      const [a, b, c, d] = def.points;
      const fill = PASTEL_FILLS[idx % PASTEL_FILLS.length];
      const pts = [
        `${toX(a).toFixed(1)},${toY(0).toFixed(1)}`,
        `${toX(b).toFixed(1)},${toY(1).toFixed(1)}`,
        `${toX(c).toFixed(1)},${toY(1).toFixed(1)}`,
        `${toX(d).toFixed(1)},${toY(0).toFixed(1)}`,
      ].join(' ');

      // Letakkan label di dalam area kurva
      const labelX = toX(idx === 0 ? (a + c) / 2 : idx === setEntries.length - 1 ? (b + d) / 2 : (b + c) / 2);
      const labelY = idx === 1 ? toY(0.14) : toY(0.42);
      return `
        <polygon points="${pts}" fill="${fill}" fill-opacity="0.55" stroke="#111111" stroke-width="2" />
        <text x="${labelX.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="12" font-weight="600" fill="#222222">${capitalize(name)}</text>
      `;
    })
    .join('');

  // Garis putus-putus ungu untuk nilai saat ini dan titik derajat keanggotaan
  let markerSvg = '';
  if (typeof currentValue === 'number' && Number.isFinite(currentValue)) {
    const clampedX = Math.max(uMin, Math.min(uMax, currentValue));
    const mx = toX(clampedX);
    const lineColor = stale ? '#8a8a8a' : '#5B5BF0';
    markerSvg += `<line x1="${mx.toFixed(1)}" y1="${pad.top}" x2="${mx.toFixed(1)}" y2="${pad.top + plotH}" stroke="${lineColor}" stroke-width="2.5" stroke-dasharray="5,4" />`;

    let dotIdx = 0;
    setEntries.forEach(([name, def]) => {
      const mu = memberships?.[name] ?? evalMu(currentValue, def.points);
      if (mu > 0) {
        const my = toY(mu);
        const dotColor = stale ? '#8a8a8a' : DOT_COLORS[dotIdx % DOT_COLORS.length];
        dotIdx += 1;
        const anchor = mx > W - 75 ? 'end' : 'start';
        const dx = mx > W - 75 ? -9 : 9;
        markerSvg += `
          <circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="5" fill="${dotColor}" stroke="#111111" stroke-width="1.8" />
          <text x="${(mx + dx).toFixed(1)}" y="${(my + 4).toFixed(1)}" text-anchor="${anchor}" font-size="11.5" font-weight="700" fill="#111111">${mu.toFixed(2)}</text>
        `;
      }
    });
  }

  const unit = varDef.unit ? ` ${varDef.unit}` : '';
  const midVal = (uMin + uMax) / 2;
  const xTicks = [uMin, midVal, uMax]
    .map((val, i) => {
      const x = toX(val);
      const txt = i === 2 ? `${val.toFixed(0)}${unit}` : val.toFixed(0);
      return `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="11.5" fill="#333">${txt}</text>`;
    })
    .join('');

  return `
    <svg class="fuzzy-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kurva fungsi keanggotaan">
      ${paths}
      <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${pad.left + plotW}" y2="${pad.top + plotH}" stroke="#111111" stroke-width="2" />
      ${xTicks}
      ${markerSvg}
    </svg>
  `;
}

/**
 * Menggambar kurva agregasi output PWM (ungu pastel + garis hitam) dan garis centroid merah.
 */
export function renderAggregationSvg(outVarDef, aggregationPoints = [], centroid = null, stale = false) {
  const [uMin, uMax] = outVarDef.universe;
  const W = 440;
  const H = 185;
  const pad = { left: 24, right: 24, top: 24, bottom: 32 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const toX = (val) => pad.left + ((val - uMin) / (uMax - uMin)) * plotW;
  const toY = (mu) => pad.top + (1 - mu) * plotH;

  let areaSvg = '';
  if (Array.isArray(aggregationPoints) && aggregationPoints.length > 0) {
    const polyPts = [
      `${toX(uMin).toFixed(1)},${toY(0).toFixed(1)}`,
      ...aggregationPoints.map((p) => `${toX(p.x).toFixed(1)},${toY(p.y).toFixed(1)}`),
      `${toX(uMax).toFixed(1)},${toY(0).toFixed(1)}`,
    ].join(' ');
    const fillCol = stale ? '#d4d4d8' : '#b8b8f8';
    areaSvg = `<polygon points="${polyPts}" fill="${fillCol}" stroke="#111111" stroke-width="2" />`;
  }

  let centroidSvg = '';
  if (typeof centroid === 'number' && Number.isFinite(centroid)) {
    const cx = toX(Math.max(uMin, Math.min(uMax, centroid)));
    const labelAnchor = centroid > 72 ? 'end' : 'start';
    const labelOffset = centroid > 72 ? -7 : 7;
    centroidSvg = `
      <line x1="${cx.toFixed(1)}" y1="${pad.top}" x2="${cx.toFixed(1)}" y2="${pad.top + plotH}" stroke="#DC2626" stroke-width="3" />
      <text x="${(cx + labelOffset).toFixed(1)}" y="${pad.top + 14}" text-anchor="${labelAnchor}" font-size="12" font-weight="700" fill="#DC2626">Centroid ${centroid.toFixed(1)} %</text>
    `;
  }

  const xTicks = [0, 50, 100]
    .map((v, i) => {
      const x = toX(v);
      const txt = i === 2 ? `${v} %` : String(v);
      return `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="11.5" fill="#333">${txt}</text>`;
    })
    .join('');

  return `
    <svg class="fuzzy-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kurva agregasi dan centroid">
      ${areaSvg}
      <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${pad.left + plotW}" y2="${pad.top + plotH}" stroke="#111111" stroke-width="2" />
      ${xTicks}
      ${centroidSvg}
    </svg>
  `;
}
