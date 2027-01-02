/* MEDIA VAULT — Keyless Client-Side API Adapters
   AniList (Anime), TVmaze (Series), CheapShark (PC Games),
   iTunes Movies + Wikipedia (Movies), iTunes Music + Deezer JSONP fallback (Music) — no API keys required. */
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

  /* 4. Wikipedia API (Movies — keyless, CORS-friendly with origin=*, RU + EN) */
  async function searchWikipediaMovies(query) {
    const fetchWiki = async (lang, term) => {
      const url = 'https://' + lang + '.wikipedia.org/w/api.php?' +
        'action=query&generator=search&gsrnamespace=0&gsrlimit=12' +
        '&gsrsearch=' + encodeURIComponent(term) +
        '&prop=pageimages|extracts|description' +
        '&pilicense=any&pithumbsize=500&exintro=1&explaintext=1&exsentences=4' +
        '&format=json&origin=*';
      const res = await fetchWithTimeout(url, { headers: { 'Accept': 'application/json' } }, 8000);
      if (!res.ok) throw new Error('Wikipedia (' + lang.toUpperCase() + ') HTTP ' + res.status);
      const json = await res.json();
      const pagesObj = (json.query && json.query.pages) || {};
      return Object.values(pagesObj).sort((a, b) => (a.index || 99) - (b.index || 99));
    };

    const hasCyrillic = /[а-яё]/i.test(query);
    const hasFilmWord = /(фильм|кино|film|movie)/i.test(query);
    const attempts = hasCyrillic
      ? [
          { lang: 'ru', term: hasFilmWord ? query : query + ' фильм' },
          { lang: 'ru', term: query },
          { lang: 'en', term: hasFilmWord ? query : query + ' film' }
        ]
      : [
          { lang: 'en', term: hasFilmWord ? query : query + ' film' },
          { lang: 'ru', term: hasFilmWord ? query : query + ' фильм' },
          { lang: 'en', term: query }
        ];

    let pages = [];
    let usedLang = hasCyrillic ? 'ru' : 'en';
    let lastError = null;

    for (const a of attempts) {
      try {
        const res = await fetchWiki(a.lang, a.term);
        if (res.length) {
          pages = res;
          usedLang = a.lang;
          break;
        }
      } catch (err) {
        lastError = err;
      }
    }

    if (!pages.length && lastError) {
      throw lastError;
    }

    return pages.slice(0, 12).map(p => {
      const rawTitle = String(p.title || 'Без названия');
      const cleanTitle = rawTitle.replace(/\s*\([^)]*(?:фильм|film|movie)[^)]*\)\s*/i, '').trim() || rawTitle;
      const descText = String(p.extract || p.description || '').replace(/\s+/g, ' ').trim();
      const yearSource = (p.description || '') + ' ' + rawTitle + ' ' + descText;
      const yearMatch = yearSource.match(/\b(19\d{2}|20\d{2})\b/);
      const releaseYear = yearMatch ? Number(yearMatch[1]) : null;
      const cover = (p.thumbnail && p.thumbnail.source) || '';

      return {
        external_provider: 'wikipedia',
        external_id: usedLang + ':' + String(p.pageid || ''),
        type: 'movie',
        title: cleanTitle,
        original_title: rawTitle,
        release_year: releaseYear,
        release_date: null,
        runtime_minutes: null,
        genres: [],
        creators: [],
        description: descText,
        poster_url: cover,
        backdrop_url: cover,
        external_rating: null,
        external_rating_source: usedLang === 'ru' ? 'Wikipedia (RU)' : 'Wikipedia (EN)'
      };
    });
  }

  /* Helper: upgrade iTunes artwork URL */
  function hiResArtwork(url) {
    return String(url || '').replace(/\d+x\d+bb/i, '600x600bb');
  }

  /* Helper: normalize iTunes track object for tracklists & player */
  function mapITunesTrackObj(t) {
    const releaseDate = t.releaseDate ? String(t.releaseDate).slice(0, 10) : null;
    return {
      trackId: String(t.trackId || ''),
      trackNumber: t.trackNumber || null,
      title: t.trackName || 'Без названия',
      artist: t.artistName || '',
      artistId: t.artistId ? String(t.artistId) : '',
      albumId: t.collectionId ? String(t.collectionId) : '',
      albumName: t.collectionName || '',
      genre: t.primaryGenreName || '',
      releaseDate: releaseDate,
      releaseYear: releaseDate ? Number(releaseDate.slice(0, 4)) : null,
      durationMs: t.trackTimeMillis || 0,
      previewUrl: t.previewUrl || '',
      posterUrl: hiResArtwork(t.artworkUrl100 || t.artworkUrl60 || '')
    };
  }

  /* Helper: normalize iTunes album object */
  function mapITunesAlbumObj(a) {
    const releaseDate = a.releaseDate ? String(a.releaseDate).slice(0, 10) : null;
    const cover = hiResArtwork(a.artworkUrl100 || a.artworkUrl60 || '');
    return {
      albumId: String(a.collectionId || ''),
      album_id: String(a.collectionId || ''),
      title: a.collectionName || 'Без названия',
      artist: a.artistName || '',
      artistId: a.artistId ? String(a.artistId) : '',
      artist_id: a.artistId ? String(a.artistId) : '',
      genre: a.primaryGenreName || '',
      trackCount: a.trackCount || null,
      track_count: a.trackCount || null,
      releaseDate: releaseDate,
      release_date: releaseDate,
      releaseYear: releaseDate ? Number(releaseDate.slice(0, 4)) : null,
      release_year: releaseDate ? Number(releaseDate.slice(0, 4)) : null,
      posterUrl: cover,
      poster_url: cover,
      type: 'album'
    };
  }

  /* JSONP helper (без CORS) */
  function jsonpFetch(url, ms) {
    return new Promise((resolve, reject) => {
      const cbName = '__mv_jsonp_' + Math.random().toString(36).slice(2);
      const script = document.createElement('script');
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('JSONP timeout'));
      }, ms || 7000);

      function cleanup() {
        clearTimeout(timer);
        delete window[cbName];
        if (script.parentNode) script.parentNode.removeChild(script);
      }

      window[cbName] = (data) => {
        cleanup();
        resolve(data);
      };

      script.onerror = () => {
        cleanup();
        reject(new Error('JSONP network error'));
      };

      const sep = url.includes('?') ? '&' : '?';
      script.src = url + sep + 'callback=' + cbName;
      document.head.appendChild(script);
    });
  }

  /* Fallback: Deezer API через JSONP (без ключа, с превью 30 сек) */
  async function searchDeezerMusic(query) {
    const [trJson, alJson] = await Promise.all([
      jsonpFetch('https://api.deezer.com/search/track?q=' + encodeURIComponent(query) + '&limit=8&output=jsonp', 7000)
        .catch(() => ({ data: [] })),
      jsonpFetch('https://api.deezer.com/search/album?q=' + encodeURIComponent(query) + '&limit=6&output=jsonp', 7000)
        .catch(() => ({ data: [] }))
    ]);

    const tracks = (Array.isArray(trJson.data) ? trJson.data : []).map(t => ({
      external_provider: 'deezer',
      external_id: String(t.id || ''),
      type: 'track',
      title: t.title || 'Без названия',
      original_title: t.title || '',
      release_year: null,
      release_date: null,
      runtime_minutes: t.duration ? Math.max(1, Math.round(t.duration / 60)) : null,
      genres: [],
      creators: t.artist && t.artist.name ? [t.artist.name] : [],
      artist_id: t.artist && t.artist.id ? String(t.artist.id) : '',
      album_id: t.album && t.album.id ? String(t.album.id) : '',
      album_name: (t.album && t.album.title) || '',
      description: t.album && t.album.title ? 'Альбом: ' + t.album.title : '',
      poster_url: (t.album && (t.album.cover_big || t.album.cover_medium)) || '',
      backdrop_url: (t.album && (t.album.cover_xl || t.album.cover_big)) || '',
      preview_url: t.preview || '',
      external_rating: null,
      external_rating_source: 'Deezer Музыка',
      progress_total: null
    }));

    const albums = (Array.isArray(alJson.data) ? alJson.data : []).map(a => ({
      external_provider: 'deezer',
      external_id: String(a.id || ''),
      type: 'album',
      title: a.title || 'Без названия',
      original_title: a.title || '',
      release_year: null,
      release_date: null,
      runtime_minutes: null,
      genres: [],
      creators: a.artist && a.artist.name ? [a.artist.name] : [],
      artist_id: a.artist && a.artist.id ? String(a.artist.id) : '',
      album_id: String(a.id || ''),
      album_name: a.title || '',
      description: a.nb_tracks ? 'Треков: ' + a.nb_tracks : '',
      poster_url: a.cover_big || a.cover_medium || '',
      backdrop_url: a.cover_xl || a.cover_big || '',
      preview_url: '',
      external_rating: null,
      external_rating_source: 'Deezer Музыка',
      progress_total: a.nb_tracks || null
    }));

    return [...tracks, ...albums];
  }

  /* Fallback: Deezer Artist Details через JSONP (популярные треки + альбомы) */
  async function fetchDeezerArtistDetails(artistName, artistId) {
    let dzId = '';
    let resolvedName = String(artistName || '').trim();
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9а-яё]+/gi, ' ').trim();

    if (resolvedName) {
      try {
        const sJson = await jsonpFetch(
          'https://api.deezer.com/search/artist?q=' + encodeURIComponent(resolvedName) + '&limit=8&output=jsonp',
          7000
        );
        const list = Array.isArray(sJson && sJson.data) ? sJson.data : [];
        if (list.length) {
          const target = norm(resolvedName);
          const exact = list.find(a => norm(a.name) === target);
          const partial = list.find(a => {
            const an = norm(a.name);
            return an && target && (an.includes(target) || target.includes(an));
          });
          const picked = exact || partial || list[0];
          if (picked && picked.id) {
            dzId = String(picked.id);
            resolvedName = picked.name || resolvedName;
          }
        }
      } catch (_) {}
    }

    if (!dzId && artistId && /^\d+$/.test(String(artistId))) {
      dzId = String(artistId);
    }

    let tracks = [];
    let albums = [];

    if (dzId) {
      const [topRes, alRes] = await Promise.allSettled([
        jsonpFetch('https://api.deezer.com/artist/' + encodeURIComponent(dzId) + '/top?limit=25&output=jsonp', 8000),
        jsonpFetch('https://api.deezer.com/artist/' + encodeURIComponent(dzId) + '/albums?limit=25&output=jsonp', 8000)
      ]);

      if (topRes.status === 'fulfilled' && topRes.value && Array.isArray(topRes.value.data)) {
        tracks = topRes.value.data.map((t, i) => ({
          trackId: String(t.id || ''),
          trackNumber: i + 1,
          title: t.title || 'Без названия',
          artist: (t.artist && t.artist.name) || resolvedName,
          artistId: (t.artist && t.artist.id) ? String(t.artist.id) : dzId,
          albumId: (t.album && t.album.id) ? String(t.album.id) : '',
          albumName: (t.album && t.album.title) || '',
          genre: '',
          releaseDate: null,
          releaseYear: null,
          durationMs: t.duration ? t.duration * 1000 : 0,
          previewUrl: t.preview || '',
          posterUrl: (t.album && (t.album.cover_big || t.album.cover_medium)) || '',
          external_provider: 'deezer'
        }));
      }

      if (alRes.status === 'fulfilled' && alRes.value && Array.isArray(alRes.value.data)) {
        const seenTitles = new Set();
        albums = alRes.value.data
          .filter(a => {
            const key = norm(a.title);
            if (!key || seenTitles.has(key)) return false;
            seenTitles.add(key);
            return true;
          })
          .map(a => {
            const rd = a.release_date ? String(a.release_date).slice(0, 10) : null;
            const cover = a.cover_big || a.cover_medium || '';
            return {
              albumId: String(a.id || ''),
              album_id: String(a.id || ''),
              title: a.title || 'Без названия',
              artist: resolvedName,
              artistId: dzId,
              artist_id: dzId,
              genre: '',
              trackCount: a.nb_tracks || null,
              track_count: a.nb_tracks || null,
              releaseDate: rd,
              release_date: rd,
              releaseYear: rd ? Number(rd.slice(0, 4)) : null,
              release_year: rd ? Number(rd.slice(0, 4)) : null,
              posterUrl: cover,
              poster_url: cover,
              type: 'album',
              external_provider: 'deezer'
            };
          })
          .sort((a, b) => (b.releaseYear || 0) - (a.releaseYear || 0));
      }
    }

    return { artistId: dzId, artistName: resolvedName, tracks, albums };
  }

  /* Fallback: Deezer Album Bundle через JSONP */
  async function fetchDeezerAlbumBundle(albumId) {
    const id = String(albumId || '').trim();
    if (!id) return { album: null, tracks: [] };
    const a = await jsonpFetch('https://api.deezer.com/album/' + encodeURIComponent(id) + '?output=jsonp', 8000);
    if (!a || a.error || !a.id) return { album: null, tracks: [] };
    const rd = a.release_date ? String(a.release_date).slice(0, 10) : null;
    const cover = a.cover_big || a.cover_medium || '';
    const album = {
      albumId: String(a.id),
      album_id: String(a.id),
      title: a.title || 'Без названия',
      artist: (a.artist && a.artist.name) || '',
      artistId: (a.artist && a.artist.id) ? String(a.artist.id) : '',
      artist_id: (a.artist && a.artist.id) ? String(a.artist.id) : '',
      genre: '',
      trackCount: a.nb_tracks || null,
      track_count: a.nb_tracks || null,
      releaseDate: rd,
      release_date: rd,
      releaseYear: rd ? Number(rd.slice(0, 4)) : null,
      release_year: rd ? Number(rd.slice(0, 4)) : null,
      posterUrl: cover,
      poster_url: cover,
      type: 'album',
      external_provider: 'deezer'
    };
    const rawTracks = (a.tracks && Array.isArray(a.tracks.data)) ? a.tracks.data : [];
    const tracks = rawTracks.map((t, idx) => ({
      trackId: String(t.id || ''),
      trackNumber: idx + 1,
      title: t.title || 'Без названия',
      artist: (t.artist && t.artist.name) || album.artist,
      artistId: (t.artist && t.artist.id) ? String(t.artist.id) : album.artistId,
      albumId: album.albumId,
      albumName: album.title,
      genre: '',
      releaseDate: rd,
      releaseYear: album.releaseYear,
      durationMs: t.duration ? t.duration * 1000 : 0,
      previewUrl: t.preview || '',
      posterUrl: cover,
      external_provider: 'deezer'
    }));
    return { album, tracks };
  }

  /* 5. iTunes Search API + cache + Deezer JSONP fallback */
  const _itunesSearchCache = new Map();

  async function searchITunes(query) {
    const cacheKey = String(query || '').trim().toLowerCase();
    const cached = _itunesSearchCache.get(cacheKey);
    if (cached && (Date.now() - cached.ts < 10 * 60 * 1000)) {
      return cached.data;
    }

    let items = [];
    try {
      const [songRes, albumRes] = await Promise.all([
        fetchWithTimeout(
          'https://itunes.apple.com/search?term=' + encodeURIComponent(query) + '&media=music&entity=song&limit=8',
          {},
          7000
        ),
        fetchWithTimeout(
          'https://itunes.apple.com/search?term=' + encodeURIComponent(query) + '&media=music&entity=album&limit=4',
          {},
          7000
        )
      ]);

      if (!songRes.ok && !albumRes.ok) {
        throw new Error('iTunes HTTP ' + (songRes.status || albumRes.status));
      }

      const songJson = songRes.ok ? await songRes.json() : { results: [] };
      const albumJson = albumRes.ok ? await albumRes.json() : { results: [] };
      const raw = [
        ...(Array.isArray(songJson.results) ? songJson.results : []),
        ...(Array.isArray(albumJson.results) ? albumJson.results : [])
      ];

      items = raw.map(item => {
        const isAlbum = item.wrapperType === 'collection' || item.collectionType === 'Album';
        const cover = hiResArtwork(item.artworkUrl100 || '');
        const title = (isAlbum ? item.collectionName : item.trackName) || item.collectionName || 'Без названия';
        const releaseDate = item.releaseDate ? String(item.releaseDate).slice(0, 10) : null;
        const descParts = [];
        if (!isAlbum && item.collectionName) descParts.push('Альбом: ' + item.collectionName);
        if (isAlbum && item.trackCount) descParts.push('Треков: ' + item.trackCount);
        if (item.primaryGenreName) descParts.push('Жанр: ' + item.primaryGenreName);
        return {
          external_provider: 'itunes',
          external_id: String(isAlbum ? (item.collectionId || '') : (item.trackId || item.collectionId || '')),
          type: isAlbum ? 'album' : 'track',
          title,
          original_title: title,
          release_year: releaseDate ? Number(releaseDate.slice(0, 4)) : null,
          release_date: releaseDate,
          runtime_minutes: item.trackTimeMillis ? Math.max(1, Math.round(item.trackTimeMillis / 60000)) : null,
          genres: item.primaryGenreName ? [item.primaryGenreName] : [],
          creators: item.artistName ? [item.artistName] : [],
          artist_id: item.artistId ? String(item.artistId) : '',
          album_id: item.collectionId ? String(item.collectionId) : '',
          album_name: item.collectionName || (isAlbum ? title : ''),
          description: descParts.join(' · '),
          poster_url: cover,
          backdrop_url: cover,
          preview_url: isAlbum ? '' : (item.previewUrl || ''),
          external_rating: null,
          external_rating_source: 'iTunes Музыка',
          progress_total: isAlbum ? (item.trackCount || null) : null
        };
      });
    } catch (_) {
      items = await searchDeezerMusic(query);
    }

    if (items.length) {
      _itunesSearchCache.set(cacheKey, { ts: Date.now(), data: items });
    }
    return items;
  }

  /* 5b. iTunes Item Lookup (hydrate artist_id, album_id, album_name, preview_url) */
  async function lookupITunesItem(itemId) {
    const id = String(itemId || '').trim();
    if (!id) return null;
    const url = 'https://itunes.apple.com/lookup?id=' + encodeURIComponent(id);
    const res = await fetchWithTimeout(url, { headers: { 'Accept': 'application/json' } }, 7000);
    if (!res.ok) throw new Error('iTunes Lookup HTTP ' + res.status);
    const json = await res.json();
    const first = (Array.isArray(json.results) && json.results[0]) || null;
    if (!first) return null;
    return {
      artist_id: first.artistId ? String(first.artistId) : '',
      album_id: first.collectionId ? String(first.collectionId) : '',
      album_name: first.collectionName || '',
      preview_url: first.previewUrl || ''
    };
  }

  /* 5c. iTunes Album Bundle + автоматический fallback на Deezer JSONP */
  async function fetchAlbumBundle(collectionId) {
    const id = String(collectionId || '').trim();
    if (!id) return { album: null, tracks: [] };
    try {
      const url = 'https://itunes.apple.com/lookup?id=' + encodeURIComponent(id) + '&entity=song&limit=100';
      const res = await fetchWithTimeout(url, { headers: { 'Accept': 'application/json' } }, 7000);
      if (res.ok) {
        const json = await res.json();
        const list = Array.isArray(json.results) ? json.results : [];
        const colRow = list.find(x => x.wrapperType === 'collection');
        const tracks = list
          .filter(x => x.wrapperType === 'track' && (x.kind === 'song' || !x.kind))
          .map(mapITunesTrackObj)
          .sort((a, b) => (a.trackNumber || 999) - (b.trackNumber || 999));
        if (tracks.length || colRow) {
          return { album: colRow ? mapITunesAlbumObj(colRow) : null, tracks };
        }
      }
    } catch (_) {}

    return fetchDeezerAlbumBundle(id).catch(() => ({ album: null, tracks: [] }));
  }

  /* 5d. iTunes Album Lookup (backwards-compatible helper) */
  async function fetchAlbumTracks(collectionId) {
    const bundle = await fetchAlbumBundle(collectionId);
    return bundle.tracks || [];
  }

  /* 5e. iTunes Artist Details + автоматический fallback на Deezer JSONP */
  async function fetchArtistDetails(artistName, artistId) {
    let resolvedId = String(artistId || '').trim();
    let resolvedName = String(artistName || '').trim();
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9а-яё]+/gi, ' ').trim();

    if (!resolvedId && resolvedName) {
      const sUrl = 'https://itunes.apple.com/search?term=' +
        encodeURIComponent(resolvedName) + '&media=music&entity=musicArtist&limit=10';
      try {
        const sRes = await fetchWithTimeout(sUrl, { headers: { 'Accept': 'application/json' } }, 6000);
        if (sRes.ok) {
          const sJson = await sRes.json();
          const artists = Array.isArray(sJson.results) ? sJson.results : [];
          if (artists.length) {
            const target = norm(resolvedName);
            const exact = artists.find(a => norm(a.artistName) === target);
            const partial = artists.find(a => {
              const an = norm(a.artistName);
              return an && target && (an.includes(target) || target.includes(an));
            });
            const picked = exact || partial || artists[0];
            if (picked && picked.artistId) {
              resolvedId = String(picked.artistId);
              if (!resolvedName && picked.artistName) resolvedName = picked.artistName;
            }
          }
        }
      } catch (_) {}
    }

    let tracks = [];
    let albums = [];

    if (resolvedId) {
      const [trRes, alRes] = await Promise.allSettled([
        fetchWithTimeout('https://itunes.apple.com/lookup?id=' + encodeURIComponent(resolvedId) + '&entity=song&limit=25', { headers: { 'Accept': 'application/json' } }, 6500),
        fetchWithTimeout('https://itunes.apple.com/lookup?id=' + encodeURIComponent(resolvedId) + '&entity=album&limit=25', { headers: { 'Accept': 'application/json' } }, 6500)
      ]);
      if (trRes.status === 'fulfilled' && trRes.value.ok) {
        const trJson = await trRes.value.json();
        const rows = Array.isArray(trJson.results) ? trJson.results : [];
        const artistRow = rows.find(x => x.wrapperType === 'artist');
        if (artistRow && artistRow.artistName && !resolvedName) resolvedName = artistRow.artistName;
        tracks = rows
          .filter(x => x.wrapperType === 'track' && (x.kind === 'song' || !x.kind))
          .map(mapITunesTrackObj);
      }
      if (alRes.status === 'fulfilled' && alRes.value.ok) {
        const alJson = await alRes.value.json();
        const rows = Array.isArray(alJson.results) ? alJson.results : [];
        albums = rows
          .filter(x => x.wrapperType === 'collection')
          .map(mapITunesAlbumObj)
          .sort((a, b) => (b.releaseYear || 0) - (a.releaseYear || 0));
      }
    }

    // Если iTunes вернул 403 / пусто — автоматически грузим из Deezer через JSONP
    if (!tracks.length && !albums.length && resolvedName) {
      const dz = await fetchDeezerArtistDetails(resolvedName, '');
      if (dz.tracks.length || dz.albums.length) {
        return dz;
      }
    }

    return {
      artistId: resolvedId,
      artistName: resolvedName,
      tracks,
      albums
    };
  }

  /* 4b. iTunes Search API (Movies — keyless, official posters) */
  async function searchITunesMovies(query) {
    const url = 'https://itunes.apple.com/search?term=' +
      encodeURIComponent(query) + '&media=movie&entity=movie&limit=10';
    const res = await fetchWithTimeout(url, { headers: { 'Accept': 'application/json' } }, 7000);
    if (!res.ok) throw new Error('iTunes Movies HTTP ' + res.status);
    const json = await res.json();
    const list = Array.isArray(json.results) ? json.results : [];
    return list.map(m => {
      const cover = hiResArtwork(m.artworkUrl100 || '');
      const releaseDate = m.releaseDate ? String(m.releaseDate).slice(0, 10) : null;
      return {
        external_provider: 'itunes_movies',
        external_id: String(m.trackId || ''),
        type: 'movie',
        title: m.trackName || 'Без названия',
        original_title: m.trackName || '',
        release_year: releaseDate ? Number(releaseDate.slice(0, 4)) : null,
        release_date: releaseDate,
        runtime_minutes: m.trackTimeMillis ? Math.max(1, Math.round(m.trackTimeMillis / 60000)) : null,
        genres: m.primaryGenreName ? [m.primaryGenreName] : [],
        creators: m.artistName ? [m.artistName] : [],
        description: String(m.longDescription || m.shortDescription || '').trim(),
        poster_url: cover,
        backdrop_url: cover,
        external_rating: null,
        external_rating_source: 'iTunes Movies'
      };
    });
  }

  async function searchExternal(query, provider) {
    const q = String(query || '').trim();
    if (!q) return { results: [], statuses: {} };
    const targets = provider && provider !== 'all'
      ? [provider]
      : ['itunes_movies', 'wikipedia', 'anilist', 'tvmaze', 'cheapshark', 'itunes'];
    const map = {
      wikipedia: searchWikipediaMovies,
      itunes_movies: searchITunesMovies,
      anilist: searchAniList,
      tvmaze: searchTVmaze,
      cheapshark: searchCheapShark,
      itunes: searchITunes
    };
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

  function _normCoverText(str) {
    return String(str || '').toLowerCase().replace(/[^a-z0-9а-яё]+/gi, ' ').trim();
  }

  function _pickBestCover(results, item) {
    const withPoster = (Array.isArray(results) ? results : []).filter(r => r && r.poster_url);
    if (!withPoster.length) return null;
    const targetTitles = [_normCoverText(item.original_title), _normCoverText(item.title)].filter(Boolean);
    const targetYear = item.release_year ? Number(item.release_year) : null;
    const targetCreator = item.creators && item.creators.length ? _normCoverText(item.creators[0]) : '';

    let best = withPoster[0];
    let bestScore = -1;

    for (const r of withPoster) {
      let score = 0;
      const rt = _normCoverText(r.title);
      const ro = _normCoverText(r.original_title);
      for (const tt of targetTitles) {
        if (rt === tt || ro === tt) score += 10;
        else if (tt && (rt.includes(tt) || ro.includes(tt) || tt.includes(rt))) score += 5;
      }
      if (targetYear && r.release_year) {
        const diff = Math.abs(Number(r.release_year) - targetYear);
        if (diff === 0) score += 6;
        else if (diff === 1) score += 3;
      }
      if (targetCreator && (r.creators || []).some(c => _normCoverText(c).includes(targetCreator))) {
        score += 4;
      }
      if (item.type === 'album' && r.type === 'album') score += 3;
      if (item.type === 'track' && r.type === 'track') score += 3;
      if (r.backdrop_url) score += 1;

      if (score > bestScore) {
        bestScore = score;
        best = r;
      }
    }
    return best;
  }

  async function findCoverForItem(item) {
    if (!item || !item.title) return null;
    const t = item.type;
    let providersOrder = ['itunes_movies', 'wikipedia'];
    if (t === 'anime') providersOrder = ['anilist'];
    else if (t === 'series') providersOrder = ['tvmaze'];
    else if (t === 'game') providersOrder = ['cheapshark'];
    else if (t === 'track' || t === 'album') providersOrder = ['itunes'];

    const queries = [];
    if (t === 'track' || t === 'album') {
      const artist = (item.creators && item.creators[0]) ? item.creators[0].trim() : '';
      if (artist && item.title) queries.push(artist + ' ' + item.title);
      if (item.original_title) queries.push(item.original_title);
      queries.push(item.title);
    } else {
      if (item.original_title && item.original_title !== item.title) queries.push(item.original_title);
      queries.push(item.title);
    }

    for (const provider of providersOrder) {
      const seen = new Set();
      for (const rawQ of queries) {
        const q = String(rawQ || '').trim();
        if (!q || seen.has(q.toLowerCase())) continue;
        seen.add(q.toLowerCase());
        try {
          const { results, statuses } = await searchExternal(q, provider);
          if (statuses[provider] && statuses[provider].ok && results.length) {
            const hit = _pickBestCover(results, item);
            if (hit && hit.poster_url) {
              return {
                poster_url: hit.poster_url,
                backdrop_url: hit.backdrop_url || hit.poster_url,
                external_provider: hit.external_provider || provider,
                external_id: hit.external_id || '',
                preview_url: hit.preview_url || '',
                artist_id: hit.artist_id || '',
                album_id: hit.album_id || '',
                album_name: hit.album_name || ''
              };
            }
          }
        } catch (_) {}
      }
    }
    return null;
  }

  MV.providers = {
    getKeys,
    saveKeys,
    clearKeys,
    searchExternal,
    lookupITunesItem,
    fetchAlbumTracks,
    fetchAlbumBundle,
    fetchArtistDetails,
    findCoverForItem
  };
})();
