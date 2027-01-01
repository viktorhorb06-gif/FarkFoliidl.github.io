/* MEDIA VAULT — Lightweight Offline SVG Charts (Zero CDN Dependencies) */
(function () {
  window.MV = window.MV || {};

  function barChart(data, opts) {
    const options = opts || {};
    const w = options.width || 560;
    const h = options.height || 200;
    const padL = 34, padR = 14, padT = 18, padB = 34;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;
    const maxV = Math.max(1, ...data.map(d => d.value || 0));
    const step = innerW / Math.max(1, data.length);
    const barW = Math.min(38, Math.max(10, step * 0.56));
    const gradId = 'barGrad_' + Math.random().toString(36).slice(2, 8);

    const gridLines = [0, 0.5, 1].map(f => {
      const y = padT + innerH * (1 - f);
      const val = Math.round(maxV * f);
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.07)" stroke-dasharray="3 3"/>
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#7f869e" font-size="10.5">${val}</text>`;
    }).join('');

    const bars = data.map((d, i) => {
      const val = Number(d.value) || 0;
      const bh = (val / maxV) * innerH;
      const x = padL + i * step + (step - barW) / 2;
      const y = padT + innerH - bh;
      const label = MV.esc(d.label);
      const tip = MV.esc(`${d.label}: ${val}${options.unit ? ' ' + options.unit : ''}`);
      return `<g>
        <title>${tip}</title>
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, bh).toFixed(1)}" rx="6" fill="url(#${gradId})" opacity="${val > 0 ? 1 : 0.25}"/>
        ${val > 0 && data.length <= 12 ? `<text x="${(x + barW / 2).toFixed(1)}" y="${Math.max(12, y - 5).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-size="10">${val}</text>` : ''}
        <text x="${(x + barW / 2).toFixed(1)}" y="${h - 12}" text-anchor="middle" fill="#9ca3af" font-size="10.5">${label}</text>
      </g>`;
    }).join('');

    return `<div class="chart-wrap">
      <svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${MV.esc(options.ariaLabel || 'Столбчатая диаграмма')}">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#8b5cf6"/>
            <stop offset="100%" stop-color="#3b82f6"/>
          </linearGradient>
        </defs>
        ${gridLines}
        ${bars}
      </svg>
    </div>`;
  }

  function donutChart(segments, centerTop, centerBottom) {
    const clean = (segments || []).filter(s => s.value > 0);
    const total = clean.reduce((acc, s) => acc + s.value, 0);
    if (total === 0) {
      return `<div class="text-muted text-sm" style="padding:28px 0;text-align:center;">Пока недостаточно данных для диаграммы</div>`;
    }
    const r = 60;
    const cx = 84, cy = 84;
    const C = 2 * Math.PI * r;
    let offset = 0;

    const arcs = clean.map(s => {
      const len = (s.value / total) * C;
      const arc = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${MV.esc(s.color)}" stroke-width="20"
        stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})"><title>${MV.esc(s.label)}: ${s.value}</title></circle>`;
      offset += len;
      return arc;
    }).join('');

    const legend = clean.map(s => {
      const pct = Math.round((s.value / total) * 100);
      return `<span class="legend-item"><span class="legend-dot" style="background:${MV.esc(s.color)}"></span>${MV.esc(s.label)} <strong class="tabular">${pct}%</strong></span>`;
    }).join('');

    return `<div style="display:flex;align-items:center;gap:18px;flex-wrap:wrap;justify-content:center;">
      <svg width="168" height="168" viewBox="0 0 168 168" role="img" aria-label="Круговая диаграмма">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="20"/>
        ${arcs}
        <text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="#f3f4f6" font-size="20" font-weight="800">${MV.esc(centerTop != null ? centerTop : String(total))}</text>
        <text x="${cx}" y="${cy + 16}" text-anchor="middle" fill="#7f869e" font-size="11">${MV.esc(centerBottom || 'всего')}</text>
      </svg>
      <div class="chart-legend" style="flex-direction:column;gap:7px;margin-top:0;min-width:120px;">${legend}</div>
    </div>`;
  }

  function horizBars(items, unit) {
    if (!items || !items.length) {
      return `<div class="text-muted text-sm" style="padding:18px 0;">Нет данных</div>`;
    }
    const maxV = Math.max(1, ...items.map(i => i.value));
    return `<div style="display:flex;flex-direction:column;gap:10px;">
      ${items.map(it => {
        const pct = Math.round((it.value / maxV) * 100);
        return `<div>
          <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:4px;">
            <span>${MV.esc(it.label)}</span>
            <strong class="tabular" style="color:var(--text-2);">${MV.esc(String(it.display != null ? it.display : it.value))}${unit ? ' ' + MV.esc(unit) : ''}</strong>
          </div>
          <div style="height:8px;border-radius:99px;background:rgba(255,255,255,0.06);overflow:hidden;">
            <div style="height:100%;width:${pct}%;border-radius:99px;background:${MV.esc(it.color || 'var(--grad)')};"></div>
          </div>
        </div>`;
      }).join('')}
    </div>`;
  }

  MV.charts = { barChart, donutChart, horizBars };
})();
