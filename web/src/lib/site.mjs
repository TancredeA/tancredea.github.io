// Content and helpers, at build time. The site's content lives in ../content (site.json, one
// page.json and .md files per page folder); nothing here is edited by hand per page.
import fs from 'node:fs';
import path from 'node:path';
import { marked } from 'marked';
import katex from 'katex';

export const ROOT = path.resolve(process.cwd(), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = rel => fs.existsSync(path.join(ROOT, rel));

export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ------------------------------------------------------------------ site.json
// Pages inside a section are in reverse chronological order, on the end date ("end", or now
// for a page still going on, or "start"); pages with neither come last, in site.json order.
const NOW = new Date().toISOString().slice(0, 7);
const endOf = p => p.end || (p.status === 'current' || p.status === 'wip' ? NOW : p.start) || '';
export const byEnd = (a, b) => (endOf(a) ? 0 : 1) - (endOf(b) ? 0 : 1) || String(endOf(b)).localeCompare(String(endOf(a)));

let SITE = null;
export function site() {
  if (SITE) return SITE;
  const s = JSON.parse(read('content/site.json'));
  for (const sec of s.sections) {
    sec.children = (sec.children || []).filter(c => !c.hidden);
    sec.children.forEach(c => { c.section = sec; });
    sec.children.sort(byEnd);
  }
  return (SITE = s);
}
export const allPages = () => site().sections.flatMap(s => s.children);
export const pagePath = p => p.section ? `content/${p.section.id}/${p.id}/` : `content/${p.id}/`;
export const sectionHref = s => `/${s.id}/`;
export const pageHref = p => p.section ? `/${p.section.id}/${p.id}/` : `/${p.id}/`;
export const simHref = p => pageHref(p) + 'simulation/';
export const hasSim = p => !!(p && p.video && p.demo);
export const asset = rel => '/' + String(rel).replace(/^\/+/, '');

// The page an address leads to (a path from the site root), or null.
export function routeFor(href) {
  const parts = String(href).split(/[?#]/)[0].replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  const S = site();
  if (!parts.length) return { type: 'home' };
  const s = S.sections.find(x => x.id === parts[0]);
  if (!s) return null;
  if (parts.length === 1) return s.children.length ? { type: 'section', section: s } : { type: 'single', section: s, page: s };
  const p = s.children.find(x => x.id === parts[1]) || s.children.find(x => (x.aliases || []).includes(parts[1]));
  if (!p) return null;
  if (parts.length === 2) return { type: 'child', section: s, page: p };
  if (parts.length === 3 && parts[2] === 'simulation' && hasSim(p)) return { type: 'sim', section: s, page: p };
  return null;
}

export function json(rel) {
  return exists(rel) ? JSON.parse(read(rel)) : null;
}

// ------------------------------------------------------------------ Markdown and formulas
// Formulas between $...$ (inline) or $$...$$ (display) are taken out before Markdown sees
// them, rendered by KaTeX, then put back. Links: "#/section/page" and relative page paths
// point at the page (or become plain text when it does not exist); relative files resolve
// against the page folder; other sites open in a new tab.
export function tex(src, display) {
  try { return katex.renderToString(src, { displayMode: display, throwOnError: false, strict: 'ignore' }); }
  catch { return `<code class="tex">${esc(src)}</code>`; }
}
export function mdFile(base, name) {
  const rel = base + name;
  if (!name) return '';
  if (!exists(rel)) return `<p class="todo">Write ${esc(rel)} to fill this cell.</p>`;
  let text = read(rel);
  const maths = [];
  text = text.replace(/\\\$|\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g, (m, d, i) => {
    if (m === '\\$') return '$';
    maths.push([d !== undefined ? d : i, d !== undefined]);
    return `KATEXMATH${maths.length - 1}END`;
  });
  let html = marked.parse(text);
  html = html.replace(/KATEXMATH(\d+)END/g, (m, k) => tex(maths[k][0], maths[k][1]));
  return links(html, base);
}
function links(html, base) {
  html = html.replace(/<a href="#\/([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g, (m, rel, rest, inner) => {
    const href = '/' + rel.replace(/\/?$/, '/');
    return routeFor(href) ? `<a href="${href}"${rest}>${inner}</a>` : inner;
  });
  html = html.replace(/<(a|img)\b([^>]*?)\b(href|src)="([^"]*)"/g, (m, tag, pre, at, v) => {
    if (/^([a-z]+:|\/|#)/i.test(v)) {
      if (tag === 'a' && /^https?:/i.test(v) && !/target=/.test(pre)) return `<${tag}${pre} target="_blank" rel="noopener" ${at}="${v}"`;
      return m;
    }
    if (tag === 'a' && routeFor('/' + v)) return `<${tag}${pre} ${at}="/${v.replace(/\/?$/, '/')}"`;
    return `<${tag}${pre} ${at}="/${base}${v}"`;
  });
  return html;
}
// a "formula" may be a list of lines (the LaTeX source split where it breaks): they are set
// one under the other; a line that is only a break with a spacing ("\\[4pt]") joins them
export const formulaTex = f => {
  if (!Array.isArray(f)) return f;
  let out = '', glued = true;
  for (const line of f) {
    if (/^\s*\\\\(\[[^\]]*\])?\s*$/.test(line)) { out += ' ' + line.trim() + ' '; glued = true; continue; }
    if (out && !glued) out = out.replace(/\\q?quad\s*$/, '');
    out += (glued ? '' : ' \\\\ ') + line; glued = false;
  }
  return out;
};

export const fmtDate = iso => {
  const d = iso ? new Date(iso + 'T12:00:00') : null;
  return d && !isNaN(d) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};
export const monthName = ym => { const [y, m] = String(ym).split('-'); return m ? new Date(+y, +m - 1, 15).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : y; };

// ------------------------------------------------------------------ metadata
// Title, description and share image of an address (as tools/build_pages.py wrote them).
export function meta(rt) {
  const S = site(), name = S.owner.name.join(' '), fallback = (S.home && S.home.lede) || '';
  if (rt.type === 'home') return { title: `${name} — portfolio`, description: 'Applied mathematics and machine learning — projects, research and experience.', image: null };
  if (rt.type === 'section' || rt.type === 'single') {
    const s = rt.section;
    return { title: s.metaTitle || `${s.title} — ${name}`, description: s.metaDescription || s.intro || s.lede || fallback, image: s.ogImage || null };
  }
  const c = rt.page, desc = c.metaDescription || c.summary || c.subtitle || fallback;
  if (rt.type === 'sim') return { title: `${c.title}, live simulation — ${name}`, description: c.liveLede || 'Live simulation, running in your browser: ' + desc, image: c.ogImage || null };
  return { title: c.metaTitle || `${c.title} — ${name}`, description: desc, image: c.ogImage || null };
}

// Every address of the site, for the static build.
export function routes() {
  const S = site(), out = [{ href: '/', rt: { type: 'home' } }];
  for (const s of S.sections) {
    out.push({ href: sectionHref(s), rt: routeFor(sectionHref(s)) });
    for (const p of s.children) {
      out.push({ href: pageHref(p), rt: { type: 'child', section: s, page: p } });
      if (hasSim(p)) out.push({ href: simHref(p), rt: { type: 'sim', section: s, page: p } });
    }
  }
  return out;
}
// Former addresses ("aliases" in site.json) and where they lead now.
export function aliases() {
  const out = {};
  for (const s of site().sections) for (const p of s.children) for (const a of p.aliases || []) {
    out[`/${s.id}/${a}/`] = pageHref(p);
    if (hasSim(p)) out[`/${s.id}/${a}/simulation/`] = simHref(p);
  }
  return out;
}
