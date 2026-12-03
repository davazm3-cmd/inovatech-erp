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

// Equipos (rediseño 2026-12-03, BarraEquipos.jsx): tres vistas en la barra «Vistas de Equipos» (atender, equipos,
// mantenimiento) y las demás (uso, historial, bloqueos, vidautil) en el menú «Más» (data-testid="equipos-mas").
const VISTAS_BARRA_EQUIPOS = ['atender', 'equipos', 'mantenimiento'];
export const barraEquipos = (page) => page.locator('nav[aria-label="Vistas de Equipos"]');

export async function abrirVistaEquipos(page, id) {
  const barra = barraEquipos(page);
  await barra.waitFor();
  if (VISTAS_BARRA_EQUIPOS.includes(id)) {
    await barra.locator(`button[data-tab="${id}"]`).click();
    return;
  }
  await barra.getByTestId('equipos-mas').click();
  await barra.getByRole('menuitem').and(page.locator(`[data-tab="${id}"]`)).click();
}

// Logística (rediseño 2026-12-03, BarraLogistica.jsx, SPEC-LOGISTICA RL-01): cuatro vistas en la barra «Vistas de Logística»
// (tablero, envios, rutas, entregas) y las demás (recolecciones, acuses, almacen, caja, custodia, alertas) en el menú «Más»
// (data-testid="logistica-mas"). Cada vista lleva data-testid="tab-<clave>".
const VISTAS_BARRA_LOGISTICA = ['tablero', 'envios', 'rutas', 'entregas'];
export const barraLogistica = (page) => page.locator('nav[aria-label="Vistas de Logística"]');

export async function abrirVistaLogistica(page, id) {
  const barra = barraLogistica(page);
  await barra.waitFor();
  if (!VISTAS_BARRA_LOGISTICA.includes(id)) await barra.getByTestId('logistica-mas').click();
  await barra.getByTestId(`tab-${id}`).click();
}

// Abre la ficha de un equipo (vista «Equipos» › tarjeta «Abrir ficha de CÓDIGO») y, si se pide, uno de sus apartados
// (Datos, Mantenimiento, Uso, Bloqueos, Historial; role=tab dentro de «Apartados de la ficha»).
export async function abrirFichaEquipo(page, codigo, apartado) {
  await abrirVistaEquipos(page, 'equipos');
  await page.getByRole('textbox', {name: 'Buscar equipos'}).fill(codigo);
  await page.getByRole('button', {name: `Abrir ficha de ${codigo}`}).click();
  if (apartado) await page.getByRole('tablist', {name: 'Apartados de la ficha'}).getByRole('tab', {name: apartado, exact: true}).click();
}
