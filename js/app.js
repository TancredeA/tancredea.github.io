/* Portfolio engine.
   Content lives in content/site.json (structure + metadata) and in one
   markdown file per page (content/<section>/<page>/index.md).
   This file only knows how to draw them on the grid. */
(function () {
  'use strict';

  const COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const DESK_MIN = 960;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // touch screens: "click" in a text reads "tap"
  const touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  const tapWords = t => touch ? String(t).replace(/\bClick\b/g, 'Tap').replace(/\bclick\b/g, 'tap') : t;

  let SITE = null;
  let MODE = 'desk';
  let U = 56;
  const md = new Map();
  const state = { bands: [], menuOpen: false, rowOff: 0, openSec: undefined, toc: [] };

  // ---------------------------------------------------------------- helpers
  const $ = (s, r = document) => r.querySelector(s);
  function h(tag, attrs, html) {
    const e = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') e.className = v; else e.setAttribute(k, v);
    }
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const debounce = (f, ms) => { let t; return () => { clearTimeout(t); t = setTimeout(f, ms); }; };

  // ---------------------------------------------------------------- grid metrics
  function measure() {
    const vw = document.documentElement.clientWidth;
    MODE = vw >= DESK_MIN ? 'desk' : 'mob';
    const tc = MODE === 'desk' ? 21 : 10;
    // on desktop the module also depends on the height, so the home demos land above the fold
    U = MODE === 'desk'
      ? Math.max(42, Math.min(76, Math.floor(vw / tc), Math.floor(window.innerHeight / 12.5)))
      : vw / tc;
    const ox = MODE === 'desk' ? Math.floor((vw - tc * U) / 2) : 0;
    // Phone browsers hide their address bar while the page scrolls, which changes the window's
    // height on every gesture. The page height keeps the height measured when the width last
    // changed, so the page neither grows nor shrinks under the visitor's finger.
    if (MODE === 'desk' || vw !== state.vw) state.vh = window.innerHeight;
    state.vw = vw;
    document.documentElement.style.setProperty('--u', U + 'px');
    document.documentElement.style.setProperty('--ox', ox + 'px');
  }

  // Cell: a merged rectangle. c0/c1 are grid columns (1-based, inclusive).
  function cell(cls, html, tag = 'div', attrs = {}) {
    const e = h(tag, Object.assign({ class: 'cell ' + (cls || '') }, attrs), html);
    return e;
  }

  // rowOffset only changes the printed coordinates (on phones the two sheets read as one)
  function place(e, c0, c1, r0, rows, letterOffset, rowOffset = 0) {
    e.style.gridColumn = c0 + ' / ' + (c1 + 1);
    e.style.gridRow = r0 + ' / span ' + rows;
    let co = e.querySelector(':scope > .coord');
    if (!co) { co = h('span', { class: 'coord', 'aria-hidden': 'true' }); e.prepend(co); }
    co.textContent = COLS[letterOffset + c0 - 1] + (r0 + rowOffset) + ':' + COLS[letterOffset + c1 - 1] + (r0 + rowOffset + rows - 1);
  }

  // How many grid rows the content of e needs (never fewer than min). A "fixed" cell lays its
  // content out in its own height (a preview takes what is left); it only grows, by whole
  // rows, when its content does not fit in min rows, so no text is ever cut.
  function rowsNeeded(e, min) {
    if (e.classList.contains('fixed') && e.scrollHeight <= e.clientHeight + 1) return min;
    return Math.max(min, Math.ceil((e.scrollHeight - 1) / U));
  }

  // ---------------------------------------------------------------- data
  async function loadSite() {
    const r = await fetch('content/site.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('content/site.json not found');
    SITE = await r.json();
    for (const s of SITE.sections) {
      s.children = (s.children || []).filter(c => !c.hidden);
      s.children.forEach(c => { c.section = s; });
      // pages inside a section are in reverse chronological order (menu, section grid,
      // previous / next), whatever the order in site.json
      s.children.sort(byEnd);
    }
  }

  // Reverse chronological order, most recent first, on the end date: "end" in site.json
  // (YYYY-MM, or YYYY); a page still going on ("current" or "wip") without one counts as
  // ending now, any other falls back on "start"; pages with neither come last, in their
  // site.json order.
  const NOW = new Date().toISOString().slice(0, 7);
  const endOf = p => p.end || (p.status === 'current' || p.status === 'wip' ? NOW : p.start) || '';
  const byEnd = (a, b) => (endOf(a) ? 0 : 1) - (endOf(b) ? 0 : 1) || String(endOf(b)).localeCompare(String(endOf(a)));
  const allPages = () => SITE.sections.flatMap(s => s.children);
  const pagePath = p => p.section ? `content/${p.section.id}/${p.id}/` : `content/${p.id}/`;
  // Real addresses, relative to the site root (every page carries <base> pointing at it).
  // Each one is a folder generated by tools/build_pages.py, so it also works on reload.
  const HOME = './';
  const sectionHref = s => `${s.id}/`;
  const pageHref = p => p.section ? `${p.section.id}/${p.id}/` : `${p.id}/`;
  const simHref = p => pageHref(p) + 'simulation/';
  const hasSim = p => !!(p && p.video && p.demo);

  const loadMd = p => mdFile(pagePath(p), 'index.md');

  // A Markdown file of a page folder, as HTML. Formulas between $...$ (inline) or $$...$$
  // (display) are taken out before Markdown sees them, rendered by KaTeX, then put back.
  async function mdFile(base, name) {
    const url = base + name;
    if (!md.has(url)) {
      md.set(url, fetch(url, { cache: 'no-cache' }).then(r => r.ok ? r.text() : null).catch(() => null));
    }
    let text = await md.get(url);
    if (text === null) return `<p class="todo">Write ${esc(url)} to fill this cell.</p>`;
    const maths = [];
    text = text.replace(/\\\$|\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g, (m, d, i) => {
      if (m === '\\$') return '$';
      maths.push([d !== undefined ? d : i, d !== undefined]);
      return `KATEXMATH${maths.length - 1}END`;
    });
    if (maths.length) await ensureKatex();
    let html = window.marked ? window.marked.parse(text) : '<p>' + esc(text).replace(/\n\n/g, '</p><p>') + '</p>';
    html = html.replace(/KATEXMATH(\d+)END/g, (m, k) => tex(maths[k][0], maths[k][1]));
    // resolve relative links and images against the page folder
    const tmp = h('div', null, html);
    tmp.querySelectorAll('a[href^="#/"]').forEach(a => {
      const rel = a.getAttribute('href').slice(2).replace(/\/?$/, '/');
      if (SITE && routeFor(new URL(rel, document.baseURI).href)) a.setAttribute('href', rel);
      else a.replaceWith(...a.childNodes);           // the page does not exist (yet): plain text
    });
    tmp.querySelectorAll('img[src], a[href]').forEach(n => {
      const at = n.tagName === 'IMG' ? 'src' : 'href';
      const v = n.getAttribute(at);
      if (n.tagName === 'A' && !/^([a-z]+:|\/|#)/i.test(v) && routeFor(new URL(v, document.baseURI).href)) return;   // a page of the site
      if (!/^([a-z]+:|\/|#)/i.test(v)) n.setAttribute(at, base + v);
      if (n.tagName === 'A' && /^https?:/i.test(v)) { n.target = '_blank'; n.rel = 'noopener'; }
    });
    return tmp.innerHTML;
  }

  // KaTeX (js/vendor/katex) is loaded the first time a page needs it.
  const KATEX = 'js/vendor/katex/';
  let katexReady = null;
  function ensureKatex() {
    if (window.katex) return Promise.resolve(true);
    if (!katexReady) katexReady = Promise.all([
      new Promise(res => { const l = h('link', { rel: 'stylesheet', href: KATEX + 'katex.min.css?v=0.16.11' }); l.onload = () => res(true); l.onerror = () => res(false); document.head.append(l); }),
      new Promise(res => { const sc = h('script', { src: KATEX + 'katex.min.js?v=0.16.11' }); sc.onload = () => res(true); sc.onerror = () => res(false); document.head.append(sc); })
    ]).then(r => r.every(Boolean));
    return katexReady;
  }
  // One formula as HTML; on any failure, its LaTeX source as code, so the page never breaks.
  function tex(src, display) {
    if (window.katex) {
      try { return window.katex.renderToString(src, { displayMode: display, throwOnError: false }); } catch (e) { /* fall through */ }
    }
    return `<code class="tex">${esc(src)}</code>`;
  }

  // Site root path, from the <base> element (e.g. "/" or "/portfolio/").
  const ROOT = new URL('./', document.baseURI).pathname;

  // Route for a URL, or null if the URL is not a page of this site.
  function routeFor(url) {
    const u = new URL(url, document.baseURI);
    if (u.origin !== location.origin || !u.pathname.startsWith(ROOT)) return null;
    const parts = u.pathname.slice(ROOT.length).replace(/(^|\/)index\.html$/, '').split('/').filter(Boolean);
    if (!parts.length) return { type: 'home' };
    const s = SITE.sections.find(x => x.id === parts[0]);
    if (!s) return null;
    if (parts.length === 1) return s.children.length ? { type: 'section', section: s } : { type: 'single', section: s, page: s };
    // former ids ("aliases" in site.json) lead to the page under its current address
    const p = s.children.find(x => x.id === parts[1]) || s.children.find(x => (x.aliases || []).includes(parts[1]));
    if (!p) return null;
    const alias = p.id !== parts[1];
    if (parts.length === 2) return { type: 'child', section: s, page: p, alias };
    if (parts.length === 3 && parts[2] === 'simulation' && hasSim(p)) return { type: 'sim', section: s, page: p, alias };
    return null;
  }
  const route = () => routeFor(location.href) || { type: 'home' };

  // ---------------------------------------------------------------- aside
  // The chain from home to the page shown (that page included) is in bold anthracite.
  function buildTree(rt) {
    const ul = h('ul', { class: 'tree' });
    const li = (href, text, state, fold) => {
      const cls = state === 'leaf' ? 'trail current' : state === 'trail' ? 'trail' : null;
      const a = h('a', { href, class: cls, 'aria-current': state === 'leaf' ? 'page' : null }, text);
      const l = h('li');
      // a section with pages: its "+" / "−" is a button that unfolds or folds the list
      // in place; the name itself links to the section page
      if (fold) {
        l.className = 'tree-row';
        l.append(h('button', { type: 'button', class: 'tree-fold' + (cls ? ' ' + cls : ''), 'data-fold': fold.id,
          'aria-expanded': String(fold.open), 'aria-label': (fold.open ? 'Hide' : 'Show') + ' the pages of ' + fold.title }, fold.open ? '−' : '+'));
      }
      l.append(a); ul.append(l);
    };
    const onPage = rt.type === 'child' || rt.type === 'sim';
    li(HOME, '  home', rt.type === 'home' ? 'leaf' : null);     // bold only when on it
    for (const s of SITE.sections) {
      // one section unfolded at a time: the current one on arrival, then whichever "+" was
      // pressed last ("−" folds it); state.openSec, reset on navigation
      const here = rt.section === s;
      const hasKids = s.children.length > 0;
      const open = hasKids && (rt.measure || state.openSec === undefined ? here : state.openSec === s.id);
      li(sectionHref(s), (hasKids ? '' : '  ') + esc(s.title), here ? (onPage ? 'trail' : 'leaf') : null,
        hasKids ? { id: s.id, open, title: s.title } : null);
      if (open && hasKids) {
        s.children.forEach((c, i) => {
          const branch = i === s.children.length - 1 ? '└ ' : '├ ';
          const tag = c.status === 'wip' ? '  <span class="tag">wip</span>' : '';
          li(pageHref(c), '  ' + branch + (c.demo ? '▶ ' : '') + esc(c.menuTitle || c.title) + tag, onPage && rt.page === c ? 'leaf' : null);
        });
      }
    }
    return ul;
  }

  function photoHtml() {
    const src = SITE.owner.photo;
    if (src) return `<img src="${esc(src)}" alt="Portrait of ${esc(SITE.owner.name.join(' '))}">`;
    return `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Photo placeholder">
      <rect width="100" height="100" fill="var(--accent-soft)"/>
      <circle cx="50" cy="40" r="17" fill="var(--accent)"/>
      <path d="M14 100 Q50 52 86 100Z" fill="var(--accent)"/></svg>`;
  }

  function menuMaxRows(menu, rt) {
    place(menu, 2, 5, 1, 1, 0);
    const current = menu.querySelector('.tree');
    let n = rowsNeeded(menu, 3);
    for (const s of SITE.sections) {
      if (!s.children.length) continue;
      const t = buildTree({ type: 'section', section: s, measure: true });
      current.replaceWith(t);
      n = Math.max(n, rowsNeeded(menu, 3));
      t.replaceWith(current);
    }
    return n;
  }

  function renderAside(rt) {
    const aside = $('#aside');
    aside.innerHTML = '';
    const o = SITE.owner;
    document.documentElement.classList.toggle('menu-open', MODE !== 'desk' && state.menuOpen);

    if (MODE === 'desk') {
      // Title block, like the cartouche of a technical drawing:
      // name and role (B2:E5), then the menu from row 6, contact at the bottom.
      state.rowOff = 0;
      const name = cell('id', `<a href="${HOME}" style="text-decoration:none"><p class="name">${o.name.map(n => `<span>${esc(n)}</span>`).join('')}</p></a><p class="k role">${[].concat(o.role).map(esc).join('<br>')}</p>`);
      const menu = cell('menu');
      menu.append(buildTree(rt));
      // the parts of the page (see tableOfContents), under the pages
      const toc = state.toc.length ? sideToc() : null;
      const contact = cell('contact contact-box side-contact', contactCard('', { seeking: false }) + `<div class="case-actions">${cvButton()}</div>`);
      const R = Math.floor(window.innerHeight / U);
      aside.append(name, menu, contact);
      // a short window with the parts of the page: the name block gives up its empty row
      place(name, 2, 5, 2, 3, 0);
      const nameRows = toc && R < 14 && rowsNeeded(name, 3) === 3 ? 3 : 4;
      place(name, 2, 5, 2, nameRows, 0);
      // the menu keeps the height of its tallest state so nothing jumps between pages
      const treeRows = menuMaxRows(menu, rt);
      // with the parts of the page, only the tree shown now has to fit, not the tallest one
      const treeNow = toc ? rowsNeeded(menu, 1) : treeRows;
      if (toc) menu.append(toc);
      const menuRows = toc ? Math.max(treeRows, menuMaxRows(menu, rt)) : treeRows;
      // contact: the contact card of the about page without its name and intro, as tall as
      // it needs (its type follows the grid module), down to the last full row of the
      // window, never over the menu. The three blocks are glued: the menu starts under the
      // name and stretches down to the contact.
      place(contact, 2, 5, 1, 1, 0);
      let contactRows = rowsNeeded(contact, 3);
      const rMenu = 2 + nameRows;
      // a window too short for both: the contact block leaves out the place (.compact)
      if (rMenu + menuRows + contactRows - 1 > R) { contact.classList.add('compact'); contactRows = rowsNeeded(contact, toc ? 2 : 3); }
      // still too tall with the parts of the page: the contact stays at the bottom of the window
      // and the list of parts scrolls inside the menu (the pages and two parts stay in view)
      const rContact = toc ? Math.max(rMenu + treeNow + 1, R - contactRows + 1) : Math.max(rMenu + menuRows, R - contactRows + 1);
      place(menu, 2, 5, rMenu, rContact - rMenu, 0);
      place(contact, 2, 5, rContact, contactRows, 0);
      if (toc) { menu.classList.add('with-toc'); markToc(); }
    } else {
      // Phones: a header of 10 x 2 cells that stays at the top of the screen (A1:J2): the
      // name and role, "read cv" and the menu button (no breadcrumb: the menu shows where the
      // page is). The menu button opens a drawer under the header, over the page: the pages,
      // then the contact card.
      state.rowOff = 2;
      const name = cell('bar-name', `<a class="bar-who" href="${HOME}">${o.name.map(esc).join(' ')}</a><span class="bar-role">${esc(o.roleShort || [].concat(o.role).join(', '))}</span>`);
      const cv = cell('bar-btn', '↗ read cv', 'a', { href: o.cv, target: '_blank', rel: 'noopener' });
      const toggle = cell('bar-btn bar-toggle', `menu ${state.menuOpen ? '−' : '+'}`, 'button',
        { type: 'button', 'aria-expanded': String(state.menuOpen), 'aria-controls': 'panel' });
      toggle.onclick = () => { state.menuOpen = !state.menuOpen; renderAside(route()); };
      aside.append(name, cv, toggle);
      place(name, 1, 7, 1, 2, 0);
      place(cv, 8, 10, 1, 1, 0);
      place(toggle, 8, 10, 2, 1, 0);
      if (!state.menuOpen) return;
      // the drawer is its own grid, from row 3 of the page (rowOffset 2 for the coordinates);
      // a tap on the veiled page around it closes it
      const panel = h('div', { class: 'panel', id: 'panel' });
      panel.addEventListener('click', e => { if (e.target === panel) { state.menuOpen = false; renderAside(route()); } });
      const menu = cell('menu', '<p class="k">pages</p>');
      menu.append(buildTree(rt));
      const contact = cell('contact contact-box', '<p class="k">contact</p>' + contactCard() + `<div class="case-actions">${cvButton()}</div>`);
      panel.append(menu, contact);
      aside.append(panel);
      place(menu, 1, 10, 1, 1, 0, 2);
      const mr = rowsNeeded(menu, 1);
      place(menu, 1, 10, 1, mr, 0, 2);
      place(contact, 1, 10, mr + 1, 1, 0, 2);
      place(contact, 1, 10, mr + 1, rowsNeeded(contact, 2), 0, 2);
    }
  }

  // ---------------------------------------------------------------- blocks
  // A band is a row of blocks laid side by side; c = [first, last] content
  // column (0..13). Bands stack vertically with one empty grid row between.
  // Phones stack the blocks in reading order (see layout()).
  // tag (optional): an element set on the empty grid row just above the block, outside any
  // cell (see layout()).
  const B = (el, c, min) => ({ el, c, min });
  function placeTag(b, r) {
    if (!b.tag) return;
    b.tag.style.gridColumn = b.el.style.gridColumn;
    b.tag.style.gridRow = (r - 1) + ' / span 1';
  }
  const L = [0, 8], R = [10, 13], FULL = [0, 13], T1 = [0, 3], T2 = [5, 8], T3 = [10, 13];


  function metaBlock(p) {
    const rows = [];
    const add = (k, v) => { if (v) rows.push(`<dt>${k}</dt><dd>${esc(v)}</dd>`); };
    add('role', p.role); add('team', p.team); add('with', p.partner); add('period', p.period);
    if (p.stack) add('stack', p.stack.join(', '));
    add('status', p.status === 'wip' ? 'in progress' : p.status);
    return B(cell('', `<p class="k">facts</p><dl class="meta">${rows.join('') || '<dt>todo</dt><dd>add role, team, period in site.json</dd>'}</dl>`), R, 2);
  }

  function linksBlock(p) {
    const items = [];
    (p.links || []).forEach(l => items.push(`<li><a href="${esc(l.href)}" target="_blank" rel="noopener">↗ ${esc(l.label)}</a></li>`));
    if (p.pdf) {
      items.push(`<li><a href="${esc(p.pdf)}" target="_blank" rel="noopener">↗ read the report</a></li>`);
      items.push(`<li><a href="${esc(p.pdf)}" download>↓ download pdf</a></li>`);
    }
    const fig = p.cover ? `<figure class="figure"><img src="${esc(pagePath(p) + p.cover)}" alt="${esc(p.coverAlt || p.title)}"></figure>` : '';
    return B(cell('', `${fig}<p class="k">links</p><ul class="links">${items.join('') || '<li class="muted mono">no links yet</li>'}</ul>`), R, 2);
  }

  function titleBlock(kicker, title, lede) {
    return B(cell('', `<p class="k">${esc(kicker)}</p><h1>${esc(title)}</h1>${lede ? `<p class="lede">${esc(lede)}</p>` : ''}`), L, 2);
  }

  // Phones: none here, the footer bar takes their place (see footer).
  function siblings(rt) {
    if (MODE !== 'desk') return [];
    const ks = rt.section.children, i = ks.indexOf(rt.page);
    const prev = ks[(i - 1 + ks.length) % ks.length], next = ks[(i + 1) % ks.length];
    const link = (p, k, txt, cls) => cell('sib ' + (cls || ''), `<p class="k">${k}</p><p class="mono" style="margin:0">${txt}</p>`, 'a', { href: p });
    return [
      B(link(pageHref(prev), 'previous', '← ' + esc(prev.title)), T1, 1),
      B(link(sectionHref(rt.section), 'parent', '↑ ' + esc(rt.section.title)), T2, 1),
      B(link(pageHref(next), 'next', esc(next.title) + ' →', 'right'), T3, 1)
    ];
  }

  // Phones: every page ends with a footer across the whole width (A to J), its cells glued
  // together: on a page of a section, one row with the previous page, the section and the
  // page's place in it, and the next page; then the contact block, the CV in its bottom
  // right corner. Nothing comes under it (see layout()).
  function footer(rt) {
    let nav = null;
    if (rt.type === 'child') {
      const ks = rt.section.children, i = ks.indexOf(rt.page);
      const prev = ks[(i - 1 + ks.length) % ks.length], next = ks[(i + 1) % ks.length];
      nav = cell('foot-nav',
        `<a href="${pageHref(prev)}" title="${esc(prev.title)}" aria-label="Previous page: ${esc(prev.title)}">←</a>` +
        `<a class="foot-mid" href="${sectionHref(rt.section)}" aria-label="All ${esc(rt.section.title)} (page ${i + 1} of ${ks.length})">${esc(rt.section.title)} · ${i + 1} / ${ks.length}</a>` +
        `<a href="${pageHref(next)}" title="${esc(next.title)}" aria-label="Next page: ${esc(next.title)}">→</a>`,
        'nav', { 'aria-label': 'Pages of ' + rt.section.title });
    }
    const contact = cell('foot-contact', `<p class="foot-name">${SITE.owner.name.map(esc).join(' ')}</p>` + contactCard(cvButton('↗ read cv')));
    return { nav, contact };
  }

  // Preview cards (home "try it" and section cards with demos)
  const previews = [];
  // Preview cards of the pages (home, section pages): 6 rows on desktop; on phones a square,
  // as many rows as the 8 columns it spans.
  const cardRows = () => MODE === 'desk' ? 6 : 8;
  function previewCard(p, kicker, c) {
    const e = cell('fixed', `<p class="k">${esc(kicker)}</p><p class="card-title">▶ ${esc(p.title)}</p>`, 'a', { href: pageHref(p) });
    if (p.video) {
      // recorded run: just plays (muted, looping) while the card is on screen
      const v = h('video', { class: 'preview', muted: '', loop: '', playsinline: '', preload: 'metadata', poster: p.poster || null, 'aria-hidden': 'true' });
      v.muted = true;
      v.src = p.video;
      if (window.PausedTint) PausedTint.attach(v);     // site colours while it waits its turn
      e.append(v, h('p', { class: 'caption' }, esc(p.caption || '')));
      previews.push({ el: e, video: v, demo: null, step: null });
    } else {
      const cv = h('canvas', { class: 'preview', 'aria-hidden': 'true' });
      e.append(cv, h('p', { class: 'caption' }, esc(p.caption || '')));
      previews.push({ el: e, canvas: cv, demo: p.demo, step: null });
    }
    return B(e, c, cardRows());
  }

  // Home: pinned pages (home.pinned in site.json, "section/page" paths). Same block as the
  // preview cards; only the texts differ: category · date · partner · status on top, the
  // name (▶ only when the page has a demo), and the short description at the bottom.
  // Pages without a demo show their cover image in the preview area, or else the description.
  function pinnedPages() {
    const pins = SITE.home.pinned;
    if (!Array.isArray(pins)) return allPages().filter(p => p.demo).slice(0, 3);
    return pins.map(path => {
      const rt = routeFor(String(path).replace(/^\/+|\/+$/g, '') + '/');
      return rt && rt.page;
    }).filter(Boolean).slice(0, 3).sort(byEnd);     // most recent first, like everywhere
  }

  // Project facts shared by the home blocks: category and date in bold anthracite, then
  // partner and status; keywords (tags) in bold green. TODO values stay highlighted.
  const val = v => /^\s*TODO/i.test(v) ? `<span class="todo">${esc(v)}</span>` : esc(v);
  function projectMeta(p) {
    const bits = [p.kind, p.period].filter(Boolean).map(v => `<b class="meta-strong">${val(v)}</b>`);
    if (p.partner) bits.push('with ' + val(p.partner));
    if (p.status === 'wip' || p.status === 'current') bits.push('ongoing');
    return bits.join(' · ');
  }
  const projectTags = p => p.tags && p.tags.length
    ? `<p class="card-tags">${p.tags.map(t => `<b>${esc(t)}</b>`).join(' · ')}</p>` : '';
  // the key result of a page ("proof" in site.json: {value, label}), on its cards
  const projectProof = p => p.proof ? `<p class="card-proof"><b>${esc(p.proof.value)}</b> ${esc(p.proof.label)}</p>` : '';

  function pinnedCard(p, c) {
    const meta = projectMeta(p);
    const title = (p.demo ? '▶ ' : '') + esc(p.cardTitle || p.title);   // "cardTitle": a shorter title for cards
    const desc = val(p.summary || '');
    if (p.video || (p.demo && window.DEMOS && DEMOS[p.demo] && DEMOS[p.demo].preview)) {
      const b = previewCard(p, '', c);           // the preview card itself, untouched
      b.el.querySelector('.k').innerHTML = meta;
      b.el.querySelector('.card-title').innerHTML = title;
      b.el.insertAdjacentHTML('beforeend', projectProof(p) + projectTags(p));     // key result, then keywords at the bottom
      b.el.querySelector('.caption').innerHTML = desc;
      return b;
    }
    const e = cell('fixed', `<p class="k">${meta}</p><p class="card-title">${title}</p>`, 'a', { href: pageHref(p) });
    if (p.cover) {
      e.append(h('img', { class: 'preview', loading: 'lazy', decoding: 'async', src: pagePath(p) + p.cover, alt: p.coverAlt || '' }), h('p', { class: 'caption' }, desc));
    } else {
      e.append(h('p', { class: 'pin-text' }, desc));
    }
    e.insertAdjacentHTML('beforeend', projectProof(p) + projectTags(p));
    return B(e, c, cardRows());
  }

  // Section pages: the card's kind ("write-up", "document"...) names the block from above;
  // inside, the same facts as on the home page: category and date, name, keywords, summary.
  function staticCard(p, c) {
    const kind = p.layout === 'document' ? 'document' : p.status === 'wip' ? 'in progress' : 'write-up';
    const meta = projectMeta(p);
    const e = cell(MODE === 'desk' ? '' : 'fixed', (meta ? `<p class="k">${meta}</p>` : '') + `<p class="card-title">${esc(p.title)}</p><p class="card-sum">${val(p.summary || '')}</p>${projectProof(p)}${projectTags(p)}`, 'a', { href: pageHref(p) });
    const b = B(e, c, MODE === 'desk' ? 2 : cardRows());     // desktop: as tall as its text (the row then evens out); phones: a square too
    b.tag = h('span', { class: 'block-tag' }, kind);
    return b;
  }

  // ---------------------------------------------------------------- recorded runs
  // Project page: plays once from the start; pauses whenever it is not entirely visible and
  // resumes when it is again; once finished it stays on its last frame, and replays from the
  // start only if it is entirely visible and the pointer moves over it.
  const videoWatchers = [];
  function watchVideo(v) {
    let full = false, ended = false;
    const update = () => {
      if (ended) return;
      if (full && !reduceMotion && document.visibilityState === 'visible') v.play().catch(() => {});
      else v.pause();
    };
    const io = new IntersectionObserver(es => { full = es[es.length - 1].intersectionRatio >= 0.99; update(); }, { threshold: [0, 0.5, 0.99, 1] });
    io.observe(v);
    v.addEventListener('ended', () => { ended = true; });
    v.parentElement.addEventListener('mouseenter', () => {
      if (!ended || !full) return;
      ended = false; v.currentTime = 0; update();
    });
    const onVis = () => update();
    document.addEventListener('visibilitychange', onVis);
    videoWatchers.push(() => { io.disconnect(); document.removeEventListener('visibilitychange', onVis); v.pause(); });
  }
  function stopVideos() { while (videoWatchers.length) videoWatchers.pop()(); }

  // The recorded run (preview): the video, its badge, and its playback rules. Clicking it
  // opens the live simulation page. Shared by the "lab" and "case" layouts, unchanged.
  function recordedRun(p) {
    const wrap = h('a', { class: 'rec', href: simHref(p), 'aria-label': 'Open the live simulation' });
    const v = h('video', { muted: '', playsinline: '', preload: 'metadata', poster: p.poster || null, 'aria-hidden': 'true' });
    v.muted = true;
    v.src = p.video;
    wrap.append(v, h('span', { class: 'rec-badge' }, '● recording, not live'));
    if (window.PausedTint) PausedTint.attach(v);       // site colours while paused
    watchVideo(v);
    v.addEventListener('loadedmetadata', relayout);
    return wrap;
  }

  // ---------------------------------------------------------------- templates
  async function bandsFor(rt) {
    if (rt.type === 'home') {
      // Home has no breadcrumb: headline, then the pinned pages, then what is new.
      // Every block is named by a tag floating on the grid just above it.
      const bands = [];
      const hm = SITE.home;
      const named = (b, name) => (b.tag = h('span', { class: 'block-tag' }, esc(name)), b);
      const seekLine = SITE.owner.seeking ? `<p class="hero-seeking"><span class="hero-seeking-k">looking for</span> ${esc(SITE.owner.seeking)}</p>` : '';
      const hero = named(B(cell('hero', `<h1>${esc(hm.headline)}</h1><p class="lede">${esc(hm.lede)}</p>${seekLine}${heroActions()}`), L, 3), 'intro');
      // "now": a list of short items, each opening on its keyword in **bold**
      const nowHtml = [].concat(hm.now).map(t => `<p>${esc(t).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')}</p>`).join('');
      const now = named(B(cell('', `<div class="now-list">${nowHtml}</div><ul class="links"><li><a href="${esc(SITE.owner.cv)}" target="_blank" rel="noopener">↗ read cv</a></li></ul>`), R, 3), 'currently');
      bands.push([hero, now]);
      const pages = allPages();
      const wip = pages.filter(p => p.status === 'wip');
      const latest = hm.latest ? pages.find(p => p.id === hm.latest)
        : pages.filter(p => p.date && p.status !== 'wip').sort((a, b) => b.date.localeCompare(a.date))[0];
      // "on the bench": what I am looking for (home.seeking), then the pages in progress
      const sk = hm.seeking;
      const pageLink = path => { const r = routeFor(String(path).replace(/^\/+|\/+$/g, '') + '/'); return r && r.page ? `<a href="${pageHref(r.page)}">${esc(r.page.cardTitle || r.page.title)}</a>` : ''; };
      const seeking = sk ? `<p class="card-title">${esc(sk.title)}</p>` +
        (sk.text ? `<p class="card-sum">${esc(sk.text)}</p>` : '') +
        (sk.items ? `<ul class="bench-list">${sk.items.map(x => `<li><b>${esc(x.label)}.</b> ${esc(x.text)}` +
          ((x.pages || []).length ? ` <span class="muted">(${x.pages.map(pageLink).filter(Boolean).join(', ')})</span>` : '') + '</li>').join('')}</ul>` : '') : '';
      const wipHtml = wip.map(p => (projectMeta(p) ? `<p class="k">${projectMeta(p)}</p>` : '') + `<p class="card-title"><a href="${pageHref(p)}" style="text-decoration:none">${esc(p.title)}</a></p><p class="card-sum">${val(p.bench || p.summary || '')}</p>` + projectTags(p)).join('<br>');
      const bench = [seeking, wipHtml].filter(Boolean).join('<br>');
      const pinned = pinnedPages();
      if (pinned.length) bands.push(pinned.map((p, i) => {
        const b = pinnedCard(p, [T1, T2, T3][i]);
        b.eq = true;
        return named(b, i === 0 ? 'selected work' : '');    // one name for the row; an empty tag keeps the card's own first line inside it
      }));
      // nothing sought and nothing in progress: no such row (the latest page would stand alone
      // beside an empty column)
      if (bench) bands.push([
        named(B(cell('', bench), L, 3), sk ? (sk.label || 'looking for') : 'in progress'),
        latest ? named(B(cell('', `${latest.date ? `<p class="k">${esc(latest.date)}</p>` : ''}<p class="card-title">${esc(latest.title)}</p><p class="card-sum">${esc(latest.summary || '')}</p>`, 'a', { href: pageHref(latest) }), R, 3), 'latest') : null
      ].filter(Boolean));
      return bands;
    }

    const bands = [];   // no breadcrumb: the menu on the left (the drawer on phones) shows where the page is

    if (rt.type === 'section') {
      const s = rt.section;
      const title = B(cell('', `<h1>${esc(s.title)}</h1>${s.intro ? `<p class="lede">${esc(s.intro)}</p>` : ''}`), L, 2);
      title.tag = h('span', { class: 'block-tag' }, 'section');
      const kids = s.children;
      // beside the intro, the section at a glance, worked out from its pages (see sectionFacts)
      const glance = sectionFacts(s);
      bands.push(glance ? [title, B(glance, R, 2)] : [title]);
      const hasPreview = p => p.video || (p.demo && window.DEMOS && DEMOS[p.demo] && DEMOS[p.demo].preview);
      // Cards in rows with no empty slot: 3 columns, or 2 when the count calls for it
      // (2 or 4 cards; a last row of 2 after rows of 3). Two cards share the width equally.
      const HALF = [[0, 5], [8, 13]], THIRD = [T1, T2, T3];
      const rows = [];
      for (let i = 0; i < kids.length;) {
        const left = kids.length - i;
        const k = left === 4 || left === 2 ? 2 : left === 1 ? 1 : 3;
        rows.push(kids.slice(i, i + k)); i += k;
      }
      for (const row of rows) {
        const cols = row.length === 3 ? THIRD : row.length === 2 ? HALF : [L];
        bands.push(row.map((p, j) => {
          let b;
          if (!hasPreview(p) && !p.cover) b = staticCard(p, cols[j]);
          else {
            b = pinnedCard(p, cols[j]);      // preview card, home format (cover image if no demo)
            b.tag = h('span', { class: 'block-tag' }, hasPreview(p) ? 'interactive' : p.layout === 'document' ? 'document' : 'write-up');
          }
          b.eq = true;
          return b;
        }));
      }
      return bands;
    }

    const p = rt.page;
    if (rt.type === 'child' && p.layout === 'case') return bands.concat(await caseBands(rt));
    if ((rt.type === 'child' || rt.type === 'single') && p.layout === 'role') return bands.concat(await roleBands(rt));
    const body = rt.type === 'sim' ? '' : await loadMd(p);     // the simulation page has no text of its own
    const bodyBlock = B(cell('', `<div class="prose">${body}</div>`), L, 6);

    if (rt.type === 'single') {
      const facts = (p.facts || []).map(f => `<dt>${esc(f[0])}</dt><dd>${esc(f[1])}</dd>`).join('');
      const side = (p.side || []).map(g => `<p class="k" style="margin-top:14px">${esc(g.title)}</p>${g.items.map(i => `<p style="margin:0 0 6px;font-size:14.5px;line-height:1.45">${esc(i)}</p>`).join('')}`).join('');
      bands.push([titleBlock(p.kicker || 'page', p.headline || p.title, p.lede), B(cell('', `<p class="k">facts</p><dl class="meta">${facts}</dl>`), R, 2)]);
      bands.push([bodyBlock, B(cell('', side), R, 4)]);
      return bands;
    }

    if (rt.type === 'sim') {
      bands.push([titleBlock('live simulation', p.title, p.liveLede || p.subtitle),
        B(cell('', `<p class="k">back</p><ul class="links"><li><a href="${pageHref(p)}">← the write-up and the recorded run</a></li></ul>`), R, 2)]);
      const host = cell('demo-host');
      host.append(h('p', { class: 'k' }, 'live / ' + esc(p.demoNote || 'simplified model')));
      const mountPoint = h('div');
      host.append(mountPoint);
      if (window.DEMOS && DEMOS[p.demo]) DEMOS[p.demo].mount(mountPoint, { onResize: relayout, base: pagePath(p), seed: p.liveSeed });
      bands.push([B(host, FULL, 8)]);
      return bands;
    }

    // child pages
    bands.push([titleBlock(rt.section.title, p.title, p.subtitle), metaBlock(p)]);
    if (hasSim(p)) {
      // A recording of one run instead of the live demo: nothing is computed on this page.
      const host = cell('demo-host');
      host.append(h('p', { class: 'k' }, 'recorded run / ' + esc(p.demoNote || 'simplified model')));
      host.append(recordedRun(p));
      host.append(h('div', { class: 'rec-bar' },
        `<p class="caption">${esc(p.videoCaption || 'A recording of one run. The live version runs the whole pipeline in your browser.')}</p>` +
        `<a class="btn rec-go" href="${simHref(p)}">▶ run the live simulation</a>`));
      bands.push([B(host, FULL, 8)]);
    } else if (p.layout === 'lab' && p.demo && window.DEMOS && DEMOS[p.demo]) {
      const host = cell('demo-host');
      host.append(h('p', { class: 'k' }, 'interactive / ' + esc(p.demoNote || 'simplified model')));
      const mountPoint = h('div');
      host.append(mountPoint);
      DEMOS[p.demo].mount(mountPoint, { onResize: relayout, base: pagePath(p) });
      bands.push([B(host, FULL, 8)]);
    }
    if (p.layout === 'document' && p.pdf) {
      const viewer = cell('fixed', `<p class="k">document</p><iframe src="${esc(p.pdf)}#view=FitH" title="${esc(p.title)} (PDF)" style="flex:1;width:100%;border:1px solid var(--line);background:#fff"></iframe>`);
      bands.push([B(viewer, FULL, 12)]);
    }
    bands.push([bodyBlock, linksBlock(p)]);
    bands.push(siblings(rt));
    return bands;
  }

  // A section at a glance, from its pages: how many, the period they cover, partners, live
  // demos, and what is still going on. "noun" in site.json names the pages ("projects", "roles").
  const monthName = ym => { const [y, m] = String(ym).split('-'); return m ? new Date(+y, +m - 1, 15).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : y; };
  function sectionFacts(s) {
    const kids = s.children;
    if (!kids.length) return null;
    const rows = [];
    rows.push(['pages', `${kids.length} ${esc(s.noun || (kids.length > 1 ? 'pages' : 'page'))}`]);
    const starts = kids.map(p => p.start).filter(Boolean).sort(), ends = kids.map(p => p.end || p.start).filter(Boolean).sort();
    if (starts.length) rows.push(['period', `${monthName(starts[0])} – ${monthName(ends[ends.length - 1])}`]);
    const partners = [...new Set(kids.map(p => p.partner).filter(Boolean))];
    if (partners.length) rows.push(['with', partners.map(esc).join(', ')]);
    const demos = kids.filter(p => p.demo).length;
    if (demos) rows.push(['live demos', String(demos)]);
    const now = kids.filter(p => p.status === 'current' || p.status === 'wip');
    if (now.length) rows.push(['ongoing', now.map(p => `<a href="${pageHref(p)}">${esc(p.cardTitle || p.title)}</a>`).join(', ')]);
    return cell('', `<p class="k">at a glance</p><dl class="meta">${rows.map(([t, v]) => `<dt>${t}</dt><dd>${v}</dd>`).join('')}</dl>`);
  }

  // ---------------------------------------------------------------- experience ("role" layout)
  // A lighter "case" for a job, a role or a volunteering: header and facts, then main blocks
  // (columns 1-9) each with an optional box beside it (11-14), then an optional note. Everything comes from page.json in the page folder:
  //   header {label, title, subtitle, tags}, facts {label, rows},
  //   bands [{main {label, md}, aside {label, rows | md, caption}}], note {label, md}.
  // A missing block takes no cell.
  async function roleBands(rt) {
    const p = rt.page, base = pagePath(p);
    const d = await loadJson(base + (p.page || 'page.json'));
    if (!d) return [[B(cell('', `<p class="todo">Write ${esc(base)}page.json to fill this page.</p>`), L, 2)]];
    const k = t => `<p class="k">${esc(t)}</p>`;
    const val = v => /^\s*(\[TO CONFIRM[^\]]*\]|TODO)/i.test(v) ? `<span class="todo">${esc(v)}</span>` : esc(v);
    const dl = (rows, stacked) => `<dl class="meta${stacked ? ' stacked' : ''}">${(rows || []).map(([dt, dd]) => `<dt>${esc(dt)}</dt><dd>${val(dd)}</dd>`).join('')}</dl>`;
    const md = name => name ? mdFile(base, name) : Promise.resolve('');
    const bandsIn = d.bands || [];
    const [mains, asides, note, headText] = await Promise.all([
      Promise.all(bandsIn.map(b => md(b.main && b.main.md))),
      Promise.all(bandsIn.map(b => md(b.aside && b.aside.md))),
      md(d.note && d.note.md), md(d.header && d.header.md)]);

    if (d.entries) return roleEntries(rt, d, { k, dl, md });

    const hd = d.header || {};
    const cvBtn = hd.contact && (hd.buttons || []).find(x => x.cv);
    // "contact": true makes the header the owner's contact card (see contactCard)
    const head = cell('case-head role-head' + (hd.contact ? ' contact-box' : ''), k(hd.label || rt.section.title) +
      `<h1>${esc(hd.title || (hd.contact ? SITE.owner.name.join(' ') : p.title))}</h1>` +
      (hd.subtitle ? `<p class="lede">${esc(hd.subtitle)}</p>` : '') +
      (hd.tags && hd.tags.length ? `<p class="case-tags">${hd.tags.map(esc).join(' · ')}</p>` : '') +
      (hd.md ? `<div class="prose role-head-text">${headText}</div>` : '') +    // a text under the lede ("md")
      (hd.contact ? contactCard(MODE === 'desk' && cvBtn ? cvButton(cvBtn.label) : '') : ''));
    // buttons ({label, href, download, ifExists}): with "ifExists", only once the file is found;
    // with "cv": true, the CV of site.json, opened in a new tab (on desktop, the
    // contact card carries it at the end of its last row instead)
    const buttons = (hd.buttons || []).filter(x => !(x === cvBtn && MODE === 'desk'));
    if (buttons.length) {
      const row = h('div', { class: 'case-actions' });
      for (const x of buttons) {
        const a = h('a', { class: 'btn', href: x.cv ? SITE.owner.cv : x.href, download: x.download ? '' : null,
          target: x.download ? null : '_blank', rel: x.download ? null : 'noopener' }, esc(x.label));
        if (x.ifExists) {
          a.style.display = 'none';
          fetch(x.href, { method: 'HEAD', cache: 'no-cache' }).then(r => { if (r.ok) { a.style.display = ''; relayout(); } }).catch(() => {});
        }
        row.append(a);
      }
      head.append(row);
    }
    // columns: main blocks 1-9 and boxes 11-14 by default; "columns": {"main": [0, 7], "aside": [9, 13]}
    // in page.json changes them for the whole page
    const LM = d.columns && d.columns.main || L, RA = d.columns && d.columns.aside || R;
    const factsB = d.facts ? B(cell('', k(d.facts.label || 'facts') + dl(d.facts.rows)), RA, 2) : null;

    const mainCell = (b, i) => cell('role-main', k(b.main.label || '') + (b.main.md ? `<div class="prose case-list">${mains[i]}</div>` : '') +
      (b.main.rows ? dl(b.main.rows, b.main.stacked) : ''));
    const asideCell = (b, i) => cell('role-aside', k(b.aside.label || 'at a glance') +
      (b.aside.rows ? dl(b.aside.rows, b.aside.stacked) : '') + (b.aside.md ? `<div class="prose case-list">${asides[i]}</div>` : '') +
      (b.aside.caption ? `<p class="caption">${esc(b.aside.caption)}</p>` : ''));
    const photoCell = () => {
      if (!d.photo || !(d.photo.src || SITE.owner.photo)) return null;   // no photo yet: no cell rather than a silhouette
      const ph = d.photo, src = ph.src ? base + ph.src : null;
      return cell('photo fixed role-photo', src ? `<img src="${esc(src)}" alt="${esc(ph.alt || 'Portrait of ' + SITE.owner.name.join(' '))}">` : photoHtml());
    };

    // "flow": true. No columns given by hand: the blocks come in reading order and the page
    // places them itself (see flowBand). Running text goes to the main column; short blocks
    // (rows of facts, the facts, the boxes) go to the side column, next to the block they go
    // with or in the first gap tall enough. "wide": true on a main block runs it across the
    // page; "side": true sends a main block to the side column.
    if (d.flow) {
      if (hd.contact) head.classList.add('fixed');
      const blocks = [];
      const add = (el, kind, min, near) => {
        const b = B(el, kind === 'side' ? RA : kind === 'wide' ? FULL : LM, min);
        b.kind = kind; if (near) b.near = near;
        blocks.push(b); return b;
      };
      const headB = add(head, 'main', hd.contact ? (MODE === 'desk' ? 4 : 9) : 2);
      const ph = photoCell();
      if (ph) add(ph, 'side', MODE === 'desk' ? 4 : 8, headB);
      if (factsB) { factsB.kind = 'side'; factsB.near = headB; blocks.push(factsB); }
      bandsIn.forEach((b, i) => {
        let mainB = null;
        if (b.main) mainB = add(mainCell(b, i), b.main.wide ? 'wide' : b.main.side || !b.main.md ? 'side' : 'main', 2);
        if (b.aside) add(asideCell(b, i), 'side', 2, mainB && mainB.kind === 'main' ? mainB : null);
      });
      if (d.note) add(cell('', k(d.note.label || 'note') + `<div class="prose">${note}</div>`), d.note.column === 'main' ? 'main' : 'wide', 1);
      blocks.flow = true;
      return rt.type === 'child' ? [blocks, siblings(rt)] : [blocks];
    }

    // Two columns, each packed from the top with one empty row (the tag) between its blocks:
    // left, the header then the main blocks; right, the facts then the boxes, each box no
    // higher than the main block it goes with. A main block with "full": true runs across
    // the page, under both columns; what follows starts under it.
    const placed = [];               // in placing order: a cell only refers to cells before it
    let lastL = null, lastR = null;
    const addL = b => { if (lastL) b.after = lastL; lastL = b; placed.push(b); return b; };
    const addR = b => { if (lastR) b.after = lastR; lastR = b; placed.push(b); return b; };
    // the contact card keeps a fixed size, its type following the grid module: 4 rows on
    // desktop (G4:O7), 9 on phones (B5:I13)
    if (hd.contact) head.classList.add('fixed');
    addL(B(head, LM, hd.contact ? (MODE === 'desk' ? 4 : 9) : 2));
    // "photo": a square portrait at the top of the right column ({src, alt}; without src, the
    // owner's photo of site.json, or the placeholder)
    // no photo yet: no cell at all rather than a placeholder silhouette
    if (d.photo && (d.photo.src || SITE.owner.photo)) {
      const ph = d.photo, src = ph.src ? base + ph.src : null;
      const el = cell('photo fixed role-photo', src ? `<img src="${esc(src)}" alt="${esc(ph.alt || 'Portrait of ' + SITE.owner.name.join(' '))}">` : photoHtml());
      addR(B(el, RA, MODE === 'desk' ? 4 : 8));
    }
    if (factsB) addR(factsB);
    bandsIn.forEach((b, i) => {
      const mainEl = b.main ? cell('role-main', k(b.main.label || '') + (b.main.md ? `<div class="prose case-list">${mains[i]}</div>` : '') +
        (b.main.rows ? dl(b.main.rows, b.main.stacked) : '')) : null;
      let mainB = null;
      if (mainEl && b.main.full) {
        const w = B(mainEl, FULL, 2);
        const above = [lastL, lastR].filter(Boolean);
        w.under = () => above;
        placed.push(w); lastL = lastR = w;
      } else if (mainEl) mainB = addL(B(mainEl, LM, 2));
      if (b.aside) {
        const a = B(cell('role-aside', k(b.aside.label || 'at a glance') +
          (b.aside.rows ? dl(b.aside.rows, b.aside.stacked) : '') + (b.aside.md ? `<div class="prose case-list">${asides[i]}</div>` : '') +
          (b.aside.caption ? `<p class="caption">${esc(b.aside.caption)}</p>` : '')), mainB || b.aside.side === 'right' ? RA : LM, 2);
        // a box without a main block goes under the main blocks, or with "side": "right" under
        // the boxes of the right column
        if (mainB) { a.with = mainB; addR(a); } else if (b.aside.side === 'right') addR(a); else addL(a);
      }
    });
    // the note: under the main blocks ("column": "main"), or across the page
    const noteEl = d.note ? cell('', k(d.note.label || 'note') + `<div class="prose">${note}</div>`) : null;
    if (noteEl && d.note.column === 'main') addL(B(noteEl, LM, 1));
    const bands = [placed];
    if (noteEl && d.note.column !== 'main') bands.push([B(noteEl, FULL, 1)]);
    if (rt.type === 'child') bands.push(siblings(rt));
    return bands;
  }

  // The owner's contact card, from site.json: "based" (one line or a list of lines), the
  // email ("email" in owner, only if set) and the web profiles of "contact".
  // "cv": a link set at the end of the last row, on its right.
  function contactCard(cv, { seeking = true } = {}) {
    const o = SITE.owner, rows = [];
    if (o.seeking && seeking) rows.push(['seeking', esc(o.seeking), 'looking for']);
    if (o.based) rows.push(['based', [].concat(o.based).map(esc).join('<br>')]);
    if (o.email) rows.push(['email', `<a href="mailto:${esc(o.email)}">${esc(o.email)}</a>`]);
    const web = o.contact.filter(c => /^https?:/.test(c.href || ''));
    if (web.length) rows.push(['profiles', web.map(c => `<a href="${esc(c.href)}" target="_blank" rel="noopener">${esc(c.label)}</a>`).join('<span class="sep"> · </span>')]);
    if (cv && rows.length) rows[rows.length - 1][1] = `<span>${rows[rows.length - 1][1]}</span>${cv}`;
    return `<dl class="meta contact-card${cv ? ' with-cv' : ''}">${rows.map(([t, v, label]) => `<dt class="c-${t}">${label || t}</dt><dd class="c-${t}">${v}</dd>`).join('')}</dl>`;
  }
  // The CV of site.json: opened in a new tab.
  const cvButton = (label = '↗ Read CV') =>
    `<a class="btn" href="${esc(SITE.owner.cv)}" target="_blank" rel="noopener">${esc(label)}</a>`;
  // Home headline: the ways to reach the owner, the CV first (filled), then the email if set,
  // then the web profiles of "contact".
  function heroActions() {
    const o = SITE.owner;
    const web = o.contact.filter(c => /^https?:/.test(c.href || ''));
    return '<div class="case-actions hero-actions">' +
      `<a class="btn case-demo" href="${esc(o.cv)}" target="_blank" rel="noopener">↗ Read my CV</a>` +
      (o.email ? `<a class="btn" href="mailto:${esc(o.email)}">✉ Email me</a>` : '') +
      web.map(c => `<a class="btn" href="${esc(c.href)}" target="_blank" rel="noopener">${esc(c.label.replace(/^↗\s*/, '↗ ').replace(/linkedin/i, 'LinkedIn').replace(/github/i, 'GitHub'))}</a>`).join('') +
      '</div>';
  }

  // A "role" page that gathers several engagements of the same kind (e.g. volunteer work):
  // the page header, then one big block per entry, in which the entry's own header, its
  // facts and its text blocks sit as cards on a small regular grid. Add an entry to
  // "entries" in page.json to add a big block: {tag, title, subtitle, tags, facts, blocks}.
  async function roleEntries(rt, d, { k, dl, md }) {
    const p = rt.page;
    const hd = d.header || {};
    const bands = [[B(cell('case-head role-head', k(hd.label || rt.section.title) + `<h1>${esc(hd.title || p.title)}</h1>` +
      (hd.subtitle ? `<p class="lede">${esc(hd.subtitle)}</p>` : '')), L, 2)]];
    for (const e of d.entries) {
      const texts = await Promise.all((e.blocks || []).map(b => md(b.md)));
      const card = (cls, html) => `<div class="role-card ${cls}">${html}</div>`;
      const cards =
        card('re-head', `<h2 class="re-title">${esc(e.title)}</h2>` + (e.subtitle ? `<p class="lede">${esc(e.subtitle)}</p>` : '') +
          (e.tags && e.tags.length ? `<p class="case-tags">${e.tags.map(esc).join(' · ')}</p>` : '')) +
        (e.facts ? card('re-facts', k(e.facts.label || 'facts') + dl(e.facts.rows)) : '') +
        (e.blocks || []).map((b, i) => card('re-block' + (i === 0 ? ' re-a' : ''), k(b.label || '') + `<div class="prose case-list">${texts[i]}</div>`)).join('');
      bands.push([B(cell('role-entry', k(e.tag || e.title) + `<div class="re-grid${e.facts ? '' : ' no-facts'}">${cards}</div>`), FULL, 2)]);
    }
    bands.push(siblings(rt));
    return bands;
  }

  // ---------------------------------------------------------------- case study ("case" layout)
  // A project told as a case study. Everything it shows comes from the page folder:
  // page.json (structure, short texts, formulas) and the .md files it names.
  const json = new Map();
  function loadJson(url) {
    if (!json.has(url)) json.set(url, fetch(url, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null));
    return json.get(url);
  }

  const fmtDate = iso => {
    const d = iso ? new Date(iso + 'T12:00:00') : null;
    return d && !isNaN(d) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  };

  // Pipeline diagram: boxes on a small grid (col, row), arrows between them. Colours come
  // from the CSS tokens through classes (see .pipe in style.css). A module may carry a number
  // (n), a name and subtitle lines (sub: a string or a list); "style" sets who did it:
  // "filled" (accent background), "outline" (thick accent outline), default (plain), and
  // "accent: true" the lighter highlight. An edge with "loop" runs back under the boxes.
  // "minWidth" (px) keeps the text readable on phones: the diagram then scrolls sideways.
  function pipelineSvg(d) {
    const BW = d.boxWidth || 164, GX = 40, GY = 70, M = 8;
    const key = m => m.id || m.n;
    const at = new Map(d.modules.map(m => [key(m), m]));
    const lines = m => [m.n ? ['pipe-n', m.n] : null, ['pipe-name', m.name],
      ...[].concat(m.sub || []).map(t => ['pipe-sub', t])].filter(Boolean);
    const BH = Math.max(60, ...d.modules.map(m => 18 + 18 + 16 * (lines(m).length - 2) + 8));
    const cols = Math.max(...d.modules.map(m => m.col)) + 1, rows = Math.max(...d.modules.map(m => m.row)) + 1;
    const loopY = M + rows * BH + (rows - 1) * GY + 22;
    const hasLoop = d.edges.some(e => e.loop);
    const W = 2 * M + cols * BW + (cols - 1) * GX, H = hasLoop ? loopY + 24 : 2 * M + rows * BH + (rows - 1) * GY;
    const x = m => M + m.col * (BW + GX), y = m => M + m.row * (BH + GY);
    const out = [`<svg class="pipe" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"${d.minWidth ? ` style="min-width:${d.minWidth}px"` : ''} role="img" aria-label="${esc(d.modules.map(m => (m.n ? m.n + ' ' : '') + m.name).join(', '))}">`,
      '<defs><marker id="pipe-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="pipe-head" d="M0 0 L10 5 L0 10 z"/></marker></defs>'];
    for (const e of d.edges) {
      const a = at.get(e.from), b = at.get(e.to);
      if (!a || !b) continue;
      let path, lx, ly, anchor = 'middle';
      if (e.loop) {                                  // back under the boxes
        const x1 = x(a) + BW / 2, x2 = x(b) + BW / 2;
        path = `M${x1} ${y(a) + BH} V${loopY} H${x2} V${y(b) + BH}`; lx = (x1 + x2) / 2; ly = loopY - 6;
      } else if (a.row === b.row) {                  // same row: straight, side to side
        const yy = y(a) + BH / 2, x1 = a.col < b.col ? x(a) + BW : x(a), x2 = a.col < b.col ? x(b) : x(b) + BW;
        path = `M${x1} ${yy} H${x2}`; lx = (x1 + x2) / 2; ly = yy - 8;
      } else if (a.col === b.col) {                  // same column: two parallel lanes for a loop
        const down = a.row < b.row, xx = x(a) + BW / 2 + (down ? -18 : 18);
        const y1 = down ? y(a) + BH : y(a), y2 = down ? y(b) : y(b) + BH;
        path = `M${xx} ${y1} V${y2}`; lx = xx + (down ? -8 : 8); ly = (y1 + y2) / 2 + 4; anchor = down ? 'end' : 'start';
      } else {                                       // elbow: down (or up), then across
        const xx = x(a) + BW / 2, y1 = a.row < b.row ? y(a) + BH : y(a), yy = y(b) + BH / 2;
        const x2 = a.col > b.col ? x(b) + BW : x(b);
        path = `M${xx} ${y1} V${yy} H${x2}`; lx = (xx + x2) / 2; ly = yy - 8;
      }
      out.push(`<path class="pipe-edge${e.dashed ? ' dashed' : ''}" d="${path}" marker-end="url(#pipe-arrow)"/>`);
      if (e.label) out.push(`<text class="pipe-label" x="${lx}" y="${ly}" text-anchor="${anchor}">${esc(e.label)}</text>`);
    }
    for (const m of d.modules) {
      const cls = 'pipe-box' + (m.accent ? ' accent' : '') + (m.style ? ' ' + m.style : '');
      let ty = y(m) + (m.n ? 18 : 22);
      const txt = lines(m).map(([c, t], i) => {
        if (i) ty += c === 'pipe-name' ? 18 : 16;
        return `<text class="${c}" x="${x(m) + 10}" y="${ty}">${esc(t)}</text>`;
      }).join('');
      out.push(`<g class="${cls}"><rect x="${x(m)}" y="${y(m)}" width="${BW}" height="${BH}"/>${txt}</g>`);
    }
    out.push('</svg>');
    return out.join('');
  }

  // a "formula" may be a list of lines (the LaTeX source split where it breaks): they are set
  // one under the other; a line that is only a break with a spacing ("\\[4pt]") joins them
  const formulaTex = f => {
    if (!Array.isArray(f)) return f;
    let out = '', glued = true;
    for (const line of f) {
      if (/^\s*\\\\(\[[^\]]*\])?\s*$/.test(line)) { out += ' ' + line.trim() + ' '; glued = true; continue; }
      if (out && !glued) out = out.replace(/\\q?quad\s*$/, '');   // the break replaces the spacing
      out += (glued ? '' : ' \\\\ ') + line; glued = false;
    }
    return out;
  };

  async function caseBands(rt) {
    const p = rt.page, base = pagePath(p);
    const d = await loadJson(base + (p.page || 'page.json'));
    if (!d) return [[B(cell('', `<p class="todo">Write ${esc(base)}page.json to fill this page.</p>`), L, 2)]];
    const md = name => name ? mdFile(base, name) : Promise.resolve('');
    const k = t => `<p class="k">${esc(t)}</p>`;
    const [summary, role, how, limits, credits, ...decisionsMd] = await Promise.all([
      md(d.summary && d.summary.md), md(d.role && d.role.md), md(d.how && d.how.md), md(d.limits && d.limits.md),
      md(d.resources && d.resources.credits && d.resources.credits.md), ...(d.decisions || []).map(x => md(x.md))]);
    if ((d.decisions || []).some(x => x.formula)) await ensureKatex();
    const extra = d.blocks || {};
    const extraMd = Object.fromEntries(await Promise.all(Object.entries(extra).map(async ([n, b]) => [n, await md(b.md)])));
    // The page is assembled from named cells, band by band, following "arrangement" in
    // page.json (one list of names per band, e.g. [["header", "role"], ["summary", "facts"]];
    // "decisions" stands for all decision bands). Without it, the order of blast-routing:
    // header and facts, the demo preview (or figure), summary and role, how it works,
    // decisions, limits and resources.
    const arrangement = d.arrangement || [['header', 'facts'], ['preview'], ['hint'], ['figure'], ['summary', 'role'], ['how'], ['decisions'], ['limits', 'resources']];

    const hd = d.header || {};
    const intro = hd.lede ? `<p class="lede">${esc(hd.lede)}</p>` : '';
    const tags = hd.tags ? `<p class="case-tags">${hd.tags.map(esc).join(' · ')}</p>` : '';
    const head = cell('case-head' + (hd.class ? ' ' + hd.class : ''),
      k(hd.label || rt.section.title) +
      `<h1>${esc(hd.title || p.title)}</h1>` +
      intro +
      (hd.badge ? `<p class="case-badge">${esc(hd.badge)}</p>` : '') +
      (hasSim(p) && hd.access ? `<p class="case-access">${esc(tapWords(hd.access))}</p>` : '') +
      '<div class="case-actions">' +
      (hasSim(p) ? `<a class="btn case-demo" href="${simHref(p)}">${esc(hd.demoButton || '▶ Open the interactive demo')}</a>` : '') +
      (p.pdf ? `<a class="btn" href="${esc(p.pdf)}" target="_blank" rel="noopener">${esc(hd.reportButton || '↗ Read the report')}</a>` : '') +
      (p.repo ? `<a class="btn" href="${esc(p.repo)}" target="_blank" rel="noopener">${esc(hd.codeButton || '↗ Code')}</a>` : '') +
      (hd.buttons || []).filter(x => !x.hidden).map(x => `<a class="btn" href="${esc(x.href || base + x.file)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join('') +
      '</div>' + tags);
    // the demo button opens the demo the same way a click on the preview does
    const demoBtn = head.querySelector('.case-demo');
    if (demoBtn) demoBtn.addEventListener('click', e => {
      const preview = $('#main .rec');
      if (preview && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); preview.click(); }
    });

    const todo = v => /^\s*(\[TO CONFIRM\]|TODO)/i.test(v) ? `<span class="todo">${esc(v)}</span>` : esc(v).replace(/\*([^*]+)\*/g, '<em>$1</em>');
    const compactFacts = d.facts && d.facts.compact;    // term runs into its value, full width
    const facts = (d.facts && d.facts.rows || []).map(([dt, dd]) => {
      const v = dd === '{updated}' ? esc(fmtDate(p.updated)) : todo(dd);
      return compactFacts ? `<p><span class="fact-term">${esc(dt)}</span> ${v}</p>` : `<dt>${esc(dt)}</dt><dd>${v}</dd>`;
    }).join('');

    // cells by name: [element, columns when on the left, columns when on the right, min rows]
    const cells = {};
    cells.header = [head, L, R, 2];
    cells.facts = [cell('', k(d.facts && d.facts.label || 'facts') + (compactFacts ? `<div class="facts-compact">${facts}</div>` : `<dl class="meta">${facts}</dl>`)), L, R, 2];
    if (hasSim(p)) {
      const host = cell('demo-host');
      // no label above the preview, so that it shows on arrival (it carries its own badge)
      if (d.preview && d.preview.label) host.append(h('p', { class: 'k' }, esc(d.preview.label)));
      host.append(recordedRun(p));
      cells.preview = [host, FULL, FULL, 8];
      const hintHtml = d.hint ? `<p>${esc(tapWords(d.hint.text))}</p>` + (d.hint.caption ? `<p class="caption">${esc(d.hint.caption)}</p>` : '') : '';
      // "inPreview": the explanation sits in the preview block, right under the video
      if (d.hint && d.hint.inPreview) host.append(h('div', { class: 'case-hint in-preview' }, hintHtml));
      else if (d.hint) cells.hint = [cell('case-hint', hintHtml), FULL, FULL, 1];
    }
    if (!hasSim(p) && d.figure) {
      // static figure (key result): panels side by side, 2 x 2 on phones, then the caption;
      // "panelWidth" (px): panels of that width, centred (for a few photos)
      const f = d.figure;
      const panels = (f.panels || []).map(x => `<figure><img src="${esc(base + x.src)}" alt="${esc(x.alt || x.caption || '')}"><figcaption>${esc(x.caption || '')}</figcaption></figure>`).join('');
      const el = cell('case-figure', k(f.label || 'key result') + `<div class="case-panels${f.panelWidth ? ' fixed-w' : ''}"${f.panelWidth ? ` style="--panel-w:${+f.panelWidth}px"` : ''}>${panels}</div>` + (f.caption ? `<p class="caption">${esc(f.caption)}</p>` : ''));
      el.querySelectorAll('img').forEach(img => { if (!img.complete) img.addEventListener('load', relayout); });
      cells.figure = [el, FULL, FULL, 4];
    }
    // a video of the prototype ("video": {label, src, poster, caption}, files in the page
    // folder); no cell while "src" is empty
    if (d.video && d.video.src) {
      const v = d.video;
      const el = cell('case-video', k(v.label || 'video') +
        `<video src="${esc(base + v.src)}"${v.poster ? ` poster="${esc(base + v.poster)}"` : ''} controls playsinline preload="metadata"></video>` +
        (v.caption ? `<p class="caption">${esc(v.caption)}</p>` : ''));
      el.querySelector('video').addEventListener('loadedmetadata', relayout);
      cells.video = [el, FULL, FULL, 6];
    }
    cells.summary = [cell('', k(d.summary && d.summary.label || 'summary') + `<div class="prose">${summary}</div>`), L, R, 2];
    cells.role = [cell('', k(d.role && d.role.label || 'my part') + `<div class="prose case-list">${role}</div>`), L, R, 2];
    if (d.how) cells.how = [cell('case-how',
      k(d.how.label || 'how it works') +
      (d.how.diagram ? `<div class="pipe-wrap">${pipelineSvg(d.how.diagram)}</div>` +
        (d.how.diagram.below ? `<p class="pipe-below">${esc(d.how.diagram.below)}</p>` : '') +
        (d.how.diagram.caption ? `<p class="caption pipe-caption">${esc(d.how.diagram.caption)}</p>` : '') : '') +
      `<div class="prose">${how}</div>`), FULL, FULL, 3];

    // resources: one cell ("resources"), or separate cells "report", "credits" and "related".
    // A report with "readAndDownload" gets a single link that opens the PDF (no download link).
    const rs = d.resources || {}, rp = rs.report;
    let reportHtml = '';
    if (rp && rp.file) {
      const pdf = base + rp.file;
      const one = rp.readAndDownload;
      const open = `href="${esc(pdf)}" target="_blank" rel="noopener"`;
      reportHtml = (rp.thumb ? `<a class="case-thumb" ${open}><img src="${esc(base + rp.thumb)}" alt="First page of the report"></a>` : '') +
        `<p class="case-report"><em>${esc(rp.title)}</em><br><span class="muted">${esc(rp.meta || '')}</span></p>` +
        `<ul class="links">` + (one
          ? `<li><a ${open}>${esc(rp.readLabel || '↗ read pdf')}</a></li>`
          : `<li><a href="${esc(pdf)}" target="_blank" rel="noopener">${esc(rp.read || '↗ read')}</a></li><li><a href="${esc(pdf)}" download>${esc(rp.download || '↓ download pdf')}</a></li>`) +
        (rs.repo ? `<li><a href="${esc(rs.repo)}" target="_blank" rel="noopener">${esc(rs.repoLabel || '↗ code')}</a></li>` : '') + '</ul>';
    }
    const moreHtml = rs.more && rs.more.length ? `<dl class="meta case-more">${rs.more.map(([dt, dd]) => `<dt>${esc(dt)}</dt><dd>${esc(dd)}</dd>`).join('')}</dl>` : '';
    const creditsHtml = credits ? `<div class="prose case-small">${credits}</div>` : '';
    const relHref = rs.related && rs.related.page ? rs.related.page.replace(/\/?$/, '/') : null;
    const relatedHtml = relHref && routeFor(relHref) ? `<p class="case-small"><a href="${esc(relHref)}">${esc(rs.related.text)}</a></p>` : '';
    let res = k(rs.label || 'resources') + reportHtml + moreHtml;
    if (creditsHtml) res += k(rs.credits.label || 'credits') + creditsHtml;
    if (relatedHtml) res += k(rs.related.label || 'related') + relatedHtml;
    cells.resources = [cell('', res), L, R, 3];
    if (reportHtml) cells.report = [cell('case-report-cell', k(rp.label || 'report') + reportHtml + moreHtml), L, R, 3];
    if (creditsHtml) cells.credits = [cell('', k(rs.credits.label || 'credits') + creditsHtml), L, R, 2];
    if (relatedHtml) cells.related = [cell('', k(rs.related.label || 'related') + relatedHtml), L, R, 2];
    cells.limits = [cell('', k(d.limits && d.limits.label || 'limits and lessons') + `<div class="prose case-list">${limits}</div>`), L, R, 3];
    for (const [n, b] of Object.entries(extra)) {
      const text = `<div class="prose${b.list ? ' case-list' : ''}">${extraMd[n]}</div>`;
      const img = b.image ? `<figure class="case-block-fig"><img src="${esc(base + b.image)}" alt="${esc(b.imageAlt || '')}">${b.imageCaption ? `<figcaption class="caption">${esc(b.imageCaption)}</figcaption>` : ''}</figure>` : '';
      const el = cell('case-block' + (img ? ' with-image' : '') + (b.class ? ' ' + b.class : ''), k(b.label || n) + (img ? `<div class="case-block-body">${text}${img}</div>` : text));
      el.querySelectorAll('img').forEach(im => { if (!im.complete) im.addEventListener('load', relayout); });
      cells[n] = [el, L, R, 2];
    }

    // documents side by side (resources.documents), each with its first page, read and download
    const docs = (rs.documents || []).filter(x => !x.hidden);
    if (docs.length || rs.links) {
      const one = x => {
        const pdf = base + x.file;
        return `<div class="case-doc">` + (x.thumb ? `<a class="case-thumb" href="${esc(pdf)}" target="_blank" rel="noopener"><img src="${esc(base + x.thumb)}" alt="First page of ${esc(x.title)}"></a>` : '') +
          `<p class="case-report"><em>${esc(x.title)}</em><br><span class="muted">${esc(x.meta || '')}</span></p>` +
          `<ul class="links">` + (x.readAndDownload
            ? `<li><a href="${esc(pdf)}" target="_blank" rel="noopener">${esc(x.readLabel || '↗ read the report')}</a></li>`
            : `<li><a href="${esc(pdf)}" target="_blank" rel="noopener">${esc(x.read || '↗ read')}</a></li><li><a href="${esc(pdf)}" download>${esc(x.download || '↓ download pdf')}</a></li>`) + `</ul></div>`;
      };
      const extra = (rs.links || []).map(l => `<li><a href="${esc(l.href)}" target="_blank" rel="noopener">${esc(l.label)}</a></li>`).join('');
      // a single document: the extra links join its own list, all grouped at the bottom
      let docsHtml = docs.map(one).join('');
      if (docs.length === 1 && extra) docsHtml = docsHtml.replace(/<\/ul><\/div>$/, extra + '</ul></div>');
      const el = cell('case-docs-cell', k(rs.label || 'resources') + `<div class="case-docs">${docsHtml}</div>` +
        (extra && docs.length !== 1 ? `<ul class="links case-doc-links">${extra}</ul>` : ''));
      el.querySelectorAll('img').forEach(im => { if (!im.complete) im.addEventListener('load', relayout); });
      cells.documents = [el, FULL, FULL, 4];
    }

    // one band per decision: the text on the left, its formula on the right
    const lab = d.decisionLabels || {};
    const decisionBands = (d.decisions || []).map((x, i) => {
      const left = B(cell('', k(lab.text || 'decision') + `<h3 class="case-h3">${esc(x.title)}</h3><div class="prose">${decisionsMd[i]}</div>`), [0, 7], 2);
      const right = x.formula
        ? B(cell('case-math', k(lab.math || 'math') + `<div class="case-formula">${tex(formulaTex(x.formula), true)}</div>` + (x.caption ? `<p class="caption">${esc(x.caption)}</p>` : '')), [9, 13], 2)
        : null;
      return right ? [left, right] : [left];
    });

    // assemble
    const bands = [];
    for (const names of arrangement) {
      if (names.length === 1 && names[0] === 'decisions:group') {
        const g = d.decisionGroup || {};
        const rows = (d.decisions || []).map((x, i) =>
          `<div class="case-sub"><div class="case-sub-text">${k(lab.text || 'decision')}<h3 class="case-h3">${esc(x.title)}</h3><div class="prose">${decisionsMd[i]}</div></div>` +
          (x.formula ? `<div class="case-sub-math case-math">${k(lab.math || 'math')}<div class="case-formula">${tex(formulaTex(x.formula), true)}</div>${x.caption ? `<p class="caption">${esc(x.caption)}</p>` : ''}</div>` : '') + '</div>').join('');
        const body = `<div class="case-subs">${rows}</div>`;
        // "toggleIn": the block stays off the page until the reader opens it with a link at
        // the bottom of that cell (e.g. "role"); it then appears right under it
        const host = g.toggleIn && cells[g.toggleIn] && cells[g.toggleIn][0];
        if (host) {
          const el = cell('case-group' + (g.relief ? ' relief' : '') + (g.wideText ? ' wide-text' : ''), k(g.label || 'details') + body);
          const b = B(el, FULL, 2);
          b.hidden = true;
          const btn = h('button', { type: 'button', class: 'case-toggle', 'aria-expanded': 'false' }, esc(g.open || '↓ show the details'));
          btn.addEventListener('click', () => {
            b.hidden = !b.hidden;
            btn.textContent = b.hidden ? (g.open || '↓ show the details') : (g.close || '↑ hide the details');
            btn.setAttribute('aria-expanded', String(!b.hidden));
            relayout(); fitFormulas();
          });
          host.append(btn);
          bands.push([b]);
          continue;
        }
        const el = cell('case-group' + (g.relief ? ' relief' : '') + (g.wideText ? ' wide-text' : ''), k(g.label || 'details') + (g.collapsible
          ? `<details class="case-fold"><summary>${esc(g.open || 'show the details')}</summary>${body}</details>` : body));
        const fold = el.querySelector('details');
        if (fold) fold.addEventListener('toggle', () => {
          fold.querySelector('summary').textContent = fold.open ? (g.close || 'hide the details') : (g.open || 'show the details');
          relayout(); fitFormulas();
        });
        bands.push([B(el, FULL, g.collapsible ? 1 : 2)]);   // as tall as its content
        continue;
      }
      if (names.length === 1 && names[0].split(':')[0] === 'decisions') {
        decisionBands.forEach(band => bands.push(band));
        continue;
      }
      const band = [];
      // a name ending in ":full" spans the whole width, ":0-7" sets the columns (0 to 13);
      // "a>b>c" stacks cells in one column, each under the previous one (one empty row between)
      const stacks = names.map(x => x.split('>').map(y => y.split(':')).filter(([n]) => cells[n])).filter(st => st.length);
      stacks.forEach((st, i) => {
        let prev = null;
        st.forEach(([n, width]) => {
          const [el, left, right, min] = cells[n];
          const span = /^\d+-\d+$/.test(width || '') ? width.split('-').map(Number) : null;
          const b = B(el, span || (width === 'full' ? FULL : stacks.length > 1 ? (i === 0 ? left : right) : left), min);
          if (prev) b.after = prev;
          prev = b;
          band.push(b);
        });
      });
      if (band.length) bands.push(band);
    }

    // neighbours
    bands.push(siblings(rt));
    return bands;
  }

  // Formulas wider than their cell are shrunk to 0.85em, or to 0.72em when that makes them
  // fit; if still too wide at 0.85em, the cell scrolls sideways. A formula is never cut.
  function fitFormulas() {
    let changed = false;
    const fits = f => f.scrollWidth <= f.clientWidth + 1;
    $('#main').querySelectorAll('.case-formula').forEach(f => {
      f.style.fontSize = '';
      if (!fits(f)) {
        changed = true;
        f.style.fontSize = '0.72em';
        if (!fits(f)) f.style.fontSize = '0.85em';
        else { f.style.fontSize = '0.85em'; if (!fits(f)) f.style.fontSize = '0.72em'; }
      }
      f.classList.toggle('scrolls', !fits(f));
    });
    if (changed) relayout();
  }

  // ---------------------------------------------------------------- layout
  function layout() {
    const main = $('#main');
    let r = 2;
    const letterOffset = MODE === 'desk' ? 6 : 0;
    for (const band of state.bands) {
      if (MODE === 'desk' && band.flow) {
        const H = flowBand(band, r, letterOffset);
        if (H) r += H + 1;
        continue;
      }
      if (MODE === 'desk') {
        let H = 0;
        for (const b of band) {
          // a cell kept off the page ("hidden", e.g. details not opened yet) takes no room
          b.el.style.display = b.hidden ? 'none' : '';
          if (b.tag) b.tag.style.display = b.hidden ? 'none' : '';
          if (b.hidden) continue;
          const c0 = b.c[0] + 1, c1 = b.c[1] + 1;
          // a stacked cell starts one empty row (its tag) under the cell above it, and no
          // higher than the cell it goes with ("with", placed earlier in the band)
          const r0 = Math.max(b.after ? b.after.r0 + b.after.rows + 1 : r, b.with ? b.with.r0 : r,
            ...(b.under ? b.under().map(u => u.r0 + u.rows + 1) : [r]));   // "under": below those cells
          place(b.el, c0, c1, r0, b.min, letterOffset);
          const n = rowsNeeded(b.el, b.min);
          place(b.el, c0, c1, r0, n, letterOffset);
          placeTag(b, r0);
          b.r0 = r0; b.rows = n;
          H = Math.max(H, r0 - r + n);
        }
        // cards side by side ("eq") share the height of the tallest one
        const eq = band.filter(b => b.eq && !b.hidden);
        const m = Math.max(0, ...eq.map(b => b.rows));
        for (const b of eq) {
          if (b.rows < m) { place(b.el, b.c[0] + 1, b.c[1] + 1, b.r0, m, letterOffset); b.rows = m; }
          H = Math.max(H, b.r0 - r + m);
        }
        if (H) r += H + 1;
      }
    }
    if (MODE !== 'desk') {
      // Phones: one column, in reading order, band after band and, within a band, from top to
      // bottom then from left to right. A block's level is its place in the band's columns:
      // a block stacked under another ("after", "under") is one level lower, a block beside
      // another ("with") on the same level.
      const level = b => b.level !== undefined ? b.level : (b.level = Math.max(0,
        b.after ? level(b.after) + 1 : 0, b.with ? level(b.with) : 0,
        ...(b.under ? b.under().map(u => level(u) + 1) : [])));
      const order = state.bands.flatMap(band => band.flow ? band.slice()     // a flow band is already in reading order
        : band.slice().sort((x, y) => level(x) - level(y) || x.c[0] - y.c[0]));
      for (const b of order) {
        b.el.style.display = b.hidden ? 'none' : '';
        if (b.tag) b.tag.style.display = b.hidden ? 'none' : '';
        if (b.hidden) continue;
        place(b.el, 2, 9, r, b.min, letterOffset, state.rowOff);
        const n = rowsNeeded(b.el, b.min);
        place(b.el, 2, 9, r, n, letterOffset, state.rowOff);
        placeTag(b, r);
        r += n + 1;
      }
      // The footer ends the page, its contact block down to the very bottom: on a short page
      // the footer goes down to the bottom of the screen; on a long one the page ends with
      // it, a whole number of rows lower than the screen's height so that, scrolled to the
      // end, the cells still sit on the grid lines. The contact block takes the leftover
      // fraction of a row.
      const f = state.footer;
      if (f) {
        const top = state.rowOff * U, vh = state.vh, nav = f.nav ? 1 : 0;
        f.contact.style.height = '';
        place(f.contact, 1, 10, r + nav, 1, letterOffset, state.rowOff);
        const n = rowsNeeded(f.contact, 1);
        const end = top + (r - 1 + nav + n) * U;
        const page = vh + Math.max(0, Math.ceil((end - vh) / U)) * U;
        const down = Math.floor((page - end) / U);
        r += down;
        if (f.nav) place(f.nav, 1, 10, r, 1, letterOffset, state.rowOff);
        place(f.contact, 1, 10, r + nav, n, letterOffset, state.rowOff);
        f.contact.style.height = (page - end - down * U + n * U) + 'px';
        main.style.minHeight = main.style.height = (page - top) + 'px';
        return;
      }
    }
    // Page height = viewport + whole rows, so the bottom of the page also lands on the grid;
    // just enough rows for the last block to show whole: under it, at most the partial row
    // the window leaves. (r is two rows past the last block, which ends at (r - 2) * U.)
    main.style.height = '';
    const extra = Math.max(0, Math.ceil(((r - 2) * U + 1 - window.innerHeight) / U) * U);
    main.style.minHeight = main.style.height = (window.innerHeight + extra) + 'px';
  }
  const relayout = () => { if (state.bands.length) layout(); };

  // ---------------------------------------------------------------- layout check
  // On a local preview only (localhost), after each page is drawn on desktop, the console
  // lists what wastes room, so that a new page can be fixed before it goes online:
  // - a block across 8 columns or more whose lines fill less than 55 % of its width on
  //   average (it would fit in the side column: "side": true, or "flow": true on the page);
  // - an empty area of 3 columns or more over 2 rows or more, inside the page.
  const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  function lineFill(el) {
    const cs = getComputedStyle(el), box = el.getBoundingClientRect();
    const left = box.left + parseFloat(cs.paddingLeft), width = box.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const lines = new Map();
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) {
      if (!n.textContent.trim() || n.parentElement.closest('.coord, h1, h2, h3, .k')) continue;   // headings and labels are short by nature
      const rg = document.createRange(); rg.selectNodeContents(n);
      for (const r of rg.getClientRects()) { const k = Math.round(r.top / 4); lines.set(k, Math.max(lines.get(k) || 0, r.right)); }
    }
    if (lines.size < 3) return 1;          // one or two lines: nothing to judge
    return [...lines.values()].reduce((a, r) => a + (r - left) / width, 0) / lines.size;
  }
  function checkLayout() {
    if (!LOCAL || MODE !== 'desk') return;
    const notes = [];
    const name = b => (b.tag && b.tag.textContent.trim()) || (b.el.querySelector('h1') ? 'header' : b.el.textContent.trim().slice(0, 30));
    const blocks = state.bands.flat().filter(b => !b.hidden && b.r0 !== undefined);
    for (const b of blocks) {
      if (b.c[1] - b.c[0] + 1 < 8 || b.el.querySelector('img, video, canvas, svg, iframe, .demo-host')) continue;
      const f = lineFill(b.el);
      if (f < 0.55) notes.push(`"${name(b)}" spans ${b.c[1] - b.c[0] + 1} columns but its lines fill ${Math.round(f * 100)} % of them: it would fit in the side column.`);
    }
    // empty areas: free runs of 3+ columns, followed down the rows while they stay free
    const top = 2, bottom = Math.max(0, ...blocks.map(b => b.r0 + b.rows - 1));
    const used = (r, c) => blocks.some(b => r >= b.r0 - (b.tag ? 1 : 0) && r <= b.r0 + b.rows - 1 && c >= b.c[0] && c <= b.c[1]);
    const seen = new Set();
    for (let r = top; r <= bottom; r++) {
      for (let c = 0; c < 14;) {
        if (used(r, c)) { c++; continue; }
        let c1 = c; while (c1 + 1 < 14 && !used(r, c1 + 1)) c1++;
        const key = c + ':' + c1;
        if (c1 - c >= 2 && !seen.has(key + ':' + (r - 1))) {
          let r1 = r; while (r1 + 1 <= bottom && [...Array(c1 - c + 1).keys()].every(k => !used(r1 + 1, c + k))) r1++;
          for (let x = r; x <= r1; x++) seen.add(key + ':' + x);
          if (r1 - r >= 1) notes.push(`empty area: columns ${COLS[c + 6]}–${COLS[c1 + 6]}, rows ${r}–${r1} (${c1 - c + 1} × ${r1 - r + 1}).`);
        } else if (c1 - c >= 2) seen.add(key + ':' + r);
        c = c1 + 1;
      }
    }
    if (notes.length) console.warn(`[layout] ${location.pathname}\n- ` + notes.join('\n- '));
    else console.info(`[layout] ${location.pathname}: no wasted room found.`);
  }

  // A "flow" band (desktop): its blocks, in reading order, each with a kind (see roleBands).
  // - main: the main column, one under the other.
  // - side: the side column, no higher than the block it goes with ("near") or, without one,
  //   than the last main block before it, in the first gap tall enough for it and its tag.
  // - wide: across the page, under everything placed so far; what follows starts under it.
  // Every block keeps one empty row above it, for its tag. Returns the band's height in rows.
  function flowBand(band, r, letterOffset) {
    let mainNext = r, lastMain = r, bottom = r;
    const taken = [];                     // [first, last] rows taken in the side column, tags included
    const free = (a, z) => taken.every(([x, y]) => z < x || a > y);
    for (const b of band) {
      b.el.style.display = b.hidden ? 'none' : '';
      if (b.tag) b.tag.style.display = b.hidden ? 'none' : '';
      if (b.hidden) continue;
      const c0 = b.c[0] + 1, c1 = b.c[1] + 1;
      place(b.el, c0, c1, r, b.min, letterOffset);
      const n = rowsNeeded(b.el, b.min);
      let r0;
      if (b.kind === 'main') r0 = mainNext;
      else if (b.kind === 'wide') r0 = Math.max(mainNext, ...taken.map(([, y]) => y + 2));
      else {
        r0 = Math.max(r, b.near ? b.near.r0 : lastMain);
        while (!free(r0 - 1, r0 + n - 1)) r0++;
      }
      place(b.el, c0, c1, r0, n, letterOffset);
      placeTag(b, r0);
      b.r0 = r0; b.rows = n;
      if (b.kind === 'main') { mainNext = r0 + n + 1; lastMain = r0; }
      else if (b.kind === 'side') taken.push([r0 - 1, r0 + n - 1]);
      else { mainNext = r0 + n + 1; lastMain = r0; taken.push([r, r0 + n]); }   // nothing goes back above a wide block
      bottom = Math.max(bottom, r0 + n);
    }
    return bottom - r;
  }

  // ---------------------------------------------------------------- previews (rotation)
  // One preview animates at a time, in order: a turn of TURN_MS, a short GAP_MS where nothing
  // moves, then the next one, in a loop that never stops by itself. Recorded runs (videos)
  // follow the same rule and resume where they stopped. Only the visitor interrupts it:
  // hovering a card plays it and pauses the others; when the pointer leaves, that card pauses
  // at once (site colours) and, after the gap, the loop carries on with the next card (n + 1).
  const TURN_MS = 5000, GAP_MS = 700;
  const freshRot = () => ({ act: 0, hov: -1, gap: false, timer: null, raf: null, visible: new Set(), sync: null });
  let rot = freshRot();
  function stopPreviews() {
    clearTimeout(rot.timer); cancelAnimationFrame(rot.raf);
    if (rot.sync) document.removeEventListener('visibilitychange', rot.sync);
    previews.forEach(p => p.video && p.video.pause());
    previews.length = 0;
    rot = freshRot();
  }
  function startPreviews() {
    if (!previews.length) return;
    // index of the preview allowed to move right now (-1 during a gap)
    const playing = () => rot.hov >= 0 ? rot.hov : rot.gap ? -1 : rot.act;
    const mark = () => previews.forEach((p, i) => p.el.classList.toggle('active', i === (rot.hov >= 0 ? rot.hov : rot.act)));
    const sync = () => {
      const k = playing();
      previews.forEach((p, i) => {
        const go = !reduceMotion && i === k && rot.visible.has(i) && document.visibilityState === 'visible';
        // a canvas animation waiting its turn takes the site colours, like a paused video
        if (p.canvas) { if (window.PausedTint) PausedTint.set(p.canvas, !go); return; }
        if (go) p.video.play().catch(() => {}); else p.video.pause();
      });
    };
    rot.sync = sync;
    // the pause between two turns, then the next card
    const gap = () => {
      rot.gap = true; sync();
      rot.timer = setTimeout(() => turn((rot.act + 1) % previews.length), GAP_MS);
    };
    const turn = i => {
      clearTimeout(rot.timer);
      rot.act = i; rot.gap = false;
      mark(); sync();
      if (reduceMotion || rot.hov >= 0) return;
      rot.timer = setTimeout(gap, TURN_MS);
    };
    document.addEventListener('visibilitychange', sync);
    const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => {
      const i = previews.findIndex(p => p.el === e.target);
      if (e.isIntersecting) rot.visible.add(i); else rot.visible.delete(i);
      sync();
    })) : null;
    previews.forEach((p, i) => {
      p.step = p.demo && window.DEMOS && DEMOS[p.demo] && DEMOS[p.demo].preview ? DEMOS[p.demo].preview(p.canvas) : null;
      if (p.step) for (let k = 0; k < 200; k++) p.step();   // land on a telling frame
      p.el.addEventListener('mouseenter', () => { clearTimeout(rot.timer); rot.hov = i; turn(i); });
      p.el.addEventListener('mouseleave', () => {
        clearTimeout(rot.timer); rot.hov = -1; rot.act = i;
        mark();
        if (reduceMotion) sync(); else gap();      // this card pauses now, the next one follows
      });
      if (io) io.observe(p.el); else rot.visible.add(i);
    });
    turn(0);
    if (reduceMotion) return;
    const loop = () => {
      const i = playing();
      const p = previews[i];
      if (p && p.step && document.visibilityState === 'visible' && rot.visible.has(i)) p.step();
      rot.raf = requestAnimationFrame(loop);
    };
    rot.raf = requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------- table of contents
  // A page with three headings or more lists them: on desktop in the menu of the left sheet,
  // under the pages, where it stays in view (the part being read is marked); on phones in a
  // cell under the page's first blocks. The links scroll to the heading.
  function tableOfContents(rt) {
    state.toc = [];
    if (rt.type !== 'child' && rt.type !== 'single') return;
    const main = $('#main');
    // the parts of the page, in their order on the grid: not the band of the title (title and
    // facts), nor blocks kept off the page (details not opened yet)
    const pos = x => [parseInt(x.el.style.gridRow, 10) || 0, parseInt(x.el.style.gridColumn, 10) || 0];
    const heads = state.bands.filter(b => !b.some(x => x.el.querySelector('h1'))).flat()
      .filter(x => !x.hidden && x.tag && x.tag.tagName === 'H2')
      .sort((a, b) => pos(a)[0] - pos(b)[0] || pos(a)[1] - pos(b)[1]).map(x => x.tag);
    if (heads.length < 3) return;
    state.toc = heads.map(e => ({ id: e.id, text: e.textContent }));
    if (MODE === 'desk') { renderAside(rt); return; }
    const box = cell('toc', `<ul class="links">${state.toc.map(t => `<li>${tocLink(t)}</li>`).join('')}</ul>`, 'nav', { 'aria-label': 'On this page' });
    box.addEventListener('click', onTocClick);
    const b = B(box, FULL, 1);
    b.tag = h('span', { class: 'block-tag' }, 'on this page');
    state.bands.splice(1, 0, [b]);
    main.append(box, b.tag);
    relayout();
  }
  const tocLink = t => `<a class="toc-link" href="${esc(location.pathname)}#${esc(t.id)}">${esc(t.text)}</a>`;
  function onTocClick(e) {
    const a = e.target.closest('a.toc-link');
    if (!a) return;
    e.preventDefault(); e.stopPropagation();
    if (!scrollToHeading(a.hash.slice(1), true)) return;
    history.replaceState(null, '', location.pathname + location.search + a.hash);   // not a bare hash: <base> points at the site root
    state.tocPick = a.hash.slice(1); markToc();
  }
  ['wheel', 'touchstart', 'keydown'].forEach(ev => window.addEventListener(ev, () => { if (state.tocPick) { state.tocPick = null; markToc(); } }, { passive: true }));
  // the list in the left sheet (desktop)
  function sideToc() {
    const nav = h('nav', { class: 'side-toc', 'aria-label': 'On this page' },
      `<p class="k">on this page</p><ul>${state.toc.map(t => `<li>${tocLink(t)}</li>`).join('')}</ul>`);
    nav.addEventListener('click', onTocClick);
    return nav;
  }
  // Marks the part being read: the last heading above the upper third of the window. When the
  // list scrolls inside the menu, the marked part is kept in view there.
  function markToc() {
    const nav = MODE === 'desk' && $('#aside .side-toc');
    if (!nav) return;
    // the lowest heading above that line; two headings side by side: the first in the list
    let cur = state.toc[0] && state.toc[0].id, best = -Infinity;
    for (const t of state.toc) {
      const e = document.getElementById(t.id), top = e ? e.getBoundingClientRect().top : Infinity;
      if (top <= window.innerHeight / 3 && top > best + 1) { cur = t.id; best = top; }
    }
    // at the very bottom of the page, the last part, even if its heading never reaches that line;
    // a part just chosen in the list stays marked until the visitor scrolls by themselves
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2 && state.toc.length) cur = state.toc[state.toc.length - 1].id;
    if (state.tocPick) cur = state.tocPick;
    nav.querySelectorAll('a.toc-link').forEach(a => {
      const on = a.hash.slice(1) === cur;
      a.classList.toggle('active', on);
      if (on) {
        a.setAttribute('aria-current', 'location');
        const list = nav.querySelector('ul'), r = a.getBoundingClientRect(), box = list.getBoundingClientRect();
        if (r.top < box.top || r.bottom > box.bottom) list.scrollTop += r.top - box.top - list.clientHeight / 3;
      } else a.removeAttribute('aria-current');
    });
  }
  window.addEventListener('scroll', markToc, { passive: true });     // a handful of reads: cheap enough on every scroll

  // Scrolls to the heading with this id: on phones just under the header, on desktop half a
  // row from the top of the window. False if there is no such heading.
  function scrollToHeading(id, smooth) {
    const target = id && document.getElementById(id);
    if (!target) return false;
    const top = MODE === 'desk' ? U / 2 : $('#aside').getBoundingClientRect().bottom + 8;
    const y = window.scrollY + target.getBoundingClientRect().top - top;
    window.scrollTo({ top: y, behavior: smooth && !reduceMotion ? 'smooth' : 'auto' });
    return true;
  }

  // ---------------------------------------------------------------- render
  let renderId = 0;
  async function render() {
    const id = ++renderId;
    const rt = route();
    state.openSec = undefined;
    if (location.pathname !== state.lastPath) state.menuOpen = false;   // the phone menu closes on a new page
    if (rt.alias) history.replaceState(null, '', rt.type === 'sim' ? simHref(rt.page) : pageHref(rt.page));
    stopPreviews();
    stopVideos();
    const bands = await bandsFor(rt);
    if (id !== renderId) return;             // a newer navigation won
    state.toc = []; state.tocPick = null;    // filled again by tableOfContents, once the page is laid out
    renderAside(rt);
    const main = $('#main');
    main.innerHTML = '';
    // Every block is named from above: a label at the top of a cell (.k) leaves the cell and
    // floats on the grid, in the empty row just above it (blocks named already keep theirs).
    bands.forEach(b => b.forEach(x => {
      const first = x.el.firstElementChild;
      if (x.tag || !first || !first.classList.contains('k')) return;
      x.tag = h('span', { class: 'block-tag' }, first.innerHTML);
      first.remove();
    }));
    // Those names are the page's headings (h2), each with an anchor (#the-project, ...);
    // an empty name stays a plain span.
    const slugs = new Set();
    bands.forEach(b => b.forEach(x => {
      // not the label over the page title (it would come before the h1), nor the page links
      if (!x.tag || !x.tag.textContent.trim() || x.el.querySelector('h1') || x.el.classList.contains('sib')) return;
      let id = x.tag.textContent.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'part';
      while (slugs.has(id)) id += '-2';
      slugs.add(id);
      x.tag = h('h2', { class: 'block-tag', id }, x.tag.innerHTML);
    }));
    bands.forEach(b => b.forEach(x => { main.append(x.el); if (x.tag) main.append(x.tag); }));
    state.footer = MODE === 'desk' ? null : footer(rt);
    if (state.footer) main.append(...[state.footer.nav, state.footer.contact].filter(Boolean));
    state.bands = bands;
    layout();
    tableOfContents(rt);
    fitFormulas();
    if (LOCAL) setTimeout(() => { if (id === renderId) checkLayout(); }, 600);   // once images have their size
    // an address with #part (a shared link): the page is drawn now, go to that part
    if (location.hash.length > 1) requestAnimationFrame(() => scrollToHeading(decodeURIComponent(location.hash.slice(1)), false));
    // formula widths change once the KaTeX fonts have loaded: fit them again then
    if (document.fonts) document.fonts.ready.then(() => { if (id === renderId) fitFormulas(); });
    main.querySelectorAll('img').forEach(img => { if (!img.complete) img.addEventListener('load', relayout); });
    startPreviews();
    const t = rt.type === 'sim' ? rt.page.title + ', live simulation' : rt.page ? rt.page.title : rt.section ? rt.section.title : null;
    document.title = (rt.type === 'child' || rt.type === 'single') && rt.page.metaTitle ? rt.page.metaTitle : (t ? t + ' — ' : '') + SITE.owner.name.join(' ');
    if (state.lastPath !== undefined && state.lastPath !== location.pathname) {
      window.scrollTo(0, 0); main.focus({ preventScroll: true });
      countVisit({ path: location.pathname, title: document.title });   // the first page counts itself
    }
    state.lastPath = location.pathname;
  }

  // ---------------------------------------------------------------- visit counts
  // GoatCounter (script in index.html) counts the page a visit lands on by itself; the pages
  // reached through the site's own links change the address without a reload, so render()
  // counts them. A few clicks are counted as events: the CV, the PDFs, links to other sites
  // and the live simulation. Nothing is counted on localhost, or when the script is blocked.
  let lastEvent = '', lastEventAt = 0;
  const countVisit = opts => { if (window.goatcounter && window.goatcounter.count) window.goatcounter.count(opts); };
  function countClick(e) {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const url = new URL(a.href, document.baseURI);
    const site = new URL(ROOT, location.origin);
    let name = null;
    if (url.href === new URL(SITE.owner.cv, document.baseURI).href) name = 'cv';
    else if (url.origin === location.origin && /\.pdf$/i.test(url.pathname)) name = 'pdf: ' + url.pathname.slice(site.pathname.length);
    else if (url.origin !== location.origin && /^https?:$/.test(url.protocol)) name = 'link: ' + url.host + url.pathname.replace(/\/$/, '');
    else if (url.origin === location.origin && /\/simulation\/$/.test(url.pathname)) name = 'live simulation: ' + url.pathname.slice(site.pathname.length).replace(/\/simulation\/$/, '');
    // the demo button clicks the preview for the reader: one event, not two
    if (!name || (name === lastEvent && Date.now() - lastEventAt < 1000)) return;
    lastEvent = name; lastEventAt = Date.now();
    countVisit({ path: name, title: a.textContent.trim() || name, event: true });
  }

  function fileWarning() {
    measure();
    const main = $('#main');
    const e = cell('', `<p class="k">local preview</p><div class="notice">
      <p>Browsers block this page from reading its own content files when it is opened by double-click.</p>
      <p>Start a local server in this folder instead:</p>
      <p><code>python3 -m http.server 8000</code></p>
      <p>then open <code>http://localhost:8000</code>.</p></div>`);
    main.append(e);
    state.bands = [[B(e, [0, 8], 4)]];
    layout();
  }

  // Portrait duotone: shadows -> accent darkened by a third, highlights -> background.
  function syncDuotone() {
    const cs = getComputedStyle(document.documentElement);
    const rgb = n => { const v = cs.getPropertyValue(n).trim().replace('#', ''); return [0, 2, 4].map(i => parseInt(v.substr(i, 2), 16) / 255); };
    const lo = rgb('--accent').map(v => v * 0.66), hi = rgb('--bg');
    ['R', 'G', 'B'].forEach((ch, i) => {
      const f = document.querySelector('#duotone feFunc' + ch);
      if (f) f.setAttribute('tableValues', lo[i].toFixed(3) + ' ' + hi[i].toFixed(3));
    });
  }

  async function boot() {
    syncDuotone();
    if (location.protocol === 'file:') { fileWarning(); return; }
    measure();
    try { await loadSite(); }
    catch (err) {
      const main = $('#main');
      const e = cell('', `<p class="k">error</p><p class="mono">${esc(err.message)}</p>`);
      main.append(e); state.bands = [[B(e, [0, 8], 2)]]; layout(); return;
    }
    // Old addresses (#/projects/x) are replaced by the new ones (projects/x/).
    if (location.hash.startsWith('#/')) {
      const target = new URL(location.hash.slice(2).replace(/\/?$/, '/'), new URL(ROOT, location.origin));
      history.replaceState(null, '', routeFor(target.href) ? target.href : new URL(ROOT, location.origin).href);
    }
    document.addEventListener('click', countClick, true);
    // phones: a tap outside the open menu, or Escape, closes it
    const closeMenu = () => { if (state.menuOpen) { state.menuOpen = false; renderAside(route()); } };
    document.addEventListener('click', e => { if (!e.composedPath().includes($('#aside'))) closeMenu(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
    // "+" / "−" in the menu unfold or fold the list of pages of a section, without leaving the page.
    document.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('button[data-fold]');
      if (!b) return;
      const id = b.dataset.fold;
      const cur = state.openSec !== undefined ? state.openSec : (route().section || {}).id;
      state.openSec = cur === id ? null : id;
      renderAside(route()); relayout();
      const again = document.querySelector(`.tree button[data-fold="${id}"]`);
      if (again) again.focus();
    });
    // Links to pages of the site change the address without reloading the page.
    document.addEventListener('click', e => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (a.target || a.hasAttribute('download') || !routeFor(a.href)) return;
      e.preventDefault();
      if (a.href !== location.href) history.pushState(null, '', a.href);
      render();
    });
    window.addEventListener('popstate', render);
    window.addEventListener('resize', debounce(() => {
      const before = MODE + U, width = state.vw;
      measure();
      if (before !== MODE + U) render();
      else if (MODE === 'desk' || state.vw !== width) { renderAside(route()); relayout(); fitFormulas(); }
      // on phones, a change of height alone is the address bar: the header and the page stay as they are
    }, 150));
    await render();
    if (document.fonts) document.fonts.ready.then(() => { renderAside(route()); relayout(); });
  }
  boot();
})();
