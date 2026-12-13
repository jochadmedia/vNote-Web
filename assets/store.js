(function (VN) {
  'use strict';

  var KEY = 'vnote-web-v1';
  var VERSION = 1;
  var DEFAULT_BOOK = 0xFFFFF1F1;

  var NOTE_KEYS = {
    uuid: 1, notebook: 1, type: 1, title: 1, content: 1, color: 1, pinned: 1,
    archived: 1, trashed: 1, locked: 1, lock_hash: 1, lock_salt: 1, shared: 1,
    createdAt: 1, updatedAt: 1, reminderAt: 1, reminderDone: 1, deletedAt: 1,
    sortOrder: 1, tags: 1, checklist: 1, attachments: 1, chapters: 1
  };
  var BOOK_KEYS = { uuid: 1, name: 1, color: 1, createdAt: 1, updatedAt: 1, sortOrder: 1 };
  var ITEM_KEYS = { uuid: 1, text: 1, done: 1, dueAt: 1, sortOrder: 1 };
  var ATT_KEYS = {
    uuid: 1, kind: 1, name: 1, mime: 1, size: 1, duration: 1, width: 1,
    height: 1, ocrText: 1, transcript: 1, sortOrder: 1, sha: 1
  };
  var CH_KEYS = { uuid: 1, title: 1, positionMs: 1, sortOrder: 1 };

  var state = null;
  var listeners = [];
  var saveTimer = 0;

  function now() { return Date.now(); }

  function uuid() {
    if (window.crypto && crypto.randomUUID) {
      try { return crypto.randomUUID(); } catch (e) {}
    }
    var b = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b);
    else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    var h = [];
    for (var j = 0; j < 16; j++) h.push((b[j] + 256).toString(16).slice(1));
    return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' +
      h.slice(6, 8).join('') + '-' + h.slice(8, 10).join('') + '-' + h.slice(10).join('');
  }

  function signed(hex) { return hex | 0; }

  var NOTE_COLORS = [
    0,
    signed(0xFFE53935), signed(0xFFFB8C00), signed(0xFFFDD835), signed(0xFF43A047),
    signed(0xFF00897B), signed(0xFF1E88E5), signed(0xFF8E24AA)
  ];
  var NOTE_COLOR_NAMES = ['default', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple'];
  var BOOK_COLORS = [
    signed(0xFFFFF1F1), signed(0xFFFFF6E5), signed(0xFFEAF7F2),
    signed(0xFFEAF0FF), signed(0xFFF3EDFF), signed(0xFFF2F2F2)
  ];

  function colorCss(value) {
    if (!value) return '';
    return '#' + ((value >>> 0).toString(16).padStart(6, '0').slice(-6));
  }

  function colorName(value) {
    var i = NOTE_COLORS.indexOf(value | 0);
    return i >= 0 ? NOTE_COLOR_NAMES[i] : 'custom';
  }

  function str(v, d) { return typeof v === 'string' ? v : (v == null ? (d || '') : String(v)); }
  function num(v, d) { var n = Number(v); return isFinite(n) ? n : (d || 0); }
  function flag(v) { return v ? 1 : 0; }

  function cleanTags(tags) {
    if (!Array.isArray(tags)) return [];
    var seen = {};
    var out = [];
    tags.forEach(function (t) {
      t = str(t).trim().replace(/^#+/, '').slice(0, 40);
      if (!t) return;
      var k = t.toLowerCase();
      if (seen[k]) return;
      seen[k] = 1;
      out.push(t);
    });
    return out;
  }

  function extraOf(o, known) {
    var extra = {};
    if (!o || typeof o !== 'object') return extra;
    Object.keys(o).forEach(function (k) {
      if (!known[k]) extra[k] = o[k];
    });
    return extra;
  }

  function defaultSettings() {
    return {
      server: '', token: '', user: null, rev: 0, lastSync: 0,
      deviceId: uuid(), deviceName: 'vNote Web'
    };
  }

  function defaultNotebook(name, color) {
    var t = now();
    return {
      id: uuid(), name: name || 'Notes', color: color == null ? DEFAULT_BOOK : color,
      createdAt: t, updatedAt: t, sortOrder: 0, extra: {}
    };
  }

  function freshState() {
    var book = defaultNotebook('Notes', DEFAULT_BOOK);
    return {
      version: VERSION, notebooks: [book], notes: [], tombstones: [],
      settings: defaultSettings(), seeded: false
    };
  }

  function normalizeNote(n) {
    var t = now();
    n = n || {};
    var type = n.type === 'checklist' ? 'checklist' : 'text';
    var checklist = Array.isArray(n.checklist) ? n.checklist.map(function (i, idx) {
      i = i || {};
      return {
        uuid: str(i.uuid) || uuid(), text: str(i.text), done: flag(i.done),
        dueAt: num(i.dueAt), sortOrder: num(i.sortOrder, idx), extra: i.extra || extraOf(i, ITEM_KEYS)
      };
    }) : [];
    var attachments = Array.isArray(n.attachments) ? n.attachments.map(function (a, idx) {
      a = a || {};
      return {
        uuid: str(a.uuid) || uuid(), kind: str(a.kind, 'file'), name: str(a.name),
        mime: str(a.mime), size: num(a.size), duration: num(a.duration),
        width: num(a.width), height: num(a.height), ocrText: str(a.ocrText),
        transcript: str(a.transcript), sortOrder: num(a.sortOrder, idx), sha: str(a.sha),
        extra: a.extra || extraOf(a, ATT_KEYS)
      };
    }) : [];
    var chapters = Array.isArray(n.chapters) ? n.chapters.map(function (c, idx) {
      c = c || {};
      return {
        uuid: str(c.uuid) || uuid(), title: str(c.title), positionMs: num(c.positionMs),
        sortOrder: num(c.sortOrder, idx), extra: c.extra || extraOf(c, CH_KEYS)
      };
    }) : [];
    return {
      id: str(n.id || n.uuid) || uuid(),
      notebookId: str(n.notebookId != null ? n.notebookId : n.notebook),
      type: type,
      title: str(n.title),
      content: type === 'checklist' ? str(n.content) : str(n.content),
      color: num(n.color) | 0,
      pinned: flag(n.pinned), archived: flag(n.archived), trashed: flag(n.trashed),
      locked: flag(n.locked), lockHash: str(n.lockHash != null ? n.lockHash : n.lock_hash),
      lockSalt: str(n.lockSalt != null ? n.lockSalt : n.lock_salt),
      shared: flag(n.shared),
      createdAt: num(n.createdAt, t), updatedAt: num(n.updatedAt, t),
      reminderAt: num(n.reminderAt), reminderDone: flag(n.reminderDone),
      deletedAt: num(n.deletedAt), sortOrder: num(n.sortOrder),
      tags: cleanTags(n.tags), checklist: checklist, attachments: attachments,
      chapters: chapters, extra: n.extra || {}
    };
  }

  function normalizeBook(b) {
    var t = now();
    b = b || {};
    return {
      id: str(b.id || b.uuid) || uuid(),
      name: str(b.name, 'Notebook') || 'Notebook',
      color: num(b.color, DEFAULT_BOOK) | 0,
      createdAt: num(b.createdAt, t), updatedAt: num(b.updatedAt, t),
      sortOrder: num(b.sortOrder), extra: b.extra || {}
    };
  }

  function normalizeTomb(t) {
    t = t || {};
    return { uuid: str(t.uuid), kind: t.kind === 'notebook' ? 'notebook' : 'note', at: num(t.at) };
  }

  function normalizeState(s) {
    s = s || {};
    var out = {
      version: VERSION,
      notebooks: (Array.isArray(s.notebooks) ? s.notebooks : []).map(normalizeBook),
      notes: (Array.isArray(s.notes) ? s.notes : []).map(normalizeNote),
      tombstones: (Array.isArray(s.tombstones) ? s.tombstones : []).map(normalizeTomb).filter(function (t) { return !!t.uuid; }),
      settings: Object.assign(defaultSettings(), s.settings || {}),
      seeded: !!s.seeded
    };
    if (!out.notebooks.length) out.notebooks.push(defaultNotebook());
    var ids = {};
    out.notebooks.forEach(function (b) { ids[b.id] = 1; });
    var fallback = out.notebooks[0].id;
    out.notes.forEach(function (n) { if (!ids[n.notebookId]) n.notebookId = fallback; });
    return out;
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      return normalizeState(parsed);
    } catch (e) {
      try { localStorage.setItem(KEY + '-corrupt-' + now(), localStorage.getItem(KEY) || ''); } catch (e2) {}
      return null;
    }
  }

  function persistNow() {
    if (!state) return false;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      return false;
    }
  }

  function persistSoon() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { saveTimer = 0; persistNow(); }, 180);
  }

  function emit(kind) {
    listeners.slice().forEach(function (fn) {
      try { fn(kind || 'change'); } catch (e) { if (window.console) console.error(e); }
    });
  }

  function changed(kind) {
    persistSoon();
    emit(kind);
  }

  function seed() {
    if (state.seeded || state.notes.length) { state.seeded = true; return; }
    var book = state.notebooks[0];
    var t = now();

    var welcomeMd = [
      '# Welcome to vNote Web',
      '',
      'A local-first notebook that runs in your browser. Everything is stored on this device until you choose to sync.',
      '',
      '## What works',
      '- **Rich text** with headings, lists, links, and inline code',
      '- **Checklists** with due dates and progress',
      '- **Notebooks and tags** for organising',
      '- **Markdown paste** — drop formatted text in and it converts',
      '- **Offline use** once installed as an app',
      '',
      '## Optional sync',
      'Open **Sync & settings** to connect a self-hosted vNote server. Notes merge by update time, and deleting a note leaves a tombstone so it stays deleted on other devices.',
      '',
      '> Your notes are plain data in this browser. Export a backup regularly.'
    ].join('\n');

    var welcome = normalizeNote({
      title: 'Welcome to vNote Web',
      notebookId: book.id,
      content: VN && VN.text ? VN.text.htmlToRt1(VN.text.mdToHtml(welcomeMd)) : welcomeMd,
      color: signed(0xFFFDD835),
      pinned: 1,
      createdAt: t - 5000,
      updatedAt: t - 5000,
      tags: ['welcome', 'guide']
    });

    var tasks = normalizeNote({
      title: 'Try vNote',
      notebookId: book.id,
      type: 'checklist',
      content: 'A short checklist to get comfortable.',
      createdAt: t - 4000,
      updatedAt: t - 4000,
      tags: ['getting-started'],
      checklist: [
        { uuid: uuid(), text: 'Create a notebook or tag', done: 0, dueAt: 0, sortOrder: 0 },
        { uuid: uuid(), text: 'Paste some Markdown into a note', done: 0, dueAt: 0, sortOrder: 1 },
        { uuid: uuid(), text: 'Connect sync or export a backup', done: 0, dueAt: 0, sortOrder: 2 }
      ]
    });

    state.notes.push(welcome, tasks);
    state.seeded = true;
  }

  function init() {
    state = load() || freshState();
    if (!state.settings.deviceId) state.settings.deviceId = uuid();
    seed();
    persistNow();
    return api;
  }

  function bookById(id) {
    for (var i = 0; i < state.notebooks.length; i++) if (state.notebooks[i].id === id) return state.notebooks[i];
    return null;
  }

  function noteById(id) {
    for (var i = 0; i < state.notes.length; i++) if (state.notes[i].id === id) return state.notes[i];
    return null;
  }

  function notesInBook(id) {
    return state.notes.filter(function (n) { return !n.trashed && n.notebookId === id; });
  }

  function defaultBookId() {
    return state.notebooks.length ? state.notebooks[0].id : '';
  }

  function markNote(n, time) {
    n.updatedAt = time || now();
    if (!n.createdAt) n.createdAt = n.updatedAt;
  }

  function createNote(opts) {
    opts = opts || {};
    var type = opts.type === 'checklist' ? 'checklist' : 'text';
    var bookId = opts.notebookId && bookById(opts.notebookId) ? opts.notebookId : defaultBookId();
    var t = now();
    var n = normalizeNote({
      id: uuid(), notebookId: bookId, type: type,
      title: opts.title || '', content: type === 'checklist' ? (opts.content || '') : '',
      createdAt: t, updatedAt: t,
      checklist: type === 'checklist' ? [{ uuid: uuid(), text: '', done: 0, dueAt: 0, sortOrder: 0 }] : []
    });
    state.notes.push(n);
    changed('notes');
    return n;
  }

  function updateNote(id, patch, touch) {
    var n = noteById(id);
    if (!n) return null;
    Object.keys(patch).forEach(function (k) {
      if (k === 'id' || k === 'uuid' || k === 'extra') return;
      n[k] = patch[k];
    });
    if (touch !== false) markNote(n);
    changed('note');
    return n;
  }

  function setNoteHtml(id, html) {
    var n = noteById(id);
    if (!n || n.type !== 'text' || n.locked) return null;
    n.content = VN.text.htmlToRt1(html);
    markNote(n);
    changed('note');
    return n;
  }

  function setNoteTitle(id, title) {
    var n = noteById(id);
    if (!n) return null;
    n.title = str(title).slice(0, 500);
    markNote(n);
    changed('note');
    return n;
  }

  function togglePin(id) {
    var n = noteById(id);
    if (!n) return null;
    n.pinned = n.pinned ? 0 : 1;
    markNote(n);
    changed('note');
    return n;
  }

  function setNoteColor(id, color) {
    var n = noteById(id);
    if (!n) return null;
    n.color = num(color) | 0;
    markNote(n);
    changed('note');
    return n;
  }

  function setNoteTags(id, tags) {
    var n = noteById(id);
    if (!n) return null;
    n.tags = cleanTags(tags);
    markNote(n);
    changed('note');
    return n;
  }

  function addTag(id, tag) {
    var n = noteById(id);
    if (!n) return null;
    var t = str(tag).trim().replace(/^#+/, '').slice(0, 40);
    if (!t) return n;
    var exists = n.tags.some(function (x) { return x.toLowerCase() === t.toLowerCase(); });
    if (!exists) n.tags.push(t);
    markNote(n);
    changed('note');
    return n;
  }

  function removeTag(id, tag) {
    var n = noteById(id);
    if (!n) return null;
    var t = str(tag).toLowerCase();
    n.tags = n.tags.filter(function (x) { return x.toLowerCase() !== t; });
    markNote(n);
    changed('note');
    return n;
  }

  function addCheckItem(id, text) {
    var n = noteById(id);
    if (!n) return null;
    var order = n.checklist.length ? n.checklist[n.checklist.length - 1].sortOrder + 1 : 0;
    n.checklist.push({
      uuid: uuid(), text: str(text), done: 0, dueAt: 0, sortOrder: order, extra: {}
    });
    markNote(n);
    changed('note');
    return n.checklist[n.checklist.length - 1];
  }

  function updateCheckItem(id, itemId, patch) {
    var n = noteById(id);
    if (!n) return null;
    for (var i = 0; i < n.checklist.length; i++) {
      var it = n.checklist[i];
      if (it.uuid !== itemId) continue;
      if ('text' in patch) it.text = str(patch.text);
      if ('done' in patch) it.done = flag(patch.done);
      if ('dueAt' in patch) it.dueAt = num(patch.dueAt);
      if ('sortOrder' in patch) it.sortOrder = num(patch.sortOrder);
      markNote(n);
      changed('note');
      return it;
    }
    return null;
  }

  function toggleCheckItem(id, itemId) {
    var n = noteById(id);
    if (!n) return null;
    for (var i = 0; i < n.checklist.length; i++) {
      if (n.checklist[i].uuid === itemId) {
        n.checklist[i].done = n.checklist[i].done ? 0 : 1;
        markNote(n);
        changed('note');
        return n.checklist[i];
      }
    }
    return null;
  }

  function removeCheckItem(id, itemId) {
    var n = noteById(id);
    if (!n) return null;
    n.checklist = n.checklist.filter(function (it) { return it.uuid !== itemId; });
    markNote(n);
    changed('note');
    return n;
  }

  function addNotebook(name, color) {
    var t = now();
    var order = state.notebooks.length ? state.notebooks[state.notebooks.length - 1].sortOrder + 1 : 0;
    var b = normalizeBook({
      id: uuid(), name: str(name, 'Notebook') || 'Notebook',
      color: color == null ? BOOK_COLORS[state.notebooks.length % BOOK_COLORS.length] : color,
      createdAt: t, updatedAt: t, sortOrder: order
    });
    state.notebooks.push(b);
    changed('notebooks');
    return b;
  }

  function updateNotebook(id, patch) {
    var b = bookById(id);
    if (!b) return null;
    if ('name' in patch) b.name = str(patch.name, b.name).trim() || b.name;
    if ('color' in patch) b.color = num(patch.color, b.color) | 0;
    b.updatedAt = now();
    changed('notebooks');
    return b;
  }

  function deleteNotebook(id) {
    if (state.notebooks.length <= 1) return { ok: false, error: 'Keep at least one notebook.' };
    var b = bookById(id);
    if (!b) return { ok: false, error: 'Notebook not found.' };
    var fallback = state.notebooks.filter(function (x) { return x.id !== id; })[0];
    var moved = 0;
    state.notes.forEach(function (n) {
      if (n.notebookId === id) { n.notebookId = fallback.id; markNote(n); moved++; }
    });
    state.notebooks = state.notebooks.filter(function (x) { return x.id !== id; });
    state.tombstones.push({ uuid: id, kind: 'notebook', at: now() });
    changed('notebooks');
    return { ok: true, moved: moved };
  }

  function trashNote(id) {
    var n = noteById(id);
    if (!n) return null;
    var t = now();
    n.trashed = 1;
    n.deletedAt = t;
    n.updatedAt = t;
    changed('notes');
    return n;
  }

  function restoreNote(id) {
    var n = noteById(id);
    if (!n) return null;
    n.trashed = 0;
    n.deletedAt = 0;
    markNote(n);
    changed('notes');
    return n;
  }

  function purgeNote(id) {
    var n = noteById(id);
    if (!n) return null;
    var t = now();
    state.notes = state.notes.filter(function (x) { return x.id !== id; });
    state.tombstones = state.tombstones.filter(function (x) { return !(x.uuid === id && x.kind === 'note'); });
    state.tombstones.push({ uuid: id, kind: 'note', at: t });
    changed('notes');
    return n;
  }

  function emptyTrash() {
    var removed = state.notes.filter(function (n) { return n.trashed; });
    if (!removed.length) return 0;
    var t = now();
    removed.forEach(function (n) {
      state.tombstones = state.tombstones.filter(function (x) { return !(x.uuid === n.id && x.kind === 'note'); });
      state.tombstones.push({ uuid: n.id, kind: 'note', at: t });
    });
    var ids = {};
    removed.forEach(function (n) { ids[n.id] = 1; });
    state.notes = state.notes.filter(function (n) { return !ids[n.id]; });
    changed('notes');
    return removed.length;
  }

  function notePlain(n) {
    if (!n) return '';
    if (n.type === 'checklist') {
      return n.checklist.map(function (i) { return i.text; }).join(' ');
    }
    try {
      var html = VN.text.storedToHtml(n.content);
      return VN.text.htmlToPlain(html).replace(/\s+/g, ' ').trim();
    } catch (e) {
      return str(n.content);
    }
  }

  function noteHtml(n) {
    if (!n) return '';
    if (n.type === 'checklist') {
      return '<ul>' + n.checklist.map(function (i) {
        return '<li>' + VN.text.esc((i.done ? '☑ ' : '☐ ') + i.text) + '</li>';
      }).join('') + '</ul>';
    }
    try { return VN.text.storedToHtml(n.content); } catch (e) { return VN.text.plainToHtml(n.content); }
  }

  function noteExcerpt(n, len) {
    var text = notePlain(n);
    if (n.title) {
      var t = n.title.toLowerCase();
      if (text.toLowerCase().indexOf(t) === 0) text = text.slice(n.title.length).trim();
    }
    len = len || 150;
    return text.length > len ? text.slice(0, len - 1).trimEnd() + '…' : text;
  }

  function noteStats(n) {
    if (!n) return { words: 0, chars: 0, checks: 0, done: 0 };
    if (n.type === 'checklist') {
      var done = n.checklist.filter(function (i) { return i.done; }).length;
      var chars = n.checklist.reduce(function (s, i) { return s + i.text.length; }, 0);
      return { words: n.checklist.length, chars: chars, checks: n.checklist.length, done: done };
    }
    var text = notePlain(n);
    var words = text ? text.split(/\s+/).filter(Boolean).length : 0;
    return { words: words, chars: text.length, checks: 0, done: 0 };
  }

  function query(opts) {
    opts = opts || {};
    var view = opts.view || 'all';
    var q = str(opts.q).trim().toLowerCase();
    var bookId = opts.notebookId || '';
    var tag = str(opts.tag).toLowerCase();
    var out = state.notes.filter(function (n) {
      if (view === 'trash') { if (!n.trashed) return false; }
      else {
        if (n.trashed) return false;
        if (view === 'tasks' && n.type !== 'checklist') return false;
      }
      if (bookId && n.notebookId !== bookId) return false;
      if (tag && !n.tags.some(function (t) { return t.toLowerCase() === tag; })) return false;
      if (q) {
        var hay = (n.title + ' ' + notePlain(n) + ' ' + n.tags.join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    out.sort(function (a, b) {
      if (a.pinned !== b.pinned) return b.pinned - a.pinned;
      var at = Math.max(a.updatedAt, a.createdAt, a.deletedAt);
      var bt = Math.max(b.updatedAt, b.createdAt, b.deletedAt);
      if (at !== bt) return bt - at;
      return a.title.localeCompare(b.title);
    });
    return out;
  }

  function counts() {
    var openTasks = 0;
    var all = 0;
    var trash = 0;
    state.notes.forEach(function (n) {
      if (n.trashed) { trash++; return; }
      all++;
      if (n.type === 'checklist') {
        n.checklist.forEach(function (i) { if (!i.done) openTasks++; });
      }
    });
    var books = state.notebooks.map(function (b) {
      return { id: b.id, count: state.notes.filter(function (n) { return !n.trashed && n.notebookId === b.id; }).length };
    });
    var tagMap = {};
    state.notes.forEach(function (n) {
      if (n.trashed) return;
      n.tags.forEach(function (t) {
        var k = t.toLowerCase();
        if (!tagMap[k]) tagMap[k] = { name: t, count: 0 };
        tagMap[k].count++;
      });
    });
    var tags = Object.keys(tagMap).map(function (k) { return tagMap[k]; });
    tags.sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); });
    return { all: all, tasks: openTasks, trash: trash, notebooks: books, tags: tags };
  }

  function openTasks() {
    var out = [];
    state.notes.forEach(function (n) {
      if (n.trashed || n.type !== 'checklist') return;
      n.checklist.forEach(function (i) {
        if (!i.done) out.push({ note: n, item: i });
      });
    });
    out.sort(function (a, b) {
      if (a.item.dueAt && b.item.dueAt) return a.item.dueAt - b.item.dueAt;
      if (a.item.dueAt) return -1;
      if (b.item.dueAt) return 1;
      return Math.max(b.note.updatedAt, b.note.createdAt) - Math.max(a.note.updatedAt, a.note.createdAt);
    });
    return out;
  }

  function noteSnapshot(n) {
    var o = Object.assign({}, n.extra || {});
    o.uuid = n.id;
    o.notebook = n.notebookId || '';
    o.type = n.type;
    o.title = n.title;
    o.content = n.content;
    o.color = n.color | 0;
    o.pinned = n.pinned ? 1 : 0;
    o.archived = n.archived ? 1 : 0;
    o.trashed = n.trashed ? 1 : 0;
    o.locked = n.locked ? 1 : 0;
    o.lock_hash = n.lockHash || '';
    o.lock_salt = n.lockSalt || '';
    o.shared = n.shared ? 1 : 0;
    o.createdAt = n.createdAt;
    o.updatedAt = n.updatedAt;
    o.reminderAt = n.reminderAt;
    o.reminderDone = n.reminderDone ? 1 : 0;
    o.deletedAt = n.deletedAt;
    o.sortOrder = n.sortOrder;
    o.tags = n.tags.slice();
    o.checklist = n.checklist.map(function (i) {
      return Object.assign({}, i.extra || {}, {
        uuid: i.uuid, text: i.text, done: i.done ? 1 : 0,
        dueAt: i.dueAt, sortOrder: i.sortOrder
      });
    });
    o.attachments = n.attachments.map(function (a) {
      return Object.assign({}, a.extra || {}, {
        uuid: a.uuid, kind: a.kind, name: a.name, mime: a.mime, size: a.size,
        duration: a.duration, width: a.width, height: a.height,
        ocrText: a.ocrText, transcript: a.transcript, sortOrder: a.sortOrder, sha: a.sha
      });
    });
    o.chapters = n.chapters.map(function (c) {
      return Object.assign({}, c.extra || {}, {
        uuid: c.uuid, title: c.title, positionMs: c.positionMs, sortOrder: c.sortOrder
      });
    });
    return o;
  }

  function bookSnapshot(b) {
    return Object.assign({}, b.extra || {}, {
      uuid: b.id, name: b.name, color: b.color | 0,
      createdAt: b.createdAt, updatedAt: b.updatedAt, sortOrder: b.sortOrder
    });
  }

  function toSnapshot() {
    return {
      schema: 1,
      device: state.settings.deviceId || '',
      deviceName: state.settings.deviceName || 'vNote Web',
      generatedAt: now(),
      notebooks: state.notebooks.map(bookSnapshot),
      notes: state.notes.map(noteSnapshot),
      tombstones: state.tombstones.map(function (t) {
        return { uuid: t.uuid, kind: t.kind || 'note', at: t.at || 0 };
      })
    };
  }

  function noteFromRemote(j) {
    j = j || {};
    var n = normalizeNote({
      id: str(j.uuid),
      notebookId: str(j.notebook),
      type: j.type,
      title: j.title,
      content: j.content,
      color: j.color,
      pinned: j.pinned,
      archived: j.archived,
      trashed: j.trashed,
      locked: j.locked,
      lockHash: j.lock_hash,
      lockSalt: j.lock_salt,
      shared: j.shared,
      createdAt: j.createdAt,
      updatedAt: j.updatedAt,
      reminderAt: j.reminderAt,
      reminderDone: j.reminderDone,
      deletedAt: j.deletedAt,
      sortOrder: j.sortOrder,
      tags: j.tags,
      checklist: (Array.isArray(j.checklist) ? j.checklist : []).map(function (i, idx) {
        i = i || {};
        return {
          uuid: str(i.uuid) || uuid(), text: str(i.text), done: flag(i.done),
          dueAt: num(i.dueAt), sortOrder: num(i.sortOrder, idx), extra: extraOf(i, ITEM_KEYS)
        };
      }),
      attachments: (Array.isArray(j.attachments) ? j.attachments : []).map(function (a, idx) {
        a = a || {};
        return {
          uuid: str(a.uuid) || uuid(), kind: str(a.kind, 'file'), name: str(a.name),
          mime: str(a.mime), size: num(a.size), duration: num(a.duration),
          width: num(a.width), height: num(a.height), ocrText: str(a.ocrText),
          transcript: str(a.transcript), sortOrder: num(a.sortOrder, idx), sha: str(a.sha),
          extra: extraOf(a, ATT_KEYS)
        };
      }),
      chapters: (Array.isArray(j.chapters) ? j.chapters : []).map(function (c, idx) {
        c = c || {};
        return {
          uuid: str(c.uuid) || uuid(), title: str(c.title), positionMs: num(c.positionMs),
          sortOrder: num(c.sortOrder, idx), extra: extraOf(c, CH_KEYS)
        };
      }),
      extra: extraOf(j, NOTE_KEYS)
    });
    return n;
  }

  function bookFromRemote(j) {
    j = j || {};
    return normalizeBook({
      id: str(j.uuid), name: j.name, color: j.color,
      createdAt: j.createdAt, updatedAt: j.updatedAt, sortOrder: j.sortOrder,
      extra: extraOf(j, BOOK_KEYS)
    });
  }

  function noteTime(o) {
    if (!o) return 0;
    return Math.max(num(o.updatedAt), num(o.createdAt), num(o.deletedAt));
  }

  function indexBy(arr, key) {
    var m = {};
    (arr || []).forEach(function (o) {
      if (!o) return;
      var u = str(o[key || 'uuid']);
      if (u) m[u] = o;
    });
    return m;
  }

  function collectTombstones(arr, notes, books) {
    (arr || []).forEach(function (t) {
      if (!t) return;
      var u = str(t.uuid);
      if (!u) return;
      var at = num(t.at);
      var into = t.kind === 'notebook' ? books : notes;
      if (!into[u] || at > into[u]) into[u] = at;
    });
  }

  function mergeSnapshots(local, remote) {
    local = local || {};
    remote = remote || {};
    var out = {
      schema: 1,
      device: str(local.device || remote.device),
      deviceName: str(local.deviceName || remote.deviceName, 'vNote Web'),
      generatedAt: now(),
      notebooks: [], notes: [], tombstones: []
    };
    var tombNotes = {};
    var tombBooks = {};
    collectTombstones(local.tombstones, tombNotes, tombBooks);
    collectTombstones(remote.tombstones, tombNotes, tombBooks);

    var lnb = indexBy(local.notebooks);
    var rnb = indexBy(remote.notebooks);
    var seen = {};
    Object.keys(lnb).concat(Object.keys(rnb)).forEach(function (k) {
      if (seen[k]) return;
      seen[k] = 1;
      var a = lnb[k];
      var b = rnb[k];
      var pick = !a ? b : (!b ? a : (num(b.updatedAt) > num(a.updatedAt) ? b : a));
      if (!pick) return;
      var at = tombBooks[k];
      if (at != null && at > num(pick.updatedAt)) return;
      if (at != null) delete tombBooks[k];
      out.notebooks.push(pick);
    });

    var ln = indexBy(local.notes);
    var rn = indexBy(remote.notes);
    seen = {};
    Object.keys(ln).concat(Object.keys(rn)).forEach(function (k) {
      if (seen[k]) return;
      seen[k] = 1;
      var a = ln[k];
      var b = rn[k];
      var pick = !a ? b : (!b ? a : (noteTime(b) > noteTime(a) ? b : a));
      if (!pick) return;
      var at = tombNotes[k];
      if (at != null && at > noteTime(pick)) return;
      if (at != null) delete tombNotes[k];
      out.notes.push(pick);
    });

    Object.keys(tombNotes).forEach(function (u) {
      out.tombstones.push({ uuid: u, kind: 'note', at: tombNotes[u] });
    });
    Object.keys(tombBooks).forEach(function (u) {
      out.tombstones.push({ uuid: u, kind: 'notebook', at: tombBooks[u] });
    });
    return out;
  }

  function applySnapshot(snapshot) {
    snapshot = snapshot || {};
    var next = normalizeState({
      notebooks: (Array.isArray(snapshot.notebooks) ? snapshot.notebooks : []).map(bookFromRemote),
      notes: (Array.isArray(snapshot.notes) ? snapshot.notes : []).map(noteFromRemote),
      tombstones: (Array.isArray(snapshot.tombstones) ? snapshot.tombstones : []).map(normalizeTomb),
      settings: state.settings,
      seeded: true
    });
    state.notebooks = next.notebooks;
    state.notes = next.notes;
    state.tombstones = next.tombstones;
    state.seeded = true;
    changed('sync');
    return state;
  }

  function mergeRemote(remoteSnapshot) {
    var local = toSnapshot();
    var merged = mergeSnapshots(local, remoteSnapshot);
    applySnapshot(merged);
    return merged;
  }

  function importSnapshot(snapshot) {
    if (!snapshot || (!Array.isArray(snapshot.notes) && !Array.isArray(snapshot.notebooks))) {
      throw new Error('Not a vNote backup.');
    }
    var remote = {
      schema: 1, device: str(snapshot.device), deviceName: str(snapshot.deviceName),
      notebooks: Array.isArray(snapshot.notebooks) ? snapshot.notebooks : [],
      notes: Array.isArray(snapshot.notes) ? snapshot.notes : [],
      tombstones: Array.isArray(snapshot.tombstones) ? snapshot.tombstones : []
    };
    if (!remote.notebooks.length) {
      var ids = {};
      remote.notes.forEach(function (n) { if (n && n.notebook) ids[n.notebook] = 1; });
      Object.keys(ids).forEach(function (id) {
        remote.notebooks.push({ uuid: id, name: 'Imported', color: DEFAULT_BOOK, createdAt: now(), updatedAt: now(), sortOrder: 0 });
      });
    }
    var merged = mergeSnapshots(toSnapshot(), remote);
    applySnapshot(merged);
    return merged;
  }

  function exportBackup() {
    var snapshot = toSnapshot();
    snapshot.app = 'vNote Web';
    snapshot.version = VERSION;
    snapshot.exportedAt = now();
    return snapshot;
  }

  function settings(patch) {
    if (!patch) return state.settings;
    Object.keys(patch).forEach(function (k) { state.settings[k] = patch[k]; });
    changed('settings');
    return state.settings;
  }

  function clearAuth() {
    state.settings.token = '';
    state.settings.user = null;
    state.settings.rev = 0;
    changed('settings');
  }

  function replaceAll(nextState) {
    state = normalizeState(nextState);
    changed('all');
    return state;
  }

  var api = {
    KEY: KEY,
    VERSION: VERSION,
    NOTE_COLORS: NOTE_COLORS,
    NOTE_COLOR_NAMES: NOTE_COLOR_NAMES,
    BOOK_COLORS: BOOK_COLORS,
    colorCss: colorCss,
    colorName: colorName,
    init: init,
    get state() { return state; },
    subscribe: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (x) { return x !== fn; }); }; },
    persistNow: persistNow,
    bookById: bookById,
    noteById: noteById,
    notesInBook: notesInBook,
    defaultBookId: defaultBookId,
    createNote: createNote,
    updateNote: updateNote,
    setNoteHtml: setNoteHtml,
    setNoteTitle: setNoteTitle,
    togglePin: togglePin,
    setNoteColor: setNoteColor,
    setNoteTags: setNoteTags,
    addTag: addTag,
    removeTag: removeTag,
    addCheckItem: addCheckItem,
    updateCheckItem: updateCheckItem,
    toggleCheckItem: toggleCheckItem,
    removeCheckItem: removeCheckItem,
    addNotebook: addNotebook,
    updateNotebook: updateNotebook,
    deleteNotebook: deleteNotebook,
    trashNote: trashNote,
    restoreNote: restoreNote,
    purgeNote: purgeNote,
    emptyTrash: emptyTrash,
    notePlain: notePlain,
    noteHtml: noteHtml,
    noteExcerpt: noteExcerpt,
    noteStats: noteStats,
    query: query,
    counts: counts,
    openTasks: openTasks,
    toSnapshot: toSnapshot,
    mergeSnapshots: mergeSnapshots,
    mergeRemote: mergeRemote,
    applySnapshot: applySnapshot,
    importSnapshot: importSnapshot,
    exportBackup: exportBackup,
    settings: settings,
    clearAuth: clearAuth,
    replaceAll: replaceAll,
    newUuid: uuid
  };

  VN.store = api;
})(window.VN = window.VN || {});
