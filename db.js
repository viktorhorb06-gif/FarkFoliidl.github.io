/* MEDIA VAULT — IndexedDB Storage Layer + JSON/CSV Backup & Restore */
(function () {
  window.MV = window.MV || {};

  const DB_NAME = 'mediaVaultDB';
  const DB_VER = 1;
  const STORES = ['media_items', 'collections', 'playlists', 'notes', 'history', 'reminders', 'settings', 'backups'];

  const DEFAULT_WIDGETS = [
    { id: 'continue',      title: 'Продолжить просмотр / игру',   visible: true, pinned: true,  span: 8 },
    { id: 'stats_month',   title: 'Статистика за месяц',          visible: true, pinned: false, span: 4 },
    { id: 'recent_added',  title: 'Последние добавления',         visible: true, pinned: false, span: 8 },
    { id: 'genres',        title: 'Любимые жанры',                visible: true, pinned: false, span: 4 },
    { id: 'upcoming',      title: 'Предстоящие премьеры',         visible: true, pinned: false, span: 6 },
    { id: 'recent_music',  title: 'Недавно прослушанная музыка',  visible: true, pinned: false, span: 6 },
    { id: 'random_card',   title: 'Случайный выбор',              visible: true, pinned: false, span: 4 },
    { id: 'collections',   title: 'Быстрый доступ к коллекциям',  visible: true, pinned: false, span: 4 },
    { id: 'recs',          title: 'Персональные рекомендации',    visible: true, pinned: false, span: 4 },
    { id: 'activity',      title: 'Последние действия',           visible: true, pinned: false, span: 12 }
  ];

  const DEFAULT_SETTINGS = {
    id: 'app_settings',
    accent_palette: 'violet-blue',
    rating_step: 0.5,
    spoiler_protection: true,
    dashboard_layout: DEFAULT_WIDGETS.map(w => ({ ...w })),
    auto_seed_done: false,
    last_backup_at: null,
    updated_at: new Date().toISOString()
  };

  let idb = null;
  let useMemoryFallback = false;
  let mem = null;
  let refData = { genres: [], moods: [], achievements: [], demoSeed: { items: [], collections: [], notes: [] } };

  function loadMem() {
    if (mem) return mem;
    try {
      const raw = localStorage.getItem('mediaVault_fallback_db');
      if (raw) {
        mem = JSON.parse(raw);
        STORES.forEach(s => { if (!Array.isArray(mem[s])) mem[s] = []; });
        return mem;
      }
    } catch (_) {}
    mem = {};
    STORES.forEach(s => { mem[s] = []; });
    return mem;
  }

  function saveMem() {
    try { localStorage.setItem('mediaVault_fallback_db', JSON.stringify(mem)); } catch (_) {}
  }

  function openDB() {
    return new Promise((resolve) => {
      if (!('indexedDB' in window)) {
        useMemoryFallback = true;
        loadMem();
        resolve({ mode: 'localStorage' });
        return;
      }
      try {
        const req = indexedDB.open(DB_NAME, DB_VER);
        req.onupgradeneeded = (e) => {
          const d = e.target.result;
          STORES.forEach(name => {
            if (!d.objectStoreNames.contains(name)) {
              const st = d.createObjectStore(name, { keyPath: 'id' });
              if (name === 'media_items') {
                st.createIndex('type', 'type', { unique: false });
                st.createIndex('status', 'status', { unique: false });
                st.createIndex('last_activity_at', 'last_activity_at', { unique: false });
                st.createIndex('normalized_title', 'normalized_title', { unique: false });
              }
              if (name === 'notes' || name === 'history') {
                st.createIndex('media_item_id', 'media_item_id', { unique: false });
              }
            }
          });
        };
        req.onsuccess = (e) => {
          idb = e.target.result;
          resolve({ mode: 'indexeddb' });
        };
        req.onerror = () => {
          useMemoryFallback = true;
          loadMem();
          resolve({ mode: 'localStorage' });
        };
      } catch (_) {
        useMemoryFallback = true;
        loadMem();
        resolve({ mode: 'localStorage' });
      }
    });
  }

  function getAll(store) {
    if (useMemoryFallback) {
      return Promise.resolve((loadMem()[store] || []).map(x => ({ ...x })));
    }
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  function put(store, record) {
    if (useMemoryFallback) {
      const m = loadMem();
      const arr = m[store] || [];
      const idx = arr.findIndex(x => x.id === record.id);
      if (idx >= 0) arr[idx] = record; else arr.push(record);
      m[store] = arr;
      saveMem();
      return Promise.resolve(record);
    }
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(store, 'readwrite');
      tx.objectStore(store).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error);
    });
  }

  function putBatch(store, records) {
    if (!records || !records.length) return Promise.resolve(0);
    if (useMemoryFallback) {
      const m = loadMem();
      const arr = m[store] || [];
      const indexMap = new Map(arr.map((x, idx) => [x.id, idx]));
      for (const rec of records) {
        if (!rec || !rec.id) continue;
        if (indexMap.has(rec.id)) arr[indexMap.get(rec.id)] = rec;
        else {
          indexMap.set(rec.id, arr.length);
          arr.push(rec);
        }
      }
      m[store] = arr;
      saveMem();
      return Promise.resolve(records.length);
    }
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(store, 'readwrite');
      const st = tx.objectStore(store);
      for (const rec of records) {
        if (rec && rec.id) st.put(rec);
      }
      tx.oncomplete = () => resolve(records.length);
      tx.onerror = () => reject(tx.error);
    });
  }

  function remove(store, id) {
    if (useMemoryFallback) {
      const m = loadMem();
      m[store] = (m[store] || []).filter(x => x.id !== id);
      saveMem();
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(store, 'readwrite');
      tx.objectStore(store).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function clearStore(store) {
    if (useMemoryFallback) {
      const m = loadMem();
      m[store] = [];
      saveMem();
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(store, 'readwrite');
      tx.objectStore(store).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function fetchJsonSafe(path, fallbackVal) {
    if (location.protocol === 'file:') return fallbackVal;
    try {
      const res = await fetch(path, { cache: 'no-store' });
      if (!res.ok) return fallbackVal;
      return await res.json();
    } catch (_) {
      return fallbackVal;
    }
  }

  async function loadReferenceData() {
    const fb = window.MV_FALLBACK_DATA || {};
    const [genres, moods, achievements, demoSeed] = await Promise.all([
      fetchJsonSafe('./genres.json', fb.genres || []),
      fetchJsonSafe('./moods.json', fb.moods || []),
      fetchJsonSafe('./achievements.json', fb.achievements || []),
      fetchJsonSafe('./demo-seed.json', fb.demoSeed || { items: [], collections: [], notes: [] })
    ]);
    refData = { genres, moods, achievements, demoSeed };
    return refData;
  }

  async function getSettings() {
    const rows = await getAll('settings');
    const found = rows.find(r => r.id === 'app_settings');
    if (!found) {
      const fresh = { ...DEFAULT_SETTINGS, dashboard_layout: DEFAULT_WIDGETS.map(w => ({ ...w })) };
      await put('settings', fresh);
      return fresh;
    }
    // Ensure new default widgets are present if schema expanded
    const existingIds = new Set((found.dashboard_layout || []).map(w => w.id));
    const mergedLayout = [...(found.dashboard_layout || [])];
    DEFAULT_WIDGETS.forEach(dw => {
      if (!existingIds.has(dw.id)) mergedLayout.push({ ...dw });
    });
    return { ...DEFAULT_SETTINGS, ...found, dashboard_layout: mergedLayout };
  }

  async function saveSettings(patch) {
    const cur = await getSettings();
    const next = { ...cur, ...patch, id: 'app_settings', updated_at: new Date().toISOString() };
    await put('settings', next);
    return next;
  }

  async function logHistory(media_item_id, action, detail, meta) {
    const entry = {
      id: MV.uid('hist'),
      media_item_id: media_item_id || null,
      action,
      detail: detail || '',
      meta: meta || {},
      created_at: new Date().toISOString()
    };
    await put('history', entry);
    return entry;
  }

  async function snapshotAll() {
    const data = {};
    for (const s of STORES) data[s] = await getAll(s);
    return data;
  }

  async function exportBackupJson() {
    const snap = await snapshotAll();
    const now = new Date().toISOString();
    const backup = {
      format: 'media-vault-backup',
      schema_version: '2.0',
      exported_at: now,
      counts: {
        media_items: snap.media_items.length,
        collections: snap.collections.length,
        playlists: snap.playlists.length,
        notes: snap.notes.length,
        history: snap.history.length,
        reminders: snap.reminders.length
      },
      data: snap
    };
    await put('backups', {
      id: MV.uid('bkp'),
      type: 'export',
      schema_version: '2.0',
      item_count: snap.media_items.length,
      created_at: now
    });
    await saveSettings({ last_backup_at: now });
    const stamp = now.slice(0, 10);
    MV.downloadFile(`media-vault-backup-${stamp}.json`, JSON.stringify(backup, null, 2), 'application/json;charset=utf-8');
    return backup;
  }

  async function exportCSV() {
    const items = await getAll('media_items');
    const headers = [
      'id', 'type', 'title', 'original_title', 'release_year', 'status', 'rating',
      'is_favorite', 'progress_current', 'progress_total', 'playtime_minutes',
      'rewatch_count', 'genres', 'moods', 'platforms', 'creators', 'added_at', 'completed_at'
    ];
    const rows = [headers.join(';')];
    items.forEach(it => {
      rows.push([
        it.id,
        it.type,
        it.title,
        it.original_title || '',
        it.release_year || '',
        it.status,
        it.rating == null ? '' : it.rating,
        it.is_favorite ? 'yes' : 'no',
        it.progress_current || 0,
        it.progress_total == null ? '' : it.progress_total,
        it.playtime_minutes || 0,
        it.rewatch_count || 0,
        (it.genres || []).join(', '),
        (it.moods || []).join(', '),
        (it.platforms || []).join(', '),
        (it.creators || []).join(', '),
        it.added_at || '',
        it.completed_at || ''
      ].map(MV.csvCell).join(';'));
    });
    const stamp = new Date().toISOString().slice(0, 10);
    // UTF-8 BOM so Russian Excel reads Cyrillic correctly
    MV.downloadFile(`media-vault-export-${stamp}.csv`, '\uFEFF' + rows.join('\r\n'), 'text/csv;charset=utf-8');
    return items.length;
  }

  function validateBackupPayload(parsed) {
    if (!parsed || typeof parsed !== 'object') throw new Error('Файл не похож на JSON-объект бэкапа.');
    if (parsed.format && parsed.format !== 'media-vault-backup') {
      throw new Error('Неподдерживаемый формат файла: ожидается media-vault-backup.');
    }
    const data = parsed.data || parsed;
    if (!Array.isArray(data.media_items)) {
      throw new Error('В файле отсутствует список media_items.');
    }
    return {
      schema_version: parsed.schema_version || 'unknown',
      exported_at: parsed.exported_at || null,
      data: {
        media_items: Array.isArray(data.media_items) ? data.media_items : [],
        collections: Array.isArray(data.collections) ? data.collections : [],
        playlists: Array.isArray(data.playlists) ? data.playlists : [],
        notes: Array.isArray(data.notes) ? data.notes : [],
        history: Array.isArray(data.history) ? data.history : [],
        reminders: Array.isArray(data.reminders) ? data.reminders : [],
        settings: Array.isArray(data.settings) ? data.settings : [],
        backups: Array.isArray(data.backups) ? data.backups : []
      }
    };
  }

  async function previewImport(parsed) {
    const valid = validateBackupPayload(parsed);
    const existingItems = await getAll('media_items');
    let newCount = 0;
    let dupCount = 0;
    valid.data.media_items.forEach(cand => {
      const idMatch = existingItems.some(e => e.id === cand.id);
      const dup = idMatch || MV.findDuplicate(existingItems, cand);
      if (dup) dupCount++; else newCount++;
    });
    return {
      valid,
      newItems: newCount,
      duplicateItems: dupCount,
      totalInFile: valid.data.media_items.length,
      collections: valid.data.collections.length,
      playlists: valid.data.playlists.length,
      notes: valid.data.notes.length,
      reminders: valid.data.reminders.length
    };
  }

  async function applyImport(parsed, mode) {
    const valid = validateBackupPayload(parsed);
    const now = new Date().toISOString();
    let added = 0;
    let skipped = 0;

    if (mode === 'replace') {
      for (const s of STORES) await clearStore(s);
      for (const s of STORES) {
        const clean = valid.data[s].filter(rec => rec && rec.id);
        await putBatch(s, clean);
      }
      await saveSettings({ auto_seed_done: true });
      added = valid.data.media_items.length;
    } else {
      // merge: keep existing, insert only non-duplicates
      const existingItems = await getAll('media_items');
      const existingIds = new Set(existingItems.map(x => x.id));
      for (const cand of valid.data.media_items) {
        if (!cand || !cand.id) continue;
        if (existingIds.has(cand.id) || MV.findDuplicate(existingItems, cand)) {
          skipped++;
        } else {
          await put('media_items', cand);
          existingItems.push(cand);
          existingIds.add(cand.id);
          added++;
        }
      }
      for (const s of ['collections', 'playlists', 'notes', 'reminders']) {
        const cur = await getAll(s);
        const ids = new Set(cur.map(x => x.id));
        for (const rec of valid.data[s]) {
          if (rec && rec.id && !ids.has(rec.id)) {
            await put(s, rec);
            ids.add(rec.id);
          }
        }
      }
    }

    await put('backups', {
      id: MV.uid('bkp'),
      type: mode === 'replace' ? 'restore_replace' : 'restore_merge',
      schema_version: valid.schema_version,
      item_count: added,
      created_at: now
    });
    return { added, skipped };
  }

  async function loadDemoSeed() {
    const seed = refData.demoSeed || { items: [], collections: [], notes: [] };
    const [existingItems, existingCols, existingNotes] = await Promise.all([
      getAll('media_items'),
      getAll('collections'),
      getAll('notes')
    ]);
    const existingItemIds = new Set(existingItems.map(x => x.id));
    const existingColIds = new Set(existingCols.map(x => x.id));
    const existingNoteIds = new Set(existingNotes.map(x => x.id));

    const baseMs = Date.now();
    const nowIso = new Date(baseMs).toISOString();
    const newItems = [];
    const newCols = [];
    const newNotes = [];
    const pool = [...existingItems];

    let idx = 0;
    for (const it of (seed.items || [])) {
      const stamp = new Date(baseMs - idx * 1000).toISOString();
      idx++;
      if (!it || !it.id || existingItemIds.has(it.id) || MV.findDuplicate(pool, it)) continue;
      const rec = {
        ...it,
        normalized_title: MV.normalizeTitle(it.title),
        added_at: it.added_at || stamp,
        last_activity_at: it.last_activity_at || stamp,
        updated_at: nowIso,
        is_demo: true
      };
      newItems.push(rec);
      existingItemIds.add(rec.id);
      pool.push(rec);
    }

    let cIdx = 0;
    for (const col of (seed.collections || [])) {
      const stamp = new Date(baseMs - cIdx * 1000).toISOString();
      cIdx++;
      if (!col || !col.id || existingColIds.has(col.id)) continue;
      newCols.push({ ...col, created_at: col.created_at || stamp, updated_at: nowIso, is_demo: true });
      existingColIds.add(col.id);
    }

    for (const note of (seed.notes || [])) {
      if (!note || !note.id || existingNoteIds.has(note.id)) continue;
      newNotes.push({ ...note, created_at: note.created_at || nowIso, updated_at: nowIso, is_demo: true });
      existingNoteIds.add(note.id);
    }

    await putBatch('media_items', newItems);
    await putBatch('collections', newCols);
    await putBatch('notes', newNotes);

    if (newItems.length > 0 || newCols.length > 0) {
      await logHistory(null, 'demo_loaded', `Загружен стартовый каталог (${newItems.length} карточек, ${newCols.length} коллекций)`);
    }
    return newItems.length;
  }

  async function autoSeedIfFresh() {
    const settings = await getSettings();
    if (settings.auto_seed_done) return 0;
    const existing = await getAll('media_items');
    if (existing.length > 0) {
      await saveSettings({ auto_seed_done: true });
      return 0;
    }
    const added = await loadDemoSeed();
    await saveSettings({ auto_seed_done: true });
    return added;
  }

  async function removeDemoSeed() {
    let removed = 0;
    for (const s of ['media_items', 'collections', 'notes', 'playlists', 'reminders']) {
      const rows = await getAll(s);
      for (const r of rows) {
        if (r.is_demo) {
          await remove(s, r.id);
          removed++;
        }
      }
    }
    return removed;
  }

  async function clearAllData() {
    for (const s of STORES) {
      if (s === 'settings') continue;
      await clearStore(s);
    }
    await saveSettings({ last_backup_at: null, auto_seed_done: true });
  }

  MV.db = {
    openDB,
    getMode: () => (useMemoryFallback ? 'localStorage' : 'indexeddb'),
    loadReferenceData,
    getRef: () => refData,
    DEFAULT_WIDGETS,
    getAll,
    put,
    putBatch,
    remove,
    getSettings,
    saveSettings,
    logHistory,
    exportBackupJson,
    exportCSV,
    previewImport,
    applyImport,
    loadDemoSeed,
    autoSeedIfFresh,
    removeDemoSeed,
    clearAllData
  };
})();
