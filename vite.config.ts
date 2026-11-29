import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TLSSocket } from 'node:tls';

const tlsDirectory = resolve('data/lan/tls');
const caFile = resolve(tlsDirectory, 'pkmlens-local-ca.cer');
const https = process.env.PKMLENS_HTTPS === '1' ? {
  pfx: readFileSync(resolve(tlsDirectory, 'server.pfx')),
  passphrase: readFileSync(resolve(tlsDirectory, 'server-password.txt'), 'utf8').trim(),
} : undefined;

export default defineConfig({
  plugins: [react(), {
    name: 'pkmlens-public-lan-certificate',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== '/pkmlens-local-ca.cer' || !existsSync(caFile)) return next();
        response.setHeader('Content-Type', 'application/pkix-cert');
        response.setHeader('Content-Disposition', 'attachment; filename="pkmlens-local-ca.cer"');
        response.end(readFileSync(caFile));
      });
    },
  }],
  server: {
    https,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/lan/tls/**'] },
    watch: { ignored: ['**/data/**', '**/services/**', '**/ml/**', '**/tests/**', '**/.opencode/**', '**/.impeccable/**', '**/.venv/**'] },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8100',
        ws: true,
        changeOrigin: false,
        configure(proxy) {
          proxy.on('proxyReq', (request, incoming) => {
            if (incoming.socket instanceof TLSSocket && incoming.socket.encrypted) request.setHeader('x-forwarded-proto', 'https');
          });
        },
      },
    },
  },
});
