// Pages as bands of blocks, at build time. A band is a row of stacks side by side; a stack is
// a column range holding blocks one under the other. Every block may carry a name ("tag"),
// set on the empty grid row just above it; those names are the page's headings.
import {
  site, esc, allPages, pagePath, pageHref, sectionHref, simHref, hasSim, asset, routeFor, json,
  mdFile, tex, formulaTex, fmtDate, monthName, byEnd,
} from './site.mjs';

// content columns, 0..13 (desktop); phones stack everything in reading order
export const L = [0, 8], R = [10, 13], FULL = [0, 13], T1 = [0, 3], T2 = [5, 8], T3 = [10, 13], HALF = [[0, 5], [8, 13]];

const attrs = a => Object.entries(a || {}).filter(([, v]) => v !== null && v !== undefined && v !== false)
  .map(([k, v]) => v === true ? ` ${k}` : ` ${k}="${esc(v)}"`).join('');
export const cell = (cls, inner, tag = 'div', a = {}) => `<${tag} class="cell${cls ? ' ' + cls : ''}"${attrs(a)}>${inner}</${tag}>`;
// a block: its cell, its columns, its name (tag); options: plain (the name is not a heading),
// head (the page's header band), notoc, eq (cards of a row share one height)
export const B = (html, cols, tag = null, o = {}) => ({ html, cols, tag, ...o });
const row = (blocks, o = {}) => ({ stacks: blocks.filter(Boolean).map(b => ({ cols: b.cols, blocks: [b] })), ...o });
const k = t => `<p class="k">${esc(t)}</p>`;

// ------------------------------------------------------------------ small parts
const val = v => /^\s*TODO/i.test(v) ? `<span class="todo">${esc(v)}</span>` : esc(v);
export function projectMeta(p) {
  const bits = [p.kind, p.period].filter(Boolean).map(v => `<b class="meta-strong">${val(v)}</b>`);
  if (p.partner) bits.push('with ' + val(p.partner));
  if (p.status === 'wip' || p.status === 'current') bits.push('ongoing');
  return bits.join(' · ');
}
const projectTags = p => p.tags && p.tags.length ? `<p class="card-tags">${p.tags.map(t => `<b>${esc(t)}</b>`).join(' · ')}</p>` : '';
const projectProof = p => p.proof ? `<p class="card-proof"><b>${esc(p.proof.value)}</b> ${esc(p.proof.label)}</p>` : '';

export function contactCard(cv = '') {
  const o = site().owner, rows = [];
  if (o.based) rows.push(['based', [].concat(o.based).map(esc).join('<br>')]);
  if (o.email) rows.push(['email', `<a href="mailto:${esc(o.email)}">${esc(o.email)}</a>`]);
  const web = o.contact.filter(c => /^https?:/.test(c.href || ''));
  if (web.length) rows.push(['profiles', web.map(c => `<a href="${esc(c.href)}" target="_blank" rel="noopener">${esc(c.label)}</a>`).join('<span class="sep"> · </span>')]);
  if (cv && rows.length) rows[rows.length - 1][1] = `<span>${rows[rows.length - 1][1]}</span>${cv}`;
  return `<dl class="meta contact-card${cv ? ' with-cv' : ''}">${rows.map(([t, v]) => `<dt class="c-${t}">${t}</dt><dd class="c-${t}">${v}</dd>`).join('')}</dl>`;
}
export const cvButton = (label = '↗ Read CV') => `<a class="btn" href="${esc(asset(site().owner.cv))}" target="_blank" rel="noopener">${esc(label)}</a>`;
function heroActions() {
  const o = site().owner, web = o.contact.filter(c => /^https?:/.test(c.href || ''));
  return '<div class="case-actions hero-actions">' +
    `<a class="btn case-demo" href="${esc(asset(o.cv))}" target="_blank" rel="noopener">↗ Read my CV</a>` +
    (o.email ? `<a class="btn" href="mailto:${esc(o.email)}">✉ Email me</a>` : '') +
    web.map(c => `<a class="btn" href="${esc(c.href)}" target="_blank" rel="noopener">${esc(c.label.replace(/^↗\s*/, '↗ ').replace(/linkedin/i, 'LinkedIn').replace(/github/i, 'GitHub'))}</a>`).join('') +
    '</div>';
}

// ------------------------------------------------------------------ cards
// a recorded run or a demo thumbnail that plays in turns with the others (see client script)
function previewCard(p, kicker, c) {
  const media = p.video
    ? `<video class="preview" muted loop playsinline preload="metadata"${p.poster ? ` poster="${esc(asset(p.poster))}"` : ''} src="${esc(asset(p.video))}" aria-hidden="true"></video>`
    : `<canvas class="preview" aria-hidden="true" data-demo="${esc(p.demo)}"></canvas>`;
  return { kicker, media };
}
function pinnedCard(p, c) {
  const meta = projectMeta(p);
  const title = (p.demo ? '▶ ' : '') + esc(p.cardTitle || p.title);
  const desc = val(p.summary || '');
  let inner;
  if (p.video) {
    const { media } = previewCard(p, '', c);
    inner = `<p class="k">${meta}</p><p class="card-title">${title}</p>${media}<p class="caption">${desc}</p>`;
  } else if (p.cover) {
    inner = `<p class="k">${meta}</p><p class="card-title">${title}</p><img class="preview" loading="lazy" decoding="async" src="${esc(asset(pagePath(p) + p.cover))}" alt="${esc(p.coverAlt || '')}"><p class="caption">${desc}</p>`;
  } else {
    inner = `<p class="k">${meta}</p><p class="card-title">${title}</p><p class="pin-text">${desc}</p>`;
  }
  return B(cell('fixed card' + (p.video ? ' rotating' : ''), inner + projectProof(p) + projectTags(p), 'a', { href: pageHref(p) }), c, null, { eq: true });
}
function staticCard(p, c, kind) {
  const meta = projectMeta(p);
  const e = cell('card', (meta ? `<p class="k">${meta}</p>` : '') + `<p class="card-title">${esc(p.title)}</p><p class="card-sum">${val(p.summary || '')}</p>${projectProof(p)}${projectTags(p)}`, 'a', { href: pageHref(p) });
  return B(e, c, kind, { eq: true });
}
function pinnedPages() {
  const pins = site().home.pinned;
  if (!Array.isArray(pins)) return allPages().filter(p => p.demo).slice(0, 3);
  return pins.map(path => { const rt = routeFor('/' + path); return rt && rt.page; }).filter(Boolean).slice(0, 3).sort(byEnd);   // most recent first
}

// ------------------------------------------------------------------ home and sections
function homeBands() {
  const S = site(), hm = S.home, o = S.owner;
  const md = t => esc(t).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, a, h) => `<a href="${/^[a-z]+:|^\//.test(h) ? h : '/' + h}">${a}</a>`);
  const seek = o.seeking ? `<p class="hero-seeking"><span class="hero-seeking-k">looking for</span> ${esc(o.seeking)}</p>` : '';
  const hero = B(cell('hero', `<h1>${esc(hm.headline)}</h1><p class="lede">${esc(hm.lede)}</p>${seek}${heroActions()}`), L, 'intro', { head: true });
  const now = B(cell('', `<div class="now-list">${[].concat(hm.now).map(t => `<p>${md(t)}</p>`).join('')}</div><ul class="links"><li><a href="${esc(asset(o.cv))}" target="_blank" rel="noopener">↗ read cv</a></li></ul>`), R, 'currently', { head: true });
  const bands = [row([hero, now])];
  const pinned = pinnedPages();
  if (pinned.length) bands.push(row(pinned.map((p, i) => { const b = pinnedCard(p, [T1, T2, T3][i]); b.tag = i === 0 ? 'selected work' : ''; return b; }), { eq: true }));
  // pages in progress ("status": "wip"), beside the latest page
  const wip = allPages().filter(p => p.status === 'wip');
  if (wip.length) {
    const html = wip.map(p => (projectMeta(p) ? `<p class="k">${projectMeta(p)}</p>` : '') + `<p class="card-title"><a href="${pageHref(p)}">${esc(p.title)}</a></p><p class="card-sum">${val(p.bench || p.summary || '')}</p>` + projectTags(p)).join('<br>');
    bands.push(row([B(cell('', html), L, 'in progress')]));
  }
  return bands;
}

function sectionFacts(s) {
  const kids = s.children;
  if (!kids.length) return null;
  const rows = [['pages', `${kids.length} ${esc(s.noun || (kids.length > 1 ? 'pages' : 'page'))}`]];
  const starts = kids.map(p => p.start).filter(Boolean).sort(), ends = kids.map(p => p.end || p.start).filter(Boolean).sort();
  if (starts.length) rows.push(['period', `${monthName(starts[0])} – ${monthName(ends[ends.length - 1])}`]);
  const partners = [...new Set(kids.map(p => p.partner).filter(Boolean))];
  if (partners.length) rows.push(['with', partners.map(esc).join(', ')]);
  const demos = kids.filter(p => p.demo).length;
  if (demos) rows.push(['live demos', String(demos)]);
  const now = kids.filter(p => p.status === 'current' || p.status === 'wip');
  if (now.length) rows.push(['ongoing', now.map(p => `<a href="${pageHref(p)}">${esc(p.cardTitle || p.title)}</a>`).join(', ')]);
  return cell('', `<dl class="meta">${rows.map(([t, v]) => `<dt>${t}</dt><dd>${v}</dd>`).join('')}</dl>`);
}
function sectionBands(s) {
  const title = B(cell('', `<h1>${esc(s.title)}</h1>${s.intro ? `<p class="lede">${esc(s.intro)}</p>` : ''}`), L, 'section', { head: true });
  const glance = sectionFacts(s);
  const bands = [row([title, glance ? B(glance, R, 'at a glance', { head: true }) : null])];
  // cards in rows with no empty slot: 3 columns, or 2 equal ones for 2 or 4 cards
  const kids = s.children, rows = [];
  for (let i = 0; i < kids.length;) {
    const left = kids.length - i, n = left === 4 || left === 2 ? 2 : left === 1 ? 1 : 3;
    rows.push(kids.slice(i, i + n)); i += n;
  }
  for (const r of rows) {
    const cols = r.length === 3 ? [T1, T2, T3] : r.length === 2 ? HALF : [L];
    bands.push(row(r.map((p, j) => {
      const kind = p.video || p.demo ? 'interactive' : p.layout === 'document' ? 'document' : 'write-up';
      if (!p.video && !p.cover) return staticCard(p, cols[j], kind);
      const b = pinnedCard(p, cols[j]); b.tag = kind; return b;
    }), { eq: true }));
  }
  return bands;
}

// previous / parent / next (desktop); phones get the footer bar instead
function siblings(rt) {
  const ks = rt.section.children, i = ks.indexOf(rt.page);
  const prev = ks[(i - 1 + ks.length) % ks.length], next = ks[(i + 1) % ks.length];
  const link = (href, t, txt, cls) => B(cell('sib' + (cls ? ' ' + cls : ''), `<p class="mono">${txt}</p>`, 'a', { href }), null, t, { plain: true });
  const b = [link(pageHref(prev), 'previous', '← ' + esc(prev.title)), link(sectionHref(rt.section), 'parent', '↑ ' + esc(rt.section.title)), link(pageHref(next), 'next', esc(next.title) + ' →', 'right')];
  b[0].cols = T1; b[1].cols = T2; b[2].cols = T3;
  return row(b, { desktopOnly: true });
}
export function footerNav(rt) {
  if (rt.type !== 'child') return '';
  const ks = rt.section.children, i = ks.indexOf(rt.page);
  const prev = ks[(i - 1 + ks.length) % ks.length], next = ks[(i + 1) % ks.length];
  return `<nav class="cell foot-nav" aria-label="Pages of ${esc(rt.section.title)}">` +
    `<a href="${pageHref(prev)}" title="${esc(prev.title)}" aria-label="Previous page: ${esc(prev.title)}">←</a>` +
    `<a class="foot-mid" href="${sectionHref(rt.section)}" aria-label="All ${esc(rt.section.title)} (page ${i + 1} of ${ks.length})">${esc(rt.section.title)} · ${i + 1} / ${ks.length}</a>` +
    `<a href="${pageHref(next)}" title="${esc(next.title)}" aria-label="Next page: ${esc(next.title)}">→</a></nav>`;
}

// ------------------------------------------------------------------ role pages
function roleBands(rt) {
  const p = rt.page, base = pagePath(p);
  const d = json(base + (p.page || 'page.json'));
  if (!d) return [row([B(cell('', `<p class="todo">Write ${esc(base)}page.json to fill this page.</p>`), L)])];
  const dl = (rows, stacked) => `<dl class="meta${stacked ? ' stacked' : ''}">${(rows || []).map(([dt, dd]) => `<dt>${esc(dt)}</dt><dd>${/^\s*(\[TO CONFIRM[^\]]*\]|TODO)/i.test(dd) ? `<span class="todo">${esc(dd)}</span>` : esc(dd)}</dd>`).join('')}</dl>`;
  const md = name => name ? mdFile(base, name) : '';
  const hd = d.header || {};
  if (d.entries) return roleEntries(rt, d, dl, md);
  const head = cell('case-head role-head', `<h1>${esc(hd.title || (hd.contact ? site().owner.name.join(' ') : p.title))}</h1>` +
    (hd.subtitle ? `<p class="lede">${esc(hd.subtitle)}</p>` : '') +
    (hd.tags && hd.tags.length ? `<p class="case-tags">${hd.tags.map(esc).join(' · ')}</p>` : '') +
    (hd.md ? `<div class="prose role-head-text">${md(hd.md)}</div>` : '') +
    (hd.contact ? contactCard() : '') +
    ((hd.buttons || []).length ? `<div class="case-actions">${hd.buttons.map(x => `<a class="btn" href="${esc(x.cv ? asset(site().owner.cv) : x.href)}"${x.download ? ' download' : ' target="_blank" rel="noopener"'}>${esc(x.label)}</a>`).join('')}</div>` : ''));
  const LM = d.columns && d.columns.main || L, RA = d.columns && d.columns.aside || R;
  const label = hd.label || rt.section.title;
  const bands = [];
  // "flow": blocks in reading order; running text in the main column, short blocks at the side
  const blocks = [];
  const add = (html, kind, tag, o = {}) => blocks.push(B(html, kind === 'side' ? RA : kind === 'wide' ? FULL : LM, tag, { kind, ...o }));
  add(head, 'main', label, { head: true });
  if (d.photo && (d.photo.src || site().owner.photo)) add(cell('photo role-photo', `<img src="${esc(asset(d.photo.src ? base + d.photo.src : site().owner.photo))}" alt="${esc(d.photo.alt || 'Portrait')}">`), 'side', null, { head: true });
  if (d.facts) add(cell('', dl(d.facts.rows)), 'side', d.facts.label || 'facts', { head: true });
  (d.bands || []).forEach(b => {
    if (b.main) add(cell('role-main', (b.main.md ? `<div class="prose case-list">${md(b.main.md)}</div>` : '') + (b.main.rows ? dl(b.main.rows, b.main.stacked) : '')),
      b.main.wide || (!d.flow && b.main.full) ? 'wide' : d.flow && (b.main.side || !b.main.md) ? 'side' : 'main', b.main.label || '');
    if (b.aside) add(cell('role-aside', (b.aside.rows ? dl(b.aside.rows, b.aside.stacked) : '') + (b.aside.md ? `<div class="prose case-list">${md(b.aside.md)}</div>` : '') +
      (b.aside.caption ? `<p class="caption">${esc(b.aside.caption)}</p>` : '')), !b.main && !d.flow && b.aside.side !== 'right' ? 'main' : 'side', b.aside.label || 'at a glance');
  });
  if (d.note) add(cell('', `<div class="prose">${md(d.note.md)}</div>`), d.note.column === 'main' ? 'main' : 'wide', d.note.label || 'note');
  // two stacks (main, side) between wide blocks; the reading order is kept for phones
  let main = [], side = [];
  const flush = () => { if (main.length || side.length) bands.push({ stacks: [main.length && { cols: LM, blocks: main }, side.length && { cols: RA, blocks: side }].filter(Boolean), flow: true }); main = []; side = []; };
  blocks.forEach((b, i) => {
    b.order = i;
    if (b.kind === 'wide') { flush(); bands.push(row([b])); } else (b.kind === 'side' ? side : main).push(b);
  });
  flush();
  if (rt.type === 'child') bands.push(siblings(rt));
  return bands;
}
function roleEntries(rt, d, dl, md) {
  const hd = d.header || {};
  const bands = [row([B(cell('case-head role-head', `<h1>${esc(hd.title || rt.page.title)}</h1>` + (hd.subtitle ? `<p class="lede">${esc(hd.subtitle)}</p>` : '')), L, hd.label || rt.section.title, { head: true })])];
  for (const e of d.entries) {
    const card = (cls, html) => `<div class="role-card ${cls}">${html}</div>`;
    const cards = card('re-head', `<h3 class="re-title">${esc(e.title)}</h3>` + (e.subtitle ? `<p class="lede">${esc(e.subtitle)}</p>` : '') +
      (e.tags && e.tags.length ? `<p class="case-tags">${e.tags.map(esc).join(' · ')}</p>` : '')) +
      (e.facts ? card('re-facts', k(e.facts.label || 'facts') + dl(e.facts.rows)) : '') +
      (e.blocks || []).map((b, i) => card('re-block' + (i === 0 ? ' re-a' : ''), k(b.label || '') + `<div class="prose case-list">${md(b.md)}</div>`)).join('');
    bands.push(row([B(cell('role-entry', `<div class="re-grid${e.facts ? '' : ' no-facts'}">${cards}</div>`), FULL, e.tag || e.title)]));
  }
  bands.push(siblings(rt));
  return bands;
}

// ------------------------------------------------------------------ case studies
function pipelineSvg(d) {
  const BW = d.boxWidth || 164, GX = 40, GY = 70, M = 8;
  const key = m => m.id || m.n;
  const at = new Map(d.modules.map(m => [key(m), m]));
  const lines = m => [m.n ? ['pipe-n', m.n] : null, ['pipe-name', m.name], ...[].concat(m.sub || []).map(t => ['pipe-sub', t])].filter(Boolean);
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
    let p, lx, ly, anchor = 'middle';
    if (e.loop) { const x1 = x(a) + BW / 2, x2 = x(b) + BW / 2; p = `M${x1} ${y(a) + BH} V${loopY} H${x2} V${y(b) + BH}`; lx = (x1 + x2) / 2; ly = loopY - 6; }
    else if (a.row === b.row) { const yy = y(a) + BH / 2, x1 = a.col < b.col ? x(a) + BW : x(a), x2 = a.col < b.col ? x(b) : x(b) + BW; p = `M${x1} ${yy} H${x2}`; lx = (x1 + x2) / 2; ly = yy - 8; }
    else if (a.col === b.col) { const down = a.row < b.row, xx = x(a) + BW / 2 + (down ? -18 : 18); const y1 = down ? y(a) + BH : y(a), y2 = down ? y(b) : y(b) + BH; p = `M${xx} ${y1} V${y2}`; lx = xx + (down ? -8 : 8); ly = (y1 + y2) / 2 + 4; anchor = down ? 'end' : 'start'; }
    else { const xx = x(a) + BW / 2, y1 = a.row < b.row ? y(a) + BH : y(a), yy = y(b) + BH / 2; const x2 = a.col > b.col ? x(b) + BW : x(b); p = `M${xx} ${y1} V${yy} H${x2}`; lx = (xx + x2) / 2; ly = yy - 8; }
    out.push(`<path class="pipe-edge${e.dashed ? ' dashed' : ''}" d="${p}" marker-end="url(#pipe-arrow)"/>`);
    if (e.label) out.push(`<text class="pipe-label" x="${lx}" y="${ly}" text-anchor="${anchor}">${esc(e.label)}</text>`);
  }
  for (const m of d.modules) {
    let ty = y(m) + (m.n ? 18 : 22);
    const txt = lines(m).map(([c, t], i) => { if (i) ty += c === 'pipe-name' ? 18 : 16; return `<text class="${c}" x="${x(m) + 10}" y="${ty}">${esc(t)}</text>`; }).join('');
    out.push(`<g class="pipe-box${m.accent ? ' accent' : ''}${m.style ? ' ' + m.style : ''}"><rect x="${x(m)}" y="${y(m)}" width="${BW}" height="${BH}"/>${txt}</g>`);
  }
  out.push('</svg>');
  return out.join('');
}

function caseBands(rt) {
  const p = rt.page, base = pagePath(p), f = rel => asset(base + rel);
  const d = json(base + (p.page || 'page.json'));
  if (!d) return [row([B(cell('', `<p class="todo">Write ${esc(base)}page.json to fill this page.</p>`), L)])];
  const md = name => name ? mdFile(base, name) : '';
  const arrangement = d.arrangement || [['header', 'facts'], ['preview'], ['hint'], ['figure'], ['summary', 'role'], ['how'], ['decisions'], ['limits', 'resources']];
  const hd = d.header || {};
  const head = cell('case-head' + (hd.class ? ' ' + hd.class : ''),
    `<h1>${esc(hd.title || p.title)}</h1>` + (hd.lede ? `<p class="lede">${esc(hd.lede)}</p>` : '') +
    (hd.badge ? `<p class="case-badge">${esc(hd.badge)}</p>` : '') +
    (hasSim(p) && hd.access ? `<p class="case-access" data-tap>${esc(hd.access)}</p>` : '') +
    '<div class="case-actions">' +
    (hasSim(p) ? `<a class="btn case-demo" href="${simHref(p)}">${esc(hd.demoButton || '▶ Open the interactive demo')}</a>` : '') +
    (p.pdf ? `<a class="btn" href="${esc(asset(p.pdf))}" target="_blank" rel="noopener">${esc(hd.reportButton || '↗ Read the report')}</a>` : '') +
    (p.repo ? `<a class="btn" href="${esc(p.repo)}" target="_blank" rel="noopener">${esc(hd.codeButton || '↗ Code')}</a>` : '') +
    (hd.buttons || []).filter(x => !x.hidden).map(x => `<a class="btn" href="${esc(x.href || f(x.file))}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join('') +
    '</div>' + (hd.tags ? `<p class="case-tags">${hd.tags.map(esc).join(' · ')}</p>` : ''));

  const todo = v => /^\s*(\[TO CONFIRM\]|TODO)/i.test(v) ? `<span class="todo">${esc(v)}</span>` : esc(v).replace(/\*([^*]+)\*/g, '<em>$1</em>');
  const compact = d.facts && d.facts.compact;
  const facts = (d.facts && d.facts.rows || []).map(([dt, dd]) => {
    const v = dd === '{updated}' ? esc(fmtDate(p.updated)) : todo(dd);
    return compact ? `<p><span class="fact-term">${esc(dt)}</span> ${v}</p>` : `<dt>${esc(dt)}</dt><dd>${v}</dd>`;
  }).join('');

  // cells by name: [html, columns on the left, columns on the right, name, options]
  const cells = {};
  cells.header = [head, L, R, hd.label || rt.section.title, { head: true }];
  cells.facts = [cell('', compact ? `<div class="facts-compact">${facts}</div>` : `<dl class="meta">${facts}</dl>`), L, R, d.facts && d.facts.label || 'facts', { head: true }];
  if (hasSim(p)) {
    const hint = d.hint ? `<p data-tap>${esc(d.hint.text)}</p>` + (d.hint.caption ? `<p class="caption">${esc(d.hint.caption)}</p>` : '') : '';
    const rec = `<a class="rec" href="${simHref(p)}" aria-label="Open the live simulation"><video muted playsinline preload="metadata"${p.poster ? ` poster="${esc(asset(p.poster))}"` : ''} src="${esc(asset(p.video))}" aria-hidden="true"></video><span class="rec-badge">● recording, not live</span></a>`;
    cells.preview = [cell('demo-host', rec + (d.hint && d.hint.inPreview ? `<div class="case-hint in-preview">${hint}</div>` : '')), FULL, FULL, d.preview && d.preview.label || null, { notoc: true }];
    if (d.hint && !d.hint.inPreview) cells.hint = [cell('case-hint', hint), FULL, FULL, null];
  }
  if (!hasSim(p) && d.figure) {
    const fg = d.figure;
    const panels = (fg.panels || []).map(x => `<figure><img loading="lazy" src="${esc(f(x.src))}" alt="${esc(x.alt || x.caption || '')}"><figcaption>${esc(x.caption || '')}</figcaption></figure>`).join('');
    cells.figure = [cell('case-figure', `<div class="case-panels${fg.panelWidth ? ' fixed-w' : ''}"${fg.panelWidth ? ` style="--panel-w:${+fg.panelWidth}px"` : ''}>${panels}</div>` + (fg.caption ? `<p class="caption">${esc(fg.caption)}</p>` : '')), FULL, FULL, fg.label || 'key result'];
  }
  if (d.video && d.video.src) {
    const v = d.video;
    cells.video = [cell('case-video', `<video src="${esc(f(v.src))}"${v.poster ? ` poster="${esc(f(v.poster))}"` : ''} controls playsinline preload="metadata"></video>` + (v.caption ? `<p class="caption">${esc(v.caption)}</p>` : '')), FULL, FULL, v.label || 'video'];
  }
  cells.summary = [cell('', `<div class="prose">${md(d.summary && d.summary.md)}</div>`), L, R, d.summary && d.summary.label || 'summary'];
  cells.role = [cell('', `<div class="prose case-list">${md(d.role && d.role.md)}</div>`), L, R, d.role && d.role.label || 'my part'];
  if (d.how) cells.how = [cell('case-how',
    (d.how.diagram ? `<div class="pipe-wrap">${pipelineSvg(d.how.diagram)}</div>` + (d.how.diagram.below ? `<p class="pipe-below">${esc(d.how.diagram.below)}</p>` : '') + (d.how.diagram.caption ? `<p class="caption pipe-caption">${esc(d.how.diagram.caption)}</p>` : '') : '') +
    `<div class="prose">${md(d.how.md)}</div>`), FULL, FULL, d.how.label || 'how it works'];

  const rs = d.resources || {}, rp = rs.report;
  let reportHtml = '';
  if (rp && rp.file) {
    const pdf = f(rp.file), open = `href="${esc(pdf)}" target="_blank" rel="noopener"`;
    reportHtml = (rp.thumb ? `<a class="case-thumb" ${open}><img loading="lazy" src="${esc(f(rp.thumb))}" alt="First page of the report"></a>` : '') +
      `<p class="case-report"><em>${esc(rp.title)}</em><br><span class="muted">${esc(rp.meta || '')}</span></p><ul class="links">` +
      (rp.readAndDownload ? `<li><a ${open}>${esc(rp.readLabel || '↗ read pdf')}</a></li>` : `<li><a ${open}>${esc(rp.read || '↗ read')}</a></li><li><a href="${esc(pdf)}" download>${esc(rp.download || '↓ download pdf')}</a></li>`) +
      (rs.repo ? `<li><a href="${esc(rs.repo)}" target="_blank" rel="noopener">${esc(rs.repoLabel || '↗ code')}</a></li>` : '') + '</ul>';
  }
  const moreHtml = rs.more && rs.more.length ? `<dl class="meta case-more">${rs.more.map(([dt, dd]) => `<dt>${esc(dt)}</dt><dd>${esc(dd)}</dd>`).join('')}</dl>` : '';
  const credits = rs.credits ? md(rs.credits.md) : '';
  const creditsHtml = credits ? `<div class="prose case-small">${credits}</div>` : '';
  const relHref = rs.related && rs.related.page ? '/' + rs.related.page.replace(/^\/+|\/?$/g, '') + '/' : null;
  const relatedHtml = relHref && routeFor(relHref) ? `<p class="case-small"><a href="${esc(relHref)}">${esc(rs.related.text)}</a></p>` : '';
  let res = reportHtml + moreHtml;
  if (creditsHtml) res += k(rs.credits.label || 'credits') + creditsHtml;
  if (relatedHtml) res += k(rs.related.label || 'related') + relatedHtml;
  cells.resources = [cell('', res), L, R, rs.label || 'resources'];
  if (reportHtml) cells.report = [cell('case-report-cell', reportHtml + moreHtml), L, R, rp.label || 'report'];
  if (creditsHtml) cells.credits = [cell('', creditsHtml), L, R, rs.credits.label || 'credits'];
  if (relatedHtml) cells.related = [cell('', relatedHtml), L, R, rs.related.label || 'related'];
  cells.limits = [cell('', `<div class="prose case-list">${md(d.limits && d.limits.md)}</div>`), L, R, d.limits && d.limits.label || 'limits and lessons'];
  for (const [n, b] of Object.entries(d.blocks || {})) {
    const text = `<div class="prose${b.list ? ' case-list' : ''}">${md(b.md)}</div>`;
    const img = b.image ? `<figure class="case-block-fig"><img loading="lazy" src="${esc(f(b.image))}" alt="${esc(b.imageAlt || '')}">${b.imageCaption ? `<figcaption class="caption">${esc(b.imageCaption)}</figcaption>` : ''}</figure>` : '';
    cells[n] = [cell('case-block' + (img ? ' with-image' : '') + (b.class ? ' ' + b.class : ''), img ? `<div class="case-block-body">${text}${img}</div>` : text), L, R, b.label || n];
  }
  const docs = (rs.documents || []).filter(x => !x.hidden);
  if (docs.length || rs.links) {
    const one = x => {
      const pdf = f(x.file);
      return `<div class="case-doc">` + (x.thumb ? `<a class="case-thumb" href="${esc(pdf)}" target="_blank" rel="noopener"><img loading="lazy" src="${esc(f(x.thumb))}" alt="First page of ${esc(x.title)}"></a>` : '') +
        `<p class="case-report"><em>${esc(x.title)}</em><br><span class="muted">${esc(x.meta || '')}</span></p><ul class="links">` +
        (x.readAndDownload ? `<li><a href="${esc(pdf)}" target="_blank" rel="noopener">${esc(x.readLabel || '↗ read the report')}</a></li>` : `<li><a href="${esc(pdf)}" target="_blank" rel="noopener">${esc(x.read || '↗ read')}</a></li><li><a href="${esc(pdf)}" download>${esc(x.download || '↓ download pdf')}</a></li>`) + `</ul></div>`;
    };
    const extra = (rs.links || []).map(l => `<li><a href="${esc(l.href)}" target="_blank" rel="noopener">${esc(l.label)}</a></li>`).join('');
    let docsHtml = docs.map(one).join('');
    if (docs.length === 1 && extra) docsHtml = docsHtml.replace(/<\/ul><\/div>$/, extra + '</ul></div>');
    cells.documents = [cell('case-docs-cell', `<div class="case-docs">${docsHtml}</div>` + (extra && docs.length !== 1 ? `<ul class="links case-doc-links">${extra}</ul>` : '')), FULL, FULL, rs.label || 'resources'];
  }

  // decisions: one band each (text left, formula right), or all in one block that opens
  const lab = d.decisionLabels || {};
  const decision = (x, i) => [`<div class="case-sub-text">${k(lab.text || 'decision')}<h3 class="case-h3">${esc(x.title)}</h3><div class="prose">${md(x.md)}</div></div>`,
    x.formula ? `<div class="case-sub-math case-math">${k(lab.math || 'math')}<div class="case-formula">${tex(formulaTex(x.formula), true)}</div>${x.caption ? `<p class="caption">${esc(x.caption)}</p>` : ''}</div>` : ''];
  const bands = [];
  for (const names of arrangement) {
    if (names.length === 1 && names[0] === 'decisions:group') {
      const g = d.decisionGroup || {};
      const body = `<div class="case-subs">${(d.decisions || []).map((x, i) => `<div class="case-sub">${decision(x, i).join('')}</div>`).join('')}</div>`;
      bands.push(row([B(cell('case-group' + (g.relief ? ' relief' : '') + (g.wideText ? ' wide-text' : ''),
        `<details class="case-fold"><summary data-open="${esc(g.open || '↓ show the details')}" data-close="${esc(g.close || '↑ hide the details')}">${esc(g.open || '↓ show the details')}</summary>${body}</details>`), FULL, g.label || 'details', { notoc: true })]));
      continue;
    }
    if (names.length === 1 && names[0].split(':')[0] === 'decisions') {
      (d.decisions || []).forEach((x, i) => {
        const [t, m] = decision(x, i);
        bands.push(row([B(cell('', t), [0, 7], null), m ? B(cell('case-math', m), [9, 13], null) : null]));
      });
      continue;
    }
    // "a:full" spans the whole width, "a:0-7" sets the columns; "a>b" stacks b under a
    const stacks = names.map(x => x.split('>').map(y => y.split(':')).filter(([n]) => cells[n])).filter(st => st.length);
    const stacked = stacks.map((st, i) => {
      const blocks = st.map(([n, width]) => {
        const [html, left, right, tag, o] = cells[n];
        const span = /^\d+-\d+$/.test(width || '') ? width.split('-').map(Number) : null;
        return B(html, span || (width === 'full' ? FULL : stacks.length > 1 ? (i === 0 ? left : right) : left), tag, o || {});
      });
      return { cols: blocks[0].cols, blocks };
    });
    if (stacked.length) bands.push({ stacks: stacked });
  }
  bands.push(siblings(rt));
  return bands;
}

// ------------------------------------------------------------------ simulation page
function simBands(rt) {
  const p = rt.page;
  const title = B(cell('case-head', `<h1>${esc(p.title)}</h1>${p.liveLede || p.subtitle ? `<p class="lede">${esc(p.liveLede || p.subtitle)}</p>` : ''}`), L, 'live simulation', { head: true });
  const back = B(cell('', `<ul class="links"><li><a href="${pageHref(p)}">← the write-up and the recorded run</a></li></ul>`), R, 'back', { head: true });
  const src = '/demo/?theme=light' + (p.liveSeed ? '&seed=' + encodeURIComponent(p.liveSeed) : '');
  const host = B(cell('demo-host', `<iframe class="demo-frame" src="${esc(src)}" title="${esc(p.title)}, interactive demo" loading="lazy"></iframe>`), FULL, 'live / ' + (p.demoNote || 'simplified model'), { notoc: true });
  return [row([title, back]), row([host])];
}

export function bandsFor(rt) {
  if (rt.type === 'home') return homeBands();
  if (rt.type === 'section') return sectionBands(rt.section);
  if (rt.type === 'sim') return simBands(rt);
  if (rt.page.layout === 'case') return caseBands(rt);
  if (rt.page.layout === 'role') return roleBands(rt);
  return [row([B(cell('', `<div class="prose">${mdFile(pagePath(rt.page), 'index.md')}</div>`), L, null)])];
}

// ------------------------------------------------------------------ to HTML
// Names become h2 headings with an anchor, except over the header band's title (it would
// come before the h1), on the page links (plain) and when empty. Returns the page's HTML and
// its table of contents (the headings outside the header band, in reading order).
export function render(bands) {
  const slugs = new Set(), toc = [];
  let order = 0;
  const html = bands.map(band => {
    const stacks = band.stacks.map(st => {
      const blocks = st.blocks.map(b => {
        const o = b.order !== undefined ? b.order : order;
        order++;
        let tag = '';
        if (b.tag) {
          if (b.plain || b.head) tag = `<span class="block-tag">${esc(b.tag)}</span>`;
          else {
            let id = b.tag.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'part';
            while (slugs.has(id)) id += '-2';
            slugs.add(id);
            tag = `<h2 class="block-tag" id="${id}">${esc(b.tag)}</h2>`;
            if (!b.notoc) toc.push({ id, text: b.tag, order: o });
          }
        }
        return `<div class="blk" style="order:${o}">${tag}${b.html}</div>`;
      }).join('');
      return `<div class="stack" style="--c0:${st.cols[0] + 1};--c1:${st.cols[1] + 2}">${blocks}</div>`;
    }).join('');
    return `<div class="band${band.eq ? ' eq' : ''}${band.flow ? ' flow' : ''}${band.desktopOnly ? ' desk-only' : ''}">${stacks}</div>`;
  }).join('');
  toc.sort((a, b) => a.order - b.order);
  return { html, toc: toc.length >= 3 ? toc : [] };
}
