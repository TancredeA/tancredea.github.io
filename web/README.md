# Portfolio (Astro build)

The site is generated from `../content` (site.json, one `page.json` and `.md` files per page)
by `src/lib/site.mjs` (content, Markdown, KaTeX) and `src/lib/blocks.mjs` (blocks and page
layouts); `src/layouts/Page.astro` is the frame and `src/scripts/site.js` the optional script
(grid snapping and coordinates, part being read, previews). `public/content`, `public/assets`
and `public/demo` link to the folders of the repository root.

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # writes dist/
```
