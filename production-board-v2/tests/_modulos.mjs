// Barra de módulos de arriba (rediseño de Órdenes, maqueta aprobada por David el 2026-11-27): los módulos van en una sola
// fila; los que no caben pasan al menú «Más» (data-testid="modulos-mas") y el módulo abierto siempre queda a la vista
// (apps/web/src/components/layout/TopBar.jsx). Las pruebas no deben suponer que un módulo es un botón visible de la barra:
// usan estas funciones, que buscan en la barra y, si no está ahí, en «Más».

export const navModulos = (page) => page.locator('nav[aria-label="Módulos principales"]');

const coincide = (texto, nombre, exact) => (nombre instanceof RegExp ? nombre.test(texto) : exact ? texto === nombre : texto.includes(nombre));

const limpiar = (t) => t.replace(/\s+/g, ' ').trim();

// Nombres de los módulos que la sesión ve, en orden: los de la barra y después los de «Más». Deja el menú cerrado.
export async function modulosVisibles(page) {
  const nav = navModulos(page);
  await nav.waitFor();
  // Una sesión sin módulos tiene la barra vacía: se espera un momento al primer botón, sin fallar si no llega.
  await nav.getByRole('button').first().waitFor({ timeout: 5000 }).catch(() => {});
  const enBarra = (await nav.getByRole('button').allInnerTexts()).map(limpiar).filter((t) => t && t !== 'Más');
  const mas = nav.getByTestId('modulos-mas');
  if (!(await mas.count())) return enBarra;
  await mas.click();
  const menu = page.getByRole('menu');
  await menu.waitFor();
  const enMas = (await menu.getByRole('menuitem').allInnerTexts()).map(limpiar).filter(Boolean);
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  return [...enBarra, ...enMas];
}

export async function tieneModulo(page, nombre, { exact = true } = {}) {
  return (await modulosVisibles(page)).some((t) => coincide(t, nombre, exact));
}

// Abre un módulo: pulsa su botón si está en la barra o lo elige en «Más». Al cambiar de módulo la barra se reacomoda (el
// módulo abierto toma el lugar del último visible), así que un botón puede pasar a «Más» a media acción: se vuelve a buscar
// hasta `timeout`.
export async function abrirModulo(page, nombre, { exact = true, timeout = 30000 } = {}) {
  const nav = navModulos(page);
  await nav.getByRole('button').first().waitFor({ timeout });
  const fin = Date.now() + timeout;
  for (;;) {
    let error;
    try {
      const boton = nav.getByRole('button', { name: nombre, exact });
      if (await boton.count()) {
        await boton.first().click({ timeout: 3000 });
        return;
      }
      const mas = nav.getByTestId('modulos-mas');
      if (!(await mas.count())) throw new Error(`El módulo «${nombre}» no está en la barra ni hay menú «Más»`);
      await mas.click({ timeout: 3000 });
      const item = page.getByRole('menu').getByRole('menuitem', { name: nombre, exact });
      if (await item.first().waitFor({ timeout: 3000 }).then(() => true, () => false)) {
        await item.first().click({ timeout: 3000 });
        return;
      }
      await page.keyboard.press('Escape');
      throw new Error(`El módulo «${nombre}» no está en la barra ni en «Más»`);
    } catch (e) {
      error = e;
    }
    if (Date.now() > fin) throw error;
    await page.waitForTimeout(250);
  }
}

// Espera a que el módulo esté disponible (en la barra o en «Más»), sin abrirlo.
export async function esperarModulo(page, nombre, { exact = true, timeout = 30000 } = {}) {
  const fin = Date.now() + timeout;
  for (;;) {
    if ((await navModulos(page).count()) && (await tieneModulo(page, nombre, { exact }))) return;
    if (Date.now() > fin) throw new Error(`El módulo «${nombre}» no apareció en ${timeout} ms`);
    await page.waitForTimeout(250);
  }
}
