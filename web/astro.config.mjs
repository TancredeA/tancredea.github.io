// @ts-check
import { defineConfig } from 'astro/config';
import { site, aliases } from './src/lib/site.mjs';

// Static site, one folder per page (projects/autogear/index.html), as on GitHub Pages today.
// Former addresses ("aliases" in content/site.json) redirect to the current ones.
export default defineConfig({
  site: site().baseUrl,
  trailingSlash: 'always',
  build: { format: 'directory' },
  redirects: aliases(),
});
