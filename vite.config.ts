import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };

// phone testing over a tailnet HTTPS proxy (share and clipboard need HTTPS)
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  preview: { allowedHosts: ['.ts.net'] },
});
