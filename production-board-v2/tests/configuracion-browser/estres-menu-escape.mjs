// Reproducción determinista del cierre con Escape de un menú de acciones (Radix DropdownMenu) en el instante en que recibe el
// foco: Radix arma su manejador de Escape una o dos tareas después de enfocar el menú (causa del fallo intermitente de
// f3-inventarios). La CPU puede ralentizarse además.
// Cuenta los intentos en que el menú no se cierra. Solo lee (no pulsa acciones). Uso con el arnés:
//   node dev/erp/entorno-prueba.mjs --caso menu --web 3026 --api 3126 -- node tests/configuracion-browser/estres-menu-escape.mjs [intentos] [ralentizacion]
import { chromium, abrir, irA } from './pw.mjs';
import { abrirModulo } from '../_modulos.mjs';
const intentos = Number(process.argv[2] ?? 40);
const lento = Number(process.argv[3] ?? 6);
const browser = await chromium.launch({ headless: true });
let fallos = 0;
try {
  const { page } = await abrir(browser, 'admin-lab');
  await abrirModulo(page, 'Configuración');
  await irA(page, 'Inventarios y almacenes');
  // Desde la bodega única (2026-12-15) no hay lista de almacenes: se usa el menú de la primera categoría de inventario, el mismo RowMenu.
  const boton = page.getByRole('region', { name: 'Categorías de inventario' }).getByRole('button', { name: /^Acciones de / }).first();
  await boton.waitFor();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: lento });
  for (let i = 0; i < intentos; i++) {
    // Escape en la MISMA tarea en que el menú recibe el foco (antes de la tarea del planificador de React que arma la capa):
    // reproduce de forma determinista la ventana en que Radix aún no atiende Escape.
    await page.evaluate(() => {
      window.__escapeEnviado = false;
      const alEnfocar = (e) => {
        if (!['menu', 'menuitem'].includes(e.target?.getAttribute?.('role'))) return;
        document.removeEventListener('focusin', alEnfocar, true);
        window.__escapeEnviado = true;
        e.target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      };
      document.addEventListener('focusin', alEnfocar, true);
    });
    await boton.click();
    await page.waitForFunction(() => window.__escapeEnviado === true, null, { timeout: 5000 });
    try {
      await page.getByRole('menu').waitFor({ state: 'detached', timeout: 2000 });
    } catch {
      fallos += 1;
      await page.mouse.click(5, 5); // cerrar por fuera para seguir
      await page.getByRole('menu').waitFor({ state: 'detached', timeout: 5000 });
    }
  }
  console.log(`RESULTADO: ${fallos} de ${intentos} intentos sin cerrar con Escape (CPU ×${lento})`);
} finally {
  await browser.close();
}
process.exit(0);
