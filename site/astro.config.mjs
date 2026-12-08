import { defineConfig } from 'astro/config';
import cloudflare from "@astrojs/cloudflare";
// Static site. "file" format writes pricing.html, so the same build works as a
// relative-linked review artifact (SITE_MODE=artifact) and on Cloudflare Pages
// with clean URLs (SITE_MODE=prod).
export default defineConfig({
  output: 'static',
  build: { format: 'file', inlineStylesheets: 'never' },
  trailingSlash: 'ignore',
  devToolbar: { enabled: false },
  adapter: cloudflare()
});
