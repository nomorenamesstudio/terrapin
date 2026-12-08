import { defineConfig } from 'vite';

// phone testing over a tailnet HTTPS proxy (share and clipboard need HTTPS)
export default defineConfig({ preview: { allowedHosts: ['.ts.net'] } });
