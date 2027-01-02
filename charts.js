/* MEDIA VAULT — Lightweight Offline SVG Charts V2.0 (Zero CDN Dependencies) */
(function () {
  window.MV = window.MV || {};

  function barChart(data, opts) {
    const options = opts || {};
    const rows = Array.isArray(data) ? data : [];
    if (!rows.length) {
      return `<div class="text-muted text-sm" style="padding:28px 0;text-align:center;">Пока недостаточно данных для диаграммы</div>`;
    }

    const w = options.width || 560;
    const h = options.height || 210;
    const padL = 36, padR = 14, padT = 22, padB = 34;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;
    const maxV = Math.max(1, ...rows.map(d => Number(d.value) || 0));
    const step = innerW / Math.max(1, rows.length);
    const barW = Math.min(40, Math.max(12, step * 0.52));
    const uid = Math.random().toString(36).slice(2, 8);
    const gradId = 'barGrad_' + uid;
    const glowId = 'barGlow_' + uid;

    const gridLines = [0, 0.5, 1].map(f => {
      const y = padT + innerH * (1 - f);
      const val = Math.round(maxV * f);
      const dash = f === 0 ? '' : 'stroke-dasharray="3 4"';
      const stroke = f === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.06)';
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="${stroke}" ${dash}/>
        <text x="${padL - 9}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="#70768f" font-size="10.5" font-weight="500">${val}</text>`;
    }).join('');

    const bars = rows.map((d, i) => {
      const val = Number(d.value) || 0;
      const bh = val > 0 ? Math.max(6, (val / maxV) * innerH) : 3;
      const x = padL + i * step + (step - barW) / 2;
      const y = padT + innerH - bh;
      const isPeak = val > 0 && val === maxV;
      const label = MV.esc(d.label);
      const tip = MV.esc(`${d.label}: ${val}${options.unit ? ' ' + options.unit : ''}`);
      const cx = (x + barW / 2).toFixed(1);

      return `<g class="mv-bar-group">
        <title>${tip}</title>
        ${val === 0
          ? `<rect class="mv-bar" x="${x.toFixed(1)}" y="${(padT + innerH - 3).toFixed(1)}" width="${barW.toFixed(1)}" height="3" rx="1.5" fill="rgba(255,255,255,0.08)"/>`
          : `<rect class="mv-bar" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="7" fill="url(#${gradId})" opacity="${isPeak ? 1 : 0.78}" ${isPeak ? `filter="url(#${glowId})"` : ''}/>
             <rect x="${(x + 1).toFixed(1)}" y="${(y + 1).toFixed(1)}" width="${Math.max(0, barW - 2).toFixed(1)}" height="2" rx="1" fill="rgba(255,255,255,0.32)" opacity="${isPeak ? 0.9 : 0.45}"/>`}
        ${val > 0 && rows.length <= 12
          ? `<text x="${cx}" y="${Math.max(12, y - 7).toFixed(1)}" text-anchor="middle" fill="${isPeak ? '#f5f5f7' : '#a9aec2'}" font-size="10.5" font-weight="${isPeak ? '700' : '600'}">${val}</text>`
          : ''}
        <text x="${cx}" y="${h - 11}" text-anchor="middle" fill="${isPeak ? '#e2e8f0' : '#70768f'}" font-size="10.5" font-weight="${isPeak ? '600' : '500'}">${label}</text>
      </g>`;
    }).join('');

    return `<div class="chart-wrap">
      <svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${MV.esc(options.ariaLabel || 'Столбчатая диаграмма')}">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#a78bfa"/>
            <stop offset="48%" stop-color="#7c3aed"/>
            <stop offset="100%" stop-color="#2563eb" stop-opacity="0.82"/>
          </linearGradient>
          <filter id="${glowId}" x="-30%" y="-20%" width="160%" height="140%">
            <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#7c3aed" flood-opacity="0.38"/>
          </filter>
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

    const r = 64;
    const cx = 88, cy = 88;
    const C = 2 * Math.PI * r;
    const gap = clean.length > 1 ? 4 : 0;
    let offset = 0;

    const arcs = clean.map(s => {
      const rawLen = (s.value / total) * C;
      const drawLen = Math.max(2, rawLen - gap);
      const color = MV.esc(s.color);
      const arc = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="14"
        stroke-linecap="${clean.length > 1 ? 'round' : 'butt'}"
        stroke-dasharray="${drawLen.toFixed(2)} ${(C - drawLen).toFixed(2)}"
        stroke-dashoffset="${(-offset - gap / 2).toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})"><title>${MV.esc(s.label)}: ${s.value}</title></circle>`;
      offset += rawLen;
      return arc;
    }).join('');

    const legend = clean.map(s => {
      const pct = Math.round((s.value / total) * 100);
      const color = MV.esc(s.color);
      return `<span class="legend-item">
        <span class="legend-left"><span class="legend-dot" style="background:${color};color:${color}"></span>${MV.esc(s.label)}</span>
        <strong class="tabular" style="color:var(--text);">${pct}%</strong>
      </span>`;
    }).join('');

    return `<div class="mv-donut-wrap">
      <svg class="mv-donut-svg" viewBox="0 0 176 176" role="img" aria-label="Круговая диаграмма">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,0.055)" stroke-width="14"/>
        ${arcs}
        <text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="#f5f5f7" font-size="22" font-weight="800">${MV.esc(centerTop != null ? centerTop : String(total))}</text>
        <text x="${cx}" y="${cy + 17}" text-anchor="middle" fill="#70768f" font-size="11" font-weight="500">${MV.esc(centerBottom || 'всего')}</text>
      </svg>
      <div class="chart-legend mv-donut-legend">${legend}</div>
    </div>`;
  }

  function horizBars(items, unit) {
    if (!items || !items.length) {
      return `<div class="text-muted text-sm" style="padding:18px 0;">Нет данных</div>`;
    }
    const maxV = Math.max(1, ...items.map(i => Number(i.value) || 0));
    return `<div class="mv-hbar-list">
      ${items.map(it => {
        const val = Number(it.value) || 0;
        const pct = val > 0 ? Math.max(3, Math.round((val / maxV) * 100)) : 0;
        const bg = MV.esc(it.color || 'var(--grad)');
        return `<div>
          <div class="mv-hbar-head">
            <span style="color:var(--text);font-weight:500;">${MV.esc(it.label)}</span>
            <strong class="tabular" style="color:var(--text-2);font-size:12px;">${MV.esc(String(it.display != null ? it.display : it.value))}${unit ? ' ' + MV.esc(unit) : ''}</strong>
          </div>
          <div class="mv-hbar-track">
            <div class="mv-hbar-fill" style="width:${pct}%;background:${bg};"></div>
          </div>
        </div>`;
      }).join('')}
    </div>`;
  }

  MV.charts = { barChart, donutChart, horizBars };
})();
