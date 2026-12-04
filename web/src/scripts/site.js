// What the page does once it runs in a browser. Everything here is optional: without it the
// page is complete and readable; with it, the cells sit on the grid lines and carry their
// coordinates (desktop), the part being read is marked, and the previews play.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch = matchMedia('(hover: none) and (pointer: coarse)').matches;
const desk = matchMedia('(min-width: 960px)');
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// ------------------------------------------------------------------ the grid module
function unit() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;width:var(--u)';
  document.querySelector('.paper').append(probe);
  const u = probe.getBoundingClientRect().width;
  probe.remove();
  return u;
}

// ------------------------------------------------------------------ cells on the grid lines
// Each cell grows to a whole number of rows (cards of a row to the tallest), so every block
// starts on a grid line when the page is at the top (the grid stays still while the cells
// scroll over it); then each cell gets its coordinates (columns A.., rows 1..), as on a
// drawing sheet. The left sheet ends on the last full row of the window.
// A cell left taller than its text (its last row, or the row it shares with a taller card):
// the room left over is shared out evenly between the gaps of its text, so that no white
// pools at the bottom. The gaps are those between paragraphs and list items, between rows of
// facts, or between the lines of "currently"; with a single one of those, or with text set in
// columns, the text sits in the middle of the cell instead. Headers, cards and pictures have
// their own rules (the CSS keeps their actions and tags at the bottom).
const OWN_RULES = '.case-head, .hero, .fixed, .card, .role-entry, .demo-host, .case-figure, .case-video, .case-group, .case-docs-cell, .sib, .toc, .photo';
function spread(cell, slack) {
  if (slack < 2 || cell.matches(OWN_RULES)) return;
  const mark = (e, prop, v) => { e.style[prop] = v; e.dataset.spread = ''; };
  let items = [];
  const prose = $$('.prose', cell);
  if (prose.length === 1 && getComputedStyle(prose[0]).columnCount === 'auto' && !cell.querySelector('dl')) {
    for (const k of prose[0].children) { if (k.matches('ul, ol')) items.push(...k.children); else items.push(k); }
  } else if (!prose.length) {
    const now = cell.querySelector('.now-list');
    const dl = cell.querySelector(':scope > dl.meta');
    if (now) items = [...now.children];
    else if (dl && dl.classList.contains('stacked')) items = $$(':scope > dt', dl);
    else if (dl) {
      const rows = $$(':scope > dt', dl).length;
      if (rows >= 2) { mark(dl, 'rowGap', (parseFloat(getComputedStyle(dl).rowGap) || 0) + slack / (rows - 1) + 'px'); return; }
    }
  }
  if (items.length >= 2) {
    const share = slack / (items.length - 1);
    items.slice(1).forEach(e => mark(e, 'paddingTop', share + 'px'));
    return;
  }
  mark(cell, 'paddingTop', parseFloat(getComputedStyle(cell).paddingTop) + slack / 2 + 'px');
}

function snap() {
  $$('[data-spread]').forEach(e => { e.style.paddingTop = ''; e.style.rowGap = ''; delete e.dataset.spread; });
  const cells = $$('main .blk > .cell, .sheet-left > .cell');
  // the coordinates are in place before measuring: a title makes room for them, so it may
  // wrap onto one more line
  cells.forEach(c => {
    c.style.minHeight = ''; c.style.height = '';
    if (!c.querySelector(':scope > .coord')) {
      const co = document.createElement('span');
      co.className = 'coord'; co.setAttribute('aria-hidden', 'true');
      c.prepend(co);
    }
  });
  const left = document.querySelector('.sheet-left');
  if (left) { left.style.height = ''; left.style.paddingBottom = ''; }
  const u = unit();
  // phones too: blocks one under the other, each a whole number of rows
  $$('main .band').forEach(band => {
    band.classList.add('measuring');
    const own = $$(':scope > .stack > .blk > .cell', band).map(c => { const h = c.getBoundingClientRect().height; return [c, Math.max(1, Math.ceil((h - 1.5) / u)), h]; });
    band.classList.remove('measuring');
    const tallest = Math.max(0, ...own.map(([, n]) => n));
    own.forEach(([c, n, h]) => {
      const target = (band.classList.contains('eq') && desk.matches ? tallest : n) * u + 1;
      c.style.minHeight = target + 'px';
      spread(c, target - h);
    });
  });
  // phones: the footer's contact block, a whole number of rows too
  $$('main .foot > .foot-contact').forEach(c => {
    c.style.minHeight = '';
    c.style.minHeight = Math.max(1, Math.ceil((c.getBoundingClientRect().height - 1.5) / u)) * u + 1 + 'px';
  });
  if (!desk.matches) return;          // the left sheet and the coordinates are for desktop
  if (left) {
    const rows = Math.floor(innerHeight / u);
    left.style.height = rows * u + 'px';      // the contact's -1 px bottom margin brings its border onto the line
    left.style.paddingBottom = '0px';
    const contact = left.querySelector('.side-contact');
    contact.style.height = '';
    const n = Math.max(2, Math.ceil((contact.getBoundingClientRect().height - 1.5) / u));
    contact.style.height = n * u + 1 + 'px';
  }
  // coordinates
  const page = document.querySelector('.page').getBoundingClientRect();
  const top = document.querySelector('.paper').getBoundingClientRect().top;
  for (const c of cells) {
    const r = c.getBoundingClientRect();
    if (!r.height) continue;
    const c0 = Math.round((r.left - page.left) / u), c1 = Math.round((r.right - page.left) / u) - 1;
    const fixed = c.closest('.sheet-left');
    const r0 = Math.round(((fixed ? r.top : r.top + scrollY) - (fixed ? 0 : top + scrollY)) / u) + 1;
    const r1 = r0 + Math.round(r.height / u) - 1;
    c.querySelector(':scope > .coord').textContent = `${COLS[c0] || '?'}${r0}:${COLS[c1] || '?'}${r1}`;
  }
}
let snapTimer;
const resnap = () => { clearTimeout(snapTimer); snapTimer = setTimeout(() => { snap(); markToc(); }, 60); };
addEventListener('resize', resnap);
// heights change once the web fonts are in (the fallback font is narrower): measure again then
addEventListener('load', resnap);
if (document.fonts) { document.fonts.ready.then(resnap); document.fonts.addEventListener('loadingdone', resnap); }
$$('main img').forEach(img => { if (!img.complete) img.addEventListener('load', resnap, { once: true }); });
$$('main video').forEach(v => v.addEventListener('loadedmetadata', resnap, { once: true }));
snap();

// ------------------------------------------------------------------ the part being read
// The last heading above the upper third of the window; two side by side: the first in the
// list; at the very bottom of the page, the last part. A part chosen in the list stays marked
// until the visitor scrolls by themselves.
let picked = null;
function markToc() {
  const nav = document.querySelector('.sheet-left .side-toc');
  if (!nav || !desk.matches) return;
  const links = $$('a.toc-link', nav);
  let cur = links[0] && links[0].hash.slice(1), best = -Infinity;
  for (const a of links) {
    const e = document.getElementById(a.hash.slice(1)), t = e ? e.getBoundingClientRect().top : Infinity;
    if (t <= innerHeight / 3 && t > best + 1) { cur = a.hash.slice(1); best = t; }
  }
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2 && links.length) cur = links[links.length - 1].hash.slice(1);
  if (picked) cur = picked;
  const list = nav.querySelector('ul');
  for (const a of links) {
    const on = a.hash.slice(1) === cur;
    a.classList.toggle('active', on);
    if (on) {
      a.setAttribute('aria-current', 'location');
      const r = a.getBoundingClientRect(), box = list.getBoundingClientRect();
      if (r.top < box.top || r.bottom > box.bottom) list.scrollTop += r.top - box.top - list.clientHeight / 3;
    } else a.removeAttribute('aria-current');
  }
}
addEventListener('scroll', markToc, { passive: true });
$$('a.toc-link').forEach(a => a.addEventListener('click', () => {
  picked = a.hash.slice(1);
  const menu = a.closest('details'); if (menu) menu.open = false;
  setTimeout(markToc, 0);
}));
['wheel', 'touchstart', 'keydown'].forEach(ev => addEventListener(ev, () => { if (picked) { picked = null; markToc(); } }, { passive: true }));
markToc();

// ------------------------------------------------------------------ phones: the menu
document.querySelectorAll('.bar-menu .panel').forEach(panel => panel.addEventListener('click', e => {
  if (e.target === panel) panel.closest('details').open = false;      // a tap on the veil closes it
}));
addEventListener('keydown', e => { if (e.key === 'Escape') $$('.bar-menu[open]').forEach(d => { d.open = false; }); });

// ------------------------------------------------------------------ small things
if (touch) $$('[data-tap]').forEach(p => { p.textContent = p.textContent.replace(/\bClick\b/g, 'Tap').replace(/\bclick\b/g, 'tap'); });
$$('.case-fold').forEach(d => d.addEventListener('toggle', () => {
  const s = d.querySelector('summary');
  s.textContent = d.open ? s.dataset.close : s.dataset.open;
  resnap();
}));
// the live demo posts its height; the frame follows it
addEventListener('message', e => {
  const f = $$('iframe.demo-frame').find(x => x.contentWindow === e.source);
  if (!f || !e.data || e.data.type !== 'blast-demo:height') return;
  f.style.height = e.data.height + 'px';
  resnap();
});

// ------------------------------------------------------------------ previews in turns
// The recorded runs of the cards play one at a time, a turn of 5 s, then 0.7 s of rest, in a
// loop; hovering a card plays it and pauses the others. Waiting, they take the site colours.
(function previews() {
  const cards = $$('a.card.rotating').map(el => ({ el, video: el.querySelector('video') })).filter(x => x.video);
  if (!cards.length) return;
  cards.forEach(c => { c.video.muted = true; if (window.PausedTint) PausedTint.attach(c.video); });
  const TURN = 5000, GAP = 700;
  let act = 0, hov = -1, gap = false, timer = null;
  const visible = new Set();
  const sync = () => {
    const k = hov >= 0 ? hov : gap ? -1 : act;
    cards.forEach((c, i) => {
      c.el.classList.toggle('active', i === (hov >= 0 ? hov : act));
      if (!reduceMotion && i === k && visible.has(i) && document.visibilityState === 'visible') c.video.play().catch(() => {}); else c.video.pause();
    });
  };
  const turn = i => { clearTimeout(timer); act = i; gap = false; sync(); if (!reduceMotion && hov < 0) timer = setTimeout(rest, TURN); };
  const rest = () => { gap = true; sync(); timer = setTimeout(() => turn((act + 1) % cards.length), GAP); };
  const io = new IntersectionObserver(es => es.forEach(e => { const i = cards.findIndex(c => c.el === e.target); if (e.isIntersecting) visible.add(i); else visible.delete(i); }) || sync());
  cards.forEach((c, i) => {
    io.observe(c.el);
    c.el.addEventListener('mouseenter', () => { clearTimeout(timer); hov = i; turn(i); });
    c.el.addEventListener('mouseleave', () => { clearTimeout(timer); hov = -1; act = i; reduceMotion ? sync() : rest(); });
  });
  document.addEventListener('visibilitychange', sync);
  turn(0);
})();

// ------------------------------------------------------------------ the recorded run
// Plays once from the start when entirely visible; pauses when it is not; once finished it
// stays on its last frame and replays only when the pointer moves over it.
$$('.rec video').forEach(v => {
  v.muted = true;
  if (window.PausedTint) PausedTint.attach(v);
  let full = false, ended = false;
  const update = () => { if (ended) return; if (full && !reduceMotion && document.visibilityState === 'visible') v.play().catch(() => {}); else v.pause(); };
  new IntersectionObserver(es => { full = es[es.length - 1].intersectionRatio >= 0.99; update(); }, { threshold: [0, 0.5, 0.99, 1] }).observe(v);
  v.addEventListener('ended', () => { ended = true; });
  v.parentElement.addEventListener('mouseenter', () => { if (ended && full) { ended = false; v.currentTime = 0; update(); } });
  document.addEventListener('visibilitychange', update);
});

// ------------------------------------------------------------------ visit counts
// GoatCounter counts the page by itself; a few clicks are counted as events: the CV, the PDFs,
// links to other sites and the live simulation. Nothing is counted on localhost.
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[href]');
  if (!a || !window.goatcounter || !window.goatcounter.count) return;
  const url = new URL(a.href, location.href);
  let name = null;
  if (/CV_.*\.pdf$/i.test(url.pathname)) name = 'cv';
  else if (url.origin === location.origin && /\.pdf$/i.test(url.pathname)) name = 'pdf: ' + url.pathname.slice(1);
  else if (url.origin !== location.origin && /^https?:$/.test(url.protocol)) name = 'link: ' + url.host + url.pathname.replace(/\/$/, '');
  else if (url.origin === location.origin && /\/simulation\/$/.test(url.pathname)) name = 'live simulation: ' + url.pathname.slice(1).replace(/\/simulation\/$/, '');
  if (name) window.goatcounter.count({ path: name, title: a.textContent.trim() || name, event: true });
}, true);
