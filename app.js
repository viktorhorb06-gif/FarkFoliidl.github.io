/* ==========================================================================
   MEDIA VAULT — Main Application Controller V2.1 (Static GitHub Pages)
   Hash routing (#/), 5 core categories, 10 customizable Dashboard widgets,
   IndexedDB persistence, JSON/CSV Backup & Restore, Ctrl+K Search.
   ========================================================================== */
(function () {
  const esc = MV.esc;
  const icon = MV.icon;

  const state = {
    route: '/',
    param: null,
    detailTab: 'overview',
    items: [],
    collections: [],
    notes: [],
    history: [],
    reminders: [],
    backups: [],
    settings: null,
    filters: {
      q: '',
      status: 'all',
      genre: 'all',
      sort: 'activity',
      favOnly: false
    },
    pickerResult: null,
    pickerFilters: {
      type: 'all',
      status: 'planned',
      genre: 'all',
      mood: 'all',
      maxMin: ''
    },
    revealedSpoilers: new Set(),
    journalFilter: 'all',
    searchTab: 'local',
    searchPopCat: 'all',
    searchExtProvider: 'anilist',
    searchExtResults: [],
    searchExtStatuses: {},
    searchExtBusy: false,
    modalCloseHandler: null,
    activeCollectionId: null,
    dragWidgetId: null,
    importDraft: null,
    coverSync: { active: false, done: 0, total: 0, updated: 0, failed: 0, ranAuto: false },
    player: { queue: [], index: -1, playing: false, audioEl: null, current: null },
    musicMetaCache: { hydratedIds: new Set(), albumTracks: {} }
  };

  /* ------------------------------------------------------------------------
     Helpers: State & Computed Stats
     ------------------------------------------------------------------------ */
  async function reloadData() {
    const [items, collections, notes, history, reminders, backups, settings] = await Promise.all([
      MV.db.getAll('media_items'),
      MV.db.getAll('collections'),
      MV.db.getAll('notes'),
      MV.db.getAll('history'),
      MV.db.getAll('reminders'),
      MV.db.getAll('backups'),
      MV.db.getSettings()
    ]);
    state.items = items;
    state.collections = collections;
    state.notes = notes;
    state.history = history.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    state.reminders = reminders.sort((a, b) => (a.due_at || '9999').localeCompare(b.due_at || '9999'));
    state.backups = backups.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    state.settings = settings;
    applyThemeSettings();
  }

  function applyThemeSettings() {
    const accent = (state.settings && state.settings.accent_palette) || 'violet-blue';
    document.documentElement.setAttribute('data-accent', accent);
    const spBtn = document.getElementById('btn-spoiler-toggle');
    if (spBtn) {
      const on = !(state.settings && state.settings.spoiler_protection === false);
      spBtn.classList.toggle('active', on);
      spBtn.setAttribute('aria-pressed', String(on));
      spBtn.title = on ? 'Защита от спойлеров: ВКЛ' : 'Защита от спойлеров: ВЫКЛ';
      spBtn.innerHTML = icon(on ? 'shield' : 'eye');
    }
  }

  function isMusic(type) { return type === 'track' || type === 'album'; }

  function splitArtists(input) {
    const rawList = Array.isArray(input) ? input : (input ? [input] : []);
    const out = [];
    const seen = new Set();
    for (const entry of rawList) {
      String(entry || '')
        .split(/\s*(?:,|&|feat\.?|ft\.?|×|\s+x\s+)\s*/i)
        .map(s => s.trim())
        .filter(Boolean)
        .forEach(name => {
          const key = name.toLowerCase();
          if (!seen.has(key)) { seen.add(key); out.push(name); }
        });
    }
    return out;
  }

  function extractAlbumName(it) {
    if (!it) return '';
    if (it.album_name && String(it.album_name).trim()) return String(it.album_name).trim();
    const desc = String(it.description || '');
    const m = desc.match(/Альбом:\s*([^·\n]+)/i);
    return m ? m[1].trim() : '';
  }

  function formatDurationMs(ms) {
    const totalSec = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    if (!totalSec) return '';
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return m + ':' + String(s).padStart(2, '0');
  }

  function formatSec(sec) {
    const total = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return m + ':' + String(s).padStart(2, '0');
  }

  async function addITunesEntityToVault(entity, kind) {
    const now = new Date().toISOString();
    const isAlbum = kind === 'album' || entity.type === 'album';
    const extId = String(isAlbum ? (entity.albumId || entity.external_id || '') : (entity.trackId || entity.external_id || ''));
    const title = entity.title || 'Без названия';
    const artistStr = entity.artist || (Array.isArray(entity.creators) ? entity.creators.join(', ') : '');
    const candidate = {
      id: MV.uid('mv'),
      type: isAlbum ? 'album' : 'track',
      status: 'planned',
      title,
      original_title: title,
      normalized_title: MV.normalizeTitle(title),
      release_year: entity.releaseYear || entity.release_year || null,
      release_date: entity.releaseDate || entity.release_date || null,
      runtime_minutes: entity.durationMs ? Math.max(1, Math.round(entity.durationMs / 60000)) : (entity.runtime_minutes || null),
      genres: entity.genre ? [entity.genre] : (Array.isArray(entity.genres) ? entity.genres : []),
      creators: artistStr ? [artistStr] : [],
      artist_id: entity.artistId || entity.artist_id || '',
      album_id: entity.albumId || entity.album_id || (isAlbum ? extId : ''),
      album_name: entity.albumName || entity.album_name || (isAlbum ? title : ''),
      description: isAlbum
        ? [entity.trackCount ? 'Треков: ' + entity.trackCount : '', entity.genre ? 'Жанр: ' + entity.genre : ''].filter(Boolean).join(' · ')
        : [(entity.albumName || entity.album_name) ? 'Альбом: ' + (entity.albumName || entity.album_name) : '', entity.genre ? 'Жанр: ' + entity.genre : ''].filter(Boolean).join(' · '),
      poster_url: MV.safeUrl(entity.posterUrl || entity.poster_url || ''),
      backdrop_url: MV.safeUrl(entity.posterUrl || entity.poster_url || ''),
      preview_url: isAlbum ? '' : MV.safeUrl(entity.previewUrl || entity.preview_url || ''),
      external_provider: 'itunes',
      external_id: extId,
      external_rating: null,
      external_rating_source: 'iTunes Музыка',
      progress_current: 0,
      progress_total: isAlbum ? (entity.trackCount || null) : null,
      is_demo: false,
      added_at: now,
      last_activity_at: now,
      updated_at: now
    };
    const dup = state.items.find(x => x.external_provider === 'itunes' && extId && String(x.external_id) === extId && x.type === candidate.type)
      || MV.findDuplicate(state.items, candidate);
    if (dup) return { record: dup, existed: true };
    await MV.db.put('media_items', candidate);
    await MV.db.logHistory(candidate.id, 'added', `Добавлено из iTunes: ${candidate.title}`);
    await reloadData();
    return { record: candidate, existed: false };
  }

  /* ------------------------------------------------------------------------
     Global Mini-Player (Single Shared Audio, Queue Support)
     ------------------------------------------------------------------------ */
  function ensurePlayerAudio() {
    if (state.player.audioEl) return state.player.audioEl;
    const audio = document.createElement('audio');
    audio.id = 'mv-global-audio';
    audio.preload = 'metadata';
    audio.style.display = 'none';
    audio.addEventListener('timeupdate', () => {
      const seek = document.getElementById('mp-seek');
      const curT = document.getElementById('mp-time-cur');
      const durT = document.getElementById('mp-time-dur');
      if (seek && Number.isFinite(audio.duration) && audio.duration > 0) {
        seek.max = String(audio.duration);
        seek.value = String(audio.currentTime || 0);
      }
      if (curT) curT.textContent = formatSec(audio.currentTime);
      if (durT && Number.isFinite(audio.duration) && audio.duration > 0) durT.textContent = formatSec(audio.duration);
    });
    audio.addEventListener('play', () => { state.player.playing = true; syncPlayerUI(); });
    audio.addEventListener('pause', () => { state.player.playing = false; syncPlayerUI(); });
    audio.addEventListener('ended', () => {
      if (state.player.index + 1 < state.player.queue.length) {
        playPlayerIndex(state.player.index + 1);
      } else {
        state.player.playing = false;
        syncPlayerUI();
      }
    });
    document.body.appendChild(audio);
    state.player.audioEl = audio;
    return audio;
  }

  function playQueue(tracks, startIndex) {
    const clean = (Array.isArray(tracks) ? tracks : []).filter(t => t && t.previewUrl);
    if (!clean.length) { toast('Нет аудио-превью для воспроизведения', 'err'); return; }
    const targetTrack = (Array.isArray(tracks) && tracks[startIndex]) || null;
    let idx = targetTrack ? clean.findIndex(x => (x.trackId && x.trackId === targetTrack.trackId) || x.previewUrl === targetTrack.previewUrl) : 0;
    if (idx < 0) idx = 0;
    state.player.queue = clean;
    playPlayerIndex(idx);
  }

  function playPlayerIndex(idx) {
    const q = state.player.queue;
    if (!q.length || idx < 0 || idx >= q.length) return;
    const tr = q[idx];
    const audio = ensurePlayerAudio();
    const safeSrc = MV.safeUrl(tr.previewUrl);
    if (!safeSrc) return;
    const isSame = state.player.current && state.player.current.previewUrl === safeSrc;
    state.player.index = idx;
    state.player.current = tr;
    if (!isSame || audio.src !== safeSrc) {
      audio.src = safeSrc;
      audio.currentTime = 0;
    }
    renderMiniPlayer();
    audio.play().catch(() => {
      state.player.playing = false;
      syncPlayerUI();
    });
  }

  function togglePlayer() {
    const audio = ensurePlayerAudio();
    if (!state.player.current) return;
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  }

  function closePlayer() {
    if (state.player.audioEl) {
      state.player.audioEl.pause();
      state.player.audioEl.currentTime = 0;
    }
    state.player.playing = false;
    state.player.current = null;
    state.player.queue = [];
    state.player.index = -1;
    const el = document.getElementById('mv-mini-player');
    if (el) el.hidden = true;
    document.body.classList.remove('has-mini-player');
    syncPlayingRowHighlights();
  }

  function syncPlayingRowHighlights() {
    const cur = state.player.current;
    document.querySelectorAll('[data-track-preview-url]').forEach(row => {
      const match = cur && row.dataset.trackPreviewUrl === cur.previewUrl;
      row.classList.toggle('is-playing', !!match);
      const btn = row.querySelector('.track-play-btn');
      if (btn) btn.innerHTML = icon(match && state.player.playing ? 'x' : 'play');
    });
  }

  function syncPlayerUI() {
    const btn = document.getElementById('mp-btn-toggle');
    if (btn) btn.innerHTML = icon(state.player.playing ? 'x' : 'play');
    syncPlayingRowHighlights();
  }

  function renderMiniPlayer() {
    const box = document.getElementById('mv-mini-player');
    const cur = state.player.current;
    if (!box || !cur) return;
    const hasPrev = state.player.index > 0;
    const hasNext = state.player.index + 1 < state.player.queue.length;
    const cov = MV.safeUrl(cur.posterUrl || cur.poster_url || '');
    box.hidden = false;
    document.body.classList.add('has-mini-player');
    box.innerHTML = `
      <div class="mp-left">
        ${cov ? `<img src="${esc(cov)}" alt="" class="mp-cover" referrerpolicy="no-referrer">` : `<div class="mp-cover" style="display:grid;place-items:center;color:var(--accent-bright);">${icon('music')}</div>`}
        <div class="mp-meta">
          <div class="mp-title">${esc(cur.title || 'Трек')}</div>
          <div class="mp-artist">${esc(cur.artist || '')}${cur.albumName ? ' · ' + esc(cur.albumName) : ''}</div>
        </div>
      </div>
      <div class="mp-controls">
        <button type="button" class="mp-btn" data-action="player-prev" ${hasPrev ? '' : 'disabled'} aria-label="Предыдущий трек">${icon('arrowLeft')}</button>
        <button type="button" class="mp-btn mp-btn-play" id="mp-btn-toggle" data-action="player-toggle" aria-label="Пауза / Воспроизведение">${icon(state.player.playing ? 'x' : 'play')}</button>
        <button type="button" class="mp-btn" data-action="player-next" ${hasNext ? '' : 'disabled'} aria-label="Следующий трек">${icon('arrowUp')}</button>
        <button type="button" class="mp-btn" data-action="player-close" aria-label="Закрыть плеер">${icon('x')}</button>
      </div>
      <div class="mp-progress-row">
        <span class="mp-time" id="mp-time-cur">0:00</span>
        <input type="range" id="mp-seek" class="mp-seek" min="0" max="30" step="0.1" value="0" aria-label="Позиция воспроизведения">
        <span class="mp-time" id="mp-time-dur">0:30</span>
      </div>`;
    const seek = document.getElementById('mp-seek');
    if (seek) {
      seek.addEventListener('input', () => {
        if (state.player.audioEl && Number.isFinite(Number(seek.value))) {
          state.player.audioEl.currentTime = Number(seek.value);
        }
      });
    }
    syncPlayingRowHighlights();
  }

  function tracklistHtml(tracks, opts) {
    const o = opts || {};
    const curUrl = state.player.current ? state.player.current.previewUrl : '';
    return `<div class="tracklist">${tracks.map((t, idx) => {
      const saved = state.items.find(x => x.type === 'track' && x.external_provider === 'itunes' && t.trackId && String(x.external_id) === String(t.trackId));
      const isPlaying = curUrl && t.previewUrl && curUrl === t.previewUrl;
      return `
        <div class="tracklist-row ${isPlaying ? 'is-playing' : ''}" data-track-preview-url="${esc(t.previewUrl || '')}">
          <button type="button" class="track-play-btn" ${t.previewUrl ? '' : 'disabled'} data-track-play-idx="${idx}" aria-label="Слушать ${esc(t.title)}">
            ${icon(isPlaying && state.player.playing ? 'x' : 'play')}
          </button>
          <div class="track-info">
            <div class="track-title">${t.trackNumber ? t.trackNumber + '. ' : ''}${esc(t.title)}</div>
            <div class="track-sub">${esc(t.artist || '')}${o.showAlbum && t.albumName ? ' · ' + esc(t.albumName) : ''}${t.durationMs ? ' · ' + formatDurationMs(t.durationMs) : ''}</div>
          </div>
          <div class="track-actions">
            ${saved
              ? `<a href="#/media/${encodeURIComponent(saved.id)}" class="btn btn-secondary btn-sm" data-close-on-click="1">Открыть</a>`
              : `<button type="button" class="btn btn-primary btn-sm" data-track-add-idx="${idx}">+ В базу</button>`}
          </div>
        </div>`;
    }).join('')}</div>`;
  }

  function bindTracklistHandlers(container, tracks, onAdded) {
    if (!container) return;
    container.querySelectorAll('[data-track-play-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.trackPlayIdx);
        const target = tracks[idx];
        if (!target || !target.previewUrl) return;
        if (state.player.current && state.player.current.previewUrl === target.previewUrl) {
          togglePlayer();
        } else {
          playQueue(tracks, idx);
        }
      });
    });
    container.querySelectorAll('[data-track-add-idx]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.trackAddIdx);
        const target = tracks[idx];
        if (!target) return;
        btn.disabled = true;
        const { record, existed } = await addITunesEntityToVault(target, 'track');
        toast(existed ? `Уже в базе: ${record.title}` : `Добавлено: ${record.title}`, 'ok');
        if (onAdded) onAdded(record);
      });
    });
    container.querySelectorAll('[data-close-on-click]').forEach(a => a.addEventListener('click', closeModal));
  }

  async function hydrateMusicItemMeta(it) {
    if (!it || !isMusic(it.type) || it.external_provider !== 'itunes' || !it.external_id) return;
    if (it.type === 'track' && it.artist_id && it.album_id && it.album_name) return;
    if (state.musicMetaCache.hydratedIds.has(it.id)) return;
    state.musicMetaCache.hydratedIds.add(it.id);
    try {
      const meta = await MV.providers.lookupITunesItem(it.external_id);
      if (!meta) return;
      const fresh = state.items.find(x => x.id === it.id);
      if (!fresh) return;
      let changed = false;
      if (meta.artist_id && !fresh.artist_id) { fresh.artist_id = meta.artist_id; changed = true; }
      if (meta.album_id && !fresh.album_id) { fresh.album_id = meta.album_id; changed = true; }
      if (meta.album_name && !fresh.album_name) { fresh.album_name = meta.album_name; changed = true; }
      if (fresh.type === 'track' && meta.preview_url && !fresh.preview_url) { fresh.preview_url = meta.preview_url; changed = true; }
      if (changed) {
        await MV.db.put('media_items', fresh);
        await reloadData();
        if (state.route === '/media' && state.param === it.id) render();
      }
    } catch (_) {}
  }

  async function autoLoadAlbumDetailTracks(it) {
    const box = document.getElementById('album-tracks-box');
    if (!box || !it || it.type !== 'album' || !it.external_id) return;
    const colId = String(it.external_id);
    const paint = (tracks) => {
      const el = document.getElementById('album-tracks-box');
      if (!el) return;
      if (!tracks.length) {
        el.innerHTML = `<div class="text-sm text-muted">Превью для этого альбома не найдены.</div>`;
        return;
      }
      el.innerHTML = tracklistHtml(tracks, { showAlbum: false });
      bindTracklistHandlers(el, tracks, () => paint(tracks));
      const playAllBtn = document.getElementById('btn-detail-play-album');
      if (playAllBtn) playAllBtn.onclick = () => playQueue(tracks, 0);
      const addAllBtn = document.getElementById('btn-detail-add-album-tracks');
      if (addAllBtn) {
        addAllBtn.onclick = async () => {
          addAllBtn.disabled = true;
          let added = 0;
          for (const tr of tracks) {
            const res = await addITunesEntityToVault(tr, 'track');
            if (!res.existed) added++;
          }
          toast(added ? `Добавлено треков: ${added}` : 'Все треки альбома уже в базе', 'ok');
          addAllBtn.disabled = false;
          paint(tracks);
        };
      }
    };
    if (state.musicMetaCache.albumTracks[colId]) {
      paint(state.musicMetaCache.albumTracks[colId]);
      return;
    }
    box.innerHTML = `<div class="text-sm text-muted">Загружаем треклист из iTunes…</div>`;
    try {
      const bundle = await MV.providers.fetchAlbumBundle(colId);
      const tracks = bundle.tracks || [];
      state.musicMetaCache.albumTracks[colId] = tracks;
      paint(tracks);
    } catch (err) {
      box.innerHTML = `<div class="text-sm text-muted">Не удалось загрузить треклист: ${esc(err.message || 'ошибка сети')}</div>`;
    }
  }

  function categoryCount(key) {
    if (key === 'music') return state.items.filter(i => isMusic(i.type)).length;
    return state.items.filter(i => i.type === key).length;
  }

  function filterItemsByCategory(catKey) {
    if (catKey === 'music') return state.items.filter(i => isMusic(i.type));
    return state.items.filter(i => i.type === catKey);
  }

  function hasDemoItems() {
    return state.items.some(i => i.is_demo) || state.collections.some(c => c.is_demo);
  }

  function countMissingCovers() {
    return state.items.filter(i => !i.poster_url || !String(i.poster_url).trim()).length;
  }

  async function enrichMissingCovers(opts) {
    const o = opts || {};
    if (state.coverSync.active || !MV.providers || typeof MV.providers.findCoverForItem !== 'function') return;
    if (o.auto && state.coverSync.ranAuto) return;
    const missing = state.items.filter(i => !i.poster_url || !String(i.poster_url).trim());
    if (!missing.length) {
      if (!o.auto) toast('У всех карточек уже есть обложки', 'ok');
      return;
    }
    if (o.auto) state.coverSync.ranAuto = true;
    state.coverSync = {
      ...state.coverSync,
      active: true,
      done: 0,
      total: missing.length,
      updated: 0,
      failed: 0
    };
    if (!o.auto) toast(`Подтягиваем обложки для ${missing.length} карточек…`, 'ok');
    if (state.route === '/' || state.route === '/settings') render();

    // Разбиваем по группам, чтобы разные API качались одновременно
    const buckets = {
      anime: [],
      series: [],
      game: [],
      movie: [],
      music: []
    };
    for (const it of missing) {
      if (isMusic(it.type)) buckets.music.push(it);
      else if (buckets[it.type]) buckets[it.type].push(it);
      else buckets.movie.push(it);
    }

    // Пауза только внутри одного API, чтобы не словить 403/429
    const delays = {
      anime: 180,
      series: 220,
      game: 220,
      movie: 650,
      music: 900
    };

    let lastRenderAt = 0;

    async function processBucket(key, list) {
      for (const cur of list) {
        try {
          const hit = await MV.providers.findCoverForItem(cur);
          if (hit && hit.poster_url) {
            const fresh = state.items.find(x => x.id === cur.id) || cur;
            fresh.poster_url = hit.poster_url;
            if (!fresh.backdrop_url && hit.backdrop_url) fresh.backdrop_url = hit.backdrop_url;
            if (!fresh.external_provider && hit.external_provider) fresh.external_provider = hit.external_provider;
            if (!fresh.external_id && hit.external_id) fresh.external_id = hit.external_id;
            if (fresh.type === 'track' && !fresh.preview_url && hit.preview_url) fresh.preview_url = hit.preview_url;
            if (hit.artist_id && !fresh.artist_id) fresh.artist_id = hit.artist_id;
            if (hit.album_id && !fresh.album_id) fresh.album_id = hit.album_id;
            if (hit.album_name && !fresh.album_name) fresh.album_name = hit.album_name;
            await MV.db.put('media_items', fresh);
            state.coverSync.updated++;
          } else {
            state.coverSync.failed++;
          }
        } catch (_) {
          state.coverSync.failed++;
        } finally {
          state.coverSync.done++;
          const now = Date.now();
          if (now - lastRenderAt > 1200 || state.coverSync.done === state.coverSync.total) {
            lastRenderAt = now;
            await reloadData();
            if (['/', '/movies', '/anime', '/series', '/games', '/music', '/settings'].includes(state.route)) {
              render();
            }
          }
        }
        await new Promise(r => setTimeout(r, delays[key] || 300));
      }
    }

    await Promise.all(
      Object.entries(buckets)
        .filter(([, list]) => list.length > 0)
        .map(([key, list]) => processBucket(key, list))
    );

    state.coverSync.active = false;
    await reloadData();
    render();
    if (state.coverSync.updated > 0) {
      toast(`Обложки загружены: ${state.coverSync.updated} из ${state.coverSync.total}`, 'ok');
    } else if (!o.auto) {
      toast('Новых обложек найти не удалось (проверьте интернет или попробуйте позже)', 'err');
    }
  }


  async function refreshMoviePosters() {
    if (state.coverSync.active || !MV.providers || typeof MV.providers.findCoverForItem !== 'function') return;
    const movies = state.items.filter(i => i.type === 'movie');
    if (!movies.length) {
      toast('В медиатеке пока нет фильмов', 'ok');
      return;
    }
    state.coverSync = {
      ...state.coverSync,
      active: true,
      done: 0,
      total: movies.length,
      updated: 0,
      failed: 0
    };
    toast(`Обновляем постеры для ${movies.length} фильмов…`, 'ok');
    if (state.route === '/' || state.route === '/settings' || state.route === '/movies') render();

    let nextIdx = 0;
    const concurrency = 2;

    async function worker() {
      while (nextIdx < movies.length) {
        const cur = movies[nextIdx++];
        try {
          const hit = await MV.providers.findCoverForItem(cur);
          if (hit && hit.poster_url) {
            const fresh = state.items.find(x => x.id === cur.id) || cur;
            fresh.poster_url = hit.poster_url;
            fresh.backdrop_url = hit.backdrop_url || hit.poster_url;
            if (hit.external_provider) fresh.external_provider = hit.external_provider;
            if (hit.external_id) fresh.external_id = hit.external_id;
            await MV.db.put('media_items', fresh);
            state.coverSync.updated++;
          } else {
            state.coverSync.failed++;
          }
        } catch (_) {
          state.coverSync.failed++;
        } finally {
          state.coverSync.done++;
          if (state.coverSync.done % 4 === 0 || state.coverSync.done === state.coverSync.total) {
            await reloadData();
            if (state.route === '/' || state.route === '/movies' || state.route === '/settings') {
              render();
            }
          }
        }
        await new Promise(r => setTimeout(r, 260));
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, movies.length) }, worker));
    state.coverSync.active = false;
    await reloadData();
    render();
    if (state.coverSync.updated > 0) {
      toast(`Постеры фильмов обновлены: ${state.coverSync.updated} из ${state.coverSync.total}`, 'ok');
    } else {
      toast('Не удалось обновить постеры фильмов (проверьте интернет или попробуйте позже)', 'err');
    }
  }

  function computeMetrics() {
    const catsUsed = new Set();
    let moviesCompleted = 0;
    let episodesWatched = 0;
    let gameMinutes = 0;
    let musicItems = 0;
    let rating10 = 0;
    let halfRatings = 0;
    let totalMinutes = 0;
    const rated = [];
    const genreCounts = {};
    const platformCounts = {};

    state.items.forEach(it => {
      catsUsed.add(isMusic(it.type) ? 'music' : it.type);
      if (it.type === 'movie' && it.status === 'completed') moviesCompleted++;
      if (it.type === 'anime' || it.type === 'series') episodesWatched += (Number(it.progress_current) || 0);
      if (it.type === 'game') {
        gameMinutes += (Number(it.playtime_minutes) || 0);
        (it.platforms || []).forEach(p => { platformCounts[p] = (platformCounts[p] || 0) + 1; });
      }
      if (isMusic(it.type)) musicItems++;
      if (it.rating != null && !Number.isNaN(Number(it.rating))) {
        const r = Number(it.rating);
        rated.push(r);
        if (r >= 10) rating10++;
        if (!Number.isInteger(r)) halfRatings++;
      }
      totalMinutes += MV.calcItemMinutes(it);
      (it.genres || []).forEach(g => { genreCounts[g] = (genreCounts[g] || 0) + 1; });
    });

    const avgRating = rated.length ? (rated.reduce((a, b) => a + b, 0) / rated.length) : null;
    const backupsCount = state.backups.filter(b => b.type === 'export').length;
    return {
      total_items: state.items.length,
      categories_used: catsUsed.size,
      movies_completed: moviesCompleted,
      episodes_watched: episodesWatched,
      game_minutes: gameMinutes,
      music_items: musicItems,
      rating_10: rating10,
      half_ratings: halfRatings,
      notes_count: state.notes.length,
      collections_count: state.collections.length,
      backups_count: backupsCount,
      avg_rating: avgRating,
      total_minutes: totalMinutes,
      genreCounts,
      platformCounts,
      rated
    };
  }

  function toast(msg, kind) {
    const stack = document.getElementById('toast-stack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = 'toast' + (kind === 'ok' ? ' toast-ok' : kind === 'err' ? ' toast-err' : '');
    el.innerHTML = `${icon(kind === 'err' ? 'alert' : 'check')}<span>${esc(msg)}</span>`;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      setTimeout(() => el.remove(), 220);
    }, 3000);
  }

  /* ------------------------------------------------------------------------
     Modal Manager
     ------------------------------------------------------------------------ */
  function openModal(opts) {
    const backdrop = document.getElementById('modal-backdrop');
    const dialog = document.getElementById('modal-dialog');
    const titleEl = document.getElementById('modal-title');
    const bodyEl = document.getElementById('modal-body');
    const footerEl = document.getElementById('modal-footer');
    dialog.className = 'modal' + (opts.large ? ' modal-lg' : '');
    titleEl.textContent = opts.title || '';
    bodyEl.innerHTML = opts.body || '';
    footerEl.innerHTML = opts.footer || '';
    footerEl.style.display = opts.footer ? 'flex' : 'none';
    state.modalCloseHandler = opts.onClose || null;
    backdrop.classList.add('open');
    backdrop.setAttribute('aria-hidden', 'false');
    if (opts.onOpen) opts.onOpen(dialog);
  }

  function closeModal() {
    const backdrop = document.getElementById('modal-backdrop');
    backdrop.classList.remove('open');
    backdrop.setAttribute('aria-hidden', 'true');
    if (state.modalCloseHandler) {
      const fn = state.modalCloseHandler;
      state.modalCloseHandler = null;
      fn();
    }
  }

  /* ------------------------------------------------------------------------
     Routing & Navigation
     ------------------------------------------------------------------------ */
  function parseHash() {
    const raw = (location.hash || '#/').replace(/^#/, '');
    const clean = raw.startsWith('/') ? raw : '/' + raw;
    const parts = clean.split('/').filter(Boolean);
    if (parts.length === 0) return { route: '/', param: null };
    if (parts[0] === 'media' && parts[1]) return { route: '/media', param: decodeURIComponent(parts.slice(1).join('/')) };
    if (parts[0] === 'collections' && parts[1]) return { route: '/collections', param: decodeURIComponent(parts[1]) };
    return { route: '/' + parts[0], param: parts[1] || null };
  }

  function navigate(path) {
    if (location.hash === '#' + path) {
      handleRoute();
    } else {
      location.hash = '#' + path;
    }
  }

  function renderNav() {
    const sb = document.getElementById('sidebar-nav');
    const mn = document.getElementById('mobile-nav');
    const r = state.route;
    const storagePill = document.getElementById('storage-pill');
    if (storagePill) {
      const mode = MV.db.getMode();
      storagePill.innerHTML = `<span class="dot-live" aria-hidden="true"></span><span>${mode === 'indexeddb' ? 'IndexedDB' : 'LocalStorage'} · ${state.items.length} шт.</span>`;
    }

    const activeCat = r === '/media' ? (state.items.find(i => i.id === state.param)?.type || '') : '';
    const isNavActive = (path) => {
      if (path === '/') return r === '/';
      if (path === '/music') return r === '/music' || isMusic(activeCat);
      if (r === path) return true;
      if (r === '/media' && activeCat && '/' + (activeCat === 'movie' ? 'movies' : activeCat === 'game' ? 'games' : activeCat) === path) return true;
      return false;
    };

    const navItem = (path, label, ic, count) => `
      <a href="#${path}" class="nav-item ${isNavActive(path) ? 'active' : ''}">
        ${icon(ic)}
        <span>${esc(label)}</span>
        ${count != null ? `<span class="nav-count">${count}</span>` : ''}
      </a>`;

    if (sb) {
      sb.innerHTML = `
        <div class="nav-group">
          <div class="nav-label">Обзор</div>
          ${navItem('/', 'Главная', 'home')}
          ${navItem('/stats', 'Статистика', 'chart')}
          ${navItem('/calendar', 'Календарь', 'calendar', state.reminders.filter(x => !x.done).length || null)}
        </div>
        <div class="nav-group">
          <div class="nav-label">Медиатека</div>
          ${navItem('/movies', 'Фильмы', 'film', categoryCount('movie'))}
          ${navItem('/anime', 'Аниме', 'sparkles', categoryCount('anime'))}
          ${navItem('/series', 'Сериалы', 'tv', categoryCount('series'))}
          ${navItem('/games', 'Игры', 'gamepad', categoryCount('game'))}
          ${navItem('/music', 'Музыка', 'music', categoryCount('music'))}
        </div>
        <div class="nav-group">
          <div class="nav-label">Инструменты</div>
          ${navItem('/collections', 'Коллекции', 'layers', state.collections.length || null)}
          ${navItem('/picker', 'Случайный выбор', 'shuffle')}
          ${navItem('/achievements', 'Достижения', 'trophy')}
          ${navItem('/journal', 'Журнал', 'clock')}
          ${navItem('/settings', 'Настройки', 'settings')}
        </div>`;
    }

    if (mn) {
      mn.innerHTML = `
        <a href="#/" class="mob-btn ${r === '/' ? 'active' : ''}">${icon('home')}<span>Главная</span></a>
        <a href="#/movies" class="mob-btn ${['/movies', '/anime', '/series', '/games', '/music', '/media'].includes(r) ? 'active' : ''}">${icon('grid')}<span>Медиа</span></a>
        <button type="button" class="mob-btn" data-action="open-add" aria-label="Добавить">
          <span class="mob-btn-add" style="display:grid;place-items:center;">${icon('plus')}</span>
        </button>
        <a href="#/collections" class="mob-btn ${r === '/collections' ? 'active' : ''}">${icon('layers')}<span>Списки</span></a>
        <a href="#/settings" class="mob-btn ${r === '/settings' ? 'active' : ''}">${icon('settings')}<span>Ещё</span></a>`;
    }
  }

  function handleRoute() {
    const parsed = parseHash();
    const prevRoute = state.route;
    state.route = parsed.route;
    state.param = parsed.param;
    if (prevRoute !== state.route && ['/movies', '/anime', '/series', '/games', '/music'].includes(state.route)) {
      state.filters = { q: '', status: 'all', genre: 'all', sort: 'activity', favOnly: false };
    }
    if (state.route === '/collections') state.activeCollectionId = state.param || null;
    if (state.route === '/media' && prevRoute !== '/media') state.detailTab = 'overview';
    render();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function render() {
    renderNav();
    const root = document.getElementById('app-content');
    if (!root) return;
    let html = '';
    switch (state.route) {
      case '/': html = viewDashboard(); break;
      case '/movies': html = viewCatalog('movie', 'Фильмы', 'Полнометражные фильмы, оценки и пересмотры'); break;
      case '/anime': html = viewCatalog('anime', 'Аниме', 'TV-сериалы, фильмы, OVA и счётчик серий'); break;
      case '/series': html = viewCatalog('series', 'Сериалы', 'Отслеживание сезонов, серий и статусов выхода'); break;
      case '/games': html = viewCatalog('game', 'Игры', 'Платформы, наигранные часы и прогресс достижений'); break;
      case '/music': html = viewCatalog('music', 'Музыка', 'Треки, альбомы и избранные саундтреки'); break;
      case '/media': html = viewDetail(state.param); break;
      case '/collections': html = viewCollections(); break;
      case '/calendar': html = viewCalendar(); break;
      case '/stats': html = viewStats(); break;
      case '/picker': html = viewPicker(); break;
      case '/achievements': html = viewAchievements(); break;
      case '/journal': html = viewJournal(); break;
      case '/settings': html = viewSettings(); break;
      default: html = viewDashboard();
    }
    root.innerHTML = `<div class="view-enter">${html}</div>`;
    bindViewDynamicHandlers();
  }

  /* ------------------------------------------------------------------------
     Shared Component: Media Poster Card
     ------------------------------------------------------------------------ */
  function mediaCardHtml(it) {
    const meta = MV.TYPE_META[it.type] || MV.TYPE_META.movie;
    const progress = (it.type === 'anime' || it.type === 'series')
      ? `${it.progress_current || 0}${it.progress_total ? '/' + it.progress_total : ''} сер.`
      : it.type === 'game' && it.playtime_minutes
        ? MV.formatMinutes(it.playtime_minutes)
        : (it.release_year || '');
    return `
      <a href="#/media/${encodeURIComponent(it.id)}" class="media-card">
        <div class="poster-wrap ${isMusic(it.type) ? 'poster-music' : ''}">
          ${MV.posterHtml(it, false)}
          <div class="poster-top">
            ${it.rating != null
              ? `<span class="badge badge-rating">★ ${MV.formatRating(it.rating)}</span>`
              : (it.external_rating != null
                ? `<span class="badge badge-ext" title="Справочный рейтинг каталога (${esc(it.external_rating_source || 'каталог')})">≈ ${MV.formatRating(it.external_rating)}</span>`
                : (it.is_demo ? `<span class="badge badge-demo">Каталог</span>` : '<span></span>'))}
            ${it.is_favorite ? `<span class="poster-fav" title="В избранном">${icon('heart')}</span>` : ''}
          </div>
          <div class="poster-bottom">
            <span class="badge badge-${esc(it.status)}">${esc(MV.statusLabel(it.status, it.type))}</span>
          </div>
        </div>
        <div class="media-body">
          <div class="media-title">${esc(it.title)}</div>
          <div class="media-meta">
            <span>${esc(meta.label)}</span>
            ${progress ? `<span>·</span><span class="tabular">${esc(progress)}</span>` : ''}
          </div>
        </div>
      </a>`;
  }

  /* ------------------------------------------------------------------------
     VIEW: Dashboard (Neutral Greeting + 10 Modular Widgets)
     ------------------------------------------------------------------------ */
  function viewDashboard() {
    const m = computeMetrics();
    const layout = [...((state.settings && state.settings.dashboard_layout) || MV.db.DEFAULT_WIDGETS)];
    const ordered = layout
      .filter(w => w.visible !== false)
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));

    const starterItemsCount = state.items.filter(i => i.is_demo).length;
    const starterTotal = ((MV.db.getRef().demoSeed || {}).items || []).length;
    const missingCovers = countMissingCovers();
    const coverBtnHtml = state.coverSync.active
      ? `<button type="button" class="btn btn-primary btn-sm" disabled>Загружаем обложки: ${state.coverSync.done}/${state.coverSync.total}…</button>`
      : (missingCovers > 0
        ? `<button type="button" class="btn btn-primary btn-sm" data-action="sync-covers">${icon('sparkles')}Подтянуть обложки (${missingCovers})</button>`
        : '');
    const demoBanner = state.items.length === 0 ? `
      <div class="callout mt-2" style="align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
        <div class="flex items-center gap-2">
          ${icon('info')}
          <span><strong>Медиатека пуста:</strong> добавьте первую запись вручную, через вкладку «Популярные (${starterTotal})» в поиске (Ctrl+K) или загрузите готовый стартовый каталог.</span>
        </div>
        <div class="flex gap-2 flex-wrap">
          <button type="button" class="btn btn-primary btn-sm" data-action="open-add">${icon('plus')}Добавить вручную</button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="load-demo">Загрузить каталог (${starterTotal})</button>
        </div>
      </div>` : (hasDemoItems() ? `
      <div class="callout mt-2" style="align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
        <div class="flex items-center gap-2">${icon('sparkles')}<span>В базе ${starterItemsCount} нетронутых карточек из стартового каталога.${missingCovers > 0 ? ` Без обложек: ${missingCovers}.` : ''} Любая оценка, смена статуса или заметка автоматически закрепляет карточку за вами.</span></div>
        <div class="flex gap-2 flex-wrap">
          ${coverBtnHtml}
          <button type="button" class="btn btn-secondary btn-sm" data-action="remove-demo">Убрать нетронутый каталог</button>
        </div>
      </div>` : (missingCovers > 0 || state.coverSync.active ? `
      <div class="callout mt-2" style="align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
        <div class="flex items-center gap-2">${icon('sparkles')}<span>${state.coverSync.active ? `Подтягиваем недостающие обложки из баз: ${state.coverSync.done} из ${state.coverSync.total}…` : `Найдено карточек без обложек: ${missingCovers}. Можно автоматически подтянуть их из Wikipedia, AniList, TVmaze, CheapShark и iTunes.`}</span></div>
        ${coverBtnHtml}
      </div>` : ''));

    const statTile = (path, label, ic, count, sub) => `
      <a href="#${path}" class="stat-tile">
        <div class="stat-tile-head"><span>${esc(label)}</span>${icon(ic)}</div>
        <div class="stat-tile-val">${count}</div>
        <div class="stat-tile-meta">${esc(sub)}</div>
      </a>`;

    const widgetHtml = ordered.map(w => renderWidget(w, m)).join('');

    return `
      <section class="hero-banner">
        <div class="hero-top">
          <div>
            <div class="hero-eyebrow">${icon('shield')} Приватное хранилище · IndexedDB</div>
            <h1 class="hero-title">С возвращением</h1>
            <p class="hero-sub">Единая медиатека для фильмов, аниме, сериалов, игр и музыки. Оценки с шагом 0.5, защита от спойлеров и полный контроль над данными без серверов.</p>
          </div>
          <div class="flex gap-2 flex-wrap">
            <button type="button" class="btn btn-secondary" data-action="open-widget-cfg">${icon('sliders')}Настроить Dashboard</button>
          </div>
        </div>

        <div class="hero-search">
          <button type="button" class="hero-search-btn" data-action="open-search">
            ${icon('search')}
            <span>Найти фильм, аниме, игру или трек…</span>
          </button>
          <button type="button" class="btn btn-primary" style="min-height:46px;" data-action="open-add">${icon('plus')}Добавить</button>
        </div>

        <div class="stat-strip">
          ${statTile('/movies', 'Фильмы', 'film', categoryCount('movie'), `${m.movies_completed} просм.`)}
          ${statTile('/anime', 'Аниме', 'sparkles', categoryCount('anime'), `${state.items.filter(i => i.type === 'anime' && i.status === 'in_progress').length} актив.`)}
          ${statTile('/series', 'Сериалы', 'tv', categoryCount('series'), `${m.episodes_watched} сер.`)}
          ${statTile('/games', 'Игры', 'gamepad', categoryCount('game'), `${Math.round(m.game_minutes / 60)} ч`)}
          ${statTile('/music', 'Музыка', 'music', categoryCount('music'), m.avg_rating != null ? `ср. ★ ${MV.formatRating(m.avg_rating)}` : 'без оценок')}
        </div>
        ${demoBanner}
      </section>

      <section class="widget-grid" id="dashboard-widgets">
        ${widgetHtml || `<div class="card span-12"><div class="empty-state"><h3>Все виджеты скрыты</h3><p>Откройте настройку Dashboard, чтобы вернуть нужные блоки.</p><button type="button" class="btn btn-primary" data-action="open-widget-cfg">Настроить Dashboard</button></div></div>`}
      </section>`;
  }

  function renderWidget(w, metrics) {
    const spanCls = 'span-' + (w.span || 6);
    const pinBadge = w.pinned ? `<span class="pin-flag">Закреплено</span>` : '';
    let body = '';
    let headerAction = '';
    let ic = 'grid';

    if (w.id === 'continue') {
      ic = 'play';
      const active = state.items
        .filter(i => i.status === 'in_progress' && !isMusic(i.type))
        .sort((a, b) => (b.last_activity_at || '').localeCompare(a.last_activity_at || ''))
        .slice(0, 5);
      headerAction = `<a href="#/movies" class="btn btn-ghost btn-sm">Все</a>`;
      body = active.length ? `<div class="progress-list">${active.map(it => {
        const cur = Number(it.progress_current) || 0;
        const tot = Number(it.progress_total) || 0;
        const pct = tot > 0 ? Math.min(100, Math.round((cur / tot) * 100)) : 28;
        const metaText = (it.type === 'anime' || it.type === 'series')
          ? `${cur}${tot ? ' / ' + tot : ''} сер.`
          : it.type === 'game'
            ? `${MV.formatMinutes(it.playtime_minutes || 0)}${tot ? ` · достиж. ${it.achievements_unlocked || 0}/${tot}` : ''}`
            : MV.statusLabel(it.status, it.type);
        const quickBtn = (it.type === 'anime' || it.type === 'series')
          ? `<button type="button" class="btn btn-secondary btn-sm" data-action="inc-ep" data-id="${esc(it.id)}">+1 сер.</button>`
          : it.type === 'game'
            ? `<button type="button" class="btn btn-secondary btn-sm" data-action="inc-play" data-id="${esc(it.id)}" data-mins="60">+1 ч</button>`
            : `<button type="button" class="btn btn-secondary btn-sm" data-action="mark-done" data-id="${esc(it.id)}">${icon('check')}</button>`;
        return `
          <div class="progress-row">
            <a href="#/media/${encodeURIComponent(it.id)}" class="progress-thumb">${MV.posterHtml(it, true)}</a>
            <div style="min-width:0;">
              <a href="#/media/${encodeURIComponent(it.id)}" class="mini-title" style="display:block;">${esc(it.title)}</a>
              <div class="mini-sub tabular">${esc(metaText)}</div>
              <div class="progress-bar"><span style="transform:scaleX(${(pct / 100).toFixed(3)})"></span></div>
            </div>
            ${quickBtn}
          </div>`;
      }).join('')}</div>`
      : `<div class="empty-state" style="padding:24px;"><h3>Нет активных записей</h3><p>Отметьте фильм, аниме, сериал или игру статусом «В процессе», и здесь появится быстрый прогресс.</p></div>`;
    } else if (w.id === 'stats_month') {
      ic = 'chart';
      headerAction = `<a href="#/stats" class="btn btn-ghost btn-sm">Подробнее</a>`;
      const now = new Date();
      const months = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const label = d.toLocaleDateString('ru-RU', { month: 'short' }).replace('.', '');
        const count = state.items.filter(it => (it.added_at || '').startsWith(key)).length;
        months.push({ label, value: count });
      }
      body = `
        <div class="flex justify-between items-center mb-2">
          <div class="text-sm text-2">Всего часов: <strong class="tabular" style="color:var(--text);">${Math.round(metrics.total_minutes / 60)} ч</strong></div>
          <div class="text-sm text-2">Ср. балл: <strong class="tabular" style="color:#fbbf24;">${metrics.avg_rating != null ? MV.formatRating(metrics.avg_rating) : '—'}</strong></div>
        </div>
        ${MV.charts.barChart(months, { width: 420, height: 170, unit: 'зап.', ariaLabel: 'Добавления за последние 6 месяцев' })}`;
    } else if (w.id === 'recent_added') {
      ic = 'clock';
      const recent = [...state.items].sort((a, b) => (b.added_at || '').localeCompare(a.added_at || '')).slice(0, 6);
      body = recent.length
        ? `<div class="media-grid media-grid-compact">${recent.map(mediaCardHtml).join('')}</div>`
        : `<div class="empty-state" style="padding:24px;"><h3>Пока пусто</h3><p>Добавьте любимые произведения через поиск или вручную.</p></div>`;
    } else if (w.id === 'genres') {
      ic = 'sparkles';
      const palette = ['#8B5CF6', '#3B82F6', '#10B981', '#F59E0B', '#EC4899', '#6366F1'];
      const topGenres = Object.entries(metrics.genreCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([label, value], i) => ({ label, value, color: palette[i % palette.length] }));
      body = MV.charts.donutChart(topGenres, String(Object.keys(metrics.genreCounts).length), 'жанров');
    } else if (w.id === 'upcoming') {
      ic = 'calendar';
      headerAction = `<a href="#/calendar" class="btn btn-ghost btn-sm">Календарь</a>`;
      const today = MV.todayIsoDate();
      const upItems = state.items
        .filter(i => (i.next_airing_at && i.next_airing_at >= today) || (i.release_date && i.release_date >= today))
        .map(i => ({
          id: i.id, title: i.title, date: i.next_airing_at || i.release_date,
          sub: i.next_airing_at ? `Серия ${i.next_episode_number || '?'}` : 'Релиз'
        }))
        .concat(state.reminders.filter(r => !r.done && r.due_at >= today).map(r => ({
          id: r.media_item_id || null, title: r.title, date: r.due_at, sub: 'Напоминание'
        })))
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, 5);
      body = upItems.length ? `<div class="mini-list">${upItems.map(u => `
        <${u.id ? `a href="#/media/${encodeURIComponent(u.id)}"` : 'div'} class="mini-row">
          <div class="mini-icon">${icon('calendar')}</div>
          <div class="mini-text"><div class="mini-title">${esc(u.title)}</div><div class="mini-sub">${esc(u.sub)}</div></div>
          <span class="chip tabular">${esc(MV.formatDateShort(u.date))}</span>
        </${u.id ? 'a' : 'div'}>`).join('')}</div>`
      : `<div class="empty-state" style="padding:20px;"><p>Ближайших премьер и напоминаний пока нет. Добавьте дату в карточке или в Календаре.</p></div>`;
    } else if (w.id === 'recent_music') {
      ic = 'music';
      headerAction = `<a href="#/music" class="btn btn-ghost btn-sm">Вся музыка</a>`;
      const tracks = state.items.filter(i => isMusic(i.type)).sort((a, b) => (b.last_activity_at || '').localeCompare(a.last_activity_at || '')).slice(0, 4);
      body = tracks.length ? `<div class="mini-list">${tracks.map(t => `
        <a href="#/media/${encodeURIComponent(t.id)}" class="mini-row">
          <div class="mini-icon" style="background:rgba(245,158,11,0.14);color:#fbbf24;">${icon(t.type === 'album' ? 'disc' : 'music')}</div>
          <div class="mini-text"><div class="mini-title">${esc(t.title)}</div><div class="mini-sub">${esc((t.creators || []).join(', ') || (t.type === 'album' ? 'Альбом' : 'Трек'))}</div></div>
          ${t.rating != null ? `<span class="badge badge-rating">★ ${MV.formatRating(t.rating)}</span>` : ''}
        </a>`).join('')}</div>`
      : `<div class="empty-state" style="padding:20px;"><p>Добавьте любимые треки или альбомы, чтобы вести музыкальную часть Vault.</p></div>`;
    } else if (w.id === 'random_card') {
      ic = 'shuffle';
      const plannedCount = state.items.filter(i => i.status === 'planned').length;
      body = `<div class="flex flex-col" style="display:flex;flex-direction:column;gap:12px;">
        <p class="text-sm text-2" style="margin:0;">Не знаете, что включить или запустить вечером? В списке «В планах» сейчас <strong class="tabular" style="color:var(--text);">${plannedCount}</strong> записей.</p>
        <div class="flex gap-2 flex-wrap">
          <button type="button" class="btn btn-primary btn-sm" data-action="quick-pick">${icon('shuffle')}Выбрать наугад</button>
          <a href="#/picker" class="btn btn-secondary btn-sm">Фильтр по настроению</a>
        </div>
        ${state.pickerResult ? `<a href="#/media/${encodeURIComponent(state.pickerResult.id)}" class="mini-row">
          <div class="progress-thumb" style="width:40px;">${MV.posterHtml(state.pickerResult, true)}</div>
          <div class="mini-text"><div class="mini-title">${esc(state.pickerResult.title)}</div><div class="mini-sub">${esc((MV.TYPE_META[state.pickerResult.type] || MV.TYPE_META.movie).label)} · ${esc(state.pickerResult.release_year || '—')}</div></div>
        </a>` : ''}
      </div>`;
    } else if (w.id === 'collections') {
      ic = 'layers';
      headerAction = `<a href="#/collections" class="btn btn-ghost btn-sm">Все</a>`;
      const cols = state.collections.slice(0, 4);
      body = cols.length ? `<div class="mini-list">${cols.map(c => `
        <a href="#/collections/${encodeURIComponent(c.id)}" class="mini-row">
          <div class="mini-icon" style="background:${esc(c.color || '#7C3AED')}28;color:${esc(c.color || '#a78bfa')};">${icon('layers')}</div>
          <div class="mini-text"><div class="mini-title">${esc(c.title)}</div><div class="mini-sub">${(c.item_ids || []).length} шт.${c.is_ranked ? ' · Топ-лист' : ''}</div></div>
        </a>`).join('')}</div>`
      : `<div class="empty-state" style="padding:18px;"><p>Создавайте подборки и рейтинги (Топ-10, «На выходные», OST).</p><a href="#/collections" class="btn btn-secondary btn-sm">Создать коллекцию</a></div>`;
    } else if (w.id === 'recs') {
      ic = 'star';
      const topGenres = Object.entries(metrics.genreCounts).sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]);
      const recs = state.items
        .filter(i => i.status === 'planned' && (!topGenres.length || (i.genres || []).some(g => topGenres.includes(g))))
        .sort((a, b) => (b.external_rating || 0) - (a.external_rating || 0))
        .slice(0, 3);
      body = recs.length ? `<div class="mini-list">${recs.map(r => `
        <a href="#/media/${encodeURIComponent(r.id)}" class="mini-row">
          <div class="progress-thumb" style="width:38px;">${MV.posterHtml(r, true)}</div>
          <div class="mini-text"><div class="mini-title">${esc(r.title)}</div><div class="mini-sub">По жанру: ${esc((r.genres || []).slice(0, 2).join(', ') || '—')}</div></div>
          ${r.external_rating ? `<span class="badge badge-rating">${MV.formatRating(r.external_rating)}</span>` : ''}
        </a>`).join('')}</div>`
      : `<div class="text-sm text-muted" style="padding:10px 0;">Добавьте несколько записей «В планах» с жанрами — здесь появятся персональные рекомендации из вашего бэклога.</div>`;
    } else if (w.id === 'activity') {
      ic = 'clock';
      headerAction = `<a href="#/journal" class="btn btn-ghost btn-sm">Весь журнал</a>`;
      const acts = state.history.slice(0, 5);
      body = acts.length ? `<div class="mini-list">${acts.map(h => `
        <div class="mini-row">
          <div class="mini-icon">${icon('clock')}</div>
          <div class="mini-text"><div class="mini-title">${esc(h.detail || h.action)}</div><div class="mini-sub">${esc(MV.formatDate(h.created_at))}</div></div>
        </div>`).join('')}</div>`
      : `<div class="text-sm text-muted" style="padding:6px 0;">Здесь будут фиксироваться добавления, оценки, завершённые просмотры и игровые сессии.</div>`;
    }

    return `
      <article class="card widget ${spanCls} ${w.pinned ? 'is-pinned' : ''}" data-widget-id="${esc(w.id)}">
        <div class="card-head">
          <h2 class="card-title">${icon(ic)}<span>${esc(w.title)}</span>${pinBadge}</h2>
          <div class="flex items-center gap-1">${headerAction}</div>
        </div>
        ${body}
      </article>`;
  }

  /* ------------------------------------------------------------------------
     VIEW: Category Catalog (Movies / Anime / Series / Games / Music)
     ------------------------------------------------------------------------ */
  function viewCatalog(catKey, title, desc) {
    const base = filterItemsByCategory(catKey);
    const genresSet = new Set();
    base.forEach(i => (i.genres || []).forEach(g => genresSet.add(g)));
    const f = state.filters;
    const q = f.q.trim().toLowerCase();

    let list = base.filter(it => {
      if (f.status !== 'all' && it.status !== f.status) return false;
      if (f.genre !== 'all' && !(it.genres || []).includes(f.genre)) return false;
      if (f.favOnly && !it.is_favorite) return false;
      if (q) {
        const hay = [it.title, it.original_title, (it.creators || []).join(' '), (it.cast || []).join(' '), (it.genres || []).join(' '), (it.platforms || []).join(' '), it.release_year || ''].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (f.sort === 'ext_rating') return (b.external_rating || -1) - (a.external_rating || -1);
      if (f.sort === 'rating') return (b.rating || -1) - (a.rating || -1) || ((b.external_rating || -1) - (a.external_rating || -1));
      if (f.sort === 'year') return (b.release_year || 0) - (a.release_year || 0);
      if (f.sort === 'title') return (a.title || '').localeCompare(b.title || '', 'ru');
      if (f.sort === 'added') return (b.added_at || '').localeCompare(a.added_at || '');
      return (b.last_activity_at || '').localeCompare(a.last_activity_at || '');
    });

    const defaultAddType = catKey === 'music' ? 'track' : catKey;

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">${esc(title)} <span class="text-muted tabular" style="font-size:18px;font-weight:500;">${base.length}</span></h1>
          <p class="page-desc">${esc(desc)}</p>
        </div>
        <button type="button" class="btn btn-primary" data-action="open-add" data-default-type="${defaultAddType}">${icon('plus')}Добавить</button>
      </div>

      <div class="toolbar">
        <input type="search" class="input" id="cat-filter-q" placeholder="Фильтр по названию, автору, актёру, жанру…" value="${esc(f.q)}">
        <select class="select" id="cat-filter-status" aria-label="Фильтр по статусу">
          <option value="all" ${f.status === 'all' ? 'selected' : ''}>Все статусы</option>
          <option value="planned" ${f.status === 'planned' ? 'selected' : ''}>В планах</option>
          <option value="in_progress" ${f.status === 'in_progress' ? 'selected' : ''}>В процессе</option>
          <option value="completed" ${f.status === 'completed' ? 'selected' : ''}>Завершено</option>
          <option value="on_hold" ${f.status === 'on_hold' ? 'selected' : ''}>На паузе</option>
          <option value="dropped" ${f.status === 'dropped' ? 'selected' : ''}>Брошено</option>
        </select>
        <select class="select" id="cat-filter-genre" aria-label="Фильтр по жанру">
          <option value="all" ${f.genre === 'all' ? 'selected' : ''}>Все жанры</option>
          ${[...genresSet].sort((a, b) => a.localeCompare(b, 'ru')).map(g => `<option value="${esc(g)}" ${f.genre === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}
        </select>
        <select class="select" id="cat-filter-sort" aria-label="Сортировка">
          <option value="activity" ${f.sort === 'activity' ? 'selected' : ''}>По активности</option>
          <option value="added" ${f.sort === 'added' ? 'selected' : ''}>По дате добавления</option>
          <option value="ext_rating" ${f.sort === 'ext_rating' ? 'selected' : ''}>По рейтингу каталога</option>
          <option value="rating" ${f.sort === 'rating' ? 'selected' : ''}>По моей оценке</option>
          <option value="year" ${f.sort === 'year' ? 'selected' : ''}>По году</option>
          <option value="title" ${f.sort === 'title' ? 'selected' : ''}>По названию</option>
        </select>
        <button type="button" class="chip ${f.favOnly ? 'active' : ''}" data-action="toggle-fav-filter">${icon('heart')}Избранное</button>
      </div>

      ${list.length
        ? `<div class="media-grid">${list.map(mediaCardHtml).join('')}</div>`
        : `<div class="empty-state">
            <div class="empty-icon">${icon((MV.TYPE_META[defaultAddType] || MV.TYPE_META.movie).icon)}</div>
            <h3>${base.length ? 'Ничего не нашлось по фильтрам' : 'В этом разделе пока пусто'}</h3>
            <p>${base.length ? 'Попробуйте сбросить фильтры или изменить поисковый запрос.' : 'Добавьте первую запись вручную или через глобальный поиск (Ctrl+K).'}</p>
            <button type="button" class="btn btn-primary" data-action="open-add" data-default-type="${defaultAddType}">${icon('plus')}Добавить запись</button>
          </div>`}`;
  }

  /* ------------------------------------------------------------------------
     VIEW: Media Detail Page
     ------------------------------------------------------------------------ */
  function viewDetail(id) {
    const it = state.items.find(x => x.id === id);
    if (!it) {
      return `<div class="empty-state"><h3>Запись не найдена</h3><p>Возможно, она была удалена или ссылка устарела.</p><a href="#/" class="btn btn-primary">На главную</a></div>`;
    }
    const meta = MV.TYPE_META[it.type] || MV.TYPE_META.movie;
    const spGlobal = !(state.settings && state.settings.spoiler_protection === false);
    const notes = state.notes.filter(n => n.media_item_id === it.id).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    const hist = state.history.filter(h => h.media_item_id === it.id).slice(0, 20);
    const step = (state.settings && state.settings.rating_step) || 0.5;
    const backdropUrl = MV.safeUrl(it.backdrop_url || it.poster_url);
    const curTab = state.detailTab || 'overview';

    const colMembership = state.collections.map(c => {
      const has = (c.item_ids || []).includes(it.id);
      return `<button type="button" class="chip ${has ? 'active' : ''}" data-action="toggle-item-col" data-col-id="${esc(c.id)}" data-item-id="${esc(it.id)}">${has ? icon('check') : icon('plus')}${esc(c.title)}</button>`;
    }).join('');

    let tabBody = '';
    if (curTab === 'overview') {
      const previewSafe = MV.safeUrl(it.preview_url);
      const albumNameForDetail = extractAlbumName(it);
      const albumIdForDetail = it.album_id || (it.type === 'album' && it.external_provider === 'itunes' ? it.external_id : '');
      const artistListDetail = splitArtists(it.creators);
      const audioBlock = (it.type === 'track' && previewSafe) ? `
        <div class="card mb-2" style="padding:14px 16px;">
          <div class="preview-head-row mb-2">
            <h3 class="card-title" style="margin:0;">${icon('play')}<span>Превью (30 сек · iTunes)</span></h3>
            <span class="text-xs text-muted preview-head-meta">${esc((it.creators || []).join(', ') || '')}</span>
          </div>
          <div class="preview-card-bar">
            <button type="button" class="btn btn-primary btn-sm" data-action="play-detail-track" data-id="${esc(it.id)}">
              ${icon(state.player.current && state.player.current.previewUrl === previewSafe && state.player.playing ? 'x' : 'play')}
              ${state.player.current && state.player.current.previewUrl === previewSafe && state.player.playing ? 'Пауза' : 'Слушать в мини-плеере'}
            </button>
            ${albumIdForDetail ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-album" data-album-id="${esc(albumIdForDetail)}" data-album-title="${esc(albumNameForDetail)}" data-artist-name="${esc((it.creators || [])[0] || '')}" data-cover-url="${esc(it.poster_url || '')}">${icon('disc')}Весь альбом${albumNameForDetail ? ': ' + esc(albumNameForDetail) : ''}</button>` : ''}
          </div>
        </div>`
      : (it.type === 'album' && it.external_provider === 'itunes' && it.external_id) ? `
        <div class="card mb-2" style="padding:14px 16px;">
          <div class="flex items-center justify-between gap-2 flex-wrap mb-2">
            <h3 class="card-title" style="margin:0;">${icon('music')}<span>Треклист альбома (превью 30 сек)</span></h3>
            <div class="flex gap-2 flex-wrap">
              <button type="button" class="btn btn-primary btn-sm" id="btn-detail-play-album">${icon('play')}Слушать все</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-detail-add-album-tracks">${icon('plus')}Добавить все треки</button>
            </div>
          </div>
          <div id="album-tracks-box" class="mt-2"></div>
        </div>`
      : '';
      tabBody = `
        ${audioBlock}
        <div class="widget-grid">
          <div class="card span-8">
            <h3 class="card-title mb-2">${icon('info')}<span>Детали</span></h3>
            <div class="form-grid text-sm">
              <div><span class="text-muted">Тип:</span> <strong>${esc(meta.label)}${it.format ? ' (' + esc(it.format) + ')' : ''}</strong></div>
              <div><span class="text-muted">Год:</span> <strong class="tabular">${esc(it.release_year || '—')}</strong></div>
              <div><span class="text-muted">${isMusic(it.type) ? 'Исполнители:' : 'Авторы / Студия:'}</span> ${
                isMusic(it.type) && artistListDetail.length
                  ? artistListDetail.map(a => `<button type="button" class="inline-link-btn" data-action="open-artist" data-artist-name="${esc(a)}" data-artist-id="${esc(artistListDetail.length === 1 ? (it.artist_id || '') : '')}">${esc(a)}</button>`).join(', ')
                  : `<strong>${esc((it.creators || []).join(', ') || '—')}</strong>`
              }</div>
              ${it.type === 'track' && albumNameForDetail ? `<div><span class="text-muted">Альбом:</span> ${albumIdForDetail
                ? `<button type="button" class="inline-link-btn" data-action="open-album" data-album-id="${esc(albumIdForDetail)}" data-album-title="${esc(albumNameForDetail)}" data-artist-name="${esc((it.creators || [])[0] || '')}" data-cover-url="${esc(it.poster_url || '')}">${esc(albumNameForDetail)}</button>`
                : `<strong>${esc(albumNameForDetail)}</strong>`}</div>` : ''}
              <div><span class="text-muted">Длительность / серии:</span> <strong class="tabular">${it.runtime_minutes ? esc(it.runtime_minutes + ' мин') : '—'}${it.progress_total ? ' · всего ' + it.progress_total : ''}</strong></div>
              ${it.cast && it.cast.length ? `<div class="form-full"><span class="text-muted">В ролях:</span> <strong>${esc(it.cast.join(', '))}</strong></div>` : ''}
              ${it.platforms && it.platforms.length ? `<div class="form-full"><span class="text-muted">Платформы:</span> <strong>${esc(it.platforms.join(', '))}</strong></div>` : ''}
              ${it.favorite_characters && it.favorite_characters.length ? `<div class="form-full"><span class="text-muted">Любимые персонажи:</span> <strong>${esc(it.favorite_characters.join(', '))}</strong></div>` : ''}
              ${it.related_manga ? `<div class="form-full"><span class="text-muted">Связанная манга:</span> <strong>${esc(it.related_manga)}</strong></div>` : ''}
              ${it.external_provider ? `<div><span class="text-muted">Источник:</span> <strong>${esc(it.external_provider.toUpperCase())} #${esc(it.external_id || '')}</strong></div>` : ''}
              <div><span class="text-muted">Добавлено:</span> <strong class="tabular">${esc(MV.formatDate(it.added_at))}</strong></div>
              ${it.completed_at ? `<div><span class="text-muted">Завершено:</span> <strong class="tabular">${esc(MV.formatDate(it.completed_at))}</strong></div>` : ''}
              ${it.next_airing_at ? `<div><span class="text-muted">Следующий выход:</span> <strong class="tabular">${esc(MV.formatDateShort(it.next_airing_at))}${it.next_episode_number ? ' (сер. ' + it.next_episode_number + ')' : ''}</strong></div>` : ''}
            </div>
            ${(it.moods || []).length ? `<div class="mt-3"><div class="text-xs text-muted mb-2">Настроение:</div><div class="flex flex-wrap gap-1">${it.moods.map(md => `<span class="chip chip-accent">${esc(md)}</span>`).join('')}</div></div>` : ''}
          </div>
          <div class="card span-4">
            <h3 class="card-title mb-2">${icon('layers')}<span>Коллекции</span></h3>
            ${state.collections.length
              ? `<div class="flex flex-wrap gap-1">${colMembership}</div>`
              : `<p class="text-sm text-muted">Коллекций пока нет.</p>`}
            <div class="mt-2"><a href="#/collections" class="btn btn-secondary btn-sm">Управлять коллекциями</a></div>
          </div>
        </div>`;
    } else if (curTab === 'progress') {
      const cur = Number(it.progress_current) || 0;
      const tot = Number(it.progress_total) || 0;
      const pct = tot > 0 ? Math.min(100, Math.round((cur / tot) * 100)) : 0;
      tabBody = `
        <div class="card">
          <h3 class="card-title mb-2">${icon('play')}<span>Прогресс и быстрые отметки</span></h3>
          ${(it.type === 'anime' || it.type === 'series' || isMusic(it.type)) ? `
            <div class="mb-2 text-sm text-2">Отмечено: <strong class="tabular" style="color:var(--text);">${cur}${tot ? ' / ' + tot : ''}</strong> ${esc(meta.unit)} ${tot ? `(${pct}%)` : ''}</div>
            ${tot ? `<div class="progress-bar" style="height:10px;margin-bottom:14px;"><span style="transform:scaleX(${(pct / 100).toFixed(3)})"></span></div>` : ''}
            <div class="flex gap-2 flex-wrap">
              <button type="button" class="btn btn-primary" data-action="inc-ep" data-id="${esc(it.id)}">+1 ${esc(meta.unit)}</button>
              <button type="button" class="btn btn-secondary" data-action="dec-ep" data-id="${esc(it.id)}">-1 ${esc(meta.unit)}</button>
              <button type="button" class="btn btn-secondary" data-action="mark-done" data-id="${esc(it.id)}">${icon('check')}Завершить всё</button>
            </div>
          ` : it.type === 'game' ? `
            <div class="form-grid mb-2 text-sm">
              <div><span class="text-muted">Наиграно времени:</span> <strong class="tabular">${esc(MV.formatMinutes(it.playtime_minutes || 0))}</strong></div>
              <div><span class="text-muted">Достижения:</span> <strong class="tabular">${it.achievements_unlocked || 0} / ${it.achievements_total || '—'}</strong></div>
              <div><span class="text-muted">Уровень прохождения:</span> <strong>${esc({ story: 'Сюжет', completionist: '100% зачистка', platinum: 'Платина', endless: 'Бесконечная' }[it.completion_tier] || 'Не указан')}</strong></div>
            </div>
            <div class="flex gap-2 flex-wrap">
              <button type="button" class="btn btn-primary" data-action="inc-play" data-id="${esc(it.id)}" data-mins="30">+30 мин</button>
              <button type="button" class="btn btn-primary" data-action="inc-play" data-id="${esc(it.id)}" data-mins="60">+1 час</button>
              <button type="button" class="btn btn-secondary" data-action="inc-ach" data-id="${esc(it.id)}">+1 достижение</button>
              <button type="button" class="btn btn-secondary" data-action="mark-done" data-id="${esc(it.id)}">${icon('check')}Пройдено</button>
            </div>
          ` : `
            <div class="mb-2 text-sm text-2">Количество пересмотров: <strong class="tabular" style="color:var(--text);">${it.rewatch_count || 0}</strong></div>
            <div class="flex gap-2 flex-wrap">
              <button type="button" class="btn btn-primary" data-action="inc-rewatch" data-id="${esc(it.id)}">+1 пересмотр</button>
              <button type="button" class="btn btn-secondary" data-action="mark-done" data-id="${esc(it.id)}">${icon('check')}Отметить просмотренным</button>
            </div>
          `}
        </div>`;
    } else if (curTab === 'notes') {
      tabBody = `
        <div class="card">
          <div class="card-head">
            <h3 class="card-title">${icon('book')}<span>Заметки и личные рецензии (${notes.length})</span></h3>
            <button type="button" class="btn btn-primary btn-sm" data-action="open-note-modal" data-item-id="${esc(it.id)}">${icon('plus')}Новая заметка</button>
          </div>
          ${notes.length ? `<div class="mini-list">${notes.map(n => {
            const blur = spGlobal && n.is_spoiler && !state.revealedSpoilers.has(n.id);
            return `<div class="card" style="padding:14px;background:rgba(9,9,20,0.48);">
              <div class="flex justify-between items-center gap-2 mb-2">
                <div class="flex items-center gap-2 flex-wrap">
                  <strong>${esc(n.title || (n.type === 'review' ? 'Рецензия' : n.type === 'quote' ? 'Цитата' : 'Заметка'))}</strong>
                  ${n.is_spoiler ? `<span class="badge badge-dropped">Спойлер</span>` : ''}
                </div>
                <button type="button" class="btn btn-ghost btn-sm" data-action="delete-note" data-note-id="${esc(n.id)}" aria-label="Удалить заметку">${icon('trash')}</button>
              </div>
              <div class="spoiler-box ${blur ? 'blurred' : ''}">
                <div class="spoiler-overlay"><button type="button" class="btn btn-secondary btn-sm" data-action="reveal-spoiler" data-id="${esc(n.id)}">${icon('eye')}Показать спойлер</button></div>
                <div class="spoiler-content text-sm text-2" style="white-space:pre-wrap;">${esc(n.body)}</div>
              </div>
              <div class="text-xs text-muted mt-1">${esc(MV.formatDate(n.created_at))}</div>
            </div>`;
          }).join('')}</div>`
          : `<div class="empty-state" style="padding:26px;"><p>Здесь можно сохранить личную рецензию, любимую цитату или спойлер-теорию.</p></div>`}
        </div>`;
    } else if (curTab === 'history') {
      tabBody = `
        <div class="card">
          <h3 class="card-title mb-2">${icon('clock')}<span>История активности</span></h3>
          ${hist.length ? `<div class="mini-list">${hist.map(h => `
            <div class="mini-row">
              <div class="mini-icon">${icon('clock')}</div>
              <div class="mini-text"><div class="mini-title">${esc(h.detail || h.action)}</div><div class="mini-sub">${esc(MV.formatDate(h.created_at))}</div></div>
            </div>`).join('')}</div>`
          : `<p class="text-sm text-muted">Пока нет событий для этой записи.</p>`}
        </div>`;
    }

    return `
      <div class="mb-2"><a href="#${meta.route}" class="btn btn-ghost btn-sm">${icon('arrowLeft')}Назад в «${esc(meta.plural)}»</a></div>
      <section class="detail-hero">
        <div class="detail-backdrop">${backdropUrl ? `<img src="${esc(backdropUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</div>
        <div class="detail-inner">
          <div class="detail-poster ${isMusic(it.type) ? 'poster-music' : ''}">${MV.posterHtml(it, false)}</div>
          <div style="min-width:0;">
            <div class="flex flex-wrap gap-1 items-center">
              <span class="chip chip-accent">${esc(meta.label)}</span>
              ${it.release_year ? `<span class="chip tabular">${esc(it.release_year)}</span>` : ''}
              ${it.is_demo ? `<span class="badge badge-demo" title="Из стартового каталога — при любом действии карточка закрепляется за вами">Каталог</span>` : ''}
              ${it.external_rating != null ? `<span class="badge badge-rating">${esc(it.external_rating_source || 'Внешн.')} ★ ${MV.formatRating(it.external_rating)}</span>` : ''}
            </div>
            <h1 class="detail-title">${esc(it.title)}</h1>
            ${isMusic(it.type) ? (() => {
              const alName = extractAlbumName(it);
              const alId = it.album_id || '';
              const artists = splitArtists(it.creators);
              const aChips = artists.map(a => `<button type="button" class="artist-chip" data-action="open-artist" data-artist-name="${esc(a)}" data-artist-id="${esc(artists.length === 1 ? (it.artist_id || '') : '')}">${icon('music')}${esc(a)}</button>`).join('');
              const alChip = (it.type === 'track' && (alName || alId))
                ? `<button type="button" class="album-chip" data-action="open-album" data-album-id="${esc(alId)}" data-album-title="${esc(alName)}" data-artist-name="${esc((it.creators || [])[0] || '')}" data-cover-url="${esc(it.poster_url || '')}">${icon('disc')}${esc(alName || 'Открыть альбом')}</button>`
                : '';
              return (aChips || alChip) ? `<div class="music-links-row">${aChips}${alChip}</div>` : '';
            })() : ''}
            ${it.original_title && it.original_title !== it.title ? `<div class="detail-orig">${esc(it.original_title)}</div>` : ''}
            <div class="flex flex-wrap gap-1">${(it.genres || []).map(g => `<span class="chip">${esc(g)}</span>`).join('')}</div>
            ${it.description ? `<p class="detail-desc">${esc(it.description)}</p>` : ''}

            <div class="flex flex-wrap gap-3 items-center mt-2">
              <div class="field" style="min-width:170px;">
                <label for="detail-status">Статус</label>
                <select id="detail-status" class="select" data-item-id="${esc(it.id)}">
                  ${['planned', 'in_progress', 'completed', 'on_hold', 'dropped'].map(s => `<option value="${s}" ${it.status === s ? 'selected' : ''}>${esc(MV.statusLabel(s, it.type))}</option>`).join('')}
                </select>
              </div>
              <div class="field" style="min-width:210px;">
                <label for="detail-rating">Моя оценка (шаг ${step}): <strong class="tabular" style="color:#fbbf24;" id="detail-rating-val">${it.rating != null ? MV.formatRating(it.rating) : '—'}</strong></label>
                <div class="flex items-center gap-2">
                  <input type="range" id="detail-rating" class="rating-slider" min="1" max="10" step="${step}" value="${it.rating != null ? it.rating : 8}" data-item-id="${esc(it.id)}">
                  <button type="button" class="btn btn-ghost btn-sm" data-action="clear-rating" data-id="${esc(it.id)}" title="Сбросить оценку">${icon('x')}</button>
                </div>
              </div>
            </div>

            <div class="detail-actions">
              <button type="button" class="btn ${it.is_favorite ? 'btn-primary' : 'btn-secondary'}" data-action="toggle-fav" data-id="${esc(it.id)}">${icon('heart')}${it.is_favorite ? 'В избранном' : 'В избранное'}</button>
              <button type="button" class="btn btn-secondary" data-action="open-edit" data-id="${esc(it.id)}">${icon('edit')}Редактировать</button>
              <button type="button" class="btn btn-danger" data-action="delete-item" data-id="${esc(it.id)}">${icon('trash')}Удалить</button>
            </div>
          </div>
        </div>
      </section>

      <div class="tabs" role="tablist">
        ${[['overview', 'Обзор'], ['progress', 'Прогресс'], ['notes', `Заметки (${notes.length})`], ['history', 'История']].map(([k, lbl]) => `
          <button type="button" role="tab" aria-selected="${curTab === k}" class="tab-btn ${curTab === k ? 'active' : ''}" data-action="detail-tab" data-tab="${k}">${lbl}</button>
        `).join('')}
      </div>
      ${tabBody}`;
  }

  /* ------------------------------------------------------------------------
     VIEW: Custom Collections (with Top List ranked reordering!)
     ------------------------------------------------------------------------ */
  function viewCollections() {
    if (state.activeCollectionId) {
      const col = state.collections.find(c => c.id === state.activeCollectionId);
      if (col) {
        const itemsInCol = (col.item_ids || []).map(id => state.items.find(i => i.id === id)).filter(Boolean);
        return `
          <div class="mb-2"><a href="#/collections" class="btn btn-ghost btn-sm">${icon('arrowLeft')}Все коллекции</a></div>
          <div class="page-header">
            <div>
              <div class="flex items-center gap-2 flex-wrap">
                <h1 class="page-title">${esc(col.title)}</h1>
                ${col.is_ranked ? `<span class="chip chip-accent">Топ-лист</span>` : ''}
                ${col.is_demo ? `<span class="badge badge-demo" title="Из стартового каталога — при любом изменении закрепляется за вами">Каталог</span>` : ''}
              </div>
              <p class="page-desc">${esc(col.description || 'Пользовательская подборка')}</p>
            </div>
            <div class="flex gap-2 flex-wrap">
              <button type="button" class="btn btn-secondary" data-action="edit-collection" data-id="${esc(col.id)}">${icon('edit')}Настроить</button>
              <button type="button" class="btn btn-danger" data-action="delete-collection" data-id="${esc(col.id)}">${icon('trash')}Удалить</button>
            </div>
          </div>

          <div class="card mb-2">
            <div class="flex items-center gap-2 flex-wrap">
              <select class="select" id="col-add-item-select" style="flex:1;min-width:220px;">
                <option value="">Выберите запись для добавления в коллекцию…</option>
                ${state.items.filter(i => !(col.item_ids || []).includes(i.id)).sort((a, b) => (a.title || '').localeCompare(b.title || '', 'ru')).map(i => `<option value="${esc(i.id)}">${esc(i.title)} (${esc((MV.TYPE_META[i.type] || MV.TYPE_META.movie).label)})</option>`).join('')}
              </select>
              <button type="button" class="btn btn-primary" data-action="col-add-item" data-col-id="${esc(col.id)}">${icon('plus')}Добавить</button>
            </div>
          </div>

          ${itemsInCol.length ? (col.is_ranked ? `
            <div class="mini-list">${itemsInCol.map((it, idx) => `
              <div class="mini-row" style="padding:12px;">
                <strong class="tabular" style="width:28px;text-align:center;color:var(--accent-bright);font-size:16px;">#${idx + 1}</strong>
                <a href="#/media/${encodeURIComponent(it.id)}" class="progress-thumb" style="width:44px;">${MV.posterHtml(it, true)}</a>
                <a href="#/media/${encodeURIComponent(it.id)}" class="mini-text">
                  <div class="mini-title">${esc(it.title)}</div>
                  <div class="mini-sub">${esc((MV.TYPE_META[it.type] || MV.TYPE_META.movie).label)} · ${it.rating != null ? '★ ' + MV.formatRating(it.rating) : (it.external_rating != null ? '≈ ' + MV.formatRating(it.external_rating) : 'без оценки')}</div>
                </a>
                <div class="flex gap-1">
                  <button type="button" class="btn-icon" ${idx === 0 ? 'disabled style="opacity:0.35;"' : ''} data-action="col-move" data-col-id="${esc(col.id)}" data-idx="${idx}" data-dir="-1" aria-label="Выше">${icon('arrowUp')}</button>
                  <button type="button" class="btn-icon" ${idx === itemsInCol.length - 1 ? 'disabled style="opacity:0.35;"' : ''} data-action="col-move" data-col-id="${esc(col.id)}" data-idx="${idx}" data-dir="1" aria-label="Ниже">${icon('arrowDown')}</button>
                  <button type="button" class="btn-icon" data-action="col-remove-item" data-col-id="${esc(col.id)}" data-item-id="${esc(it.id)}" aria-label="Убрать из списка">${icon('x')}</button>
                </div>
              </div>`).join('')}</div>`
          : `<div class="media-grid">${itemsInCol.map(mediaCardHtml).join('')}</div>`)
          : `<div class="empty-state"><h3>Коллекция пока пуста</h3><p>Выберите произведение в выпадающем списке выше или добавьте прямо со страницы карточки.</p></div>`}`;
      }
    }

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Коллекции и топ-листы</h1>
          <p class="page-desc">Подборки по темам, настроениям и ранжированные рейтинги до 100 позиций</p>
        </div>
        <button type="button" class="btn btn-primary" data-action="new-collection">${icon('plus')}Создать коллекцию</button>
      </div>
      ${state.collections.length ? `<div class="collections-grid">${state.collections.map(c => `
        <a href="#/collections/${encodeURIComponent(c.id)}" class="collection-card" style="border-top:3px solid ${esc(c.color || '#7C3AED')};">
          <div class="flex justify-between items-center gap-2">
            <h3 style="margin:0;font-size:16.5px;">${esc(c.title)}</h3>
            ${c.is_ranked ? `<span class="chip chip-accent">Топ-лист</span>` : ''}
          </div>
          <p class="text-sm text-2" style="margin:0;">${esc(c.description || 'Без описания')}</p>
          <div class="text-xs text-muted tabular" style="margin-top:auto;">${(c.item_ids || []).length} записей ${c.is_demo ? '· Каталог' : ''}</div>
        </a>`).join('')}</div>`
      : `<div class="empty-state"><div class="empty-icon">${icon('layers')}</div><h3>Коллекций пока нет</h3><p>Соберите собственный «Топ-10 Sci-Fi», «Уютный вечер» или «Саундтреки к играм».</p><button type="button" class="btn btn-primary" data-action="new-collection">${icon('plus')}Создать первую коллекцию</button></div>`}`;
  }

  /* ------------------------------------------------------------------------
     VIEW: Calendar & Reminders
     ------------------------------------------------------------------------ */
  function viewCalendar() {
    const events = [];
    state.items.forEach(it => {
      if (it.next_airing_at) {
        events.push({ date: it.next_airing_at, title: it.title, sub: `Серия ${it.next_episode_number || '?'}`, itemId: it.id, kind: 'airing' });
      } else if (it.release_date) {
        events.push({ date: it.release_date, title: it.title, sub: 'Дата релиза', itemId: it.id, kind: 'release' });
      }
    });
    events.sort((a, b) => a.date.localeCompare(b.date));
    const today = MV.todayIsoDate();
    const upcomingEvents = events.filter(e => e.date >= today);

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Календарь и напоминания</h1>
          <p class="page-desc">Локальные даты выходов и личные напоминания о релизах</p>
        </div>
        <button type="button" class="btn btn-primary" data-action="new-reminder">${icon('plus')}Новое напоминание</button>
      </div>
      <div class="widget-grid">
        <div class="card span-6">
          <h2 class="card-title mb-2">${icon('calendar')}<span>Мои напоминания (${state.reminders.length})</span></h2>
          ${state.reminders.length ? `<div class="mini-list">${state.reminders.map(r => `
            <div class="mini-row">
              <button type="button" class="btn-icon" style="width:32px;min-width:32px;height:32px;${r.done ? 'background:var(--success-soft);color:var(--success);' : ''}" data-action="toggle-reminder" data-id="${esc(r.id)}" aria-label="Отметить выполненным">${icon('check')}</button>
              <div class="mini-text" style="${r.done ? 'opacity:0.5;text-decoration:line-through;' : ''}">
                <div class="mini-title">${esc(r.title)}</div>
                <div class="mini-sub tabular">${esc(MV.formatDateShort(r.due_at))}${r.note ? ' · ' + esc(r.note) : ''}</div>
              </div>
              <button type="button" class="btn-icon" style="width:32px;min-width:32px;height:32px;" data-action="delete-reminder" data-id="${esc(r.id)}" aria-label="Удалить">${icon('trash')}</button>
            </div>`).join('')}</div>`
          : `<div class="empty-state" style="padding:24px;"><p>Создайте напоминание о выходе фильма, сезона или релиза игры.</p></div>`}
        </div>
        <div class="card span-6">
          <h2 class="card-title mb-2">${icon('sparkles')}<span>Даты из медиатеки</span></h2>
          ${upcomingEvents.length ? `<div class="mini-list">${upcomingEvents.map(e => `
            <a href="#/media/${encodeURIComponent(e.itemId)}" class="mini-row">
              <div class="mini-icon">${icon('calendar')}</div>
              <div class="mini-text"><div class="mini-title">${esc(e.title)}</div><div class="mini-sub">${esc(e.sub)}</div></div>
              <span class="chip tabular">${esc(MV.formatDateShort(e.date))}</span>
            </a>`).join('')}</div>`
          : `<div class="empty-state" style="padding:24px;"><p>Нет будущих дат выхода. Укажите «Следующий выход» или дату релиза в карточке.</p></div>`}
        </div>
      </div>`;
  }

  /* ------------------------------------------------------------------------
     VIEW: My Statistics
     ------------------------------------------------------------------------ */
  function viewStats() {
    const m = computeMetrics();
    const catSegs = [
      { label: 'Фильмы', value: categoryCount('movie'), color: '#8B5CF6' },
      { label: 'Аниме', value: categoryCount('anime'), color: '#A855F7' },
      { label: 'Сериалы', value: categoryCount('series'), color: '#3B82F6' },
      { label: 'Игры', value: categoryCount('game'), color: '#10B981' },
      { label: 'Музыка', value: categoryCount('music'), color: '#F59E0B' }
    ];
    const genrePalette = ['#8B5CF6', '#3B82F6', '#10B981', '#F59E0B', '#EC4899', '#6366F1', '#14B8A6'];
    const genreSegs = Object.entries(m.genreCounts).sort((a, b) => b[1] - a[1]).slice(0, 7)
      .map(([label, value], i) => ({ label, value, color: genrePalette[i % genrePalette.length] }));

    const now = new Date();
    const monthBars = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthBars.push({
        label: d.toLocaleDateString('ru-RU', { month: 'short' }).replace('.', ''),
        value: state.items.filter(it => (it.added_at || '').startsWith(key)).length
      });
    }

    const ratingBuckets = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(bucket => ({
      label: String(bucket),
      value: m.rated.filter(r => Math.floor(r) === bucket || (bucket === 10 && r === 10)).length
    }));

    const platBars = Object.entries(m.platformCounts).sort((a, b) => b[1] - a[1])
      .map(([label, value], i) => ({ label, value, color: genrePalette[i % genrePalette.length] }));

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Моя статистика</h1>
          <p class="page-desc">Аналитика по вашей локальной базе MEDIA VAULT</p>
        </div>
        <button type="button" class="btn btn-secondary" data-action="export-csv">${icon('download')}Скачать CSV</button>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-label">Всего записей</div><div class="kpi-val">${m.total_items}</div><div class="kpi-sub">в ${m.categories_used} из 5 категорий</div></div>
        <div class="kpi-card"><div class="kpi-label">Суммарное время</div><div class="kpi-val">${Math.round(m.total_minutes / 60)} ч</div><div class="kpi-sub">фильмы, серии, игры, музыка</div></div>
        <div class="kpi-card"><div class="kpi-label">Средняя оценка</div><div class="kpi-val" style="color:#fbbf24;">${m.avg_rating != null ? MV.formatRating(m.avg_rating) : '—'}</div><div class="kpi-sub">${m.rated.length} оценено · шаг ${(state.settings && state.settings.rating_step) || 0.5}</div></div>
        <div class="kpi-card"><div class="kpi-label">Серий просмотрено</div><div class="kpi-val">${m.episodes_watched}</div><div class="kpi-sub">аниме и сериалы</div></div>
      </div>

      <div class="widget-grid">
        <div class="card span-8">
          <h2 class="card-title mb-2">${icon('chart')}<span>Активность добавлений за 12 месяцев</span></h2>
          ${MV.charts.barChart(monthBars, { width: 640, height: 220, unit: 'зап.' })}
        </div>
        <div class="card span-4">
          <h2 class="card-title mb-2">${icon('grid')}<span>Распределение по категориям</span></h2>
          ${MV.charts.donutChart(catSegs, String(m.total_items), 'записей')}
        </div>
        <div class="card span-6">
          <h2 class="card-title mb-2">${icon('star')}<span>Гистограмма личных оценок (1–10)</span></h2>
          ${MV.charts.barChart(ratingBuckets, { width: 480, height: 200, unit: 'шт.' })}
        </div>
        <div class="card span-6">
          <h2 class="card-title mb-2">${icon('sparkles')}<span>Топ жанров</span></h2>
          ${MV.charts.donutChart(genreSegs, String(Object.keys(m.genreCounts).length), 'жанров')}
        </div>
        <div class="card span-12">
          <h2 class="card-title mb-2">${icon('gamepad')}<span>Игровые платформы</span></h2>
          ${platBars.length ? MV.charts.horizBars(platBars, 'игр') : `<p class="text-sm text-muted" style="margin:0;">Укажите платформы в карточках игр, чтобы увидеть разбивку.</p>`}
        </div>
      </div>`;
  }

  /* ------------------------------------------------------------------------
     VIEW: Random & Mood Picker
     ------------------------------------------------------------------------ */
  function viewPicker() {
    const pf = state.pickerFilters;
    const genres = [...new Set(state.items.flatMap(i => i.genres || []))].sort((a, b) => a.localeCompare(b, 'ru'));
    const moods = (MV.db.getRef().moods || []).map(x => x.name_ru);
    const res = state.pickerResult;

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Случайный выбор и настроение</h1>
          <p class="page-desc">Выбор из вашей медиатеки по категории, жанру, настроению и времени</p>
        </div>
      </div>
      <div class="picker-stage">
        <div class="card picker-result">
          ${res ? `
            <div style="width:140px;aspect-ratio:2/3;border-radius:14px;overflow:hidden;border:1px solid var(--border-strong);box-shadow:var(--glow);">
              ${MV.posterHtml(res, false)}
            </div>
            <div>
              <div class="flex gap-1 justify-center flex-wrap mb-2" style="justify-content:center;">
                <span class="chip chip-accent">${esc((MV.TYPE_META[res.type] || MV.TYPE_META.movie).label)}</span>
                ${res.release_year ? `<span class="chip tabular">${esc(res.release_year)}</span>` : ''}
                ${res.rating != null ? `<span class="badge badge-rating">★ ${MV.formatRating(res.rating)}</span>` : ''}
              </div>
              <h2 style="margin:0 0 6px;font-size:22px;">${esc(res.title)}</h2>
              <p class="text-sm text-2" style="max-width:460px;margin:0 auto;">${esc((res.description || '').slice(0, 170) || 'Готово к просмотру / запуску!')}</p>
            </div>
            <div class="flex gap-2 flex-wrap">
              <a href="#/media/${encodeURIComponent(res.id)}" class="btn btn-primary">Открыть карточку</a>
              <button type="button" class="btn btn-secondary" data-action="run-picker">${icon('shuffle')}Крутить ещё</button>
            </div>`
          : `
            <div class="empty-icon">${icon('shuffle')}</div>
            <h2 style="margin:0;">Готов выбрать за вас</h2>
            <p class="text-sm text-muted" style="max-width:360px;margin:0;">Настройте фильтры справа и нажмите «Выбрать».</p>
            <button type="button" class="btn btn-primary" data-action="run-picker">${icon('shuffle')}Выбрать случайное</button>`}
        </div>
        <div class="card">
          <h3 class="card-title mb-2">${icon('sliders')}<span>Фильтры</span></h3>
          <div style="display:flex;flex-direction:column;gap:12px;">
            <div class="field"><label for="pf-type">Категория</label>
              <select id="pf-type" class="select">
                <option value="all" ${pf.type === 'all' ? 'selected' : ''}>Любая</option>
                <option value="movie" ${pf.type === 'movie' ? 'selected' : ''}>Фильмы</option>
                <option value="anime" ${pf.type === 'anime' ? 'selected' : ''}>Аниме</option>
                <option value="series" ${pf.type === 'series' ? 'selected' : ''}>Сериалы</option>
                <option value="game" ${pf.type === 'game' ? 'selected' : ''}>Игры</option>
                <option value="music" ${pf.type === 'music' ? 'selected' : ''}>Музыка</option>
              </select>
            </div>
            <div class="field"><label for="pf-status">Статус</label>
              <select id="pf-status" class="select">
                <option value="planned" ${pf.status === 'planned' ? 'selected' : ''}>Только «В планах»</option>
                <option value="all" ${pf.status === 'all' ? 'selected' : ''}>Любой статус</option>
                <option value="completed" ${pf.status === 'completed' ? 'selected' : ''}>Пересмотреть завершённое</option>
              </select>
            </div>
            <div class="field"><label for="pf-genre">Жанр</label>
              <select id="pf-genre" class="select">
                <option value="all" ${pf.genre === 'all' ? 'selected' : ''}>Любой</option>
                ${genres.map(g => `<option value="${esc(g)}" ${pf.genre === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label for="pf-mood">Настроение</label>
              <select id="pf-mood" class="select">
                <option value="all" ${pf.mood === 'all' ? 'selected' : ''}>Любое</option>
                ${moods.map(md => `<option value="${esc(md)}" ${pf.mood === md ? 'selected' : ''}>${esc(md)}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label for="pf-max">Макс. длительность (мин)</label>
              <input id="pf-max" type="number" min="1" class="input" placeholder="Например, 120" value="${esc(pf.maxMin)}">
            </div>
            <button type="button" class="btn btn-primary" data-action="run-picker">${icon('shuffle')}Выбрать</button>
          </div>
        </div>
      </div>`;
  }

  /* ------------------------------------------------------------------------
     VIEW: Vault Achievements
     ------------------------------------------------------------------------ */
  function viewAchievements() {
    const defs = MV.db.getRef().achievements || [];
    const m = computeMetrics();
    let unlockedCount = 0;
    let totalXp = 0;

    const cards = defs.map(a => {
      const val = Number(m[a.metric]) || 0;
      const target = Number(a.target) || 1;
      const done = val >= target;
      if (done) { unlockedCount++; totalXp += (a.xp || 0); }
      const pct = Math.min(100, Math.round((val / target) * 100));
      return `
        <div class="ach-card ${done ? 'unlocked' : ''}">
          <div class="flex justify-between items-center">
            <span class="ach-tier tier-${esc(a.tier || 'bronze')}">${esc(a.tier || 'bronze')} · +${a.xp || 0} XP</span>
            ${done ? `<span class="badge badge-completed">${icon('check')}Открыто</span>` : `<span class="text-xs text-muted tabular">${Math.min(val, target)} / ${target}</span>`}
          </div>
          <div style="font-weight:700;font-size:15px;">${esc(a.title)}</div>
          <div class="text-sm text-2">${esc(a.description)}</div>
          <div class="progress-bar"><span style="transform:scaleX(${(pct / 100).toFixed(3)})"></span></div>
        </div>`;
    }).join('');

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Достижения MEDIA VAULT</h1>
          <p class="page-desc">Открыто ${unlockedCount} из ${defs.length} · накоплено <strong class="tabular">${totalXp} XP</strong></p>
        </div>
      </div>
      <div class="ach-grid">${cards}</div>`;
  }

  /* ------------------------------------------------------------------------
     VIEW: Media Journal
     ------------------------------------------------------------------------ */
  function viewJournal() {
    const rows = state.journalFilter === 'all'
      ? state.history
      : state.history.filter(h => h.action === state.journalFilter);
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Журнал активности</h1>
          <p class="page-desc">Хронология всех событий в вашем локальном хранилище</p>
        </div>
        <select class="select" id="journal-filter" style="width:auto;min-width:170px;">
          <option value="all" ${state.journalFilter === 'all' ? 'selected' : ''}>Все события</option>
          <option value="added" ${state.journalFilter === 'added' ? 'selected' : ''}>Добавления</option>
          <option value="progress" ${state.journalFilter === 'progress' ? 'selected' : ''}>Прогресс</option>
          <option value="rated" ${state.journalFilter === 'rated' ? 'selected' : ''}>Оценки</option>
          <option value="completed" ${state.journalFilter === 'completed' ? 'selected' : ''}>Завершения</option>
          <option value="note" ${state.journalFilter === 'note' ? 'selected' : ''}>Заметки</option>
        </select>
      </div>
      <div class="card">
        ${rows.length ? `<div class="mini-list">${rows.map(h => `
          <${h.media_item_id && state.items.some(i => i.id === h.media_item_id) ? `a href="#/media/${encodeURIComponent(h.media_item_id)}"` : 'div'} class="mini-row">
            <div class="mini-icon">${icon('clock')}</div>
            <div class="mini-text"><div class="mini-title">${esc(h.detail || h.action)}</div><div class="mini-sub">${esc(h.action)}</div></div>
            <span class="text-xs text-muted tabular">${esc(MV.formatDate(h.created_at))}</span>
          </${h.media_item_id && state.items.some(i => i.id === h.media_item_id) ? 'a' : 'div'}>`).join('')}</div>`
        : `<div class="empty-state" style="padding:28px;"><p>Журнал пока пуст.</p></div>`}
      </div>`;
  }

  /* ------------------------------------------------------------------------
     VIEW: Settings (Local Keys, Backup/Restore, Attribution, Privacy)
     ------------------------------------------------------------------------ */
  function viewSettings() {
    const s = state.settings;
    const keys = MV.providers.getKeys();
    const lastBkp = s.last_backup_at ? MV.formatDate(s.last_backup_at) : 'ещё не делался';

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Настройки и данные</h1>
          <p class="page-desc">Приватность, экспорт/импорт JSON, внешний вид и опциональные ключи API</p>
        </div>
      </div>

      <div class="settings-grid">
        <section class="card">
          <h2 class="card-title mb-2">${icon('download')}<span>Резервная копия и перенос (ПК ↔ телефон)</span></h2>
          <p class="text-sm text-2" style="margin:0 0 12px;">
            В режиме GitHub Pages (Вариант A) все данные хранятся локально в <strong>${MV.db.getMode() === 'indexeddb' ? 'IndexedDB' : 'LocalStorage'}</strong> вашего браузера.
            Последний JSON-бэкап: <strong class="tabular">${esc(lastBkp)}</strong>.
          </p>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn btn-primary" data-action="export-json">${icon('download')}Экспорт JSON</button>
            <button type="button" class="btn btn-secondary" data-action="trigger-import">${icon('upload')}Импорт JSON</button>
            <button type="button" class="btn btn-secondary" data-action="export-csv">${icon('download')}Экспорт CSV</button>
          </div>
          <div class="divider"></div>
          <div class="flex flex-wrap gap-2">
            ${hasDemoItems()
              ? `<button type="button" class="btn btn-secondary btn-sm" data-action="remove-demo">Убрать нетронутый каталог</button>`
              : `<button type="button" class="btn btn-secondary btn-sm" data-action="load-demo">Загрузить каталог (${((MV.db.getRef().demoSeed || {}).items || []).length})</button>`}
            <button type="button" class="btn btn-secondary btn-sm" data-action="sync-covers" ${state.coverSync.active ? 'disabled' : ''}>${icon('sparkles')}${state.coverSync.active ? `Загружаем обложки (${state.coverSync.done}/${state.coverSync.total})…` : `Докачать обложки (${countMissingCovers()})`}</button>
            <button type="button" class="btn btn-secondary btn-sm" data-action="sync-movie-covers" ${state.coverSync.active ? 'disabled' : ''}>${icon('film')}${state.coverSync.active ? `Обновляем… (${state.coverSync.done}/${state.coverSync.total})` : `Перекачать постеры фильмов (${categoryCount('movie')})`}</button>
            <button type="button" class="btn btn-danger btn-sm" data-action="clear-all">${icon('trash')}Очистить всю базу</button>
          </div>
        </section>

        <section class="card">
          <h2 class="card-title mb-2">${icon('sliders')}<span>Поведение и оформление</span></h2>
          <div class="switch-row">
            <div><div style="font-weight:600;font-size:14px;">Защита от спойлеров</div><div class="text-xs text-muted">Размывать заметки с меткой «Спойлер»</div></div>
            <button type="button" class="switch" role="switch" aria-checked="${s.spoiler_protection !== false}" data-action="toggle-spoiler-setting"></button>
          </div>
          <div class="switch-row">
            <div><div style="font-weight:600;font-size:14px;">Шаг личных оценок</div><div class="text-xs text-muted">По умолчанию 0.5 (например, 8.5 из 10)</div></div>
            <select class="select" id="set-rating-step" style="width:110px;">
              <option value="0.5" ${Number(s.rating_step) !== 1 ? 'selected' : ''}>0.5</option>
              <option value="1" ${Number(s.rating_step) === 1 ? 'selected' : ''}>1.0</option>
            </select>
          </div>
          <div class="switch-row">
            <div><div style="font-weight:600;font-size:14px;">Цветовая палитра</div><div class="text-xs text-muted">Акцентный градиент интерфейса</div></div>
            <select class="select" id="set-accent" style="width:160px;">
              <option value="violet-blue" ${s.accent_palette === 'violet-blue' ? 'selected' : ''}>Violet / Blue</option>
              <option value="deep-blue" ${s.accent_palette === 'deep-blue' ? 'selected' : ''}>Deep Blue / Cyan</option>
              <option value="cyber-indigo" ${s.accent_palette === 'cyber-indigo' ? 'selected' : ''}>Cyber Indigo</option>
            </select>
          </div>
          <div class="mt-2">
            <button type="button" class="btn btn-secondary btn-sm" data-action="open-widget-cfg">${icon('sliders')}Настроить виджеты Dashboard</button>
          </div>
        </section>

        <section class="card">
          <h2 class="card-title mb-2">${icon('key')}<span>Внешние API</span></h2>
          <div class="callout mb-2">
            ${icon('check')}
            <span>Все встроенные каталоги работают <strong>без API-ключей</strong>: <strong>AniList</strong> (аниме), <strong>TVmaze</strong> (сериалы), <strong>CheapShark</strong> (ПК-игры) <strong>iTunes Movies + Wikipedia</strong> (фильмы) и <strong>iTunes Музыка</strong> (музыка).</span>
          </div>
        </section>

        <section class="card">
          <h2 class="card-title mb-2">${icon('shield')}<span>Приватность и атрибуция источников</span></h2>
          <p class="text-sm text-2" style="margin:0 0 10px;">
            В этом приложении нет серверов, аккаунтов, аналитики и трекеров. Ваши списки и оценки хранятся исключительно в вашем браузере.
          </p>
          <p class="text-xs text-muted" style="margin:0;line-height:1.6;">
            <strong>Атрибуция API:</strong> при использовании внешнего поиска данные загружаются с <em>AniList GraphQL</em>, <em>TVmaze</em>, <em>CheapShark</em> <em>iTunes Movies + Wikipedia API</em> (фильмы) и <em>iTunes Search API</em> (музыка, все работают без ключей).
          </p>
        </section>
      </div>`;
  }

  /* ------------------------------------------------------------------------
     MODALS: Add / Edit Media
     ------------------------------------------------------------------------ */
  function openMediaModal(existing, prefill) {
    const isEdit = !!existing;
    const d = existing || prefill || { type: 'movie', status: 'planned', progress_current: 0, rewatch_count: 0 };
    const step = (state.settings && state.settings.rating_step) || 0.5;
    const genreSuggestions = (MV.db.getRef().genres || []).map(g => g.name_ru);
    const moodList = (MV.db.getRef().moods || []).map(m => m.name_ru);
    const selMoods = new Set(d.moods || []);

    const body = `
      <form id="media-form" class="form-grid" novalidate>
        <div class="field">
          <label for="mf-type">Категория *</label>
          <select id="mf-type" class="select">
            <option value="movie" ${d.type === 'movie' ? 'selected' : ''}>Фильм</option>
            <option value="anime" ${d.type === 'anime' ? 'selected' : ''}>Аниме</option>
            <option value="series" ${d.type === 'series' ? 'selected' : ''}>Сериал</option>
            <option value="game" ${d.type === 'game' ? 'selected' : ''}>Игра</option>
            <option value="track" ${d.type === 'track' ? 'selected' : ''}>Музыка · Трек</option>
            <option value="album" ${d.type === 'album' ? 'selected' : ''}>Музыка · Альбом</option>
          </select>
        </div>
        <div class="field">
          <label for="mf-status">Статус</label>
          <select id="mf-status" class="select">
            <option value="planned" ${d.status === 'planned' ? 'selected' : ''}>В планах</option>
            <option value="in_progress" ${d.status === 'in_progress' ? 'selected' : ''}>В процессе</option>
            <option value="completed" ${d.status === 'completed' ? 'selected' : ''}>Завершено</option>
            <option value="on_hold" ${d.status === 'on_hold' ? 'selected' : ''}>На паузе</option>
            <option value="dropped" ${d.status === 'dropped' ? 'selected' : ''}>Брошено</option>
          </select>
        </div>
        <div class="field form-full">
          <label for="mf-title">Название *</label>
          <input id="mf-title" class="input" required placeholder="Например, Интерстеллар" value="${esc(d.title || '')}">
        </div>
        <div class="field">
          <label for="mf-orig">Оригинальное название</label>
          <input id="mf-orig" class="input" placeholder="Interstellar" value="${esc(d.original_title || '')}">
        </div>
        <div class="field">
          <label for="mf-year">Год выхода</label>
          <input id="mf-year" type="number" min="1888" max="2035" class="input" placeholder="2014" value="${esc(d.release_year || '')}">
        </div>
        <div class="field">
          <label for="mf-creators">Автор / Режиссёр / Студия / Исполнитель</label>
          <input id="mf-creators" class="input" placeholder="Через запятую" value="${esc((d.creators || []).join(', '))}">
        </div>
        <div class="field">
          <label for="mf-runtime">Длительность (мин / серия)</label>
          <input id="mf-runtime" type="number" min="0" class="input" placeholder="120" value="${esc(d.runtime_minutes || '')}">
        </div>
        <div class="field form-full">
          <label for="mf-genres">Жанры (через запятую)</label>
          <input id="mf-genres" class="input" list="genre-datalist" placeholder="Научная фантастика, Драма" value="${esc((d.genres || []).join(', '))}">
          <datalist id="genre-datalist">${genreSuggestions.map(g => `<option value="${esc(g)}">`).join('')}</datalist>
        </div>
        <div class="field form-full">
          <label>Личная оценка (шаг ${step}): <strong class="tabular" id="mf-rating-disp" style="color:#fbbf24;">${d.rating != null ? MV.formatRating(d.rating) : 'без оценки'}</strong></label>
          <div class="flex items-center gap-2">
            <input type="range" id="mf-rating-range" class="rating-slider" min="1" max="10" step="${step}" value="${d.rating != null ? d.rating : 8}">
            <label class="flex items-center gap-1 text-xs text-muted" style="white-space:nowrap;cursor:pointer;">
              <input type="checkbox" id="mf-rating-none" ${d.rating == null ? 'checked' : ''}> Без оценки
            </label>
          </div>
        </div>

        <div class="field" id="wrap-prog-cur">
          <label for="mf-prog-cur" id="lbl-prog-cur">Просмотрено серий / прогресс</label>
          <input id="mf-prog-cur" type="number" min="0" class="input" value="${esc(d.progress_current || 0)}">
        </div>
        <div class="field" id="wrap-prog-tot">
          <label for="mf-prog-tot" id="lbl-prog-tot">Всего серий / достижений</label>
          <input id="mf-prog-tot" type="number" min="0" class="input" value="${esc(d.progress_total != null ? d.progress_total : '')}">
        </div>

        <div class="field form-full" id="wrap-game-extra" style="display:none;">
          <div class="form-grid">
            <div class="field">
              <label for="mf-platforms">Платформы (через запятую)</label>
              <input id="mf-platforms" class="input" placeholder="PC, PS5, Switch" value="${esc((d.platforms || []).join(', '))}">
            </div>
            <div class="field">
              <label for="mf-playtime">Наиграно часов</label>
              <input id="mf-playtime" type="number" min="0" step="0.5" class="input" placeholder="12.5" value="${esc(d.playtime_minutes ? (Math.round(d.playtime_minutes / 6) / 10) : '')}">
            </div>
            <div class="field">
              <label for="mf-tier">Уровень прохождения</label>
              <select id="mf-tier" class="select">
                <option value="" ${!d.completion_tier ? 'selected' : ''}>Не указано</option>
                <option value="story" ${d.completion_tier === 'story' ? 'selected' : ''}>Сюжет</option>
                <option value="completionist" ${d.completion_tier === 'completionist' ? 'selected' : ''}>100%</option>
                <option value="platinum" ${d.completion_tier === 'platinum' ? 'selected' : ''}>Платина</option>
                <option value="endless" ${d.completion_tier === 'endless' ? 'selected' : ''}>Бесконечная</option>
              </select>
            </div>
            <div class="field">
              <label for="mf-ach-un">Открыто достижений</label>
              <input id="mf-ach-un" type="number" min="0" class="input" value="${esc(d.achievements_unlocked || 0)}">
            </div>
          </div>
        </div>

        <div class="field">
          <label for="mf-next-date">Дата релиза / следующей серии</label>
          <input id="mf-next-date" type="date" class="input" value="${esc(d.next_airing_at || d.release_date || '')}">
        </div>
        <div class="field">
          <label for="mf-poster">URL постера (https://… опционально)</label>
          <input id="mf-poster" type="url" class="input" placeholder="Если пусто — создастся арт" value="${esc(d.poster_url || '')}">
        </div>
        <div class="field form-full" id="wrap-preview-url">
          <label for="mf-preview">URL аудио-превью (опционально, .m4a / .mp3)</label>
          <input id="mf-preview" type="url" class="input" placeholder="Заполняется автоматически из iTunes" value="${esc(d.preview_url || '')}">
        </div>
        <div class="field form-full">
          <label>Настроение (выберите теги)</label>
          <div class="flex flex-wrap gap-1" id="mf-moods">
            ${moodList.map(md => `<button type="button" class="chip ${selMoods.has(md) ? 'active' : ''}" data-mood="${esc(md)}">${esc(md)}</button>`).join('')}
          </div>
        </div>
        <div class="field form-full">
          <label for="mf-desc">Описание</label>
          <textarea id="mf-desc" class="textarea" placeholder="Короткое описание (без спойлеров)">${esc(d.description || '')}</textarea>
        </div>
        <div id="mf-dup-warning" class="form-full" style="display:none;"></div>
      </form>`;

    openModal({
      title: isEdit ? 'Редактировать запись' : 'Добавить произведение',
      large: true,
      body,
      footer: `<button type="button" class="btn btn-secondary" data-action="close-modal">Отмена</button>
               <button type="button" class="btn btn-primary" id="mf-save-btn">${isEdit ? 'Сохранить изменения' : 'Добавить в медиатеку'}</button>`,
      onOpen: (dlg) => {
        const typeEl = dlg.querySelector('#mf-type');
        const rangeEl = dlg.querySelector('#mf-rating-range');
        const noneEl = dlg.querySelector('#mf-rating-none');
        const dispEl = dlg.querySelector('#mf-rating-disp');
        const gameWrap = dlg.querySelector('#wrap-game-extra');

        function syncTypeFields() {
          const t = typeEl.value;
          const wrapCur = dlg.querySelector('#wrap-prog-cur');
          const wrapTot = dlg.querySelector('#wrap-prog-tot');
          gameWrap.style.display = t === 'game' ? 'block' : 'none';
          if (wrapCur) wrapCur.style.display = (t === 'movie' || t === 'game') ? 'none' : 'flex';
          if (wrapTot) wrapTot.style.display = (t === 'movie' || t === 'track') ? 'none' : 'flex';
          const wrapPrev = dlg.querySelector('#wrap-preview-url');
          if (wrapPrev) wrapPrev.style.display = (t === 'track') ? 'flex' : 'none';
          dlg.querySelector('#lbl-prog-tot').textContent = t === 'game' ? 'Всего достижений' : t === 'album' ? 'Треков в альбоме' : 'Всего серий / частей';
        }
        syncTypeFields();
        typeEl.addEventListener('change', syncTypeFields);

        const syncRatingDisp = () => {
          dispEl.textContent = noneEl.checked ? 'без оценки' : MV.formatRating(rangeEl.value);
        };
        rangeEl.addEventListener('input', () => { noneEl.checked = false; syncRatingDisp(); });
        noneEl.addEventListener('change', syncRatingDisp);

        dlg.querySelectorAll('#mf-moods .chip').forEach(btn => {
          btn.addEventListener('click', () => btn.classList.toggle('active'));
        });

        let allowDupBypass = false;
        dlg.querySelector('#mf-save-btn').addEventListener('click', async () => {
          const titleVal = dlg.querySelector('#mf-title').value.trim();
          if (!titleVal) { toast('Укажите название произведения', 'err'); dlg.querySelector('#mf-title').focus(); return; }
          const t = typeEl.value;
          const moodsSel = [...dlg.querySelectorAll('#mf-moods .chip.active')].map(b => b.dataset.mood);
          const dateVal = dlg.querySelector('#mf-next-date').value || null;
          const now = new Date().toISOString();
          const ratingVal = noneEl.checked ? null : MV.roundRating(rangeEl.value, step);
          const playHours = parseFloat(dlg.querySelector('#mf-playtime').value);
          const rawDateIsFuture = dateVal && dateVal > MV.todayIsoDate();

          const candidate = {
            ...(existing || {}),
            id: isEdit ? existing.id : MV.uid('mv'),
            type: t,
            status: dlg.querySelector('#mf-status').value,
            title: titleVal,
            original_title: dlg.querySelector('#mf-orig').value.trim(),
            normalized_title: MV.normalizeTitle(titleVal),
            release_year: dlg.querySelector('#mf-year').value ? Number(dlg.querySelector('#mf-year').value) : null,
            creators: MV.parseList(dlg.querySelector('#mf-creators').value),
            runtime_minutes: dlg.querySelector('#mf-runtime').value ? Number(dlg.querySelector('#mf-runtime').value) : null,
            genres: MV.parseList(dlg.querySelector('#mf-genres').value),
            moods: moodsSel,
            rating: ratingVal,
            progress_current: Number(dlg.querySelector('#mf-prog-cur').value) || 0,
            progress_total: dlg.querySelector('#mf-prog-tot').value !== '' ? Number(dlg.querySelector('#mf-prog-tot').value) : null,
            platforms: t === 'game' ? MV.parseList(dlg.querySelector('#mf-platforms').value) : (d.platforms || []),
            playtime_minutes: t === 'game' ? Math.round((Number.isNaN(playHours) ? 0 : playHours) * 60) : (d.playtime_minutes || 0),
            completion_tier: t === 'game' ? dlg.querySelector('#mf-tier').value : '',
            achievements_unlocked: t === 'game' ? (Number(dlg.querySelector('#mf-ach-un').value) || 0) : 0,
            achievements_total: t === 'game' && dlg.querySelector('#mf-prog-tot').value !== '' ? Number(dlg.querySelector('#mf-prog-tot').value) : (d.achievements_total || null),
            next_airing_at: rawDateIsFuture && (t === 'anime' || t === 'series') ? dateVal : (d.next_airing_at || null),
            release_date: dateVal || (d.release_date || null),
            poster_url: MV.safeUrl(dlg.querySelector('#mf-poster').value),
            preview_url: MV.safeUrl((dlg.querySelector('#mf-preview') || {}).value || d.preview_url || ''),
            backdrop_url: d.backdrop_url || '',
            external_provider: d.external_provider || '',
            external_id: d.external_id || '',
            artist_id: d.artist_id || '',
            album_id: d.album_id || '',
            album_name: d.album_name || '',
            external_rating: d.external_rating != null ? d.external_rating : null,
            external_rating_source: d.external_rating_source || '',
            description: dlg.querySelector('#mf-desc').value.trim(),
            is_demo: false,
            added_at: isEdit ? (existing.added_at || now) : now,
            completed_at: dlg.querySelector('#mf-status').value === 'completed' ? ((existing && existing.completed_at) || now) : null,
            last_activity_at: now,
            updated_at: now
          };

          if (!isEdit && !allowDupBypass) {
            const dup = MV.findDuplicate(state.items, candidate);
            if (dup) {
              const warn = dlg.querySelector('#mf-dup-warning');
              warn.style.display = 'block';
              warn.innerHTML = `<div class="callout callout-warn">${icon('alert')}<span>Похожая запись уже есть в медиатеке: <strong>${esc(dup.title)}</strong> (${esc(dup.release_year || '—')}). Нажмите «Добавить» ещё раз, если хотите создать копию.</span></div>`;
              allowDupBypass = true;
              return;
            }
          }

          await MV.db.put('media_items', candidate);
          await MV.db.logHistory(candidate.id, isEdit ? 'updated' : 'added', `${isEdit ? 'Обновлено' : 'Добавлено'}: ${candidate.title}`);
          await reloadData();
          closeModal();
          toast(isEdit ? 'Запись обновлена' : 'Добавлено в медиатеку', 'ok');
          if (!isEdit) navigate('/media/' + encodeURIComponent(candidate.id)); else render();
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
     MODALS: Artist Page & Album Tracklist (iTunes)
     ------------------------------------------------------------------------ */
  function openArtistModal(artistName, artistId) {
    const cleanName = String(artistName || '').trim();
    if (!cleanName && !artistId) return;
    let tab = 'tracks';
    let data = { tracks: [], albums: [], artistId: artistId || '', artistName: cleanName };

    openModal({
      title: cleanName || 'Исполнитель',
      large: true,
      body: `<div id="artist-modal-box"><div class="text-sm text-muted" style="padding:20px 0;text-align:center;">Загружаем популярные треки и альбомы из iTunes…</div></div>`,
      footer: `<button type="button" class="btn btn-secondary" data-action="close-modal">Закрыть</button>`,
      onOpen: async (dlg) => {
        const box = dlg.querySelector('#artist-modal-box');
        const paint = () => {
          const tracks = data.tracks || [];
          const albums = data.albums || [];
          box.innerHTML = `
            <div class="flex items-center justify-between gap-2 flex-wrap mb-2">
              <div class="tabs" style="margin:0;border:0;">
                <button type="button" class="tab-btn ${tab === 'tracks' ? 'active' : ''}" id="am-tab-tracks">Популярные треки (${tracks.length})</button>
                <button type="button" class="tab-btn ${tab === 'albums' ? 'active' : ''}" id="am-tab-albums">Альбомы (${albums.length})</button>
              </div>
              ${tab === 'tracks' && tracks.some(t => t.previewUrl)
                ? `<button type="button" class="btn btn-primary btn-sm" id="am-play-all">${icon('play')}Слушать все</button>`
                : ''}
            </div>
            <div id="am-content"></div>`;

          box.querySelector('#am-tab-tracks')?.addEventListener('click', () => { tab = 'tracks'; paint(); });
          box.querySelector('#am-tab-albums')?.addEventListener('click', () => { tab = 'albums'; paint(); });
          box.querySelector('#am-play-all')?.addEventListener('click', () => playQueue(tracks, 0));

          const content = box.querySelector('#am-content');
          if (tab === 'tracks') {
            if (!tracks.length) {
              content.innerHTML = `<div class="empty-state" style="padding:22px;"><p>Популярные треки не найдены.</p></div>`;
              return;
            }
            content.innerHTML = tracklistHtml(tracks, { showAlbum: true });
            bindTracklistHandlers(content, tracks, paint);
          } else {
            if (!albums.length) {
              content.innerHTML = `<div class="empty-state" style="padding:22px;"><p>Альбомы не найдены.</p></div>`;
              return;
            }
            content.innerHTML = `<div class="media-grid media-grid-compact">${albums.map(al => {
              const saved = state.items.find(x => x.type === 'album' && x.external_provider === 'itunes' && String(x.external_id) === String(al.albumId));
              return `
                <div class="media-card">
                  <button type="button" style="text-align:left;padding:0;width:100%;" data-open-al-id="${esc(al.albumId)}" data-open-al-title="${esc(al.title)}" data-open-al-artist="${esc(al.artist)}" data-open-al-cover="${esc(al.posterUrl || '')}">
                    <div class="poster-wrap poster-music">
                      ${al.posterUrl ? `<img src="${esc(MV.safeUrl(al.posterUrl))}" alt="${esc(al.title)}" loading="lazy" referrerpolicy="no-referrer">` : ''}
                    </div>
                  </button>
                  <div class="media-body">
                    <div class="media-title">${esc(al.title)}</div>
                    <div class="media-meta"><span>${esc(al.releaseYear || '—')}</span>${al.trackCount ? `<span>· ${al.trackCount} тр.</span>` : ''}</div>
                    <div class="mt-1">
                      ${saved
                        ? `<a href="#/media/${encodeURIComponent(saved.id)}" class="btn btn-secondary btn-sm" style="width:100%;" data-close-on-click="1">Открыть</a>`
                        : `<button type="button" class="btn btn-primary btn-sm" style="width:100%;" data-add-al-id="${esc(al.albumId)}">+ В базу</button>`}
                    </div>
                  </div>
                </div>`;
            }).join('')}</div>`;
            content.querySelectorAll('[data-open-al-id]').forEach(btn => {
              btn.addEventListener('click', () => {
                openAlbumModal(btn.dataset.openAlId, btn.dataset.openAlTitle, btn.dataset.openAlArtist, btn.dataset.openAlCover);
              });
            });
            content.querySelectorAll('[data-add-al-id]').forEach(btn => {
              btn.addEventListener('click', async () => {
                const al = albums.find(x => String(x.albumId) === String(btn.dataset.addAlId));
                if (!al) return;
                btn.disabled = true;
                const { record, existed } = await addITunesEntityToVault(al, 'album');
                toast(existed ? `Уже в базе: ${record.title}` : `Альбом добавлен: ${record.title}`, 'ok');
                paint();
              });
            });
            content.querySelectorAll('[data-close-on-click]').forEach(a => a.addEventListener('click', closeModal));
          }
        };

        try {
          data = await MV.providers.fetchArtistDetails(cleanName, artistId);
          paint();
        } catch (err) {
          box.innerHTML = `<div class="callout callout-warn">${icon('alert')}<span>Не удалось загрузить данные артиста: ${esc(err.message || 'ошибка сети')}</span></div>`;
        }
      }
    });
  }

  function openAlbumModal(albumId, fallbackTitle, fallbackArtist, fallbackCover) {
    const cleanId = String(albumId || '').trim();
    openModal({
      title: fallbackTitle || 'Альбом',
      large: true,
      body: `<div id="album-modal-box"><div class="text-sm text-muted" style="padding:20px 0;text-align:center;">Загружаем треки альбома из iTunes…</div></div>`,
      footer: `<button type="button" class="btn btn-secondary" data-action="close-modal">Закрыть</button>`,
      onOpen: async (dlg) => {
        const box = dlg.querySelector('#album-modal-box');
        let bundle = { album: null, tracks: [] };

        const paint = () => {
          const al = bundle.album || {
            album_id: cleanId,
            title: fallbackTitle || 'Альбом',
            artist: fallbackArtist || '',
            poster_url: fallbackCover || '',
            release_year: null,
            track_count: bundle.tracks.length || null
          };
          const tracks = bundle.tracks || [];
          const savedAl = cleanId
            ? state.items.find(x => x.type === 'album' && x.external_provider === 'itunes' && String(x.external_id) === cleanId)
            : null;
          const artists = splitArtists(al.artist);
          box.innerHTML = `
            <div class="album-modal-head mb-2">
              <div class="album-modal-cover">
                ${al.poster_url ? `<img src="${esc(MV.safeUrl(al.poster_url))}" alt="${esc(al.title)}" referrerpolicy="no-referrer">` : ''}
              </div>
              <div style="min-width:0;">
                <h3 style="margin:0 0 6px;font-size:19px;">${esc(al.title)}</h3>
                <div class="flex flex-wrap gap-1 mb-2">
                  ${artists.map(a => `<button type="button" class="artist-chip" data-am-artist="${esc(a)}" data-am-artist-id="${esc(artists.length === 1 ? (al.artist_id || '') : '')}">${icon('music')}${esc(a)}</button>`).join('')}
                  ${al.release_year ? `<span class="chip tabular">${esc(al.release_year)}</span>` : ''}
                  ${tracks.length ? `<span class="chip tabular">${tracks.length} тр.</span>` : ''}
                </div>
                <div class="flex flex-wrap gap-2">
                  ${tracks.some(t => t.previewUrl) ? `<button type="button" class="btn btn-primary btn-sm" id="alm-play-all">${icon('play')}Слушать все</button>` : ''}
                  ${savedAl
                    ? `<a href="#/media/${encodeURIComponent(savedAl.id)}" class="btn btn-secondary btn-sm" data-close-on-click="1">Открыть карточку</a>`
                    : (cleanId ? `<button type="button" class="btn btn-secondary btn-sm" id="alm-add-album">${icon('plus')}Альбом в базу</button>` : '')}
                  ${tracks.length ? `<button type="button" class="btn btn-ghost btn-sm" id="alm-add-all-tracks">+ Все треки</button>` : ''}
                </div>
              </div>
            </div>
            ${tracks.length ? tracklistHtml(tracks, { showAlbum: false }) : `<div class="empty-state" style="padding:20px;"><p>Треклист не найден.</p></div>`}`;

          box.querySelectorAll('[data-am-artist]').forEach(btn => {
            btn.addEventListener('click', () => openArtistModal(btn.dataset.amArtist, btn.dataset.amArtistId));
          });
          box.querySelector('#alm-play-all')?.addEventListener('click', () => playQueue(tracks, 0));
          box.querySelector('#alm-add-album')?.addEventListener('click', async () => {
            const { record, existed } = await addITunesEntityToVault(al, 'album');
            toast(existed ? `Уже в базе: ${record.title}` : `Альбом добавлен: ${record.title}`, 'ok');
            paint();
          });
          box.querySelector('#alm-add-all-tracks')?.addEventListener('click', async (e) => {
            e.currentTarget.disabled = true;
            let added = 0;
            for (const tr of tracks) {
              const res = await addITunesEntityToVault(tr, 'track');
              if (!res.existed) added++;
            }
            toast(added ? `Добавлено треков: ${added}` : 'Все треки уже в базе', 'ok');
            paint();
          });
          bindTracklistHandlers(box, tracks, paint);
        };

        try {
          if (cleanId) {
            bundle = await MV.providers.fetchAlbumBundle(cleanId);
          } else {
            const { results } = await MV.providers.searchExternal((fallbackArtist ? fallbackArtist + ' ' : '') + (fallbackTitle || ''), 'itunes');
            const hit = results.find(r => r.type === 'album') || results[0];
            if (hit && hit.album_id) bundle = await MV.providers.fetchAlbumBundle(hit.album_id);
          }
          paint();
        } catch (err) {
          box.innerHTML = `<div class="callout callout-warn">${icon('alert')}<span>Не удалось загрузить альбом: ${esc(err.message || 'ошибка сети')}</span></div>`;
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     MODAL: Global Search (Ctrl+K) — Local + External (AniList / TMDB / RAWG)
     ------------------------------------------------------------------------ */
  function openSearchModal() {
    const keys = MV.providers.getKeys();
    const popAll = ((MV.db.getRef().demoSeed || {}).items) || [];
    if (!['local', 'pop', 'ext'].includes(state.searchTab)) state.searchTab = 'local';

    const placeholders = {
      local: 'Поиск по вашей медиатеке (название, автор, актёр, жанр)…',
      pop: 'Поиск по каталогу популярных (например, Титаник, Атака титанов, Ведьмак)…',
      ext: 'Введите название (например, Остров проклятых, Naruto, Witcher, SQWOZ BAB)…'
    };

    const popCats = [
      ['all', `Все (${popAll.length})`],
      ['movie', `Фильмы (${popAll.filter(i => i.type === 'movie').length})`],
      ['anime', `Аниме (${popAll.filter(i => i.type === 'anime').length})`],
      ['series', `Сериалы (${popAll.filter(i => i.type === 'series').length})`],
      ['game', `Игры (${popAll.filter(i => i.type === 'game').length})`],
      ['music', `Музыка (${popAll.filter(i => isMusic(i.type)).length})`]
    ];

    const body = `
      <div class="tabs" style="margin-bottom:4px;">
        <button type="button" class="tab-btn ${state.searchTab === 'local' ? 'active' : ''}" id="srch-tab-local">В моей медиатеке (${state.items.length})</button>
        <button type="button" class="tab-btn ${state.searchTab === 'pop' ? 'active' : ''}" id="srch-tab-pop">Популярные (${popAll.length})</button>
        <button type="button" class="tab-btn ${state.searchTab === 'ext' ? 'active' : ''}" id="srch-tab-ext">Внешние API</button>
      </div>
      <div class="flex gap-2">
        <input type="search" id="srch-input" class="input" placeholder="${esc(placeholders[state.searchTab])}" autofocus>
        <button type="button" class="btn btn-primary" id="srch-go" style="display:${state.searchTab === 'ext' ? 'inline-flex' : 'none'};">Найти</button>
      </div>
      <div id="srch-pop-bar" style="display:${state.searchTab === 'pop' ? 'flex' : 'none'};flex-wrap:wrap;gap:6px;align-items:center;">
        ${popCats.map(([k, lbl]) => `<button type="button" class="chip ${state.searchPopCat === k ? 'active' : ''}" data-pop-cat="${k}">${esc(lbl)}</button>`).join('')}
      </div>
      <div id="srch-ext-bar" style="display:${state.searchTab === 'ext' ? 'flex' : 'none'};flex-wrap:wrap;gap:6px;align-items:center;">
        <button type="button" class="chip ${state.searchExtProvider === 'anilist' ? 'active' : ''}" data-prov="anilist">AniList (без ключа)</button>
        <button type="button" class="chip ${state.searchExtProvider === 'cheapshark' ? 'active' : ''}" data-prov="cheapshark">CheapShark (без ключа)</button>
        <button type="button" class="chip ${state.searchExtProvider === 'tvmaze' ? 'active' : ''}" data-prov="tvmaze">TVmaze (без ключа)</button>
        <button type="button" class="chip ${state.searchExtProvider === 'itunes_movies' ? 'active' : ''}" data-prov="itunes_movies">Фильмы · iTunes (без ключа)</button>
        <button type="button" class="chip ${state.searchExtProvider === 'wikipedia' ? 'active' : ''}" data-prov="wikipedia">Фильмы · Wikipedia (без ключа)</button>
        <button type="button" class="chip ${state.searchExtProvider === 'itunes' ? 'active' : ''}" data-prov="itunes">iTunes Музыка (без ключа)</button>
      </div>
      <div id="srch-results" style="display:flex;flex-direction:column;gap:8px;min-height:140px;"></div>`;

    openModal({
      title: 'Глобальный поиск',
      large: true,
      body,
      footer: `<button type="button" class="btn btn-secondary" data-action="close-modal">Закрыть</button>
               <button type="button" class="btn btn-primary" id="srch-manual-add">${icon('plus')}Добавить вручную</button>`,
      onOpen: (dlg) => {
        const inp = dlg.querySelector('#srch-input');
        const resBox = dlg.querySelector('#srch-results');
        const goBtn = dlg.querySelector('#srch-go');
        const popBar = dlg.querySelector('#srch-pop-bar');
        const extBar = dlg.querySelector('#srch-ext-bar');
        const localTabBtn = dlg.querySelector('#srch-tab-local');

        function renderLocal() {
          const q = inp.value.trim().toLowerCase();
          const list = q
            ? state.items.filter(i => [i.title, i.original_title, (i.creators || []).join(' '), (i.cast || []).join(' '), (i.genres || []).join(' '), (i.platforms || []).join(' '), i.release_year || ''].join(' ').toLowerCase().includes(q)).slice(0, 40)
            : [...state.items].sort((a, b) => (b.last_activity_at || '').localeCompare(a.last_activity_at || '')).slice(0, 12);
          resBox.innerHTML = list.length ? list.map(i => `
            <a href="#/media/${encodeURIComponent(i.id)}" class="search-result-row" data-close-on-click="1">
              <div class="search-thumb ${isMusic(i.type) ? 'poster-music' : ''}">${MV.posterHtml(i, true)}</div>
              <div class="mini-text">
                <div class="mini-title">${esc(i.title)}</div>
                <div class="mini-sub">${esc((MV.TYPE_META[i.type] || MV.TYPE_META.movie).label)} · ${esc(i.release_year || '—')} · ${esc(MV.statusLabel(i.status, i.type))}</div>
              </div>
              ${i.rating != null
                ? `<span class="badge badge-rating">★ ${MV.formatRating(i.rating)}</span>`
                : (i.external_rating != null ? `<span class="badge badge-ext">≈ ${MV.formatRating(i.external_rating)}</span>` : '')}
            </a>`).join('')
          : `<div class="empty-state" style="padding:26px;"><p>В локальной базе ничего не найдено. Проверьте вкладку «Популярные (${popAll.length})», «Внешние API» или добавьте вручную.</p></div>`;
          resBox.querySelectorAll('[data-close-on-click]').forEach(a => a.addEventListener('click', closeModal));
        }

        function renderPopular() {
          const q = inp.value.trim().toLowerCase();
          const cat = state.searchPopCat || 'all';
          const filtered = popAll.filter(i => {
            if (cat !== 'all') {
              if (cat === 'music' ? !isMusic(i.type) : i.type !== cat) return false;
            }
            if (q) {
              const hay = [i.title, i.original_title, (i.creators || []).join(' '), (i.cast || []).join(' '), (i.genres || []).join(' '), (i.platforms || []).join(' '), i.release_year || ''].join(' ').toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          }).sort((a, b) => (b.external_rating || 0) - (a.external_rating || 0));

          const shown = filtered.slice(0, 40);
          if (!shown.length) {
            resBox.innerHTML = `<div class="empty-state" style="padding:24px;"><p>В каталоге популярных ничего не найдено по запросу «${esc(q)}».</p></div>`;
            return;
          }

          const rowsHtml = shown.map((r, idx) => {
            const exists = state.items.find(e => e.id === r.id) || MV.findDuplicate(state.items, r);
            const meta = MV.TYPE_META[r.type] || MV.TYPE_META.movie;
            return `<div class="search-result-row">
              <div class="search-thumb ${isMusic(r.type) ? 'poster-music' : ''}">${MV.posterHtml(r, true)}</div>
              <div class="mini-text">
                <div class="mini-title">${esc(r.title)}</div>
                <div class="mini-sub">${esc(meta.label)} · ${esc(r.release_year || '—')}${r.external_rating != null ? ' · ≈ ' + MV.formatRating(r.external_rating) : ''}${(r.creators || []).length ? ' · ' + esc(r.creators[0]) : ''}</div>
              </div>
              ${exists
                ? `<a href="#/media/${encodeURIComponent(exists.id)}" class="btn btn-secondary btn-sm" data-close-on-click="1">Открыть</a>`
                : `<button type="button" class="btn btn-primary btn-sm" data-pop-add="${idx}">+ В базу</button>`}
            </div>`;
          }).join('');

          const noteHtml = filtered.length > shown.length
            ? `<div class="text-xs text-muted" style="text-align:center;padding:4px 0;">Показано ${shown.length} из ${filtered.length} — уточните запрос или выберите категорию</div>`
            : `<div class="text-xs text-muted" style="text-align:center;padding:4px 0;">Найдено: ${filtered.length}</div>`;

          resBox.innerHTML = noteHtml + rowsHtml;
          resBox.querySelectorAll('[data-close-on-click]').forEach(a => a.addEventListener('click', closeModal));
          resBox.querySelectorAll('[data-pop-add]').forEach(btn => {
            btn.addEventListener('click', async () => {
              const chosen = shown[Number(btn.dataset.popAdd)];
              if (!chosen) return;
              const now = new Date().toISOString();
              const rec = {
                ...chosen,
                normalized_title: MV.normalizeTitle(chosen.title),
                status: 'planned',
                is_demo: false,
                added_at: now,
                last_activity_at: now,
                updated_at: now
              };
              await MV.db.put('media_items', rec);
              await MV.db.logHistory(rec.id, 'added', `Добавлено из каталога: ${rec.title}`);
              await reloadData();
              localTabBtn.textContent = `В моей медиатеке (${state.items.length})`;
              toast(`Добавлено: ${rec.title}`, 'ok');
              renderPopular();
              if (!location.hash.startsWith('#/media/')) render();
            });
          });
        }

        async function runExternal() {
          const q = inp.value.trim();
          if (!q) { resBox.innerHTML = `<div class="text-sm text-muted" style="padding:18px;text-align:center;">Введите запрос и нажмите «Найти».</div>`; return; }
          const provNames = { anilist: 'AniList', cheapshark: 'CheapShark', tvmaze: 'TVmaze', itunes_movies: 'iTunes Movies', wikipedia: 'Wikipedia', itunes: 'iTunes Музыка' };
          const provLabel = provNames[state.searchExtProvider] || state.searchExtProvider.toUpperCase();
          resBox.innerHTML = `<div class="text-sm text-muted" style="padding:18px;text-align:center;">Запрашиваем ${esc(provLabel)}…</div>`;
          const { results, statuses } = await MV.providers.searchExternal(q, state.searchExtProvider);
          const st = statuses[state.searchExtProvider];
          if (st && !st.ok) {
            if (st.error === 'KEY_MISSING_RAWG' || st.error === 'KEY_MISSING_TMDB') {
              resBox.innerHTML = `<div class="callout callout-warn">${icon('key')}<span>Для поиска по <strong>${esc(state.searchExtProvider.toUpperCase())}</strong> добавьте ваш личный API-ключ в <strong>Настройки → Локальные ключи API</strong> (ключ остаётся только на этом устройстве).</span></div>`;
            } else {
              resBox.innerHTML = `<div class="callout callout-warn">${icon('alert')}<span>Не удалось получить ответ от <strong>${esc(provLabel)}</strong>: ${esc(st.error)}. Проверьте интернет/CORS или добавьте запись вручную.</span></div>`;
            }
            return;
          }
          if (!results.length) {
            resBox.innerHTML = `<div class="empty-state" style="padding:24px;"><p>Ничего не найдено по запросу «${esc(q)}».</p></div>`;
            return;
          }
          resBox.innerHTML = results.map((r, idx) => {
            const exists = MV.findDuplicate(state.items, r);
            return `<div class="search-result-row">
              <div class="search-thumb ${isMusic(r.type) ? 'poster-music' : ''}">${MV.posterHtml(r, true)}</div>
              <div class="mini-text">
                <div class="mini-title">${esc(r.title)}</div>
                <div class="mini-sub">${esc((MV.TYPE_META[r.type] || MV.TYPE_META.movie).label)} · ${esc(r.release_year || '—')} · ${esc(r.external_rating_source || '')} ${r.external_rating ? '★ ' + MV.formatRating(r.external_rating) : ''}</div>
              </div>
              ${exists
                ? `<a href="#/media/${encodeURIComponent(exists.id)}" class="btn btn-secondary btn-sm" data-close-on-click="1">Открыть</a>`
                : `<button type="button" class="btn btn-primary btn-sm" data-ext-add="${idx}">+ В базу</button>`}
            </div>`;
          }).join('');
          resBox.querySelectorAll('[data-close-on-click]').forEach(a => a.addEventListener('click', closeModal));
          resBox.querySelectorAll('[data-ext-add]').forEach(btn => {
            btn.addEventListener('click', () => {
              const chosen = results[Number(btn.dataset.extAdd)];
              closeModal();
              openMediaModal(null, { ...chosen, status: 'planned' });
            });
          });
        }

        function switchTab(tab) {
          state.searchTab = tab;
          dlg.querySelector('#srch-tab-local').classList.toggle('active', tab === 'local');
          dlg.querySelector('#srch-tab-pop').classList.toggle('active', tab === 'pop');
          dlg.querySelector('#srch-tab-ext').classList.toggle('active', tab === 'ext');
          goBtn.style.display = tab === 'ext' ? 'inline-flex' : 'none';
          popBar.style.display = tab === 'pop' ? 'flex' : 'none';
          extBar.style.display = tab === 'ext' ? 'flex' : 'none';
          inp.placeholder = placeholders[tab];
          if (tab === 'local') renderLocal();
          else if (tab === 'pop') renderPopular();
          else resBox.innerHTML = `<div class="text-sm text-muted" style="padding:18px;text-align:center;">Все каталоги (AniList, CheapShark, TVmaze, iTunes Movies, Wikipedia, iTunes Музыка) работают без ключа. Введите название и нажмите «Найти».</div>`;
        }

        dlg.querySelector('#srch-tab-local').addEventListener('click', () => switchTab('local'));
        dlg.querySelector('#srch-tab-pop').addEventListener('click', () => switchTab('pop'));
        dlg.querySelector('#srch-tab-ext').addEventListener('click', () => switchTab('ext'));
        dlg.querySelectorAll('[data-pop-cat]').forEach(ch => {
          ch.addEventListener('click', () => {
            state.searchPopCat = ch.dataset.popCat;
            dlg.querySelectorAll('[data-pop-cat]').forEach(x => x.classList.toggle('active', x.dataset.popCat === state.searchPopCat));
            renderPopular();
          });
        });
        dlg.querySelectorAll('[data-prov]').forEach(ch => {
          ch.addEventListener('click', () => {
            state.searchExtProvider = ch.dataset.prov;
            dlg.querySelectorAll('[data-prov]').forEach(x => x.classList.toggle('active', x.dataset.prov === state.searchExtProvider));
          });
        });
        inp.addEventListener('input', () => {
          if (state.searchTab === 'local') renderLocal();
          else if (state.searchTab === 'pop') renderPopular();
        });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && state.searchTab === 'ext') runExternal(); });
        goBtn.addEventListener('click', runExternal);
        dlg.querySelector('#srch-manual-add').addEventListener('click', () => {
          const pre = inp.value.trim();
          closeModal();
          openMediaModal(null, { title: pre, type: 'movie', status: 'planned' });
        });

        switchTab(state.searchTab);
        setTimeout(() => inp.focus(), 50);
      }
    });
  }

  /* ------------------------------------------------------------------------
     MODAL: Dashboard Widget Config (Show/Hide, Pin, Reorder + Drag & Drop)
     ------------------------------------------------------------------------ */
  function openWidgetConfigModal() {
    let draft = state.settings.dashboard_layout.map(w => ({ ...w }));

    function paint() {
      const list = document.getElementById('wcfg-list');
      if (!list) return;
      list.innerHTML = draft.map((w, idx) => `
        <div class="widget-cfg-row" draggable="true" data-idx="${idx}">
          <span class="drag-handle" aria-hidden="true">${icon('grip')}</span>
          <div style="flex:1;min-width:0;font-size:13.5px;font-weight:600;">${esc(w.title)}</div>
          <button type="button" class="btn-icon ${w.pinned ? 'active' : ''}" style="width:34px;min-width:34px;height:34px;" data-wact="pin" data-idx="${idx}" title="Закрепить сверху">${icon('pin')}</button>
          <button type="button" class="btn-icon ${w.visible !== false ? 'active' : ''}" style="width:34px;min-width:34px;height:34px;" data-wact="vis" data-idx="${idx}" title="Показать / скрыть">${icon(w.visible !== false ? 'eye' : 'eyeOff')}</button>
          <button type="button" class="btn-icon" style="width:34px;min-width:34px;height:34px;" ${idx === 0 ? 'disabled style="opacity:0.3;"' : ''} data-wact="up" data-idx="${idx}" aria-label="Выше">${icon('arrowUp')}</button>
          <button type="button" class="btn-icon" style="width:34px;min-width:34px;height:34px;" ${idx === draft.length - 1 ? 'disabled style="opacity:0.3;"' : ''} data-wact="down" data-idx="${idx}" aria-label="Ниже">${icon('arrowDown')}</button>
        </div>`).join('');

      list.querySelectorAll('[data-wact]').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.idx);
          const act = btn.dataset.wact;
          if (act === 'pin') draft[idx].pinned = !draft[idx].pinned;
          if (act === 'vis') draft[idx].visible = draft[idx].visible === false ? true : false;
          if (act === 'up' && idx > 0) [draft[idx - 1], draft[idx]] = [draft[idx], draft[idx - 1]];
          if (act === 'down' && idx < draft.length - 1) [draft[idx + 1], draft[idx]] = [draft[idx], draft[idx + 1]];
          paint();
        });
      });

      let dragIdx = null;
      list.querySelectorAll('.widget-cfg-row').forEach(row => {
        row.addEventListener('dragstart', () => { dragIdx = Number(row.dataset.idx); row.style.opacity = '0.5'; });
        row.addEventListener('dragend', () => { row.style.opacity = '1'; list.querySelectorAll('.widget-cfg-row').forEach(r => r.classList.remove('drag-over')); });
        row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drag-over'); });
        row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
        row.addEventListener('drop', (e) => {
          e.preventDefault();
          const dropIdx = Number(row.dataset.idx);
          if (dragIdx == null || dragIdx === dropIdx) return;
          const [moved] = draft.splice(dragIdx, 1);
          draft.splice(dropIdx, 0, moved);
          paint();
        });
      });
    }

    openModal({
      title: 'Настройка виджетов Dashboard',
      body: `<p class="text-sm text-2" style="margin:0;">Перетаскивайте блоки (или используйте стрелки на смартфоне), закрепляйте важные виджеты сверху и скрывайте лишние.</p><div id="wcfg-list" style="display:flex;flex-direction:column;gap:8px;"></div>`,
      footer: `<button type="button" class="btn btn-ghost" id="wcfg-reset">Сбросить</button>
               <button type="button" class="btn btn-primary" id="wcfg-save">Сохранить</button>`,
      onOpen: (dlg) => {
        paint();
        dlg.querySelector('#wcfg-reset').addEventListener('click', () => {
          draft = MV.db.DEFAULT_WIDGETS.map(w => ({ ...w }));
          paint();
        });
        dlg.querySelector('#wcfg-save').addEventListener('click', async () => {
          state.settings = await MV.db.saveSettings({ dashboard_layout: draft });
          closeModal();
          render();
          toast('Раскладка Dashboard сохранена', 'ok');
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
     MODALS: Note, Collection, Reminder, Import Dry-Run Preview
     ------------------------------------------------------------------------ */
  function openNoteModal(itemId) {
    openModal({
      title: 'Новая заметка / рецензия',
      body: `
        <div class="field"><label for="nm-type">Тип</label>
          <select id="nm-type" class="select">
            <option value="review">Личная рецензия</option>
            <option value="note">Короткая заметка</option>
            <option value="quote">Цитата</option>
            <option value="spoiler_note">Спойлер-мысль</option>
          </select>
        </div>
        <div class="field"><label for="nm-title">Заголовок (опционально)</label><input id="nm-title" class="input" placeholder="Первые впечатления"></div>
        <div class="field"><label for="nm-body">Текст *</label><textarea id="nm-body" class="textarea" placeholder="Напишите ваши мысли…"></textarea></div>
        <label class="flex items-center gap-2 text-sm" style="cursor:pointer;">
          <input type="checkbox" id="nm-spoiler"> Содержит спойлеры (будет скрыто размытием)
        </label>`,
      footer: `<button type="button" class="btn btn-secondary" data-action="close-modal">Отмена</button>
               <button type="button" class="btn btn-primary" id="nm-save">Сохранить</button>`,
      onOpen: (dlg) => {
        dlg.querySelector('#nm-type').addEventListener('change', (e) => {
          if (e.target.value === 'spoiler_note') dlg.querySelector('#nm-spoiler').checked = true;
        });
        dlg.querySelector('#nm-save').addEventListener('click', async () => {
          const text = dlg.querySelector('#nm-body').value.trim();
          if (!text) { toast('Введите текст заметки', 'err'); return; }
          const rec = {
            id: MV.uid('note'),
            media_item_id: itemId,
            type: dlg.querySelector('#nm-type').value,
            title: dlg.querySelector('#nm-title').value.trim(),
            body: text,
            is_spoiler: dlg.querySelector('#nm-spoiler').checked,
            created_at: new Date().toISOString()
          };
          await MV.db.put('notes', rec);
          const parentItem = state.items.find(x => x.id === itemId);
          if (parentItem && parentItem.is_demo) {
            parentItem.is_demo = false;
            parentItem.last_activity_at = new Date().toISOString();
            await MV.db.put('media_items', parentItem);
          }
          await MV.db.logHistory(itemId, 'note', `Добавлена заметка: ${rec.title || 'без заголовка'}`);
          await reloadData();
          state.detailTab = 'notes';
          closeModal();
          render();
          toast('Заметка сохранена', 'ok');
        });
      }
    });
  }

  function openCollectionModal(existing) {
    const isEdit = !!existing;
    const c = existing || { title: '', description: '', color: '#7C3AED', is_ranked: false };
    openModal({
      title: isEdit ? 'Настроить коллекцию' : 'Новая коллекция',
      body: `
        <div class="field"><label for="cm-title">Название *</label><input id="cm-title" class="input" value="${esc(c.title)}" placeholder="Например, Топ-10 Sci-Fi"></div>
        <div class="field"><label for="cm-desc">Описание</label><textarea id="cm-desc" class="textarea" placeholder="О чём эта подборка">${esc(c.description || '')}</textarea></div>
        <div class="form-grid">
          <div class="field"><label for="cm-color">Цвет акцента</label><input id="cm-color" type="color" class="input" style="padding:4px;height:42px;" value="${esc(c.color || '#7C3AED')}"></div>
          <div class="field" style="justify-content:center;">
            <label class="flex items-center gap-2 text-sm" style="cursor:pointer;margin-top:16px;">
              <input type="checkbox" id="cm-ranked" ${c.is_ranked ? 'checked' : ''}> Режим Топ-листа (порядок #1..N)
            </label>
          </div>
        </div>`,
      footer: `<button type="button" class="btn btn-secondary" data-action="close-modal">Отмена</button>
               <button type="button" class="btn btn-primary" id="cm-save">Сохранить</button>`,
      onOpen: (dlg) => {
        dlg.querySelector('#cm-save').addEventListener('click', async () => {
          const title = dlg.querySelector('#cm-title').value.trim();
          if (!title) { toast('Укажите название коллекции', 'err'); return; }
          const rec = {
            ...(existing || {}),
            id: isEdit ? existing.id : MV.uid('col'),
            title,
            description: dlg.querySelector('#cm-desc').value.trim(),
            color: dlg.querySelector('#cm-color').value || '#7C3AED',
            is_ranked: dlg.querySelector('#cm-ranked').checked,
            item_ids: isEdit ? (existing.item_ids || []) : [],
            is_demo: false,
            created_at: isEdit ? existing.created_at : new Date().toISOString(),
            updated_at: new Date().toISOString()
          };
          await MV.db.put('collections', rec);
          await reloadData();
          closeModal();
          toast(isEdit ? 'Коллекция обновлена' : 'Коллекция создана', 'ok');
          if (!isEdit) navigate('/collections/' + encodeURIComponent(rec.id)); else render();
        });
      }
    });
  }

  function openReminderModal() {
    openModal({
      title: 'Новое напоминание',
      body: `
        <div class="field"><label for="rm-title">Название *</label><input id="rm-title" class="input" placeholder="Выход нового сезона / релиза"></div>
        <div class="field"><label for="rm-date">Дата *</label><input id="rm-date" type="date" class="input" value="${MV.todayIsoDate()}"></div>
        <div class="field"><label for="rm-item">Привязать к карточке (опционально)</label>
          <select id="rm-item" class="select">
            <option value="">Без привязки</option>
            ${state.items.map(i => `<option value="${esc(i.id)}">${esc(i.title)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label for="rm-note">Комментарий</label><input id="rm-note" class="input" placeholder="Например, посмотреть вечером"></div>`,
      footer: `<button type="button" class="btn btn-secondary" data-action="close-modal">Отмена</button>
               <button type="button" class="btn btn-primary" id="rm-save">Создать</button>`,
      onOpen: (dlg) => {
        dlg.querySelector('#rm-save').addEventListener('click', async () => {
          const title = dlg.querySelector('#rm-title').value.trim();
          const due = dlg.querySelector('#rm-date').value;
          if (!title || !due) { toast('Укажите название и дату', 'err'); return; }
          await MV.db.put('reminders', {
            id: MV.uid('rem'),
            title,
            due_at: due,
            media_item_id: dlg.querySelector('#rm-item').value || null,
            note: dlg.querySelector('#rm-note').value.trim(),
            done: false,
            created_at: new Date().toISOString()
          });
          await reloadData();
          closeModal();
          render();
          toast('Напоминание добавлено', 'ok');
        });
      }
    });
  }

  function openImportPreviewModal(parsed, preview) {
    openModal({
      title: 'Предпросмотр импорта JSON (Dry-Run)',
      body: `
        <div class="callout">${icon('info')}<span>Версия схемы файла: <strong>${esc(preview.valid.schema_version)}</strong>${preview.valid.exported_at ? ' · от ' + esc(MV.formatDate(preview.valid.exported_at)) : ''}</span></div>
        <div class="form-grid text-sm">
          <div class="kpi-card"><div class="kpi-label">Всего в файле</div><div class="kpi-val">${preview.totalInFile}</div><div class="kpi-sub">записей медиатеки</div></div>
          <div class="kpi-card"><div class="kpi-label">Новых / дублей</div><div class="kpi-val"><span style="color:var(--success);">${preview.newItems}</span> / <span style="color:var(--warning);">${preview.duplicateItems}</span></div><div class="kpi-sub">коллекций: ${preview.collections}, заметок: ${preview.notes}</div></div>
        </div>
        <p class="text-sm text-2" style="margin:0;">Выберите режим: <strong>Слияние</strong> аккуратно добавит только новые карточки (пропуская дубли), а <strong>Полная замена</strong> перезапишет текущую базу содержимым файла.</p>`,
      footer: `<button type="button" class="btn btn-secondary" data-action="close-modal">Отмена</button>
               <button type="button" class="btn btn-danger" id="imp-replace">Полная замена</button>
               <button type="button" class="btn btn-primary" id="imp-merge">Слияние (+${preview.newItems})</button>`,
      onOpen: (dlg) => {
        dlg.querySelector('#imp-merge').addEventListener('click', async () => {
          const r = await MV.db.applyImport(parsed, 'merge');
          await reloadData();
          closeModal();
          render();
          toast(`Импортировано: ${r.added}, пропущено дублей: ${r.skipped}`, 'ok');
        });
        dlg.querySelector('#imp-replace').addEventListener('click', async () => {
          if (!confirm('Полностью заменить текущую локальную базу данными из файла?')) return;
          const r = await MV.db.applyImport(parsed, 'replace');
          await reloadData();
          closeModal();
          render();
          toast(`База восстановлена: ${r.added} записей`, 'ok');
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
     Global Event Binding & Dynamic Handlers
     ------------------------------------------------------------------------ */
  function bindViewDynamicHandlers() {
    // Catalog filters
    const qEl = document.getElementById('cat-filter-q');
    if (qEl) {
      qEl.addEventListener('input', MV.debounce(() => {
        state.filters.q = qEl.value;
        const caret = qEl.selectionStart;
        render();
        const nextQ = document.getElementById('cat-filter-q');
        if (nextQ) { nextQ.focus(); try { nextQ.setSelectionRange(caret, caret); } catch (_) {} }
      }, 180));
    }
    ['status', 'genre', 'sort'].forEach(k => {
      const el = document.getElementById('cat-filter-' + k);
      if (el) el.addEventListener('change', () => { state.filters[k] = el.value; render(); });
    });

    // Detail inline status & rating
    const ds = document.getElementById('detail-status');
    if (ds) ds.addEventListener('change', async () => {
      const it = state.items.find(x => x.id === ds.dataset.itemId);
      if (!it) return;
      const now = new Date().toISOString();
      it.status = ds.value;
      it.is_demo = false;
      it.last_activity_at = now;
      if (it.status === 'completed' && !it.completed_at) it.completed_at = now;
      await MV.db.put('media_items', it);
      await MV.db.logHistory(it.id, it.status === 'completed' ? 'completed' : 'updated', `${it.title}: статус «${MV.statusLabel(it.status, it.type)}»`);
      await reloadData();
      document.querySelector('.detail-hero .badge-demo')?.remove();
      toast('Статус обновлён', 'ok');
    });

    const dr = document.getElementById('detail-rating');
    if (dr) {
      const step = (state.settings && state.settings.rating_step) || 0.5;
      dr.addEventListener('input', () => {
        const dv = document.getElementById('detail-rating-val');
        if (dv) dv.textContent = MV.formatRating(dr.value);
      });
      dr.addEventListener('change', async () => {
        const it = state.items.find(x => x.id === dr.dataset.itemId);
        if (!it) return;
        it.rating = MV.roundRating(dr.value, step);
        it.is_demo = false;
        it.last_activity_at = new Date().toISOString();
        await MV.db.put('media_items', it);
        await MV.db.logHistory(it.id, 'rated', `${it.title}: оценка ${MV.formatRating(it.rating)}`);
        await reloadData();
        document.querySelector('.detail-hero .badge-demo')?.remove();
        toast(`Оценка ${MV.formatRating(it.rating)} сохранена`, 'ok');
      });
    }

    // Picker filter inputs
    ['type', 'status', 'genre', 'mood', 'max'].forEach(k => {
      const el = document.getElementById('pf-' + k);
      if (el) el.addEventListener('change', () => {
        if (k === 'max') state.pickerFilters.maxMin = el.value;
        else state.pickerFilters[k] = el.value;
      });
    });

    // Journal filter
    const jf = document.getElementById('journal-filter');
    if (jf) jf.addEventListener('change', () => { state.journalFilter = jf.value; render(); });

    // Settings selects
    const rs = document.getElementById('set-rating-step');
    if (rs) rs.addEventListener('change', async () => {
      state.settings = await MV.db.saveSettings({ rating_step: Number(rs.value) });
      toast(`Шаг оценок: ${rs.value}`, 'ok');
    });
    if (state.route === '/media' && state.param) {
      const curItem = state.items.find(x => x.id === state.param);
      if (curItem && isMusic(curItem.type)) {
        hydrateMusicItemMeta(curItem);
        if (curItem.type === 'album' && state.detailTab === 'overview') {
          autoLoadAlbumDetailTracks(curItem);
        }
      }
    }

    const ac = document.getElementById('set-accent');
    if (ac) ac.addEventListener('change', async () => {
      state.settings = await MV.db.saveSettings({ accent_palette: ac.value });
      applyThemeSettings();
      toast('Палитра обновлена', 'ok');
    });
  }

  function runPicker() {
    const pf = state.pickerFilters;
    const pool = state.items.filter(it => {
      if (pf.type !== 'all') {
        if (pf.type === 'music' ? !isMusic(it.type) : it.type !== pf.type) return false;
      }
      if (pf.status !== 'all' && it.status !== pf.status) return false;
      if (pf.genre !== 'all' && !(it.genres || []).includes(pf.genre)) return false;
      if (pf.mood !== 'all' && !(it.moods || []).includes(pf.mood)) return false;
      if (pf.maxMin && Number(pf.maxMin) > 0 && it.runtime_minutes && it.runtime_minutes > Number(pf.maxMin)) return false;
      return true;
    });
    if (!pool.length) {
      toast('Нет подходящих записей по этим фильтрам', 'err');
      return;
    }
    state.pickerResult = pool[Math.floor(Math.random() * pool.length)];
    render();
  }

  async function handleAction(action, el) {
    const ds = (el && el.dataset) || {};
    const id = ds.id;
    switch (action) {
      case 'close-modal': closeModal(); break;
      case 'open-add': openMediaModal(null, { type: el.dataset.defaultType || 'movie', status: 'planned' }); break;
      case 'open-search': openSearchModal(); break;
      case 'open-widget-cfg': openWidgetConfigModal(); break;
      case 'open-edit': {
        const it = state.items.find(x => x.id === id);
        if (it) openMediaModal(it);
        break;
      }
      case 'toggle-fav-filter': state.filters.favOnly = !state.filters.favOnly; render(); break;
      case 'toggle-fav': {
        const it = state.items.find(x => x.id === id);
        if (!it) return;
        it.is_favorite = !it.is_favorite;
        it.is_demo = false;
        it.last_activity_at = new Date().toISOString();
        await MV.db.put('media_items', it);
        await reloadData();
        render();
        toast(it.is_favorite ? 'Добавлено в избранное' : 'Убрано из избранного', 'ok');
        break;
      }
      case 'clear-rating': {
        const it = state.items.find(x => x.id === id);
        if (!it) return;
        it.rating = null;
        it.is_demo = false;
        it.last_activity_at = new Date().toISOString();
        await MV.db.put('media_items', it);
        await reloadData();
        render();
        toast('Оценка сброшена', 'ok');
        break;
      }
      case 'inc-ep':
      case 'dec-ep': {
        const it = state.items.find(x => x.id === id);
        if (!it) return;
        const delta = action === 'inc-ep' ? 1 : -1;
        const next = Math.max(0, (Number(it.progress_current) || 0) + delta);
        it.progress_current = it.progress_total ? Math.min(it.progress_total, next) : next;
        it.is_demo = false;
        if (it.progress_total && it.progress_current >= it.progress_total && it.status !== 'completed') {
          it.status = 'completed';
          it.completed_at = new Date().toISOString();
        }
        it.last_activity_at = new Date().toISOString();
        await MV.db.put('media_items', it);
        await MV.db.logHistory(it.id, 'progress', `${it.title}: прогресс ${it.progress_current}${it.progress_total ? '/' + it.progress_total : ''}`);
        await reloadData();
        render();
        toast(`${it.title}: ${it.progress_current}${it.progress_total ? '/' + it.progress_total : ''}`, 'ok');
        break;
      }
      case 'inc-play': {
        const it = state.items.find(x => x.id === id);
        if (!it) return;
        const mins = Number(el.dataset.mins) || 60;
        it.playtime_minutes = (Number(it.playtime_minutes) || 0) + mins;
        it.is_demo = false;
        it.last_activity_at = new Date().toISOString();
        await MV.db.put('media_items', it);
        await MV.db.logHistory(it.id, 'progress', `${it.title}: +${MV.formatMinutes(mins)} игры`);
        await reloadData();
        render();
        toast(`+${MV.formatMinutes(mins)} к «${it.title}»`, 'ok');
        break;
      }
      case 'inc-ach': {
        const it = state.items.find(x => x.id === id);
        if (!it) return;
        const next = (Number(it.achievements_unlocked) || 0) + 1;
        it.achievements_unlocked = it.achievements_total ? Math.min(it.achievements_total, next) : next;
        it.is_demo = false;
        it.last_activity_at = new Date().toISOString();
        await MV.db.put('media_items', it);
        await MV.db.logHistory(it.id, 'progress', `${it.title}: достижение ${it.achievements_unlocked}${it.achievements_total ? '/' + it.achievements_total : ''}`);
        await reloadData();
        render();
        break;
      }
      case 'inc-rewatch': {
        const it = state.items.find(x => x.id === id);
        if (!it) return;
        it.rewatch_count = (Number(it.rewatch_count) || 0) + 1;
        it.status = 'completed';
        it.is_demo = false;
        it.last_activity_at = new Date().toISOString();
        await MV.db.put('media_items', it);
        await MV.db.logHistory(it.id, 'completed', `${it.title}: пересмотр #${it.rewatch_count}`);
        await reloadData();
        render();
        toast(`Зафиксирован пересмотр #${it.rewatch_count}`, 'ok');
        break;
      }
      case 'mark-done': {
        const it = state.items.find(x => x.id === id);
        if (!it) return;
        const now = new Date().toISOString();
        it.status = 'completed';
        it.is_demo = false;
        it.completed_at = now;
        it.last_activity_at = now;
        if (it.progress_total && !it.type.startsWith('game')) it.progress_current = it.progress_total;
        await MV.db.put('media_items', it);
        await MV.db.logHistory(it.id, 'completed', `Завершено: ${it.title}`);
        await reloadData();
        render();
        toast('Отмечено завершённым', 'ok');
        break;
      }
      case 'delete-item': {
        const it = state.items.find(x => x.id === id);
        if (!it) return;
        if (!confirm(`Удалить «${it.title}» из медиатеки?`)) return;
        await MV.db.remove('media_items', id);
        for (const n of state.notes.filter(x => x.media_item_id === id)) await MV.db.remove('notes', n.id);
        for (const c of state.collections) {
          if ((c.item_ids || []).includes(id)) {
            c.item_ids = c.item_ids.filter(x => x !== id);
            await MV.db.put('collections', c);
          }
        }
        await reloadData();
        toast('Запись удалена', 'ok');
        navigate((MV.TYPE_META[it.type] || MV.TYPE_META.movie).route);
        break;
      }
      case 'detail-tab': state.detailTab = el.dataset.tab; render(); break;
      case 'open-artist':
        openArtistModal(ds.artistName, ds.artistId);
        break;
      case 'open-album':
        openAlbumModal(ds.albumId, ds.albumTitle, ds.artistName, ds.coverUrl);
        break;
      case 'play-detail-track': {
        const it = state.items.find(x => x.id === id);
        if (!it || !it.preview_url) break;
        if (state.player.current && state.player.current.previewUrl === it.preview_url) {
          togglePlayer();
        } else {
          playQueue([{
            trackId: it.external_id || it.id,
            title: it.title,
            artist: (it.creators || []).join(', '),
            albumName: extractAlbumName(it),
            posterUrl: it.poster_url || '',
            previewUrl: it.preview_url
          }], 0);
        }
        break;
      }
      case 'player-toggle': togglePlayer(); break;
      case 'player-prev':
        if (state.player.index > 0) playPlayerIndex(state.player.index - 1);
        break;
      case 'player-next':
        if (state.player.index + 1 < state.player.queue.length) playPlayerIndex(state.player.index + 1);
        break;
      case 'player-close': closePlayer(); break;
      case 'load-album-tracks': {
        const box = document.getElementById('album-tracks-box');
        const colId = ds.itunesId;
        if (!box || !colId) return;
        box.innerHTML = `<div class="text-sm text-muted">Загружаем треки из iTunes…</div>`;
        try {
          const tracks = await MV.providers.fetchAlbumTracks(colId);
          if (!tracks.length) {
            box.innerHTML = `<div class="text-sm text-muted">Превью для этого альбома не найдены.</div>`;
            return;
          }
          box.innerHTML = `<div class="mini-list">${tracks.map(t => `
            <div class="mini-row" style="flex-direction:column;align-items:stretch;gap:6px;">
              <div class="flex items-center justify-between gap-2">
                <div class="mini-title">${t.trackNumber ? t.trackNumber + '. ' : ''}${esc(t.title)}</div>
                <span class="text-xs text-muted tabular">${t.durationMs ? Math.round(t.durationMs / 1000) + ' с' : ''}</span>
              </div>
              ${t.previewUrl ? `<audio controls preload="none" src="${esc(MV.safeUrl(t.previewUrl))}" style="width:100%;height:34px;"></audio>` : `<div class="text-xs text-muted">Без превью</div>`}
            </div>`).join('')}</div>`;
        } catch (err) {
          box.innerHTML = `<div class="text-sm text-muted">Не удалось загрузить треклист: ${esc(err.message || 'ошибка сети')}</div>`;
        }
        break;
      }
      case 'open-note-modal': openNoteModal(el.dataset.itemId); break;
      case 'delete-note': {
        if (!confirm('Удалить эту заметку?')) return;
        await MV.db.remove('notes', el.dataset.noteId);
        await reloadData();
        render();
        break;
      }
      case 'reveal-spoiler': state.revealedSpoilers.add(id); render(); break;
      case 'new-collection': openCollectionModal(null); break;
      case 'edit-collection': {
        const col = state.collections.find(c => c.id === id);
        if (col) openCollectionModal(col);
        break;
      }
      case 'delete-collection': {
        const col = state.collections.find(c => c.id === id);
        if (!col || !confirm(`Удалить коллекцию «${col.title}»? Карточки внутри останутся в медиатеке.`)) return;
        await MV.db.remove('collections', id);
        await reloadData();
        navigate('/collections');
        toast('Коллекция удалена', 'ok');
        break;
      }
      case 'col-add-item': {
        const sel = document.getElementById('col-add-item-select');
        const col = state.collections.find(c => c.id === el.dataset.colId);
        if (!sel || !sel.value || !col) return;
        col.item_ids = [...new Set([...(col.item_ids || []), sel.value])];
        col.is_demo = false;
        await MV.db.put('collections', col);
        await reloadData();
        render();
        toast('Добавлено в коллекцию', 'ok');
        break;
      }
      case 'col-remove-item': {
        const col = state.collections.find(c => c.id === el.dataset.colId);
        if (!col) return;
        col.item_ids = (col.item_ids || []).filter(x => x !== el.dataset.itemId);
        col.is_demo = false;
        await MV.db.put('collections', col);
        await reloadData();
        render();
        break;
      }
      case 'col-move': {
        const col = state.collections.find(c => c.id === el.dataset.colId);
        const idx = Number(el.dataset.idx);
        const dir = Number(el.dataset.dir);
        if (!col) return;
        const arr = [...(col.item_ids || [])];
        const target = idx + dir;
        if (target < 0 || target >= arr.length) return;
        [arr[idx], arr[target]] = [arr[target], arr[idx]];
        col.item_ids = arr;
        col.is_demo = false;
        await MV.db.put('collections', col);
        await reloadData();
        render();
        break;
      }
      case 'toggle-item-col': {
        const col = state.collections.find(c => c.id === el.dataset.colId);
        const iid = el.dataset.itemId;
        if (!col || !iid) return;
        const list = col.item_ids || [];
        col.item_ids = list.includes(iid) ? list.filter(x => x !== iid) : [...list, iid];
        col.is_demo = false;
        await MV.db.put('collections', col);
        const tgt = state.items.find(x => x.id === iid);
        if (tgt && tgt.is_demo) { tgt.is_demo = false; await MV.db.put('media_items', tgt); }
        await reloadData();
        render();
        break;
      }
      case 'new-reminder': openReminderModal(); break;
      case 'toggle-reminder': {
        const r = state.reminders.find(x => x.id === id);
        if (!r) return;
        r.done = !r.done;
        await MV.db.put('reminders', r);
        await reloadData();
        render();
        break;
      }
      case 'delete-reminder': {
        await MV.db.remove('reminders', id);
        await reloadData();
        render();
        break;
      }
      case 'run-picker': runPicker(); break;
      case 'quick-pick': {
        const planned = state.items.filter(i => i.status === 'planned');
        const pool = planned.length ? planned : state.items;
        if (!pool.length) { toast('Медиатека пока пуста', 'err'); return; }
        state.pickerResult = pool[Math.floor(Math.random() * pool.length)];
        render();
        break;
      }
      case 'toggle-spoiler-setting': {
        const next = state.settings.spoiler_protection === false ? true : false;
        state.settings = await MV.db.saveSettings({ spoiler_protection: next });
        applyThemeSettings();
        render();
        toast(next ? 'Защита от спойлеров включена' : 'Защита от спойлеров выключена', 'ok');
        break;
      }
      case 'save-api-keys': {
        MV.providers.saveKeys({
          rawg: (document.getElementById('key-rawg') || {}).value || '',
          tmdb: (document.getElementById('key-tmdb') || {}).value || ''
        });
        toast('Ключи сохранены только локально на этом устройстве', 'ok');
        break;
      }
      case 'clear-api-keys': {
        MV.providers.clearKeys();
        render();
        toast('Локальные ключи удалены', 'ok');
        break;
      }
      case 'export-json': {
        await MV.db.exportBackupJson();
        await reloadData();
        render();
        toast('JSON-бэкап сохранён', 'ok');
        break;
      }
      case 'export-csv': {
        const n = await MV.db.exportCSV();
        toast(`Экспортировано строк CSV: ${n}`, 'ok');
        break;
      }
      case 'trigger-import': {
        const inp = document.getElementById('hidden-import-input');
        if (inp) { inp.value = ''; inp.click(); }
        break;
      }
      case 'sync-covers': {
        await enrichMissingCovers({ auto: false });
        break;
      }
      case 'sync-movie-covers': {
        await refreshMoviePosters();
        break;
      }
      case 'load-demo': {
        const n = await MV.db.loadDemoSeed();
        await reloadData();
        render();
        toast(n > 0 ? `Загружено из каталога: ${n} карточек` : 'Весь стартовый каталог уже в медиатеке', 'ok');
        break;
      }
      case 'remove-demo': {
        const n = await MV.db.removeDemoSeed();
        await reloadData();
        render();
        toast(`Удалено нетронутых элементов каталога: ${n}`, 'ok');
        break;
      }
      case 'clear-all': {
        if (!confirm('Точно удалить ВСЕ записи, коллекции, заметки и напоминания?')) return;
        if (!confirm('Это действие необратимо (если вы не делали JSON-экспорт). Продолжить?')) return;
        await MV.db.clearAllData();
        await reloadData();
        render();
        toast('База полностью очищена', 'ok');
        break;
      }
    }
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  async function init() {
    // Inject static topbar icons
    const icSearch = document.getElementById('icon-top-search');
    const icPlus = document.getElementById('icon-top-plus');
    const icClose = document.getElementById('modal-close');
    if (icSearch) icSearch.innerHTML = icon('search');
    if (icPlus) icPlus.innerHTML = icon('plus');
    if (icClose) icClose.innerHTML = icon('x');

    await MV.db.openDB();
    await MV.db.loadReferenceData();
    const autoAdded = await MV.db.autoSeedIfFresh();
    await reloadData();
    if (autoAdded > 0) {
      setTimeout(() => toast(`Загружен стартовый каталог: ${autoAdded} популярных произведений`, 'ok'), 350);
    }

    // Topbar listeners
    document.getElementById('btn-global-search')?.addEventListener('click', openSearchModal);
    document.getElementById('btn-quick-add')?.addEventListener('click', () => openMediaModal(null, { type: 'movie', status: 'planned' }));
    document.getElementById('btn-spoiler-toggle')?.addEventListener('click', (e) => handleAction('toggle-spoiler-setting', e.currentTarget));
    document.getElementById('modal-close')?.addEventListener('click', closeModal);
    document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });

    // Global delegated click handler for data-action
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      handleAction(btn.dataset.action, btn);
    });

    // Keyboard shortcuts (Ctrl+K / Cmd+K, Escape)
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openSearchModal();
      } else if (e.key === 'Escape') {
        closeModal();
      }
    });

    // JSON Import file listener
    const impInput = document.getElementById('hidden-import-input');
    if (impInput) {
      impInput.addEventListener('change', async () => {
        const file = impInput.files && impInput.files[0];
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const preview = await MV.db.previewImport(parsed);
          openImportPreviewModal(parsed, preview);
        } catch (err) {
          toast('Ошибка чтения JSON: ' + (err.message || 'некорректный файл'), 'err');
        }
      });
    }

    window.addEventListener('hashchange', handleRoute);
    handleRoute();
    if (countMissingCovers() > 0) {
      setTimeout(() => enrichMissingCovers({ auto: true }), 900);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
