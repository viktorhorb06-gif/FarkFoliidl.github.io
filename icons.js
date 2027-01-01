/* MEDIA VAULT — Crisp Inline SVG Icons & Generative Poster Covers */
(function () {
  window.MV = window.MV || {};

  const PATHS = {
    home: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z"/>',
    film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M17 9h4M3 15h4M17 15h4M7 12h10"/>',
    tv: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M8 2l4 4 4-4M8 22h8"/>',
    sparkles: '<path d="M12 3l1.8 4.9L19 10l-5.2 2.1L12 17l-1.8-4.9L5 10l5.2-2.1z"/><path d="M19 3v4M17 5h4M5 17v3M3.5 18.5h3"/>',
    gamepad: '<path d="M6 12h4M8 10v4M15 11h.01M18 13h.01"/><path d="M7.5 6h9A5.5 5.5 0 0 1 22 11.5v2A4.5 4.5 0 0 1 17.5 18c-1.8 0-3-1.2-4-2h-3c-1 .8-2.2 2-4 2A4.5 4.5 0 0 1 2 13.5v-2A5.5 5.5 0 0 1 7.5 6z"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
    layers: '<path d="M12 2l9 5-9 5-9-5 9-5z"/><path d="M3 12l9 5 9-5M3 17l9 5 9-5"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    shuffle: '<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/>',
    star: '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21 7 14.2 2 9.3l6.9-1z"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A9.7 9.7 0 0 1 12 5c6.5 0 10 7 10 7a16.4 16.4 0 0 1-3.2 4.1M6.6 6.6A16.5 16.5 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 4.3-1"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
    pin: '<path d="M12 17v5M9 4h6l-1 6 3 3v2H7v-2l3-3z"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    arrowLeft: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
    arrowUp: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    arrowDown: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 9v4M12 17h.01"/>',
    grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    external: '<path d="M14 3h7v7M10 14L21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3L21 2M17 6l3 3M14 9l2 2"/>',
    shield: '<path d="M12 2l8 4v6c0 5-3.4 9.5-8 10-4.6-.5-8-5-8-10V6l8-4z"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    play: '<path d="M6 4l14 8-14 8V4z"/>'
  };

  function icon(name, cls) {
    const p = PATHS[name] || PATHS.info;
    return `<svg class="${cls || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  }

  function hashNum(str) {
    let h = 2166136261;
    const s = String(str || 'MV');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  const PALETTES = [
    ['#2e1065', '#1d4ed8', '#a78bfa'],
    ['#1e1b4b', '#6d28d9', '#60a5fa'],
    ['#0f172a', '#4338ca', '#38bdf8'],
    ['#064e3b', '#1d4ed8', '#34d399'],
    ['#3b0764', '#be185d', '#f472b6'],
    ['#172554', '#7e22ce', '#93c5fd'],
    ['#1e293b', '#0f766e', '#2dd4bf'],
    ['#31102f', '#4f46e5', '#c084fc']
  ];

  function posterFallbackHtml(item, compact) {
    const h = hashNum((item.title || '') + (item.type || ''));
    const [c1, c2, c3] = PALETTES[h % PALETTES.length];
    const meta = MV.TYPE_META[item.type] || MV.TYPE_META.movie;
    const titleShort = MV.esc((item.title || 'Без названия').slice(0, compact ? 18 : 34));
    const year = item.release_year ? MV.esc(String(item.release_year)) : '';
    const iconSvg = icon(meta.icon);
    return `
      <div class="poster-fallback" style="
        background:
          radial-gradient(circle at ${(h % 60) + 20}% 22%, ${c3}55 0%, transparent 56%),
          linear-gradient(155deg, ${c1} 0%, ${c2} 58%, #090914 100%);
        display:flex;flex-direction:column;justify-content:space-between;
        padding:${compact ? '8px' : '14px'};color:#f8fafc;position:relative;overflow:hidden;">
        <div style="width:${compact ? '20px' : '28px'};height:${compact ? '20px' : '28px'};border-radius:8px;background:rgba(9,9,20,0.45);border:1px solid rgba(255,255,255,0.16);display:grid;place-items:center;color:${c3};">
          <div style="width:${compact ? '12px' : '16px'};height:${compact ? '12px' : '16px'};display:flex;">${iconSvg}</div>
        </div>
        ${compact ? '' : `<div>
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.08em;color:rgba(255,255,255,0.72);margin-bottom:4px;">${MV.esc(meta.label)}${year ? ' · ' + year : ''}</div>
          <div style="font-size:13px;font-weight:700;line-height:1.22;text-shadow:0 2px 10px rgba(0,0,0,0.55);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;">${titleShort}</div>
        </div>`}
      </div>
    `;
  }

  function posterHtml(item, compact) {
    const src = MV.safeUrl(item.poster_url);
    if (!src) return posterFallbackHtml(item, compact);
    const fbEncoded = encodeURIComponent(posterFallbackHtml(item, compact));
    return `<img src="${MV.esc(src)}" alt="${MV.esc(item.title || '')}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fallback="${fbEncoded}" onerror="this.outerHTML=decodeURIComponent(this.dataset.fallback)">`;
  }

  MV.icon = icon;
  MV.posterFallbackHtml = posterFallbackHtml;
  MV.posterHtml = posterHtml;
})();
