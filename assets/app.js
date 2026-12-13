(function () {
  'use strict';

  var TS = window.VN && window.VN.text;
  var S = window.VN && window.VN.store;

  function $(id) { return document.getElementById(id); }

  if (!TS || !S) {
    var root = $('app');
    if (root) {
      root.innerHTML = '<div style="padding:40px;font:15px system-ui;color:#b3261e">Could not load the vNote modules. Check that assets/text.js and assets/store.js load before assets/app.js.</div>';
    }
    return;
  }

  var ui = { view: 'all', bookId: '', tag: '', currentId: '', q: '' };
  var els = {};
  var saveTimer = 0;
  var titleTimer = 0;
  var saveHideTimer = 0;
  var dirtyHtml = null;
  var dirtyTitle = false;
  var syncInFlight = false;
  var searchTimer = 0;

  function closest(node, sel) {
    if (!node || node.nodeType !== 1) return null;
    return node.closest ? node.closest(sel) : null;
  }

  function show(el, on) { if (el) el.hidden = !on; }

  function boot() {
    els = {
      sidebar: $('sidebar'), scrim: $('scrim'), editorPane: $('editorPane'),
      nav: $('nav'), notebooks: $('notebooks'), tagCloud: $('tagCloud'),
      syncLabel: $('syncLabel'), countAll: $('countAll'), countTasks: $('countTasks'), countTrash: $('countTrash'),
      viewTitle: $('viewTitle'), viewSub: $('viewSub'), search: $('search'),
      noteList: $('noteList'), emptyList: $('emptyList'),
      noSelection: $('noSelection'), editor: $('editor'), editorBack: $('editorBack'),
      notebookChip: $('notebookChip'), notebookChipText: $('notebookChipText'),
      saveState: $('saveState'), pinBtn: $('pinBtn'), colorBtn: $('colorBtn'), colorDot: $('colorDot'),
      moreBtn: $('moreBtn'), noteTitle: $('noteTitle'), noteMeta: $('noteMeta'),
      formatBar: $('formatBar'), content: $('content'), checklist: $('checklist'),
      checkItems: $('checkItems'), addCheck: $('addCheck'), noteTags: $('noteTags'), addTag: $('addTag'),
      wordCount: $('wordCount'), exportNote: $('exportNote'), trashNote: $('trashNote'), trashLabel: $('trashLabel'),
      popover: $('popover'), modal: $('modal'), modalTitle: $('modalTitle'),
      modalBody: $('modalBody'), modalFoot: $('modalFoot'), toast: $('toast'), hiddenFile: $('hiddenFile')
    };

    S.init();
    S.subscribe(onStoreChange);
    bind();
    renderAll();
    updateSyncLabel();

    if (S.settings().server && S.settings().token) {
      setTimeout(function () { syncNow(false); }, 700);
    }
    window.setInterval(function () {
      if (!document.hidden && S.settings().token) syncNow(false);
    }, 300000);

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }

  function onStoreChange(kind) {
    renderSidebar();
    renderList();
    if (kind === 'settings') { updateSyncLabel(); return; }
    if (!ui.currentId) return;
    var n = S.noteById(ui.currentId);
    if (!n) { closeEditor(); return; }
    if (kind === 'sync' || kind === 'all') { loadEditor(); return; }
    updateEditorChrome(n);
  }

  function renderAll() {
    renderSidebar();
    renderList();
  }

  function relTime(ms) {
    if (!ms) return '';
    var diff = Date.now() - ms;
    if (diff < 0) diff = 0;
    if (diff < 45000) return 'just now';
    if (diff < 3600000) return Math.max(1, Math.round(diff / 60000)) + 'm ago';
    if (diff < 86400000) return Math.round(diff / 3600000) + 'h ago';
    if (diff < 604800000) return Math.round(diff / 86400000) + 'd ago';
    return fmtDate(ms);
  }

  function fmtDate(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    var now = new Date();
    var opts = { month: 'short', day: 'numeric' };
    if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString(undefined, opts);
  }

  function fmtDateTime(ms) {
    if (!ms) return 'never';
    return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function fmtDue(ms) { return fmtDate(ms); }

  function startOfToday() {
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function isLate(ms) { return ms > 0 && ms < startOfToday(); }

  function dateInputValue(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function parseDateInput(v) {
    if (!v) return 0;
    var p = v.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function renderSidebar() {
    var c = S.counts();
    els.countAll.textContent = c.all ? String(c.all) : '';
    els.countTasks.textContent = c.tasks ? String(c.tasks) : '';
    els.countTrash.textContent = c.trash ? String(c.trash) : '';

    Array.prototype.forEach.call(els.nav.querySelectorAll('[data-view]'), function (b) {
      b.classList.toggle('active', ui.view === b.getAttribute('data-view'));
    });

    var books = S.state.notebooks.slice().sort(function (a, b) {
      return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
    });
    els.notebooks.innerHTML = books.map(function (b) {
      var n = c.notebooks.filter(function (x) { return x.id === b.id; })[0];
      var color = S.colorCss(b.color) || 'var(--line)';
      return '<button class="book-item' + (ui.bookId === b.id ? ' active' : '') + '" data-book="' + b.id + '">' +
        '<i class="book-dot" style="background:' + color + '"></i>' +
        '<span>' + TS.esc(b.name) + '</span>' +
        '<b>' + (n ? n.count : 0) + '</b></button>';
    }).join('');

    els.tagCloud.innerHTML = c.tags.map(function (t) {
      var active = ui.tag && ui.tag.toLowerCase() === t.name.toLowerCase();
      return '<button class="tag-pill' + (active ? ' active' : '') + '" data-tag="' + TS.esc(t.name) + '">#' + TS.esc(t.name) + ' <b>' + t.count + '</b></button>';
    }).join('');
  }

  function cardHtml(n) {
    var color = S.colorCss(n.color);
    var stat = S.noteStats(n);
    var tags = n.tags.slice(0, 3);
    var foot = '';
    var extra = '';
    if (stat.checks) {
      var pct = Math.round(stat.done * 100 / stat.checks);
      foot += '<span class="progress"><span class="bar"><i style="width:' + pct + '%"></i></span>' + stat.done + '/' + stat.checks + '</span>';
    }
    if (tags.length) {
      extra = '<div class="tags-mini">' + tags.map(function (t) { return '<span>#' + TS.esc(t) + '</span>'; }).join('') + '</div>';
    }
    var timeVal = n.trashed ? n.deletedAt : n.updatedAt;
    var excerpt = S.noteExcerpt(n, 100);
    return '<article class="note-card' + (n.id === ui.currentId ? ' active' : '') + '" data-open="' + n.id + '" role="listitem" tabindex="0" style="--stripe:' + (color || 'transparent') + '">' +
      '<div class="stripe"></div>' +
      '<div class="note-card-main">' +
      '<div class="note-card-top">' +
      '<div class="note-card-title">' + TS.esc(n.title || 'Untitled') + '</div>' +
      (n.pinned ? '<svg class="pinmark"><use href="#i-pin"/></svg>' : '') +
      '<time>' + relTime(timeVal) + '</time>' +
      '</div>' +
      '<div class="note-card-preview">' + TS.esc(excerpt || 'No additional text') + '</div>' +
      '<div class="note-card-foot">' + foot + extra + '</div>' +
      '</div></article>';
  }

  function taskCardHtml(r) {
    var n = r.note, it = r.item;
    var color = S.colorCss(n.color);
    var due = it.dueAt ? '<time class="' + (isLate(it.dueAt) ? 'late' : '') + '">' + fmtDue(it.dueAt) + '</time>' : '';
    var tags = n.tags.slice(0, 2).map(function (t) { return '<span>#' + TS.esc(t) + '</span>'; }).join('');
    return '<article class="note-card task-card' + (n.id === ui.currentId ? ' active' : '') + '" data-open="' + n.id + '" tabindex="0" style="--stripe:' + (color || 'transparent') + '">' +
      '<div class="stripe"></div>' +
      '<button class="icon-btn" data-toggle-task="' + it.uuid + '" data-note="' + n.id + '" title="Mark done" aria-label="Mark done"><svg><use href="#i-check"/></svg></button>' +
      '<div class="note-card-main">' +
      '<div class="note-card-top">' +
      '<div class="note-card-title">' + TS.esc(it.text || 'Untitled task') + '</div>' + due +
      '</div>' +
      '<div class="note-card-preview">' + TS.esc(n.title || 'Untitled') + '</div>' +
      '<div class="note-card-foot">' + (tags ? '<div class="tags-mini">' + tags + '</div>' : '') + '</div>' +
      '</div></article>';
  }

  function filteredTasks() {
    var q = (ui.q || '').toLowerCase();
    var tag = (ui.tag || '').toLowerCase();
    return S.openTasks().filter(function (r) {
      if (ui.bookId && r.note.notebookId !== ui.bookId) return false;
      if (tag && !r.note.tags.some(function (t) { return t.toLowerCase() === tag; })) return false;
      if (q) {
        var hay = (r.item.text + ' ' + r.note.title + ' ' + r.note.tags.join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function renderList() {
    var book = ui.bookId ? S.bookById(ui.bookId) : null;
    var title = 'All notes';
    if (ui.view === 'tasks') title = 'Tasks';
    else if (ui.view === 'trash') title = 'Trash';
    else if (book) title = book.name;
    if (ui.tag) title = (book ? book.name + ' · ' : '') + '#' + ui.tag;
    els.viewTitle.textContent = title;

    var items, html;
    if (ui.view === 'tasks') {
      items = filteredTasks();
      html = items.map(taskCardHtml).join('');
      els.viewSub.textContent = items.length + (items.length === 1 ? ' open task' : ' open tasks');
    } else {
      items = S.query({ view: ui.view, notebookId: ui.bookId, tag: ui.tag, q: ui.q });
      html = items.map(cardHtml).join('');
      els.viewSub.textContent = items.length + (items.length === 1 ? ' note' : ' notes') +
        (ui.q ? ' matching “' + ui.q + '”' : '');
    }

    els.noteList.innerHTML = html;
    var empty = items.length === 0;
    show(els.noteList, !empty);
    show(els.emptyList, empty);
    if (empty) renderEmptyState();
  }

  function renderEmptyState() {
    var h2 = els.emptyList.querySelector('h2');
    var p = els.emptyList.querySelector('p');
    var btn = els.emptyList.querySelector('[data-action="new"]');
    var showBtn = false;
    if (ui.view === 'trash') {
      h2.textContent = 'Trash is empty';
      p.textContent = 'Notes you delete will appear here.';
    } else if (ui.view === 'tasks') {
      h2.textContent = 'All caught up';
      p.textContent = 'Open checklist items appear here.';
    } else if (ui.q || ui.bookId || ui.tag) {
      h2.textContent = 'No matches';
      p.textContent = 'Try a different search or filter.';
    } else {
      h2.textContent = 'Nothing here yet';
      p.textContent = 'Create a note or import a Markdown file.';
      showBtn = true;
    }
    show(btn, showBtn);
  }

  function openNote(id) {
    if (!id || id === ui.currentId) return;
    flushSave();
    ui.currentId = id;
    loadEditor();
    renderList();
    renderSidebar();
    closeSidebar();
  }

  function loadEditor() {
    var n = ui.currentId ? S.noteById(ui.currentId) : null;
    if (!n) { closeEditor(); return; }
    els.noSelection.hidden = true;
    els.editor.hidden = false;
    els.editorPane.classList.add('open');
    els.noteTitle.value = n.title || '';
    var ro = !!(n.locked || n.trashed);
    els.noteTitle.readOnly = ro;
    if (n.type === 'checklist') {
      els.content.hidden = true;
      els.formatBar.hidden = true;
      els.checklist.hidden = false;
      els.content.innerHTML = '';
      els.content.contentEditable = 'false';
      renderChecklist(n);
    } else {
      els.checklist.hidden = true;
      els.content.hidden = false;
      els.formatBar.hidden = ro;
      els.content.contentEditable = ro ? 'false' : 'true';
      els.content.innerHTML = S.noteHtml(n);
    }
    renderTags(n);
    updateEditorChrome(n);
    dirtyTitle = false;
    dirtyHtml = null;
    els.saveState.textContent = '';
  }

  function closeEditor() {
    flushSave();
    ui.currentId = '';
    els.editor.hidden = true;
    els.noSelection.hidden = false;
    els.editorPane.classList.remove('open');
    renderList();
    renderSidebar();
  }

  function updateEditorChrome(n) {
    if (!n || n.id !== ui.currentId) return;
    var book = S.bookById(n.notebookId);
    els.notebookChipText.textContent = book ? book.name : 'No notebook';
    var css = S.colorCss(n.color);
    els.colorDot.style.background = css || 'transparent';
    els.colorDot.style.backgroundImage = css ? 'none' : 'repeating-linear-gradient(45deg,#fff,#fff 3px,#ddd 3px,#ddd 4px)';
    els.pinBtn.classList.toggle('active', !!n.pinned);
    els.noteMeta.textContent = (n.locked ? 'Locked · ' : '') + (n.type === 'checklist' ? 'Checklist' : 'Note') + ' · ' + relTime(n.updatedAt);
    var stat = S.noteStats(n);
    els.wordCount.textContent = n.type === 'checklist'
      ? stat.done + '/' + stat.checks + ' done'
      : stat.words + (stat.words === 1 ? ' word' : ' words');
    els.trashLabel.textContent = n.trashed ? 'Restore' : 'Trash';
    var locked = !!(n.locked || n.trashed);
    els.addTag.hidden = locked;
    els.addCheck.hidden = locked;
    show(els.exportNote, true);
    show(els.addCheck, n.type === 'checklist' && !locked);
  }

  function canEdit(n) { return !!(n && !n.locked && !n.trashed); }

  function renderTags(n) {
    els.noteTags.innerHTML = n.tags.map(function (t) {
      return '<span class="tag-pill">#' + TS.esc(t) + '<button class="tag-x" data-rmtag="' + TS.esc(t) + '" aria-label="Remove tag">×</button></span>';
    }).join('');
  }

  function renderChecklist(n) {
    var editable = canEdit(n);
    var sorted = n.checklist.slice().sort(function (a, b) { return a.sortOrder - b.sortOrder; });
    els.checkItems.innerHTML = sorted.map(function (it) {
      var late = it.dueAt && !it.done && isLate(it.dueAt);
      return '<div class="check-row' + (it.done ? ' done' : '') + '" data-item="' + it.uuid + '">' +
        '<button class="box" data-check="' + it.uuid + '" aria-label="' + (it.done ? 'Mark not done' : 'Mark done') + '"><svg><use href="#i-check"/></svg></button>' +
        '<div class="txt" contenteditable="' + (editable ? 'true' : 'false') + '" data-item-text="' + it.uuid + '" spellcheck="true">' + TS.esc(it.text) + '</div>' +
        '<button class="due' + (late ? ' late' : '') + '" data-due="' + it.uuid + '">' + (it.dueAt ? fmtDue(it.dueAt) : 'Due') + '</button>' +
        (editable ? '<button class="del" data-del="' + it.uuid + '" aria-label="Delete item"><svg><use href="#i-close"/></svg></button>' : '') +
        '</div>';
    }).join('');
  }

  function currentNote() { return ui.currentId ? S.noteById(ui.currentId) : null; }

  function markSaving() {
    if (!ui.currentId) return;
    els.saveState.textContent = 'Saving…';
    if (saveHideTimer) { clearTimeout(saveHideTimer); saveHideTimer = 0; }
  }

  function markSaved() {
    if (!ui.currentId) return;
    els.saveState.textContent = 'Saved';
    if (saveHideTimer) clearTimeout(saveHideTimer);
    saveHideTimer = setTimeout(function () { els.saveState.textContent = ''; saveHideTimer = 0; }, 1600);
  }

  function commitTitle() {
    if (titleTimer) { clearTimeout(titleTimer); titleTimer = 0; }
    if (!dirtyTitle) return;
    var n = currentNote();
    if (!n) return;
    dirtyTitle = false;
    S.setNoteTitle(n.id, els.noteTitle.value);
    markSaved();
  }

  function commitContent() {
    if (dirtyHtml === null) return;
    var n = currentNote();
    if (!n) return;
    var html = dirtyHtml;
    dirtyHtml = null;
    S.setNoteHtml(n.id, html);
    markSaved();
  }

  function flushSave() {
    commitTitle();
    commitContent();
  }

  function newNote(type) {
    flushSave();
    var n = S.createNote({ notebookId: ui.bookId || S.defaultBookId(), type: type || 'text' });
    if (ui.tag) S.addTag(n.id, ui.tag);
    openNote(n.id);
    setTimeout(function () {
      if (type === 'checklist') {
        var first = els.checkItems.querySelector('[data-item-text]');
        if (first) first.focus();
      } else {
        els.noteTitle.focus();
        els.noteTitle.select();
      }
    }, 30);
  }

  function toast(msg, bad) {
    els.toast.textContent = msg;
    els.toast.classList.toggle('error', !!bad);
    els.toast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.remove('show'); }, 2600);
  }

  function val(id) {
    var el = els.modal.querySelector('#' + id);
    return el ? el.value : '';
  }

  function openModal(opts) {
    var d = els.modal;
    if (!d.dataset.backdrop) {
      d.dataset.backdrop = '1';
      d.addEventListener('click', function (e) { if (e.target === d) d.close(); });
    }
    els.modalTitle.textContent = opts.title || '';
    els.modalBody.innerHTML = typeof opts.body === 'string' ? opts.body : '';
    els.modalFoot.innerHTML = '';
    (opts.buttons || []).forEach(function (b) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn ' + (b.cls || '');
      btn.textContent = b.label;
      btn.addEventListener('click', function () {
        var keep = b.onClick ? b.onClick(d, btn) : false;
        if (keep !== true) d.close();
      });
      els.modalFoot.appendChild(btn);
    });
    if (opts.onOpen) opts.onOpen(d);
    if (!d.open) d.showModal();
    return d;
  }

  function promptText(title, label, value) {
    return new Promise(function (resolve) {
      var result = null;
      var d = openModal({
        title: title,
        body: '<label class="field"><span>' + TS.esc(label) + '</span><input id="promptInput" autocomplete="off" value="' + TS.esc(value || '') + '"></label>',
        buttons: [
          { label: 'Cancel', cls: 'ghost' },
          {
            label: 'Save', cls: 'primary', onClick: function () {
              var i = d.querySelector('#promptInput');
              result = (i.value || '').trim() || null;
            }
          }
        ],
        onOpen: function (d) {
          var i = d.querySelector('#promptInput');
          i.focus();
          i.select();
          i.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
              e.preventDefault();
              result = (i.value || '').trim() || null;
              d.close();
            }
          });
        }
      });
      d.addEventListener('close', function () { resolve(result); }, { once: true });
    });
  }

  function pickDate(current) {
    return new Promise(function (resolve) {
      var result = null;
      var d = openModal({
        title: 'Due date',
        body: '<label class="field"><span>Due date</span><input id="dueInput" type="date" value="' + (current ? dateInputValue(current) : '') + '"></label>',
        buttons: [
          { label: 'Clear', cls: 'ghost', onClick: function () { result = 0; } },
          {
            label: 'Save', cls: 'primary', onClick: function () {
              var v = val('dueInput');
              result = v ? parseDateInput(v) : 0;
            }
          }
        ]
      });
      d.addEventListener('close', function () { resolve(result); }, { once: true });
    });
  }

  function placePopover(anchor) {
    var p = els.popover;
    p.hidden = false;
    var r = anchor.getBoundingClientRect();
    var pr = p.getBoundingClientRect();
    var left = Math.min(window.innerWidth - pr.width - 10, Math.max(10, r.left));
    var top = r.bottom + 6;
    if (top + pr.height > window.innerHeight - 10) top = Math.max(10, r.top - pr.height - 6);
    p.style.left = left + 'px';
    p.style.top = top + 'px';
  }

  function closePopover() {
    els.popover.hidden = true;
    els.popover.innerHTML = '';
  }

  function showColorPopover(anchor, n) {
    var html = '<div class="pop-title">Note colour</div><div class="swatches">';
    S.NOTE_COLORS.forEach(function (c) {
      var css = S.colorCss(c);
      var sel = n.color === (c | 0) ? ' sel' : '';
      html += '<button class="swatch' + sel + (c === 0 ? ' none' : '') + '" data-color="' + c + '"><span' + (css ? ' style="background:' + css + '"' : '') + '></span></button>';
    });
    html += '</div>';
    els.popover.innerHTML = html;
    placePopover(anchor);
    els.popover.querySelectorAll('[data-color]').forEach(function (b) {
      b.addEventListener('click', function () {
        S.setNoteColor(n.id, parseInt(b.getAttribute('data-color'), 10) | 0);
        closePopover();
      });
    });
  }

  function showBookPopover(anchor, n) {
    var books = S.state.notebooks.slice().sort(function (a, b) { return a.sortOrder - b.sortOrder; });
    var html = '<div class="pop-title">Move to notebook</div>';
    books.forEach(function (b) {
      html += '<button class="menu-item" data-book-pick="' + b.id + '">' +
        '<i class="book-dot" style="background:' + (S.colorCss(b.color) || 'var(--line)') + '"></i>' +
        TS.esc(b.name) + (b.id === n.notebookId ? ' ✓' : '') + '</button>';
    });
    html += '<div class="menu-sep"></div><button class="menu-item" data-new-book="1"><svg><use href="#i-plus"/></svg>New notebook</button>';
    els.popover.innerHTML = html;
    placePopover(anchor);
    els.popover.querySelectorAll('[data-book-pick]').forEach(function (b) {
      b.addEventListener('click', function () {
        S.updateNote(n.id, { notebookId: b.getAttribute('data-book-pick') });
        closePopover();
      });
    });
    var nb = els.popover.querySelector('[data-new-book]');
    if (nb) nb.addEventListener('click', function () {
      closePopover();
      promptText('New notebook', 'Name').then(function (name) {
        if (!name) return;
        var b = S.addNotebook(name);
        if (b) S.updateNote(n.id, { notebookId: b.id });
      });
    });
  }

  function duplicateNote(n) {
    var copy = S.createNote({ notebookId: n.notebookId, type: n.type, title: (n.title || 'Untitled') + ' copy' });
    var patch = { content: n.content, color: n.color, tags: n.tags.slice() };
    if (n.type === 'checklist') {
      patch.checklist = n.checklist.map(function (it, i) {
        return { uuid: S.newUuid(), text: it.text, done: it.done, dueAt: it.dueAt, sortOrder: i };
      });
    }
    S.updateNote(copy.id, patch);
    openNote(copy.id);
    toast('Note duplicated');
  }

  function showMorePopover(anchor, n) {
    var html = '<button class="menu-item" data-act="pin"><svg><use href="#i-pin"/></svg>' + (n.pinned ? 'Unpin' : 'Pin') + '</button>' +
      '<button class="menu-item" data-act="duplicate"><svg><use href="#i-note"/></svg>Duplicate</button>' +
      '<button class="menu-item" data-act="export"><svg><use href="#i-export"/></svg>Export Markdown</button>' +
      '<button class="menu-item" data-act="copy"><svg><use href="#i-note"/></svg>Copy plain text</button>' +
      '<div class="menu-sep"></div>';
    if (n.trashed) {
      html += '<button class="menu-item danger" data-act="purge"><svg><use href="#i-trash"/></svg>Delete forever</button>';
    } else {
      html += '<button class="menu-item danger" data-act="trash"><svg><use href="#i-trash"/></svg>Move to trash</button>';
    }
    els.popover.innerHTML = html;
    placePopover(anchor);
    els.popover.querySelectorAll('[data-act]').forEach(function (b) {
      b.addEventListener('click', function () {
        var act = b.getAttribute('data-act');
        closePopover();
        if (act === 'pin') S.togglePin(n.id);
        else if (act === 'duplicate') duplicateNote(n);
        else if (act === 'export') exportNote(n);
        else if (act === 'copy') copyText(S.notePlain(n) || n.title || '');
        else if (act === 'trash') S.trashNote(n.id);
        else if (act === 'restore') S.restoreNote(n.id);
        else if (act === 'purge' && window.confirm('Delete this note forever?')) S.purgeNote(n.id);
      });
    });
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('Copied'); }, function () { toast('Copy failed', true); });
      return;
    }
    var ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('Copied'); } catch (e) { toast('Copy failed', true); }
    ta.remove();
  }

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function safeName(name) {
    return (name || 'note').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'note';
  }

  function noteMarkdown(n) {
    var out = '# ' + (n.title || 'Untitled') + '\n\n';
    if (n.type === 'checklist') {
      n.checklist.slice().sort(function (a, b) { return a.sortOrder - b.sortOrder; }).forEach(function (it) {
        out += '- [' + (it.done ? 'x' : ' ') + '] ' + it.text + (it.dueAt ? ' (due ' + fmtDue(it.dueAt) + ')' : '') + '\n';
      });
    } else {
      out += TS.htmlToMarkdown(TS.storedToHtml(n.content));
    }
    if (n.tags.length) out += '\n\n' + n.tags.map(function (t) { return '#' + t; }).join(' ') + '\n';
    return out;
  }

  function exportNote(n) {
    download(safeName(n.title) + '.md', noteMarkdown(n), 'text/markdown');
  }

  function exportBackup() {
    var snapshot = S.exportBackup();
    download('vnote-backup-' + dateInputValue(Date.now()) + '.json', JSON.stringify(snapshot, null, 2), 'application/json');
    toast('Backup downloaded');
  }

  function storageLine() {
    var raw = '';
    try { raw = localStorage.getItem(S.KEY) || ''; } catch (e) {}
    var kb = raw.length / 1024;
    return kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB stored' : kb.toFixed(1) + ' KB stored';
  }

  function normalizeServer(v) {
    v = (v || '').trim().replace(/\/+$/, '');
    if (!v) return '';
    if (!/^https?:\/\//i.test(v)) {
      if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(v) || /:\d+\b/.test(v)) v = 'http://' + v;
      else v = 'https://' + v;
    }
    return v;
  }

  function http(url, method, body, token) {
    var opts = { method: method, headers: {} };
    if (token) opts.headers.Authorization = 'Bearer ' + token;
    if (body != null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(url, opts).then(function (res) {
      return res.text().then(function (text) {
        var json = null;
        if (text) { try { json = JSON.parse(text); } catch (e) {} }
        return { ok: res.ok, status: res.status, json: json };
      });
    });
  }

  function updateSyncLabel() {
    var st = S.settings();
    els.syncLabel.textContent = st.token
      ? 'Sync · ' + (st.lastSync ? relTime(st.lastSync) : 'ready')
      : 'Sync & settings';
  }

  function syncNow(manual) {
    if (syncInFlight) return;
    var st = S.settings();
    if (!st.server || !st.token) {
      if (manual) toast('Sign in to sync first.');
      return;
    }
    flushSave();
    syncInFlight = true;
    els.syncLabel.textContent = 'Syncing…';
    var attempt = 0;

    function step() {
      attempt++;
      http(st.server + '/v2/snapshot', 'GET', null, st.token).then(function (get) {
        if (get.status === 401) throw new Error('Session expired. Sign in again.');
        if (!get.ok) throw new Error('Sync failed (' + get.status + ')');
        var rev = get.json && typeof get.json.rev === 'number' ? get.json.rev : 0;
        var remote = get.json ? get.json.data : null;
        var merged = S.mergeSnapshots(S.toSnapshot(), remote || null);
        return http(st.server + '/v2/snapshot', 'PUT', { baseRev: rev, data: merged }, st.token).then(function (put) {
          if (put.status === 409) {
            if (attempt < 3) return step();
            throw new Error('Sync conflict — please retry.');
          }
          if (!put.ok) throw new Error('Sync failed (' + put.status + ')');
          S.applySnapshot(merged);
          S.settings({
            rev: put.json && typeof put.json.rev === 'number' ? put.json.rev : rev + 1,
            lastSync: Date.now()
          });
          if (manual) toast('Synced');
        });
      }).catch(function (e) {
        if (manual) toast(e.message || 'Sync failed', true);
      }).then(function () {
        syncInFlight = false;
        updateSyncLabel();
      });
    }
    step();
  }

  function openSettings() {
    var st = S.settings();
    var signed = !!(st.token && st.user);
    var body = '<div class="section-title">Sync</div>';
    if (signed) {
      body += '<div class="status-line"><span class="dot"></span>Signed in as <strong>' +
        TS.esc(st.user.displayName || st.user.username || 'account') + '</strong></div>' +
        '<p class="tiny">' + TS.esc(st.server) + '</p>' +
        '<p class="tiny">Last sync: ' + TS.esc(fmtDateTime(st.lastSync)) + '</p>' +
        '<div class="row"><button class="btn" id="syncNowBtn" type="button">Sync now</button>' +
        '<button class="btn ghost" id="signOutBtn" type="button">Sign out</button></div>';
    } else {
      body += '<label class="field"><span>Server URL</span><input id="srv" type="url" placeholder="https://notes.example.com" value="' + TS.esc(st.server || '') + '"></label>' +
        '<label class="field"><span>Email or username</span><input id="usr" autocomplete="username"></label>' +
        '<label class="field"><span>Password</span><input id="pwd" type="password" autocomplete="current-password"></label>' +
        '<label class="field"><span>Display name (new accounts)</span><input id="dsp" placeholder="Optional"></label>' +
        '<div class="row"><button class="btn primary" id="loginBtn" type="button">Sign in</button>' +
        '<button class="btn" id="registerBtn" type="button">Create account</button></div>' +
        '<p class="tiny">Notes stay on this device until you sync. The session token is kept in this browser.</p>';
    }
    body += '<div class="section-title">Backup</div>' +
      '<p class="tiny">' + storageLine() + ' · ' + S.counts().all + ' notes on this device.</p>' +
      '<div class="row"><button class="btn" id="modalExport" type="button">Export backup</button>' +
      '<button class="btn" id="modalImport" type="button">Import file</button></div>';
    if (S.counts().trash) {
      body += '<div class="row"><button class="btn danger" id="modalEmptyTrash" type="button">Empty trash (' + S.counts().trash + ')</button></div>';
    }

    openModal({
      title: 'Sync & settings',
      body: body,
      buttons: [{ label: 'Done', cls: 'ghost' }],
      onOpen: function (d) {
        d.querySelector('#modalExport').addEventListener('click', exportBackup);
        d.querySelector('#modalImport').addEventListener('click', function () { d.close(); els.hiddenFile.click(); });
        var et = d.querySelector('#modalEmptyTrash');
        if (et) et.addEventListener('click', function () {
          if (!window.confirm('Delete every note in the trash forever?')) return;
          var n = S.emptyTrash();
          d.close();
          toast(n + (n === 1 ? ' note removed' : ' notes removed'));
        });
        var sn = d.querySelector('#syncNowBtn');
        if (sn) sn.addEventListener('click', function () { syncNow(true); });
        var so = d.querySelector('#signOutBtn');
        if (so) so.addEventListener('click', function () {
          var token = S.settings().token;
          var server = S.settings().server;
          S.clearAuth();
          if (server && token) http(server + '/v2/logout', 'POST', {}, token).catch(function () {});
          d.close();
          toast('Signed out');
        });
        var login = d.querySelector('#loginBtn');
        if (login) {
          login.addEventListener('click', function () { doAuth(false, d, login); });
          d.querySelector('#registerBtn').addEventListener('click', function () {
            doAuth(true, d, d.querySelector('#registerBtn'));
          });
        }
      }
    });
  }

  function doAuth(register, dialog, btn) {
    var server = normalizeServer(val('srv'));
    var usr = val('usr').trim();
    var pwd = val('pwd');
    var dsp = val('dsp').trim();
    if (!server) { toast('Enter a server URL.', true); return; }
    if (!usr || !pwd) { toast('Enter your email and password.', true); return; }
    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = register ? 'Creating…' : 'Signing in…';
    http(server + (register ? '/v2/register' : '/v2/login'), 'POST', {
      email: usr, username: usr, password: pwd, displayName: dsp || undefined
    }).then(function (res) {
      if (!res.ok) {
        var msg = res.json && (res.json.error || res.json.message);
        throw new Error(msg || (register ? 'Could not create account' : 'Sign in failed') + ' (' + res.status + ')');
      }
      if (!res.json || !res.json.token) throw new Error('Server did not return a token');
      S.settings({ server: server, token: res.json.token, user: res.json.user, rev: 0, lastSync: 0 });
      dialog.close();
      toast(register ? 'Account created' : 'Signed in');
      updateSyncLabel();
      syncNow(true);
    }).catch(function (e) {
      toast(e.message || 'Request failed', true);
    }).then(function () {
      btn.disabled = false;
      btn.textContent = old;
    });
  }

  function importFiles(files) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    var done = 0;
    var errors = 0;
    list.forEach(function (file) {
      file.text().then(function (text) {
        var name = file.name || 'import';
        if (/\.json$/i.test(name)) {
          var parsed = JSON.parse(text);
          S.importSnapshot(parsed);
          toast('Backup imported');
        } else {
          var n = S.createNote({ notebookId: ui.bookId || S.defaultBookId() });
          var heading = (text.match(/^#\s+(.+)$/m) || [])[1];
          S.setNoteTitle(n.id, (heading || name.replace(/\.[^.]+$/, '')).slice(0, 200));
          S.setNoteHtml(n.id, TS.mdToHtml(text));
          openNote(n.id);
          toast('Imported ' + name);
        }
      }).catch(function () {
        errors++;
        if (errors === 1) toast('Could not import ' + (file.name || 'file'), true);
      }).then(function () {
        done++;
        if (done === list.length) {
          els.hiddenFile.value = '';
          renderAll();
        }
      });
    });
  }

  function openSidebar() {
    els.sidebar.classList.add('open');
    els.scrim.classList.add('show');
  }

  function closeSidebar() {
    els.sidebar.classList.remove('open');
    els.scrim.classList.remove('show');
  }

  function bind() {
    els.nav.addEventListener('click', function (e) {
      var b = closest(e.target, '[data-view]');
      if (!b) return;
      ui.view = b.getAttribute('data-view');
      ui.bookId = '';
      ui.tag = '';
      renderAll();
      closeSidebar();
    });

    els.notebooks.addEventListener('click', function (e) {
      var b = closest(e.target, '[data-book]');
      if (!b) return;
      var id = b.getAttribute('data-book');
      if (ui.bookId === id && ui.view === 'all' && !ui.tag) ui.bookId = '';
      else { ui.bookId = id; ui.view = 'all'; ui.tag = ''; }
      renderAll();
      closeSidebar();
    });

    els.tagCloud.addEventListener('click', function (e) {
      var b = closest(e.target, '[data-tag]');
      if (!b) return;
      var t = b.getAttribute('data-tag');
      if (ui.tag && ui.tag.toLowerCase() === t.toLowerCase()) ui.tag = '';
      else { ui.tag = t; if (ui.view === 'trash') ui.view = 'all'; }
      renderAll();
      closeSidebar();
    });

    $('addNotebook').addEventListener('click', function () {
      promptText('New notebook', 'Name').then(function (name) {
        if (name) { S.addNotebook(name); toast('Notebook created'); }
      });
    });

    $('newNote').addEventListener('click', function () { newNote('text'); });
    $('newNoteTop').addEventListener('click', function () { newNote('text'); });

    document.addEventListener('click', function (e) {
      var act = closest(e.target, '[data-action]');
      if (!act) return;
      if (act.getAttribute('data-action') === 'new') newNote('text');
      else if (act.getAttribute('data-action') === 'new-checklist') newNote('checklist');
    });

    els.search.addEventListener('input', function () {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        ui.q = els.search.value.trim();
        renderList();
      }, 140);
    });

    els.search.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { els.search.value = ''; ui.q = ''; renderList(); els.search.blur(); }
    });

    els.noteList.addEventListener('click', function (e) {
      var toggle = closest(e.target, '[data-toggle-task]');
      if (toggle) {
        e.preventDefault();
        S.toggleCheckItem(toggle.getAttribute('data-note'), toggle.getAttribute('data-toggle-task'));
        return;
      }
      var open = closest(e.target, '[data-open]');
      if (open) openNote(open.getAttribute('data-open'));
    });

    els.noteList.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var t = e.target;
      if (t.tagName === 'BUTTON') return;
      if (!t.hasAttribute('data-open')) return;
      e.preventDefault();
      openNote(t.getAttribute('data-open'));
    });

    els.noteTitle.addEventListener('input', function () {
      var n = currentNote();
      if (!n || !canEdit(n)) return;
      dirtyTitle = true;
      markSaving();
      if (titleTimer) clearTimeout(titleTimer);
      titleTimer = setTimeout(commitTitle, 280);
    });

    els.noteTitle.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      var n = currentNote();
      if (!n) return;
      commitTitle();
      if (n.type === 'checklist') {
        var first = els.checkItems.querySelector('[data-item-text]');
        if (first) first.focus();
      } else els.content.focus();
    });

    els.content.addEventListener('input', function () {
      var n = currentNote();
      if (!n || !canEdit(n) || n.type !== 'text') return;
      dirtyHtml = els.content.innerHTML;
      markSaving();
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(commitContent, 500);
    });

    els.content.addEventListener('paste', function (e) {
      var n = currentNote();
      if (!n || !canEdit(n)) return;
      var dt = e.clipboardData;
      if (!dt) return;
      e.preventDefault();
      var html = dt.getData('text/html');
      var text = dt.getData('text/plain');
      var insert = '';
      if (html) insert = sanitizeHtml(html);
      else if (text) insert = TS.looksLikeMarkdown(text) ? TS.mdToHtml(text) : TS.plainToHtml(text);
      else return;
      document.execCommand('insertHTML', false, insert);
      dirtyHtml = els.content.innerHTML;
      markSaving();
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(commitContent, 300);
    });

    els.formatBar.addEventListener('mousedown', function (e) { e.preventDefault(); });

    els.formatBar.addEventListener('click', function (e) {
      var b = closest(e.target, 'button');
      if (!b) return;
      var n = currentNote();
      if (!n || !canEdit(n)) return;
      var block = b.getAttribute('data-block');
      if (block) {
        document.execCommand('formatBlock', false, block);
        syncContentSoon();
        return;
      }
      var cmd = b.getAttribute('data-cmd');
      var value = b.getAttribute('data-value');
      if (cmd === 'code') {
        var sel = window.getSelection();
        var txt = sel && String(sel).trim();
        document.execCommand('insertHTML', false, '<code>' + TS.esc(txt || 'code') + '</code>');
      } else if (cmd === 'link') {
        var s = window.getSelection();
        var label = s && String(s).trim();
        promptText('Insert link', 'Address', 'https://').then(function (url) {
          if (!url) return;
          if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
          if (label) document.execCommand('createLink', false, url);
          else document.execCommand('insertHTML', false, '<a href="' + TS.esc(url) + '" target="_blank" rel="noopener noreferrer">' + TS.esc(url) + '</a>');
          syncContentSoon();
        });
        return;
      } else if (cmd === 'removeFormat') {
        document.execCommand('removeFormat', false, null);
        document.execCommand('formatBlock', false, 'p');
      } else if (cmd) {
        if (value) document.execCommand(cmd, false, value);
        else document.execCommand(cmd, false, null);
      }
      syncContentSoon();
    });

    function syncContentSoon() {
      dirtyHtml = els.content.innerHTML;
      markSaving();
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(commitContent, 250);
    }

    els.checklist.addEventListener('click', function (e) {
      var n = currentNote();
      if (!n || !canEdit(n) || n.type !== 'checklist') return;
      var box = closest(e.target, '[data-check]');
      if (box) {
        S.toggleCheckItem(n.id, box.getAttribute('data-check'));
        var nn = currentNote();
        if (nn) { renderChecklist(nn); updateEditorChrome(nn); }
        return;
      }
      var del = closest(e.target, '[data-del]');
      if (del) {
        S.removeCheckItem(n.id, del.getAttribute('data-del'));
        var nd = currentNote();
        if (nd) { renderChecklist(nd); updateEditorChrome(nd); }
        return;
      }
      var due = closest(e.target, '[data-due]');
      if (due) {
        var id = due.getAttribute('data-due');
        var item = n.checklist.filter(function (x) { return x.uuid === id; })[0];
        if (!item) return;
        pickDate(item.dueAt).then(function (v) {
          if (v === null) return;
          var cur = currentNote();
          if (!cur) return;
          S.updateCheckItem(cur.id, id, { dueAt: v });
          var nx = currentNote();
          if (nx) { renderChecklist(nx); updateEditorChrome(nx); }
        });
      }
    });

    els.checkItems.addEventListener('input', function (e) {
      var t = e.target;
      if (!t.getAttribute || !t.getAttribute('data-item-text')) return;
      var n = currentNote();
      if (!n || !canEdit(n)) return;
      S.updateCheckItem(n.id, t.getAttribute('data-item-text'), { text: t.textContent });
    });

    els.checkItems.addEventListener('keydown', function (e) {
      var t = e.target;
      if (!t.getAttribute || !t.getAttribute('data-item-text')) return;
      var n = currentNote();
      if (!n || !canEdit(n)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        S.addCheckItem(n.id, '');
        var nx = currentNote();
        if (!nx) return;
        renderChecklist(nx);
        var rows = els.checkItems.querySelectorAll('[data-item-text]');
        if (rows.length) rows[rows.length - 1].focus();
      } else if (e.key === 'Backspace' && !(t.textContent || '').length) {
        e.preventDefault();
        var all = Array.prototype.slice.call(els.checkItems.querySelectorAll('[data-item-text]'));
        var idx = all.indexOf(t);
        S.removeCheckItem(n.id, t.getAttribute('data-item-text'));
        var nn = currentNote();
        if (!nn) return;
        renderChecklist(nn);
        var rows2 = els.checkItems.querySelectorAll('[data-item-text]');
        if (rows2.length) rows2[Math.max(0, idx - 1)].focus();
      }
    });

    els.addCheck.addEventListener('click', function () {
      var n = currentNote();
      if (!n || !canEdit(n) || n.type !== 'checklist') return;
      S.addCheckItem(n.id, '');
      var nx = currentNote();
      if (!nx) return;
      renderChecklist(nx);
      var rows = els.checkItems.querySelectorAll('[data-item-text]');
      if (rows.length) rows[rows.length - 1].focus();
    });

    els.addTag.addEventListener('click', function () {
      var n = currentNote();
      if (!n || !canEdit(n)) return;
      promptText('Add tag', 'Tag').then(function (t) {
        if (t) { S.addTag(n.id, t); renderTags(currentNote() || n); }
      });
    });

    els.noteTags.addEventListener('click', function (e) {
      var b = closest(e.target, '[data-rmtag]');
      if (!b) return;
      var n = currentNote();
      if (!n || !canEdit(n)) return;
      S.removeTag(n.id, b.getAttribute('data-rmtag'));
      renderTags(currentNote() || n);
    });

    els.pinBtn.addEventListener('click', function () {
      var n = currentNote();
      if (n) S.togglePin(n.id);
    });

    els.colorBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var n = currentNote();
      if (!n) return;
      if (!els.popover.hidden) { closePopover(); return; }
      showColorPopover(els.colorBtn, n);
    });

    els.moreBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var n = currentNote();
      if (!n) return;
      if (!els.popover.hidden) { closePopover(); return; }
      showMorePopover(els.moreBtn, n);
    });

    els.notebookChip.addEventListener('click', function (e) {
      e.stopPropagation();
      var n = currentNote();
      if (!n) return;
      if (!els.popover.hidden) { closePopover(); return; }
      showBookPopover(els.notebookChip, n);
    });

    document.addEventListener('click', function (e) {
      if (els.popover.hidden) return;
      if (els.popover.contains(e.target)) return;
      if (closest(e.target, '#colorBtn, #moreBtn, #notebookChip')) return;
      closePopover();
    });

    window.addEventListener('scroll', function () { if (!els.popover.hidden) closePopover(); }, true);
    window.addEventListener('resize', function () { if (!els.popover.hidden) closePopover(); });

    els.trashNote.addEventListener('click', function () {
      var n = currentNote();
      if (!n) return;
      if (n.trashed) S.restoreNote(n.id);
      else S.trashNote(n.id);
    });

    els.exportNote.addEventListener('click', function () {
      var n = currentNote();
      if (n) exportNote(n);
    });

    $('openSync').addEventListener('click', openSettings);
    $('exportBackup').addEventListener('click', exportBackup);
    $('importFile').addEventListener('click', function () { els.hiddenFile.click(); });
    els.hiddenFile.addEventListener('change', function () { importFiles(els.hiddenFile.files); });

    $('openSidebar').addEventListener('click', openSidebar);
    $('sidebarClose').addEventListener('click', closeSidebar);
    els.scrim.addEventListener('click', closeSidebar);
    els.editorBack.addEventListener('click', function () { closeEditor(); closeSidebar(); });

    document.addEventListener('keydown', function (e) {
      var t = document.activeElement;
      var tag = t ? t.tagName : '';
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(tag) && !(t && t.isContentEditable)) {
        e.preventDefault();
        els.search.focus();
        els.search.select();
      } else if (e.key === 'Escape') {
        if (!els.popover.hidden) closePopover();
        else if (els.sidebar.classList.contains('open')) closeSidebar();
      }
    });

    window.addEventListener('beforeunload', flushSave);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) flushSave();
    });
    window.addEventListener('online', function () {
      if (S.settings().token) syncNow(false);
    });
  }

  function sanitizeHtml(html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var allowed = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, S: 1, STRIKE: 1, DEL: 1, H1: 1, H2: 1, H3: 1, P: 1, BR: 1, UL: 1, OL: 1, LI: 1, A: 1, CODE: 1, PRE: 1, BLOCKQUOTE: 1, DIV: 1, SPAN: 1 };
    var bad = { SCRIPT: 1, STYLE: 1, IFRAME: 1, OBJECT: 1, EMBED: 1, LINK: 1, META: 1 };

    function walk(node) {
      var kids = Array.prototype.slice.call(node.childNodes);
      kids.forEach(function (ch) {
        if (ch.nodeType !== 1) return;
        if (bad[ch.tagName]) { node.removeChild(ch); return; }
        if (!allowed[ch.tagName]) {
          while (ch.firstChild) node.insertBefore(ch.firstChild, ch);
          node.removeChild(ch);
          return;
        }
        Array.prototype.slice.call(ch.attributes).forEach(function (a) {
          if (!(ch.tagName === 'A' && a.name === 'href')) ch.removeAttribute(a.name);
        });
        if (ch.tagName === 'A') {
          var href = ch.getAttribute('href') || '';
          if (!/^https?:\/\//i.test(href)) ch.removeAttribute('href');
          else {
            ch.setAttribute('target', '_blank');
            ch.setAttribute('rel', 'noopener noreferrer');
          }
        }
        walk(ch);
      });
    }
    walk(doc.body);
    return doc.body.innerHTML;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
