/* MEDIA VAULT — Optional Client-Side API Adapters (Zero Hardcoded Keys)
   Keys entered by the user are stored strictly in localStorage on THIS device. */
(function () {
  window.MV = window.MV || {};

  const KEY_STORAGE = 'mediaVault_local_api_keys_v1';

  function getKeys() {
    try {
      const raw = localStorage.getItem(KEY_STORAGE);
      return raw ? JSON.parse(raw) : { tmdb: '', rawg: '' };
    } catch (_) {
      return { tmdb: '', rawg: '' };
    }
  }

  function saveKeys(keys) {
    try {
      localStorage.setItem(KEY_STORAGE, JSON.stringify({
        tmdb: String(keys.tmdb || '').trim(),
        rawg: String(keys.rawg || '').trim()
      }));
    } catch (_) {}
  }

  function clearKeys() {
    try { localStorage.removeItem(KEY_STORAGE); } catch (_) {}
  }

  async function fetchWithTimeout(url, options, ms) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms || 6500);
    try {
      const res = await fetch(url, { ...(options || {}), signal: ctrl.signal });
      clearTimeout(timer);
      return res;
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  /* 1. AniList GraphQL (keyless read; live CORS/limits depend on network) */
  async function searchAniList(query) {
    const gql = `query ($search: String) {
      Page(page: 1, perPage: 10) {
        media(search: $search, type: ANIME, sort: POPULARITY_DESC) {
          id
          idMal
          format
          status
          episodes
          duration
          averageScore
          seasonYear
          title { romaji english native }
          description(asHtml: false)
          genres
          coverImage { large medium }
          bannerImage
          studios(isMain: true) { nodes { name } }
          nextAiringEpisode { episode airingAt }
        }
      }
    }`;
    const res = await fetchWithTimeout('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ query: gql, variables: { search: query } })
    }, 7000);
    if (!res.ok) throw new Error('AniList HTTP ' + res.status);
    const json = await res.json();
    const list = (json.data && json.data.Page && json.data.Page.media) || [];
    return list.map(m => {
      const cleanDesc = String(m.description || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      return {
        external_provider: 'anilist',
        external_id: String(m.id),
        type: 'anime',
        title: (m.title && (m.title.english || m.title.romaji || m.title.native)) || 'Без названия',
        original_title: (m.title && (m.title.native || m.title.romaji)) || '',
        release_year: m.seasonYear || null,
        runtime_minutes: m.duration || 24,
        format: m.format || 'TV',
        airing_status: m.status || '',
        progress_total: m.episodes || null,
        genres: m.genres || [],
        creators: (m.studios && m.studios.nodes || []).map(n => n.name),
        description: cleanDesc,
        poster_url: (m.coverImage && (m.coverImage.large || m.coverImage.medium)) || '',
        backdrop_url: m.bannerImage || '',
        external_rating: m.averageScore ? Math.round((m.averageScore / 10) * 10) / 10 : null,
        external_rating_source: 'AniList',
        next_airing_at: m.nextAiringEpisode && m.nextAiringEpisode.airingAt
          ? new Date(m.nextAiringEpisode.airingAt * 1000).toISOString().slice(0, 10)
          : null,
        next_episode_number: m.nextAiringEpisode ? m.nextAiringEpisode.episode : null
      };
    });
  }

  /* 2. RAWG API (DEC-016 — simple single key entered locally by user) */
  async function searchRAWG(query) {
    const key = getKeys().rawg;
    if (!key) throw new Error('KEY_MISSING_RAWG');
    const url = 'https://api.rawg.io/api/games?key=' + encodeURIComponent(key) +
      '&search=' + encodeURIComponent(query) + '&page_size=10';
    const res = await fetchWithTimeout(url, { headers: { 'Accept': 'application/json' } }, 7000);
    if (!res.ok) throw new Error('RAWG HTTP ' + res.status);
    const json = await res.json();
    return (json.results || []).map(g => ({
      external_provider: 'rawg',
      external_id: String(g.id),
      type: 'game',
      title: g.name || 'Без названия',
      original_title: g.name_original || '',
      release_year: g.released ? Number(g.released.slice(0, 4)) : null,
      release_date: g.released || null,
      genres: (g.genres || []).map(x => x.name),
      platforms: (g.platforms || []).map(p => p.platform && p.platform.name).filter(Boolean).slice(0, 5),
      description: '',
      poster_url: g.background_image || '',
      backdrop_url: g.background_image || '',
      external_rating: g.rating ? Math.round(g.rating * 20) / 10 : null,
      external_rating_source: 'RAWG',
      progress_total: null
    }));
  }

  /* 3. TMDB API (Movies & Series — supports v3 API key or v4 Bearer token locally) */
  async function searchTMDB(query) {
    const key = getKeys().tmdb;
    if (!key) throw new Error('KEY_MISSING_TMDB');
    const isBearer = key.length > 45;
    const base = 'https://api.themoviedb.org/3/search/multi?language=ru-RU&include_adult=false&query=' + encodeURIComponent(query);
    const url = isBearer ? base : base + '&api_key=' + encodeURIComponent(key);
    const headers = isBearer ? { Authorization: 'Bearer ' + key, Accept: 'application/json' } : { Accept: 'application/json' };
    const res = await fetchWithTimeout(url, { headers }, 7000);
    if (!res.ok) throw new Error('TMDB HTTP ' + res.status);
    const json = await res.json();
    return (json.results || [])
      .filter(r => r.media_type === 'movie' || r.media_type === 'tv')
      .slice(0, 10)
      .map(r => {
        const isMovie = r.media_type === 'movie';
        const dateStr = isMovie ? r.release_date : r.first_air_date;
        return {
          external_provider: 'tmdb',
          external_id: String(r.id),
          type: isMovie ? 'movie' : 'series',
          title: (isMovie ? r.title : r.name) || 'Без названия',
          original_title: (isMovie ? r.original_title : r.original_name) || '',
          release_year: dateStr ? Number(dateStr.slice(0, 4)) : null,
          release_date: dateStr || null,
          description: r.overview || '',
          poster_url: r.poster_path ? 'https://image.tmdb.org/t/p/w500' + r.poster_path : '',
          backdrop_url: r.backdrop_path ? 'https://image.tmdb.org/t/p/w1280' + r.backdrop_path : '',
          external_rating: r.vote_average ? Math.round(r.vote_average * 10) / 10 : null,
          external_rating_source: 'TMDB'
        };
      });
  }

  async function searchExternal(query, provider) {
    const q = String(query || '').trim();
    if (!q) return { results: [], statuses: {} };
    const targets = provider && provider !== 'all' ? [provider] : ['anilist', 'tmdb', 'rawg'];
    const map = { anilist: searchAniList, tmdb: searchTMDB, rawg: searchRAWG };
    const settled = await Promise.allSettled(targets.map(p => map[p](q)));
    const results = [];
    const statuses = {};
    targets.forEach((p, idx) => {
      const s = settled[idx];
      if (s.status === 'fulfilled') {
        results.push(...s.value);
        statuses[p] = { ok: true, count: s.value.length };
      } else {
        const msg = s.reason && s.reason.message || 'Ошибка сети / CORS';
        statuses[p] = { ok: false, error: msg };
      }
    });
    return { results, statuses };
  }

  MV.providers = { getKeys, saveKeys, clearKeys, searchExternal };
})();
