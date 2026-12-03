import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Served by the gateway under "/admin/" (see console/nginx.conf and deploy/gateway).
export default defineConfig({
  base: '/admin/',
  plugins: [react(), tailwindcss()],
  server: { host: '0.0.0.0', port: 8080, strictPort: true, allowedHosts: true },
  build: { sourcemap: false, target: 'es2022' },
});
