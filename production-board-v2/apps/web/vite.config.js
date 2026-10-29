import {verificarAyudaCapturaEnFuentes} from '../../dev/erp/verificar-ayuda-captura.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { huellaCodigo } from '../api/src/huella.js';

const root = path.dirname(fileURLToPath(import.meta.url));
// Puertos de production-board-v2/.env (ERP_WEB_PORT, ERP_API_PORT) o sus valores por defecto.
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
  const ports = erpPorts(mode);
  const proxy = {
    '/api': { target: `http://127.0.0.1:${ports.api}` },
    '/auth': { target: `http://127.0.0.1:${ports.api}` },
  };
  return {
    plugins: [react(),
      // Huella del código en la página (npm run erp:sincronizar la compara con la de dev y main).
      {name:'huella-codigo',transformIndexHtml:()=>[{tag:'meta',attrs:{name:'erp-huella',content:huellaCodigo()},injectTo:'head'}]},
      {name:'captura-ayuda-consistente',apply:'build',buildStart(){verificarAyudaCapturaEnFuentes(path.join(root,'../..'));}}],
    resolve: { alias: { '@': path.join(root, 'src') }, extensions: ['.jsx', '.js', '.json'] },
    server: { host: '127.0.0.1', port: ports.web, strictPort: true, cors: false, proxy },
    preview: { host: '127.0.0.1', port: ports.web, strictPort: true, proxy },
  };
});
