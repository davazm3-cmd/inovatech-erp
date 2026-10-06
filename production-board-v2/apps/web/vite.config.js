import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const root = path.dirname(fileURLToPath(import.meta.url));
const h022 = process.env.APP_PROFILE === 'h022';
const review = process.env.APP_PROFILE === 'h021-review';
const h021 = process.env.APP_PROFILE === 'h021' || review;
const erp = process.env.APP_PROFILE === 'erp';

// Perfil erp: puertos de production-board-v2/.env (ERP_WEB_PORT, ERP_API_PORT) o sus valores por defecto.
function erpPorts(mode) {
  const env = { ...loadEnv(mode, path.join(root, '../..'), 'ERP_'), ...process.env };
  const port = (name, fallback) => {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;
    if (!/^[0-9]{4,5}$/.test(raw)) throw new Error(`${name} inválido`);
    return Number(raw);
  };
  return { web: port('ERP_WEB_PORT', 3020), api: port('ERP_API_PORT', 3120) };
}

export default defineConfig(({ mode }) => {
  const ports = erp ? erpPorts(mode) : null;
  const webPort = erp ? ports.web : h022 ? 3008 : review ? 3004 : h021 ? 3002 : 3000;
  const apiPort = erp ? ports.api : h022 ? 3106 : review ? 3104 : h021 ? 3102 : 3100;
  return {
    plugins: [react()],
    resolve: { alias: { '@': path.join(root, 'src') }, extensions: ['.jsx', '.js', '.json'] },
    server: {
      host: '127.0.0.1', port: webPort, strictPort: true, cors: false,
      proxy: {
        '/api': { target: `http://127.0.0.1:${apiPort}` },
        '/auth': { target: `http://127.0.0.1:${apiPort}` },
      },
    },
    preview: { host: '127.0.0.1', port: 3000, strictPort: true },
  };
});
