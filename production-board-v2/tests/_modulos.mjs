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
      // A5 (David, 2026-12-05): si el módulo abierto está en «Más», ese botón lleva su nombre. Pedir el módulo que ya está
      // abierto no abre el menú; los demás botones con ese nombre son el módulo en la barra.
      const mas0 = nav.getByTestId('modulos-mas');
      if ((await mas0.count()) && (await mas0.getAttribute('aria-current')) === 'page'
        && (exact ? (await mas0.innerText()).trim() === nombre : (await mas0.innerText()).includes(nombre))) return;
      const boton = nav.getByRole('button', { name: nombre, exact }).and(page.locator(':not([data-testid="modulos-mas"])'));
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

// Inventarios (rediseño 2026-12-03, SPEC-INVENTARIOS RI-01..RI-06, BarraInventarios.jsx): cinco vistas en la barra «Vistas de
// Inventarios» (existencias, recepcion, consumo, compras, conteos) y las demás (movimientos, reservas, material, diferencias,
// merma, unidades, recall, reportes, equipos, carga-inicial) en el menú «Más» (data-testid="inventarios-mas"). Cada vista
// lleva data-testid="inv-tab-<clave>". Las claves de las pestañas que se unieron a otra vista siguen aceptándose: abren la vista
// padre y pulsan su subvista (el testid de la subvista conserva el de la pestaña de antes). `resumen` abre el popover.
const VISTAS_BARRA_INVENTARIOS = ['existencias', 'recepcion', 'consumo', 'compras', 'conteos'];
const PADRE_INVENTARIOS = { catalogo: 'existencias', 'por-ubicacion': 'existencias', surtido: 'consumo', 'consumo-pu': 'consumo', reorden: 'compras',
  proveedores: 'compras', movil: 'conteos', valor: 'reportes', 'solo-reportes': 'reportes' };
// testid del botón de la subvista (el de las pestañas que se unieron conserva su testid anterior; «por-ubicacion» y
// «solo-reportes» son nombres de estas ayudas para las subvistas que antes no tenían pestaña propia con ese nombre).
const TESTID_SUBVISTA = { 'por-ubicacion': 'inv-existencias-por-ubicacion', 'solo-reportes': 'inv-reportes-reportes' };
const testidSub = (id) => TESTID_SUBVISTA[id] ?? `inv-tab-${id}`;
export const barraInventarios = (page) => page.getByTestId('barra-pestanas-inventarios');

export async function abrirVistaInventarios(page, id) {
  const barra = barraInventarios(page);
  await barra.waitFor();
  if (id === 'resumen') {
    await page.getByTestId('abrir-resumen-inventarios').click();
    await page.getByTestId('resumen-inventarios').waitFor();
    return;
  }
  const vista = PADRE_INVENTARIOS[id] ?? id;
  if (!VISTAS_BARRA_INVENTARIOS.includes(vista)) await barra.getByTestId('inventarios-mas').click();
  await barra.getByTestId(`inv-tab-${vista}`).click();
  if (PADRE_INVENTARIOS[id]) {
    // Sin permiso de valor, «Valor y reportes» no trae selector de subvistas: ya muestra solo los reportes.
    if (id === 'solo-reportes' && !(await page.getByTestId(testidSub(id)).count())) return;
    // SPEC-FINANZAS D-F5: con solo el permiso de costos (sin inventario.leer) no hay Reportes ni selector: ya muestra el Valor.
    if (id === 'valor' && !(await page.getByTestId('inv-reportes-reportes').count())) { await page.getByTestId('inv-valor-total').waitFor(); return; }
    await page.getByTestId(testidSub(id)).click();
  }
}

const ETIQUETA_INVENTARIOS = { existencias: 'Existencias', recepcion: 'Recepción', consumo: 'Consumo', compras: 'Compras', conteos: 'Conteos',
  movimientos: 'Movimientos', reservas: 'Reservas', material: 'Material entregado', diferencias: 'Diferencias de consumo', merma: 'Merma',
  unidades: 'Unidades y rendimiento', recall: 'Retiro de lote', reportes: 'Valor y reportes', equipos: 'Refacciones de equipos',
  'carga-inicial': 'Carga inicial' };

// Espera a que la vista de Inventarios sea la abierta. La barra marca la vista con aria-current="page" (no aria-selected); la
// vista abierta desde «Más» se repite en la barra como un rótulo sin testid, por eso se reconoce por su texto. Con la clave de
// una subvista (surtido, consumo-pu, reorden, proveedores, movil, valor, catalogo) espera además su botón con aria-pressed.
export async function esperarVistaInventarios(page, id, timeout = 15000) {
  const vista = PADRE_INVENTARIOS[id] ?? id;
  await page.waitForFunction(([v, etiqueta, principal]) => {
    const barra = document.querySelector('[data-testid="barra-pestanas-inventarios"]');
    if (!barra) return false;
    if (principal) return barra.querySelector(`[data-testid="inv-tab-${v}"]`)?.getAttribute('aria-current') === 'page';
    return [...barra.querySelectorAll('[aria-current="page"]')].some((e) => e.textContent.trim().startsWith(etiqueta));
  }, [vista, ETIQUETA_INVENTARIOS[vista], VISTAS_BARRA_INVENTARIOS.includes(vista)], { timeout });
  if (PADRE_INVENTARIOS[id]) {
    await page.waitForFunction((t) => document.querySelector(`[data-testid="${t}"]`)?.getAttribute('aria-pressed') === 'true', testidSub(id), { timeout });
  }
}

// Finanzas (rediseño 2026-12-03, BarraFinanzas.jsx, SPEC-FINANZAS RF-01/RF-02): cinco vistas en la barra «Pestañas de Finanzas»
// (cxc, pagos, estados, compras, rentabilidad) y las demás (nomina, activos, configuracion) en el menú «Más»
// (data-testid="finanzas-mas"); quien solo ve vistas de «Más» (DEC-5) las ve directo en la barra. Cada vista lleva
// data-testid="fin-tab-<clave>". Las pestañas que se unieron a otra vista siguen aceptándose por su clave de antes (aging,
// cobranza, notas, flow-economics): abren la vista padre y pulsan su subvista (el testid de la subvista conserva el de la pestaña
// de antes). `resumen` abre el popover del Resumen. `inventario` ya no es de Finanzas: está en Inventarios › Valor (abrirVistaInventarios).
const VISTAS_BARRA_FINANZAS = ['cxc', 'pagos', 'estados', 'compras', 'rentabilidad'];
const PADRE_FINANZAS = { aging: 'cxc', cobranza: 'cxc', notas: 'pagos', 'flow-economics': 'rentabilidad' };
const TESTID_SUBVISTA_FINANZAS = { 'por-cliente': 'fin-sub-por-cliente', pagos: 'fin-sub-pagos', 'por-orden': 'fin-sub-por-orden' };
export const barraFinanzas = (page) => page.getByTestId('barra-pestanas-finanzas');

// `clave`: vista de la barra o de «Más», o clave de una subvista (aging, cobranza, notas, flow-economics). `subvista` opcional
// para elegir otra subvista de la vista (p. ej. 'por-cliente' en cxc, 'pagos' en pagos, 'por-orden' en rentabilidad).
export async function abrirVistaFinanzas(page, clave, subvista) {
  const barra = barraFinanzas(page);
  await barra.waitFor();
  if (clave === 'resumen') {
    await page.getByTestId('abrir-resumen-finanzas').click();
    await page.getByTestId('finanzas-resumen').waitFor();
    return;
  }
  const vista = PADRE_FINANZAS[clave] ?? clave;
  const boton = barra.getByTestId(`fin-tab-${vista}`);
  if (!(await boton.isVisible())) await barra.getByTestId('finanzas-mas').click();
  await boton.click();
  const sub = PADRE_FINANZAS[clave] ? `fin-tab-${clave}` : TESTID_SUBVISTA_FINANZAS[subvista] ?? (subvista ? `fin-tab-${subvista}` : null);
  if (sub) await page.getByTestId(sub).click();
}

const ETIQUETA_FINANZAS = { nomina: 'Nómina productiva', activos: 'Activos y reposición', configuracion: 'Configuración financiera' };

// Espera a que la vista de Finanzas sea la abierta. La barra marca la vista principal con aria-current="page"; la de «Más» se
// repite en la barra como un rótulo sin testid (se reconoce por su texto). Con la clave de una subvista (aging, cobranza, notas,
// flow-economics) espera además su botón con aria-pressed.
export async function esperarVistaFinanzas(page, clave, timeout = 15000) {
  const vista = PADRE_FINANZAS[clave] ?? clave;
  await page.waitForFunction(([v, etiqueta]) => {
    const barra = document.querySelector('[data-testid="barra-pestanas-finanzas"]');
    if (!barra) return false;
    if (!etiqueta) return barra.querySelector(`[data-testid="fin-tab-${v}"]`)?.getAttribute('aria-current') === 'page';
    return [...barra.querySelectorAll('[aria-current="page"]')].some((e) => e.textContent.trim().startsWith(etiqueta));
  }, [vista, ETIQUETA_FINANZAS[vista] ?? null], { timeout });
  if (PADRE_FINANZAS[clave]) {
    await page.waitForFunction((t) => document.querySelector(`[data-testid="fin-tab-${t}"]`)?.getAttribute('aria-pressed') === 'true', clave, { timeout });
  }
}

// Inteligencia de negocios (rediseño 2026-12-03, BarraInteligencia.jsx, SPEC-INTELIGENCIA): cinco vistas en la barra
// «barra-pestanas-inteligencia» (hoy, produccion, calidad, ventas, metas) y Áreas y Confianza de los datos en «Más»
// (data-testid="inteligencia-mas"). Cada vista lleva data-testid="bi-tab-<clave>" y sus subvistas "bi-sub-<subclave>"
// (produccion: flujo|periodo; calidad: calidad|estacion; ventas: rentabilidad|clientes). Las claves de antes siguen aceptándose:
// operacional, productividad, rentabilidad, clientes, finanzas, inventario, logistica, estrategias y salud.
const VISTA_ANTERIOR_INTELIGENCIA = {
  operacional: ['produccion', 'flujo'], productividad: ['calidad', 'estacion'], rentabilidad: ['ventas', 'rentabilidad'],
  clientes: ['ventas', 'clientes'], finanzas: ['areas'], inventario: ['areas'], logistica: ['areas'], estrategias: ['metas'], salud: ['confianza'],
};
const ETIQUETA_INTELIGENCIA = { areas: 'Áreas', confianza: 'Confianza de los datos' };
export const barraInteligencia = (page) => page.getByTestId('barra-pestanas-inteligencia');

export async function abrirVistaInteligencia(page, clave, subvista) {
  const barra = barraInteligencia(page);
  await barra.waitFor();
  const [vista, subAnterior] = VISTA_ANTERIOR_INTELIGENCIA[clave] ?? [clave];
  const boton = barra.getByTestId(`bi-tab-${vista}`);
  if (!(await boton.isVisible())) await barra.getByTestId('inteligencia-mas').click();
  await boton.click();
  const sub = subvista ?? subAnterior;
  if (sub) await page.getByTestId(`bi-sub-${sub}`).click();
}

// Espera a que la vista de Inteligencia sea la abierta (aria-current="page" en la barra; la de «Más» se repite como rótulo sin testid).
// Con `subvista` espera además su botón con aria-pressed.
export async function esperarVistaInteligencia(page, clave, subvista, timeout = 15000) {
  const [vista, subAnterior] = VISTA_ANTERIOR_INTELIGENCIA[clave] ?? [clave];
  await page.waitForFunction(([v, etiqueta]) => {
    const barra = document.querySelector('[data-testid="barra-pestanas-inteligencia"]');
    if (!barra) return false;
    if (!etiqueta) return barra.querySelector(`[data-testid="bi-tab-${v}"]`)?.getAttribute('aria-current') === 'page';
    return [...barra.querySelectorAll('[aria-current="page"]')].some((e) => e.textContent.trim().startsWith(etiqueta));
  }, [vista, ETIQUETA_INTELIGENCIA[vista] ?? null], { timeout });
  const sub = subvista ?? subAnterior;
  if (sub) await page.waitForFunction((t) => document.querySelector(`[data-testid="bi-sub-${t}"]`)?.getAttribute('aria-pressed') === 'true', sub, { timeout });
}

// Abre la ficha de un equipo (vista «Equipos» › tarjeta «Abrir ficha de CÓDIGO») y, si se pide, uno de sus apartados
// (Datos, Mantenimiento, Uso, Bloqueos, Historial; role=tab dentro de «Apartados de la ficha»).
export async function abrirFichaEquipo(page, codigo, apartado) {
  await abrirVistaEquipos(page, 'equipos');
  await page.getByRole('textbox', {name: 'Buscar equipos'}).fill(codigo);
  await page.getByRole('button', {name: `Abrir ficha de ${codigo}`}).click();
  if (apartado) await page.getByRole('tablist', {name: 'Apartados de la ficha'}).getByRole('tab', {name: apartado, exact: true}).click();
}

// Ventana emergente de Radix (Popover) lista para el teclado: tiene el foco y terminó su animación de apertura. En los primeros
// 10–20 ms tras montarse, Radix todavía no la registra como la capa de arriba e ignora Escape (medido 2026-12-04: 4 de 12
// aperturas con Escape inmediato no cerraban; 0 de 20 esperando esto). Una persona no alcanza esa ventana; la prueba sí.
export async function esperarEmergenteListo(page, testId) {
  await page.waitForFunction((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    return el?.contains(document.activeElement) && el.getAnimations({subtree: true}).every((a) => a.playState === 'finished');
  }, testId);
}
