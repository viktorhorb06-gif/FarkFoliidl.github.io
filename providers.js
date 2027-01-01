/* MEDIA VAULT — Keyless Client-Side API Adapters
   AniList (Anime), TVmaze (Series), CheapShark (PC Games) — no API keys required. */
(function () {
  window.MV = window.MV || {};

  function getKeys() { return { tmdb: '', rawg: '' }; }
  function saveKeys() {}
  function clearKeys() {}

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

  /* 1. AniList GraphQL (Anime — keyless) */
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

  /* 2. CheapShark API (PC Games — keyless) */
  async function searchCheapShark(query) {
    const url = 'https://www.cheapshark.com/api/1.0/games?title=' +
      encodeURIComponent(query) + '&limit=10';
    const res = await fetchWithTimeout(url, { headers: { 'Accept': 'application/json' } }, 7000);
    if (!res.ok) throw new Error('CheapShark HTTP ' + res.status);
    const list = await res.json();
    return (Array.isArray(list) ? list : []).map(g => ({
      external_provider: 'cheapshark',
      external_id: String(g.gameID),
      type: 'game',
      title: g.external || 'Без названия',
      original_title: g.external || '',
      release_year: null,
      release_date: null,
      genres: [],
      platforms: ['PC'],
      description: g.cheapest ? 'Мин. цена (CheapShark): $' + g.cheapest : '',
      poster_url: g.thumb || '',
      backdrop_url: g.steamAppID
        ? 'https://cdn.cloudflare.steamstatic.com/steam/apps/' + g.steamAppID + '/header.jpg'
        : (g.thumb || ''),
      external_rating: null,
      external_rating_source: 'CheapShark',
      progress_total: null
    }));
  }

  /* 3. TVmaze API (Series & TV Shows — keyless) */
  async function searchTVmaze(query) {
    const url = 'https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(query);
    const res = await fetchWithTimeout(url, { headers: { 'Accept': 'application/json' } }, 7000);
    if (!res.ok) throw new Error('TVmaze HTTP ' + res.status);
    const list = await res.json();
    return (Array.isArray(list) ? list : []).slice(0, 10).map(entry => {
      const s = entry.show || {};
      const cleanDesc = String(s.summary || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      return {
        external_provider: 'tvmaze',
        external_id: String(s.id),
        type: 'series',
        title: s.name || 'Без названия',
        original_title: s.name || '',
        release_year: s.premiered ? Number(s.premiered.slice(0, 4)) : null,
        release_date: s.premiered || null,
        runtime_minutes: s.averageRuntime || s.runtime || null,
        airing_status: s.status || '',
        genres: s.genres || [],
        description: cleanDesc,
        poster_url: (s.image && (s.image.medium || s.image.original)) || '',
        backdrop_url: (s.image && s.image.original) || '',
        external_rating: s.rating && s.rating.average ? Math.round(s.rating.average * 10) / 10 : null,
        external_rating_source: 'TVmaze'
      };
    });
  }

  async function searchExternal(query, provider) {
    const q = String(query || '').trim();
    if (!q) return { results: [], statuses: {} };
    const targets = provider && provider !== 'all' ? [provider] : ['anilist', 'tvmaze', 'cheapshark'];
    const map = { anilist: searchAniList, tvmaze: searchTVmaze, cheapshark: searchCheapShark };
    const settled = await Promise.allSettled(targets.map(p => map[p](q)));
    const results = [];
    const statuses = {};
    targets.forEach((p, idx) => {
      const s = settled[idx];
      if (s.status === 'fulfilled') {
        results.push(...s.value);
        statuses[p] = { ok: true, count: s.value.length };
      } else {
        const msg = (s.reason && s.reason.message) || 'Ошибка сети / CORS';
        statuses[p] = { ok: false, error: msg };
      }
    });
    return { results, statuses };
  }

  MV.providers = { getKeys, saveKeys, clearKeys, searchExternal };
})();
