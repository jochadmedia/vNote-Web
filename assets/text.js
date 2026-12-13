/* vNote Web — text pipeline: Markdown, plain text, HTML, and the Android RichText RT1 format. */
(function (VN) {
  'use strict';

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);

  function b64encode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function b64decode(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /* ---------------- markdown ---------------- */
  function looksLikeMarkdown(text) {
    if (!text || text.length < 2) return false;
    const t = text.trim();
    if (/^#{1,6}\s+\S/m.test(t)) return true;
    if (/^```/m.test(t)) return true;
    if (/^>\s+\S/m.test(t)) return true;
    if (/^\s*[-*+]\s+\S/m.test(t)) return true;
    if (/^\s*\d+[.)]\s+\S/m.test(t)) return true;
    if (/\[[^\]]+\]\([^)\s]+\)/.test(t)) return true;
    if (/\*\*[^*\n]+\*\*|__[^_\n]+__/.test(t)) return true;
    if (/~~[^~\n]+~~/.test(t)) return true;
    if (/`[^`\n]+`/.test(t)) return true;
    return false;
  }

  function inlineMd(s) {
    const codes = [];
    s = String(s).replace(/`([^`\n]+)`/g, (m, code) => {
      codes.push('<code>' + esc(code) + '</code>');
      return '\u0000C' + (codes.length - 1) + '\u0000';
    });
    s = esc(s);
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (m, alt) => esc(alt));
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (m, label, url) =>
      '<a href="' + esc(url).replace(/^javascript:/i, '#') + '" target="_blank" rel="noopener">' + label + '</a>');
    s = s.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^\w_])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
    s = s.replace(/\u0000C(\d+)\u0000/g, (m, i) => codes[+i]);
    return s;
  }

  function mdToHtml(md) {
    if (!md) return '';
    const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let para = [];
    const flush = () => {
      if (!para.length) return;
      out.push('<div>' + para.map(inlineMd).join('<br>') + '</div>');
      para = [];
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^```/.test(line)) {
        flush();
        const lang = line.replace(/^```/, '').trim();
        const buf = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
        out.push('<pre><code' + (lang ? ' data-lang="' + esc(lang) + '"' : '') + '>' +
          esc(buf.join('\n')) + '</code></pre>');
        continue;
      }
      if (/^\s*$/.test(line)) { flush(); continue; }
      const h = line.match(/^(#{1,6})\s+(.*)$/);
      if (h) {
        flush();
        const lv = Math.min(3, h[1].length);
        out.push('<h' + lv + '>' + inlineMd(h[2].trim()) + '</h' + lv + '>');
        continue;
      }
      if (/^\s*((-{3,})|(\*{3,})|(_{3,}))\s*$/.test(line)) { flush(); out.push('<hr>'); continue; }
      if (/^>\s?/.test(line)) {
        flush();
        const buf = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
        i--;
        out.push('<blockquote>' + buf.map(inlineMd).join('<br>') + '</blockquote>');
        continue;
      }
      const task = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/);
      if (task) {
        flush();
        const items = [];
        let cur = task;
        while (cur) {
          items.push('<li><span class="md-task">' + (cur[1].toLowerCase() === 'x' ? '☑' : '☐') + '</span> ' + inlineMd(cur[2]) + '</li>');
          const nxt = lines[i + 1] && lines[i + 1].match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/);
          if (nxt) { i++; cur = nxt; } else cur = null;
        }
        out.push('<ul>' + items.join('') + '</ul>');
        continue;
      }
      if (/^\s*[-*+]\s+/.test(line)) {
        flush();
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push('<li>' + inlineMd(lines[i].replace(/^\s*[-*+]\s+/, '')) + '</li>');
          i++;
        }
        i--;
        out.push('<ul>' + items.join('') + '</ul>');
        continue;
      }
      if (/^\s*\d+[.)]\s+/.test(line)) {
        flush();
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push('<li>' + inlineMd(lines[i].replace(/^\s*\d+[.)]\s+/, '')) + '</li>');
          i++;
        }
        i--;
        out.push('<ol>' + items.join('') + '</ol>');
        continue;
      }
      para.push(line.replace(/^\s+/, ''));
    }
    flush();
    return out.join('');
  }

  /* ---------------- plain <-> html ---------------- */
  function plainToHtml(text) {
    if (!text) return '';
    return String(text).replace(/\r\n?/g, '\n').split('\n').map((l) =>
      l ? '<div>' + esc(l) + '</div>' : '<div><br></div>').join('');
  }

  function htmlToPlain(html) {
    if (!html) return '';
    const box = document.createElement('div');
    box.innerHTML = html;
    box.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
    box.querySelectorAll('div,p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,tr').forEach((el) => {
      el.appendChild(document.createTextNode('\n'));
    });
    return (box.textContent || '').replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '');
  }

  const BLOCK = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'TR', 'HR']);
  function inlineHtml(node, out) {
    if (node.nodeType === 3) { out.push(node.nodeValue.replace(/\s+/g, ' ')); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName;
    if (tag === 'BR') { out.push('\n'); return; }
    if (tag === 'IMG') { out.push('![' + (node.alt || '') + '](' + (node.src || '') + ')'); return; }
    if (tag === 'HR') { out.push('\n---\n'); return; }
    const before = out.length;
    if (tag === 'STRONG' || tag === 'B') out.push('**');
    else if (tag === 'EM' || tag === 'I') out.push('_');
    else if (tag === 'U') out.push('<u>');
    else if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') out.push('~~');
    else if (tag === 'CODE' && node.parentElement && node.parentElement.tagName !== 'PRE') out.push('`');
    else if (tag === 'A') out.push('[');
    else if (tag === 'SPAN' && node.style && node.style.color) out.push('<font color="' + node.style.color + '">');
    node.childNodes.forEach((c) => inlineHtml(c, out));
    if (tag === 'STRONG' || tag === 'B') out.push('**');
    else if (tag === 'EM' || tag === 'I') out.push('_');
    else if (tag === 'U') out.push('</u>');
    else if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') out.push('~~');
    else if (tag === 'CODE' && node.parentElement && node.parentElement.tagName !== 'PRE') out.push('`');
    else if (tag === 'A') out.push('](' + (node.getAttribute('href') || '') + ')');
    else if (tag === 'SPAN' && node.style && node.style.color) out.push('</font>');
    if (out.length === before + 1 && before === out.length - 1) return;
  }

  function htmlToMarkdown(html) {
    if (!html) return '';
    const box = document.createElement('div');
    box.innerHTML = html;
    const chunks = [];
    function block(el) {
      const tag = el.tagName;
      if (tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'H4' || tag === 'H5' || tag === 'H6') {
        const parts = []; el.childNodes.forEach((c) => inlineHtml(c, parts));
        chunks.push('#'.repeat(Math.min(3, +tag[1])) + ' ' + parts.join('').trim());
      } else if (tag === 'UL' || tag === 'OL') {
        let n = 1;
        el.querySelectorAll(':scope > li').forEach((li) => {
          const parts = []; li.childNodes.forEach((c) => inlineHtml(c, parts));
          chunks.push((tag === 'OL' ? (n++) + '. ' : '- ') + parts.join('').trim());
        });
      } else if (tag === 'PRE') {
        chunks.push('```\n' + (el.textContent || '') + '\n```');
      } else if (tag === 'BLOCKQUOTE') {
        const parts = []; el.childNodes.forEach((c) => inlineHtml(c, parts));
        chunks.push(parts.join('').trim().split('\n').map((l) => '> ' + l).join('\n'));
      } else if (tag === 'HR') {
        chunks.push('---');
      } else {
        const parts = []; el.childNodes.forEach((c) => inlineHtml(c, parts));
        const txt = parts.join('').replace(/[ \t]+\n/g, '\n').trim();
        if (txt) chunks.push(txt);
      }
    }
    const blocks = Array.from(box.children);
    if (!blocks.length) {
      const parts = []; box.childNodes.forEach((c) => inlineHtml(c, parts));
      return parts.join('').trim();
    }
    blocks.forEach((el) => {
      if (BLOCK.has(el.tagName)) block(el);
      else { const parts = []; inlineHtml(el, parts); if (parts.join('').trim()) chunks.push(parts.join('').trim()); }
    });
    return chunks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }

  /* ---------------- HTML -> RT1 ---------------- */
  const BLOCK_TAGS = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'TR']);
  const stateEmpty = () => ({ b: 0, i: 0, u: 0, s: 0, m: 0, link: '', color: '', h: 0, li: 0 });

  function rgbToHex(v) {
    if (!v) return '';
    const m = String(v).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (!m) return /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : '';
    return '#' + [1, 2, 3].map((k) => (+m[k]).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function htmlToRt1(html) {
    const root = document.createElement('div');
    root.innerHTML = html || '';
    const chars = [];
    const pushBreak = () => {
      if (!chars.length) return;
      if (chars[chars.length - 1].ch === '\n') return;
      chars.push({ ch: '\n', st: null });
    };
    function walk(node, st) {
      if (node.nodeType === 3) {
        const v = node.nodeValue.replace(/\s+/g, ' ');
        for (let i = 0; i < v.length; i++) chars.push({ ch: v[i], st });
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName;
      const ns = Object.assign({}, st);
      if (tag === 'B' || tag === 'STRONG') ns.b = 1;
      else if (tag === 'I' || tag === 'EM') ns.i = 1;
      else if (tag === 'U') ns.u = 1;
      else if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') ns.s = 1;
      else if (tag === 'CODE') ns.m = 1;
      else if (tag === 'A') ns.link = node.getAttribute('href') || '';
      else if (/^H[1-6]$/.test(tag)) { ns.h = Math.min(3, +tag[1]); ns.b = 1; }
      else if (tag === 'LI') ns.li = 1;
      else if (tag === 'SPAN' && node.style && node.style.color) {
        const hex = rgbToHex(node.style.color);
        if (hex) ns.color = hex;
      }
      if (tag === 'BR') { chars.push({ ch: '\n', st: null }); return; }
      const isBlock = BLOCK_TAGS.has(tag);
      if (isBlock) pushBreak();
      node.childNodes.forEach((c) => walk(c, ns));
      if (isBlock) pushBreak();
    }
    root.childNodes.forEach((c) => walk(c, stateEmpty()));
    while (chars.length && chars[0].ch === '\n') chars.shift();
    while (chars.length && chars[chars.length - 1].ch === '\n') chars.pop();
    for (let i = 0; i < chars.length; i++) {
      if (!chars[i].st) chars[i].st = stateEmpty();
    }
    let body = chars.map((c) => c.ch).join('');
    const specs = [
      ['b', (st) => st.b, ''],
      ['i', (st) => st.i, ''],
      ['u', (st) => st.u, ''],
      ['s', (st) => st.s, ''],
      ['m', (st) => st.m, 'monospace'],
      ['l', (st) => st.link, true],
      ['c', (st) => st.color, true],
      ['h1', (st) => st.h === 1, ''],
      ['h2', (st) => st.h === 2, ''],
      ['h3', (st) => st.h === 3, ''],
      ['ul', (st) => st.li, '']
    ];
    const spans = [];
    for (const [type, fn, val] of specs) {
      let run = null;
      for (let i = 0; i < chars.length; i++) {
        const c = chars[i];
        const on = c.ch !== '\n' && fn(c.st);
        if (on) {
          if (!run) run = { start: i, value: val === true ? fn(c.st) : val };
          if (val === true) run.value = fn(c.st);
        } else if (run) {
          spans.push([run.start, i, type, run.value]);
          run = null;
        }
      }
      if (run) spans.push([run.start, chars.length, type, run.value]);
    }
    if (!spans.length) return body;
    const payload = b64encode(JSON.stringify({ v: 1, spans }));
    return '[[VNOTE-RT1:' + payload + ']]\n' + body;
  }

  function looksRt1(stored) { return typeof stored === 'string' && stored.indexOf('[[VNOTE-RT1:') === 0; }

  function rt1ToHtml(stored) {
    if (!looksRt1(stored)) return plainToHtml(stored || '');
    const end = stored.indexOf(']]\n', 11);
    if (end < 0) return plainToHtml(stored);
    let spans = [];
    try {
      const data = JSON.parse(b64decode(stored.slice(11, end)));
      spans = Array.isArray(data.spans) ? data.spans : [];
    } catch (e) { return plainToHtml(stored.slice(end + 3)); }
    const body = stored.slice(end + 3);
    const n = body.length;
    const flags = new Array(n);
    const empty = () => ({ b: 0, i: 0, u: 0, s: 0, m: 0, link: '', color: '', h: 0, ul: 0 });
    for (let i = 0; i < n; i++) flags[i] = empty();
    const set = (a, b, key, val) => {
      a = Math.max(0, Math.min(n, a | 0)); b = Math.max(a, Math.min(n, b | 0));
      for (let i = a; i < b; i++) flags[i][key] = val;
    };
    for (const s of spans) {
      if (!Array.isArray(s) || s.length < 3) continue;
      const a = s[0], b = s[1], t = String(s[2]), v = s.length > 3 ? s[3] : '';
      if (t === 'b') set(a, b, 'b', 1);
      else if (t === 'i') set(a, b, 'i', 1);
      else if (t === 'u') set(a, b, 'u', 1);
      else if (t === 's') set(a, b, 's', 1);
      else if (t === 'm') set(a, b, 'm', 1);
      else if (t === 'l') set(a, b, 'link', v || '');
      else if (t === 'c') set(a, b, 'color', v || '');
      else if (t === 'h1') set(a, b, 'h', 1);
      else if (t === 'h2') set(a, b, 'h', 2);
      else if (t === 'h3') set(a, b, 'h', 3);
      else if (t === 'ul') set(a, b, 'ul', 1);
    }
    const offsets = [0];
    for (let i = 0; i < n; i++) if (body[i] === '\n') offsets.push(i + 1);
    const lineAt = (pos) => {
      let lo = 0, hi = offsets.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (offsets[mid] <= pos) lo = mid; else hi = mid - 1; }
      return lo;
    };
    const lines = [];
    for (let li = 0; li < offsets.length; li++) {
      const start = offsets[li];
      const stop = li + 1 < offsets.length ? offsets[li + 1] - 1 : n;
      if (start === stop) { lines.push({ el: 'div', html: '<br>' }); continue; }
      const f0 = flags[start];
      const heading = f0.h;
      let bullet = false;
      for (let i = start; i < stop; i++) if (flags[i].ul) { bullet = true; break; }
      let inner = '';
      let cur = null, run = '';
      const flush = () => {
        if (!run) return;
        let h = esc(run);
        if (cur.m) h = '<code>' + h + '</code>';
        if (cur.s) h = '<s>' + h + '</s>';
        if (cur.u) h = '<u>' + h + '</u>';
        if (cur.i) h = '<em>' + h + '</em>';
        if (cur.b) h = '<strong>' + h + '</strong>';
        if (cur.color) h = '<span style="color:' + esc(cur.color) + '">' + h + '</span>';
        if (cur.link) h = '<a href="' + esc(cur.link).replace(/^javascript:/i, '#') + '" target="_blank" rel="noopener">' + h + '</a>';
        inner += h;
      };
      for (let i = start; i < stop; i++) {
        const f = flags[i];
        const sig = [f.b, f.i, f.u, f.s, f.m, f.color, f.link].join('|');
        if (!cur || cur.sig !== sig) { flush(); run = ''; cur = Object.assign({}, f, { sig }); }
        run += body[i];
      }
      flush();
      if (heading) lines.push({ el: 'h' + heading, html: inner });
      else if (bullet) lines.push({ el: 'li', html: inner });
      else lines.push({ el: 'div', html: inner || '<br>' });
    }
    const out = [];
    let openList = false;
    for (const line of lines) {
      if (line.el === 'li') {
        if (!openList) { out.push('<ul>'); openList = true; }
        out.push('<li>' + line.html + '</li>');
      } else {
        if (openList) { out.push('</ul>'); openList = false; }
        out.push('<' + line.el + '>' + line.html + '</' + line.el + '>');
      }
    }
    if (openList) out.push('</ul>');
    return out.join('');
  }

  function storedToHtml(stored) {
    return looksRt1(stored) ? rt1ToHtml(stored) : plainToHtml(stored || '');
  }

  VN.text = { esc, b64encode, b64decode, looksLikeMarkdown, mdToHtml, plainToHtml, htmlToPlain, htmlToMarkdown, htmlToRt1, rt1ToHtml, storedToHtml, looksRt1 };
})(window.VN = window.VN || {});
