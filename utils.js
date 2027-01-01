/* MEDIA VAULT — Utilities */
(function () {
  window.MV = window.MV || {};

  const TYPE_META = {
    movie:  { label: 'Фильм',   plural: 'Фильмы',  route: '/movies', icon: 'film',    unit: 'пересм.',  color: '#8B5CF6' },
    anime:  { label: 'Аниме',   plural: 'Аниме',   route: '/anime',  icon: 'sparkles', unit: 'сер.',    color: '#A855F7' },
    series: { label: 'Сериал',  plural: 'Сериалы', route: '/series', icon: 'tv',      unit: 'сер.',    color: '#3B82F6' },
    game:   { label: 'Игра',    plural: 'Игры',    route: '/games',  icon: 'gamepad', unit: 'достиж.', color: '#10B981' },
    track:  { label: 'Трек',    plural: 'Музыка',  route: '/music',  icon: 'music',   unit: 'трек',    color: '#F59E0B' },
    album:  { label: 'Альбом',  plural: 'Музыка',  route: '/music',  icon: 'disc',    unit: 'трек.',   color: '#EC4899' }
  };

  const STATUS_META = {
    planned:     { label: 'В планах',     short: 'В планах' },
    in_progress: { label: 'В процессе',   short: 'Смотрю / Играю' },
    completed:   { label: 'Завершено',    short: 'Завершено' },
    on_hold:     { label: 'На паузе',     short: 'На паузе' },
    dropped:     { label: 'Брошено',      short: 'Брошено' }
  };

  function statusLabel(status, type) {
    if (status === 'in_progress') {
      if (type === 'game') return 'Сейчас играю';
      if (type === 'track' || type === 'album') return 'Слушаю';
      return 'Смотрю';
    }
    if (status === 'completed') {
      if (type === 'game') return 'Пройдено';
      if (type === 'track' || type === 'album') return 'В любимом';
      return 'Просмотрено';
    }
    return (STATUS_META[status] && STATUS_META[status].label) || status;
  }

  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return '';
  }

  function uid(prefix) {
    const p = prefix ? prefix + '-' : '';
    if (window.crypto && crypto.randomUUID) return p + crypto.randomUUID();
    return p + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function normalizeTitle(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFKC')
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .replace(/\b(the|a|an)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function roundRating(val, step) {
    if (val === '' || val == null || Number.isNaN(Number(val))) return null;
    const num = Number(val);
    const clamped = Math.max(1, Math.min(10, num));
    const s = step === 1 ? 1 : 0.5;
    return Math.round(clamped / s) * s;
  }

  function formatRating(val) {
    if (val == null || Number.isNaN(Number(val))) return '—';
    const n = Number(val);
    return Number.isInteger(n) ? n.toFixed(1) : String(Math.round(n * 10) / 10);
  }

  function formatMinutes(mins) {
    const m = Math.max(0, Math.round(Number(mins) || 0));
    if (m === 0) return '0 мин';
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h === 0) return rem + ' мин';
    if (rem === 0) return h + ' ч';
    return h + ' ч ' + rem + ' м';
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function formatDateShort(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function todayIsoDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function parseList(raw) {
    if (Array.isArray(raw)) return raw.map(x => String(x).trim()).filter(Boolean);
    return String(raw || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
  }

  function findDuplicate(items, candidate, ignoreId) {
    const norm = normalizeTitle(candidate.title);
    const normOrig = normalizeTitle(candidate.original_title);
    const year = candidate.release_year ? Number(candidate.release_year) : null;

    return items.find(it => {
      if (ignoreId && it.id === ignoreId) return false;
      // 1. Exact external ID match
      if (candidate.external_provider && candidate.external_id &&
          it.external_provider === candidate.external_provider &&
          String(it.external_id) === String(candidate.external_id)) {
        return true;
      }
      // 2. Fuzzy title + type + year ±1
      if (it.type !== candidate.type) return false;
      const t = normalizeTitle(it.title);
      const o = normalizeTitle(it.original_title);
      const titleHit = (norm && (t === norm || o === norm)) ||
                       (normOrig && (t === normOrig || o === normOrig));
      if (!titleHit) return false;
      if (year && it.release_year && Math.abs(Number(it.release_year) - year) > 1) return false;
      return true;
    }) || null;
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  function csvCell(v) {
    const s = String(v == null ? '' : v).replace(/\r?\n/g, ' ');
    if (/[",;\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function debounce(fn, ms) {
    let t = null;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  function calcItemMinutes(item) {
    if (item.type === 'game') return Number(item.playtime_minutes) || 0;
    if (item.type === 'movie') {
      const base = Number(item.runtime_minutes) || 120;
      const watches = item.status === 'completed' ? Math.max(1, (Number(item.rewatch_count) || 0) + 1) : 0;
      return base * watches;
    }
    if (item.type === 'anime' || item.type === 'series') {
      const epLen = Number(item.runtime_minutes) || (item.type === 'anime' ? 24 : 45);
      return epLen * (Number(item.progress_current) || 0);
    }
    if (item.type === 'track' || item.type === 'album') {
      return Number(item.runtime_minutes) || 0;
    }
    return 0;
  }

  MV.TYPE_META = TYPE_META;
  MV.STATUS_META = STATUS_META;
  MV.statusLabel = statusLabel;
  MV.esc = esc;
  MV.safeUrl = safeUrl;
  MV.uid = uid;
  MV.normalizeTitle = normalizeTitle;
  MV.roundRating = roundRating;
  MV.formatRating = formatRating;
  MV.formatMinutes = formatMinutes;
  MV.formatDate = formatDate;
  MV.formatDateShort = formatDateShort;
  MV.todayIsoDate = todayIsoDate;
  MV.parseList = parseList;
  MV.findDuplicate = findDuplicate;
  MV.downloadFile = downloadFile;
  MV.csvCell = csvCell;
  MV.debounce = debounce;
  MV.calcItemMinutes = calcItemMinutes;
})();
