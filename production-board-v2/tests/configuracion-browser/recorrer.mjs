// Recorre todas las categorías visibles de un perfil y reporta respuestas 4xx/5xx de la API (sin datos sensibles).
import { chromium, abrir, irA } from './pw.mjs';
import { abrirModulo } from '../_modulos.mjs';
const usuario = process.argv[2];
const browser = await chromium.launch({ headless: true });
try {
  const { page } = await abrir(browser, usuario);
  const fallos = [];
  page.on('response', (r) => { if (r.url().includes('/api/v1/') && r.status() >= 400) fallos.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}${new URL(r.url()).search}`); });
  await abrirModulo(page, 'Configuración');
  await page.getByRole('navigation', { name: 'Categorías de configuración' }).getByRole('button').first().waitFor();
  await page.waitForFunction(() => !document.body.textContent.includes('Cargando las secciones de tu perfil'));
  const nav = await page.getByRole('navigation', { name: 'Categorías de configuración' }).getByRole('button').allInnerTexts();
  for (const c of nav) { await irA(page, c); await page.waitForTimeout(1200); }
  console.log(usuario, `${nav.length} categorías recorridas; respuestas con error:`, fallos.length ? [...new Set(fallos)].join(' · ') : 'ninguna');
} finally { await browser.close(); }
