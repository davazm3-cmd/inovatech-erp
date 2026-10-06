// Fases 2 y 3 · vista móvil (390 px): las secciones nuevas no desbordan la página en horizontal.
import assert from 'node:assert/strict';
import { chromium, abrir, DIR } from './pw.mjs';
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
try {
  const { page, errores } = await abrir(browser, 'admin-lab', { width: 390, height: 844 });
  const boton = page.getByRole('button', { name: 'Configuración', exact: true });
  await boton.scrollIntoViewIfNeeded();
  await boton.click();
  for (const [cat, region] of [['Estaciones y rutas', 'Estaciones del flujo productivo'], ['Nómina por destajo', 'Tarifas por destajo'], ['Equipos y activos', 'Mantenimiento preventivo'],
    ['Inventarios y almacenes', 'Método de costeo'], ['Inteligencia de negocios', 'Alertas ejecutivas']]) {
    await page.getByRole('button', { name: 'Categorías', exact: true }).click();
    await page.locator('.fixed.inset-0').getByRole('button', { name: cat, exact: true }).click();
    await page.getByRole('heading', { name: cat, level: 2 }).waitFor();
    await page.getByRole('region', { name: region }).locator('li, [data-scope]').first().waitFor();
    await page.waitForTimeout(800);
    const desborde = await page.evaluate(() => {
      const anchos = [...document.querySelectorAll('main, main *')].filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.right <= window.innerWidth + 1) return false;
        // Contenido desplazable a propósito (tablas con overflow-x-auto) no cuenta: se mira si algún ancestro recorta.
        for (let p = el.parentElement; p; p = p.parentElement) {
          const o = getComputedStyle(p).overflowX;
          if (o === 'auto' || o === 'scroll' || o === 'hidden') return false;
        }
        return true;
      });
      return { pagina: document.scrollingElement.scrollWidth - window.innerWidth, elementos: anchos.slice(0, 3).map((e) => e.outerHTML.slice(0, 120)) };
    });
    assert.ok(desborde.pagina <= 0, `${cat}: la página desborda ${desborde.pagina}px`);
    assert.deepEqual(desborde.elementos, [], `${cat}: elementos fuera de la pantalla`);
    await page.screenshot({ path: `${DIR}/m2-movil-${cat.split(' ')[0].toLowerCase()}.png` });
    ok(`móvil 390 px: «${cat}» sin desborde horizontal`);
  }
  console.log('errores de página:', errores.filter((e) => !e.includes('401')).join('\n') || 'ninguno');
} finally { await browser.close(); }
