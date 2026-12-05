// Recorrido de navegador del módulo Rutas de producción (perfil erp): interfaz → API → PostgreSQL → recarga → roles.
// No forma parte de `npm test` (nombre sin .test.mjs). Requiere la pila erp, el API y Vite en marcha con la base de
// PRUEBA migrada y sembrada. Uso (desde la raíz de la copia):
//   APP_ENV=desarrollo ERP_DB_NAME=innovatech_erp_local_test_rutas ERP_DB_PORT=55442 \
//   ERP_OIDC_PORT=58092 ERP_API_PORT=3128 ERP_WEB_PORT=3028 node tests/rutas-browser.mjs [directorio-de-capturas]
// Crea datos SINTÉTICOS con un sufijo único (estación, ruta) y restaura la asignación de catálogo que modifica.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {cargarConfig, ownerDb, LAB_ID} from '../apps/api/src/config.js';

import {abrirVistaProduccion} from './_produccion.mjs';
import {abrirModulo, esperarModulo, tieneModulo} from './_modulos.mjs';
const config = cargarConfig();
if (!/_test_/.test(config.db.database)) throw new Error('Solo contra una base de prueba innovatech_erp_local_test_<caso>.');
const WEB = config.origin;
const SHOTS = process.argv[2] ?? null;
const PASSWORD = 'Sintetico-local-123!';
const db = new pg.Pool(ownerDb(config));
const lab = LAB_ID;
const tag = randomUUID().slice(0, 5);
const q = async (sql, args = []) => (await db.query(sql, args)).rows;
const pasos = [];
const paso = (texto) => { pasos.push(texto); console.log(`✓ ${texto}`); };
// Espera a que la base refleje el efecto de una acción de la interfaz.
async function esperar(condicion, descripcion, ms = 10000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await condicion()) return; await new Promise((r) => setTimeout(r, 150)); }
  throw new Error(`no se cumplió: ${descripcion}`);
}

const browser = await chromium.launch();
async function entrar(usuario) {
  const context = await browser.newContext({viewport: {width: 1440, height: 1000}});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  await page.goto(`${WEB}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.locator('#username').fill(usuario);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#kc-login').click();
  await page.waitForURL(new RegExp(`^${WEB.replace(/[.]/g, '\\.')}/`));
  await page.getByRole('button', {name: 'Iniciar sesión'}).waitFor({state: 'detached'}).catch(() => {});
  return {context, page, errores};
}
async function abrirRutas(page) {
  // Un rechazo del servidor (409) deja abierta la confirmación de Configuración › Estaciones para que se lea el motivo, y el
  // diálogo tapa la barra de módulos: se cierra antes de ir a Producción.
  const confirmacion = page.getByRole('alertdialog');
  // Tras un éxito la confirmación se cierra sola (puede estar en su animación): se le da un momento antes de cancelarla.
  const cerrada = await confirmacion.waitFor({state: 'hidden', timeout: 3000}).then(() => true, () => false);
  if (!cerrada) {
    await confirmacion.getByRole('button', {name: 'Cancelar'}).click();
    await confirmacion.waitFor({state: 'hidden'});
  }
  await abrirModulo(page, 'Producción');
  await abrirVistaProduccion(page, 'rutas');
  await page.getByRole('tab', {name: 'Rutas', exact: true}).waitFor();
}
// SPEC-PRODUCCION D-P5: las estaciones y líneas se editan solo en Configuración › Estaciones y rutas. Desde Rutas de
// producción se llega con «Ir a Estaciones» del aviso; `abrirRutas` regresa por la barra de módulos.
async function irAEstaciones(page) {
  await page.getByTestId('rutas-aviso-estaciones').getByRole('button', {name: 'Ir a Estaciones'}).click();
  await page.getByRole('region', {name: 'Estaciones del flujo productivo'}).waitFor();
}
const regionEstaciones = (page) => page.getByRole('region', {name: 'Estaciones del flujo productivo'});
const regionLineas = (page) => page.getByRole('region', {name: 'Líneas de producción'});
const filaEstacion = (page, code) => regionEstaciones(page).locator('li', {hasText: code});
async function accionEstacion(page, nombre, accion) {
  await regionEstaciones(page).getByRole('button', {name: `Acciones de ${nombre}`}).click();
  await page.getByRole('menuitem', {name: accion}).click();
}
const captura = async (page, nombre) => { if (SHOTS) await page.screenshot({path: `${SHOTS}/${nombre}.png`}); };
const toast = (page, texto) => page.locator('[data-sonner-toast]').filter({hasText: texto}).first().waitFor({timeout: 10000});
async function elegir(page, trigger, opcion) {
  // Los avisos (toasts) de la esquina inferior pueden tapar un selector al final de un formulario largo: se espera a que
  // se cierren y se centra el selector antes de abrirlo.
  await page.locator('[data-sonner-toast]').first().waitFor({state: 'detached', timeout: 10000}).catch(() => {});
  await trigger.evaluate((e) => e.scrollIntoView({block: 'center'}));
  await trigger.click();
  await page.getByRole('option', {name: opcion}).first().click();
}

try {
  // ── 1. Coordinación (produccion.configurar) ─────────────────────────────────────────────────────
  const {context: ctxC, page, errores} = await entrar('coordinador');
  await abrirRutas(page);
  await page.locator('[data-ruta="R-FIJA-001"]').waitFor();
  await captura(page, '01-coordinador-listado');
  paso('coordinador: listado de rutas desde el API (R-FIJA-001 visible, sin selector «Simular»)');
  assert.equal(await page.getByText('Simular:').count(), 0, 'sin estados simulados');

  // Rutas ya no tiene «Estaciones y líneas» (D-P5): el aviso lleva a Configuración › Estaciones.
  assert.equal(await page.getByRole('tab', {name: 'Estaciones y líneas'}).count(), 0, 'sin la pestaña Estaciones y líneas en Rutas');
  await page.getByTestId('rutas-aviso-estaciones').getByText('Las estaciones y líneas se editan en Configuración.').waitFor();
  await irAEstaciones(page);
  paso('coordinador: Rutas sin «Estaciones y líneas»; «Ir a Estaciones» abre Configuración › Estaciones y rutas');

  // Estación nueva por la interfaz.
  await regionEstaciones(page).getByRole('button', {name: 'Agregar estación'}).click();
  const nombreEst = `Pulido E2E ${tag}`;
  let dlg = page.getByRole('dialog');
  await dlg.getByLabel('Nombre', {exact: true}).fill(nombreEst);
  await dlg.getByLabel('Descripción (opcional)').fill('Pulido final (prueba de navegador)');
  await dlg.getByLabel('Responsable').selectOption('a0000000-0000-4000-8000-000000000003');
  await dlg.getByRole('button', {name: 'Agregar estación'}).click();
  await toast(page, 'Estación agregada');
  let est = (await q('SELECT id,code,description,responsible_user_id,revision FROM stations WHERE laboratory_id=$1 AND label=$2', [lab, nombreEst]))[0];
  assert.ok(est, 'la estación quedó en la base');
  assert.equal(est.description, 'Pulido final (prueba de navegador)');
  assert.equal(est.responsible_user_id, 'a0000000-0000-4000-8000-000000000003');
  await filaEstacion(page, est.code).waitFor();
  paso(`coordinador: crea la estación ${est.code} → stations (descripción y responsable) confirmado en la base`);

  await accionEstacion(page, nombreEst, 'Editar…');
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Descripción (opcional)').fill('Pulido y brillo final (editada)');
  await dlg.getByRole('button', {name: 'Guardar estación'}).click();
  await toast(page, 'Estación actualizada');
  est = (await q('SELECT id,code,description,revision::text AS revision FROM stations WHERE laboratory_id=$1 AND id=$2', [lab, est.id]))[0];
  assert.deepEqual([est.description, est.revision], ['Pulido y brillo final (editada)', '2']);
  paso('coordinador: edita la descripción → revisión 2 en la base');

  // Desactivar Diseño (tiene UP en curso): rechazo explícito del servidor y la base no cambia.
  await accionEstacion(page, 'Diseño', 'Desactivar');
  await page.getByRole('alertdialog').getByRole('button', {name: 'Desactivar'}).click();
  await toast(page, 'UP en curso');
  assert.equal((await q("SELECT active FROM stations WHERE laboratory_id=$1 AND code='diseno'", [lab]))[0].active, true);
  await captura(page, '02-coordinador-desactivar-diseno-rechazado');
  paso('coordinador: desactivar «Diseño» con UP en curso → 409 ESTACION_CON_UP_EN_CURSO visible; stations.active sigue en true');

  // Ruta nueva desde «Editor de rutas».
  await abrirRutas(page);
  await page.getByRole('tab', {name: 'Editor de rutas'}).click();
  const nombreRuta = `Ruta E2E ${tag}`;
  await page.getByLabel('Nombre de la ruta').fill(nombreRuta);
  await page.getByLabel('Variante de tipo de trabajo (descripción)').fill('Prueba de navegador · SINTÉTICA');
  // La línea se elige explícitamente: el editor propone la primera activa, que desde Barras (226) ya no es Fija, y el
  // «Ruteo del catálogo» solo ofrece rutas de la línea del producto (Inlay de composite es Fija).
  await elegir(page, page.getByRole('combobox', {name: 'Línea de producción'}), /^Fija$/);
  await page.getByRole('button', {name: 'Agregar nodo'}).click();
  await page.getByLabel('Etiqueta del nodo 1').fill('Diseño CAD');
  await elegir(page, page.getByRole('combobox', {name: 'Estación del nodo 1'}), /^Diseño$/);
  await page.getByRole('button', {name: 'Agregar nodo'}).click();
  await page.getByLabel('Etiqueta del nodo 2').fill('Pulido');
  await elegir(page, page.getByRole('combobox', {name: 'Estación del nodo 2'}), nombreEst);
  await elegir(page, page.getByRole('combobox', {name: 'Tipo del nodo 2'}), 'Opcional');
  await page.getByRole('button', {name: 'Agregar cierre Calidad → Entrega'}).click();
  await captura(page, '03-coordinador-editor-nueva');
  await page.getByRole('button', {name: 'Crear ruta y guardar borrador'}).click();
  await toast(page, 'creada con el borrador v1');
  const ruta = (await q('SELECT id,code,name,variant,revision::text AS revision FROM production_routes WHERE laboratory_id=$1 AND name=$2', [lab, nombreRuta]))[0];
  assert.ok(ruta, 'ruta creada');
  let nodos = await q('SELECT ordinal,node_code,label,node_type,estimated_minutes FROM route_nodes WHERE laboratory_id=$1 AND route_id=$2 AND version=1 ORDER BY ordinal', [lab, ruta.id]);
  assert.deepEqual(nodos.map((n) => [n.node_code, n.node_type, n.estimated_minutes]),
    [['diseno-cad', 'obligatorio', null], ['pulido', 'opcional', null], ['inspeccion-final', 'obligatorio', null], ['folio-empaque-y-entrega', 'obligatorio', null]],
    'el editor ya no pide minutos: se cargan en Configuración → Tiempos de producción');
  assert.equal((await q("SELECT status FROM route_versions WHERE laboratory_id=$1 AND route_id=$2 AND version=1", [lab, ruta.id]))[0].status, 'borrador');
  paso(`coordinador: crea ${ruta.code} con 4 nodos → production_routes + route_versions v1 (borrador) + route_nodes confirmados`);
  // El editor pasa a la ruta creada (borrador v1 cargado del servidor).
  await page.getByRole('heading', {name: 'Editor de ruta', exact: true}).waitFor();
  await page.getByText(ruta.code, {exact: true}).waitFor();

  // Reordenar y cambiar tipo en el borrador.
  await page.locator('li[data-nodo="1"]').getByRole('button', {name: 'Bajar'}).click();
  await elegir(page, page.getByRole('combobox', {name: 'Tipo del nodo 2'}), 'Paralelo');
  await page.getByRole('button', {name: 'Guardar borrador'}).click();
  await toast(page, 'Borrador v1 guardado');
  nodos = await q('SELECT ordinal,node_code,node_type FROM route_nodes WHERE laboratory_id=$1 AND route_id=$2 AND version=1 ORDER BY ordinal', [lab, ruta.id]);
  assert.deepEqual(nodos.map((n) => [n.node_code, n.node_type]), [['pulido', 'opcional'], ['diseno-cad', 'paralelo'], ['inspeccion-final', 'obligatorio'], ['folio-empaque-y-entrega', 'obligatorio']]);
  await page.getByText('Listo para publicar').first().waitFor();
  paso('coordinador: reordena y cambia el tipo → route_nodes con el nuevo orden; validación del servidor «Listo para publicar»');

  // Publicar desde Versiones.
  await page.getByRole('button', {name: 'Versiones y publicación'}).click();
  await page.locator('[data-regla="cierre_entrega"]').waitFor();
  await captura(page, '04-coordinador-versiones-validacion');
  await page.getByRole('button', {name: 'Publicar versión'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Publicar versión'}).click();
  await toast(page, 'v1 publicada');
  assert.equal((await q("SELECT status FROM route_versions WHERE laboratory_id=$1 AND route_id=$2 AND version=1", [lab, ruta.id]))[0].status, 'publicada');
  paso('coordinador: publica v1 → route_versions.status = publicada (y aviso produccion.ruta_publicada)');

  // La estación nueva está en la versión publicada v1: desactivarla se rechaza.
  await irAEstaciones(page);
  await accionEstacion(page, nombreEst, 'Desactivar');
  await page.getByRole('alertdialog').getByRole('button', {name: 'Desactivar'}).click();
  await toast(page, `${ruta.code} v1`);
  assert.equal((await q('SELECT active FROM stations WHERE laboratory_id=$1 AND id=$2', [lab, est.id]))[0].active, true);
  paso(`coordinador: desactivar ${est.code} (usada en ${ruta.code} v1 publicada) → 409 ESTACION_EN_RUTA_PUBLICADA; la base no cambia`);

  // Borrador v2 desde la publicada: quitar un nodo, guardar y publicar (archiva v1).
  await abrirRutas(page);
  await page.getByRole('tab', {name: 'Versiones'}).click();
  await elegir(page, page.getByRole('combobox', {name: 'Ruta'}), new RegExp(`^${ruta.code}`));
  await page.getByRole('button', {name: 'Crear borrador desde v1'}).click();
  await toast(page, 'Borrador v2 creado');
  assert.equal((await q('SELECT count(*)::int AS n FROM route_nodes WHERE laboratory_id=$1 AND route_id=$2 AND version=2', [lab, ruta.id]))[0].n, 4);
  await page.getByRole('heading', {name: 'Editor de ruta', exact: true}).waitFor();
  await page.getByLabel('Etiqueta del nodo 1').waitFor();
  assert.equal(await page.getByLabel('Etiqueta del nodo 1').inputValue(), 'Pulido');
  await page.getByRole('button', {name: 'Quitar nodo 1'}).click();
  await page.getByLabel('Notas del borrador').fill('Sin pulido (prueba de navegador)');
  await page.getByRole('button', {name: 'Guardar borrador'}).click();
  await toast(page, 'Borrador v2 guardado');
  nodos = await q('SELECT node_code FROM route_nodes WHERE laboratory_id=$1 AND route_id=$2 AND version=2 ORDER BY ordinal', [lab, ruta.id]);
  assert.deepEqual(nodos.map((n) => n.node_code), ['diseno-cad', 'inspeccion-final', 'folio-empaque-y-entrega']);
  paso('coordinador: crea el borrador v2 desde v1 (copia de 4 nodos), quita «Pulido» y guarda → v2 con 3 nodos en la base');
  await page.getByRole('button', {name: 'Versiones y publicación'}).click();
  await page.locator('[data-regla="cierre_entrega"]').waitFor();
  await page.getByRole('button', {name: 'Publicar versión'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Publicar versión'}).click();
  await toast(page, 'v2 publicada · v1 archivada');
  assert.deepEqual((await q('SELECT version,status FROM route_versions WHERE laboratory_id=$1 AND route_id=$2 ORDER BY version', [lab, ruta.id])).map((v) => [v.version, v.status]),
    [[1, 'archivada'], [2, 'publicada']]);
  paso('coordinador: publica v2 → v1 queda archivada y v2 publicada en route_versions (una sola publicada)');

  // Ya ninguna versión publicada usa la estación nueva: ahora sí se desactiva (y se reactiva).
  await irAEstaciones(page);
  await accionEstacion(page, nombreEst, 'Desactivar');
  await page.getByRole('alertdialog').getByRole('button', {name: 'Desactivar'}).click();
  await toast(page, 'Estación desactivada');
  assert.equal((await q('SELECT active FROM stations WHERE laboratory_id=$1 AND id=$2', [lab, est.id]))[0].active, false);
  await accionEstacion(page, nombreEst, 'Reactivar');
  await page.getByRole('alertdialog').getByRole('button', {name: 'Reactivar'}).click();
  await toast(page, 'Estación reactivada');
  assert.equal((await q('SELECT active FROM stations WHERE laboratory_id=$1 AND id=$2', [lab, est.id]))[0].active, true);
  paso(`coordinador: desactiva y reactiva ${est.code} (sin UP ni versiones publicadas) → stations.active false/true`);

  // Borrador v3 y descarte.
  await abrirRutas(page);
  await page.getByRole('tab', {name: 'Versiones'}).click();
  await elegir(page, page.getByRole('combobox', {name: 'Ruta'}), new RegExp(`^${ruta.code}`));
  await page.getByRole('button', {name: 'Crear borrador vacío'}).click();
  await toast(page, 'Borrador v3 creado');
  await page.getByRole('button', {name: 'Versiones y publicación'}).click();
  await page.locator('li[data-version="3"]').getByRole('button', {name: 'Descartar'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Descartar borrador'}).click();
  await toast(page, 'Borrador v3 descartado');
  assert.equal((await q('SELECT count(*)::int AS n FROM route_versions WHERE laboratory_id=$1 AND route_id=$2 AND version=3', [lab, ruta.id]))[0].n, 0);
  paso('coordinador: crea un borrador vacío v3 y lo descarta → la base ya no tiene v3');

  // Ruteo del catálogo: asignar y restaurar.
  await page.getByRole('tab', {name: 'Ruteo del catálogo'}).click();
  const fila = page.locator('tr[data-variante="Inlay de composite · EJEMPLO"]');
  const original = (await q(`SELECT x.route_id,r.code FROM catalog_item_routing x JOIN catalog_items i ON (i.laboratory_id,i.id)=(x.laboratory_id,x.catalog_item_id)
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) JOIN production_routes r ON (r.laboratory_id,r.id)=(x.laboratory_id,x.route_id)
    WHERE x.laboratory_id=$1 AND v.display_name='Inlay de composite · EJEMPLO'`, [lab]))[0];
  await elegir(page, fila.getByRole('combobox', {name: /^Ruta de/}), new RegExp(`^${ruta.code}`));
  await fila.getByRole('button', {name: 'Guardar'}).click();
  await toast(page, 'Ruta asignada');
  const asignada = (await q(`SELECT x.route_id FROM catalog_item_routing x JOIN catalog_items i ON (i.laboratory_id,i.id)=(x.laboratory_id,x.catalog_item_id)
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE x.laboratory_id=$1 AND v.display_name='Inlay de composite · EJEMPLO'`, [lab]))[0];
  assert.equal(asignada.route_id, ruta.id);
  paso(`coordinador: asigna «Inlay de composite» → ${ruta.code} en catalog_item_routing`);

  // Recarga: los datos persisten.
  await page.reload();
  await abrirRutas(page);
  await page.locator(`[data-ruta="${ruta.code}"]`).getByText('Publicada').waitFor();
  await page.getByRole('tab', {name: 'Ruteo del catálogo'}).click();
  await page.locator('tr[data-variante="Inlay de composite · EJEMPLO"]').getByText(ruta.code).waitFor();
  paso('coordinador: tras recargar, la ruta sigue publicada y la asignación persiste');
  await elegir(page, page.locator('tr[data-variante="Inlay de composite · EJEMPLO"]').getByRole('combobox', {name: /^Ruta de/}), new RegExp(`^${original.code}`));
  await page.locator('tr[data-variante="Inlay de composite · EJEMPLO"]').getByRole('button', {name: 'Guardar'}).click();
  await toast(page, 'Ruta asignada');
  paso(`coordinador: restaura la asignación original (${original.code})`);

  // El detalle de partida pasó al detalle de la unidad (SPEC-PRODUCCION RP-14): ruta, materiales y regresos de una UP real.
  await abrirModulo(page, 'Producción');
  await abrirVistaProduccion(page, 'tablero'); // ya estaba en Producción › Rutas
  await page.getByTitle('Ver detalle de la unidad').first().click();
  const detalleUp = page.getByRole('dialog');
  for (const titulo of ['Dónde va', 'Materiales', 'Regresos y retrabajos']) await detalleUp.getByRole('heading', {name: titulo}).waitFor();
  await detalleUp.getByRole('heading', {name: /^Línea de tiempo · \d+ eventos$/}).waitFor();
  await captura(page, '05-coordinador-detalle-unidad');
  paso('coordinador: detalle de la unidad con la UP real (dónde va, materiales, regresos y retrabajos, línea de tiempo)');
  await page.keyboard.press('Escape');
  await detalleUp.waitFor({state: 'detached'});

  // Líneas: alta, desactivación y reactivación (Configuración › Estaciones y rutas).
  await abrirRutas(page);
  await irAEstaciones(page);
  await regionLineas(page).getByRole('button', {name: 'Agregar línea'}).click();
  const nombreLinea = `Línea E2E ${tag}`;
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Nombre', {exact: true}).fill(nombreLinea);
  await dlg.getByRole('button', {name: 'Agregar línea'}).click();
  await toast(page, 'Línea agregada');
  const linea = (await q('SELECT id,code,active FROM production_lines WHERE laboratory_id=$1 AND label=$2', [lab, nombreLinea]))[0];
  assert.equal(linea.active, true);
  const accionLinea = async (nombre, accion) => {
    await regionLineas(page).getByRole('button', {name: `Acciones de ${nombre}`}).click();
    await page.getByRole('menuitem', {name: accion}).click();
  };
  await accionLinea(nombreLinea, 'Desactivar');
  await page.getByRole('alertdialog').getByRole('button', {name: 'Desactivar'}).click();
  await toast(page, 'Línea desactivada');
  assert.equal((await q('SELECT active FROM production_lines WHERE laboratory_id=$1 AND id=$2', [lab, linea.id]))[0].active, false);
  await accionLinea(nombreLinea, 'Reactivar');
  await page.getByRole('alertdialog').getByRole('button', {name: 'Reactivar'}).click();
  await toast(page, 'Línea reactivada');
  assert.equal((await q('SELECT active FROM production_lines WHERE laboratory_id=$1 AND id=$2', [lab, linea.id]))[0].active, true);
  await accionLinea(nombreLinea, 'Editar nombre…');
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Nombre', {exact: true}).fill(`${nombreLinea} editada`);
  await dlg.getByRole('button', {name: 'Guardar línea'}).click();
  await toast(page, 'Línea actualizada');
  assert.equal((await q('SELECT label FROM production_lines WHERE laboratory_id=$1 AND id=$2', [lab, linea.id]))[0].label, `${nombreLinea} editada`);
  paso(`coordinador: crea la línea ${linea.code}, la desactiva, la reactiva y la renombra → production_lines confirmado en cada paso`);

  // Orden de estaciones: subir la estación nueva una posición y regresarla.
  const ordinal = async (id) => (await q('SELECT ordinal FROM stations WHERE laboratory_id=$1 AND id=$2', [lab, id]))[0].ordinal;
  const antes = await ordinal(est.id);
  const barraOrden = regionEstaciones(page).getByRole('region', {name: 'Orden de estaciones sin guardar'});
  await regionEstaciones(page).getByRole('button', {name: `Subir ${nombreEst}`}).click();
  await barraOrden.getByRole('button', {name: 'Guardar orden'}).click();
  await toast(page, 'Orden de estaciones guardado');
  await esperar(async () => (await ordinal(est.id)) < antes, 'la estación sube en el orden');
  await barraOrden.waitFor({state: 'detached'});
  await regionEstaciones(page).getByRole('button', {name: `Bajar ${nombreEst}`}).click();
  await barraOrden.getByRole('button', {name: 'Guardar orden'}).click();
  await esperar(async () => (await ordinal(est.id)) === antes, 'la estación regresa a su posición');
  paso('coordinador: reordena estaciones con las flechas y «Guardar orden» → stations.ordinal cambia y se restaura');

  // Ruta: desactivar / activar y archivar la publicada.
  await abrirRutas(page);
  await page.getByRole('tab', {name: 'Rutas', exact: true}).click();
  const tarjeta = page.locator(`[data-ruta="${ruta.code}"]`);
  await tarjeta.getByRole('button', {name: 'Desactivar'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Desactivar'}).click();
  await toast(page, `Ruta ${ruta.code} desactivada`);
  assert.equal((await q('SELECT active FROM production_routes WHERE laboratory_id=$1 AND id=$2', [lab, ruta.id]))[0].active, false);
  await tarjeta.getByRole('button', {name: 'Activar'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Activar'}).click();
  await toast(page, `Ruta ${ruta.code} activada`);
  assert.equal((await q('SELECT active FROM production_routes WHERE laboratory_id=$1 AND id=$2', [lab, ruta.id]))[0].active, true);
  await page.getByRole('tab', {name: 'Versiones'}).click();
  await elegir(page, page.getByRole('combobox', {name: 'Ruta'}), new RegExp(`^${ruta.code}`));
  await page.locator('li[data-version="2"]').getByRole('button', {name: 'Archivar'}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Archivar'}).click();
  await toast(page, 'v2 archivada');
  assert.equal((await q('SELECT status FROM route_versions WHERE laboratory_id=$1 AND route_id=$2 AND version=2', [lab, ruta.id]))[0].status, 'archivada');
  paso(`coordinador: desactiva y reactiva ${ruta.code}; archiva su v2 publicada → production_routes.active y route_versions.status confirmados`);

  // «Ver nodos» de una versión archivada.
  await page.locator('li[data-version="1"]').getByRole('button', {name: 'Ver nodos'}).click();
  await page.locator('li[data-version="1"]').getByText('Pulido', {exact: true}).waitFor();
  paso('coordinador: «Ver nodos» muestra la secuencia congelada de v1 (archivada) con «Pulido»');

  // Filtros del listado: tipo de trabajo (línea real) y «Mostrar inactivas».
  await page.getByRole('tab', {name: 'Rutas', exact: true}).click();
  await elegir(page, page.getByRole('combobox', {name: 'Tipo de trabajo'}), 'Implanto');
  await page.locator('[data-ruta="R-IMP-002"]').waitFor();
  const codigos = await page.locator('[data-ruta]').evaluateAll((els) => els.map((e) => e.getAttribute('data-ruta')));
  assert.ok(codigos.length > 0 && codigos.every((c) => c.startsWith('R-IMP')), `solo rutas de Implanto: ${codigos}`);
  await elegir(page, page.getByRole('combobox', {name: 'Tipo de trabajo'}), 'Todos');
  const inactivas = (await q('SELECT code FROM production_routes WHERE laboratory_id=$1 AND NOT active', [lab])).map((r) => r.code);
  await page.getByLabel('Mostrar inactivas').uncheck();
  for (const c of inactivas) assert.equal(await page.locator(`[data-ruta="${c}"]`).count(), 0, `${c} se oculta`);
  await page.getByLabel('Mostrar inactivas').check();
  paso(`coordinador: filtra por línea Implanto (${codigos.length} rutas R-IMP) y oculta ${inactivas.length} ruta(s) inactiva(s) con «Mostrar inactivas»`);

  // Ruta sin borrador ni publicada: «Guardar datos de la ruta» (renombrar) y confirmación al salir con cambios.
  await page.locator(`[data-ruta="${ruta.code}"]`).getByRole('button', {name: 'Abrir editor'}).click();
  await page.getByRole('heading', {name: 'Editor de ruta', exact: true}).waitFor();
  await page.getByLabel('Nombre de la ruta').fill(`${nombreRuta} renombrada`);
  await page.getByRole('button', {name: 'Rutas', exact: true}).click();
  await page.getByRole('alertdialog', {name: 'Cambios sin guardar'}).getByText('Tienes cambios sin guardar en el editor de rutas').waitFor();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Cancelar'}).click();
  await page.getByRole('button', {name: 'Guardar datos de la ruta'}).click();
  await toast(page, 'Datos de la ruta guardados');
  assert.equal((await q('SELECT name FROM production_routes WHERE laboratory_id=$1 AND id=$2', [lab, ruta.id]))[0].name, `${nombreRuta} renombrada`);
  paso('coordinador: salir con cambios pide confirmación; «Guardar datos de la ruta» renombra la ruta sin versión vigente → production_routes.name');

  // Búsqueda en el ruteo del catálogo.
  await page.getByRole('tab', {name: 'Ruteo del catálogo'}).click();
  await page.getByLabel('Buscar variante').fill('Inlay');
  await esperar(async () => (await page.locator('tr[data-variante]').count()) === 1, 'una sola variante visible');
  paso('coordinador: la búsqueda del ruteo deja solo «Inlay de composite · EJEMPLO»');
  await page.getByRole('tab', {name: 'Versiones'}).click();

  // Un borrador que no cumple el cierre no se puede publicar (R-IMP-002 v2 de la semilla).
  await elegir(page, page.getByRole('combobox', {name: 'Ruta'}), /^R-IMP-002/);
  await page.locator('[data-regla="calidad_antes_de_entrega"]').waitFor();
  assert.equal(await page.getByRole('button', {name: 'Publicar versión'}).isDisabled(), true);
  await captura(page, '07-coordinador-borrador-no-publicable');
  paso('coordinador: el borrador R-IMP-002 v2 sin Calidad → Entrega muestra las reglas bloqueantes y «Publicar versión» deshabilitado');

  // Conflicto de revisión: otra modificación entre la carga y el guardado → aviso y recarga sin perder la decisión.
  await page.getByRole('button', {name: 'Editar borrador'}).click();
  await page.getByRole('heading', {name: 'Editor de ruta', exact: true}).waitFor();
  await page.getByLabel('Notas del borrador').fill(`Nota de prueba ${tag}`);
  await db.query("UPDATE production_routes SET revision=revision+1 WHERE laboratory_id=$1 AND code='R-IMP-002'", [lab]); // cambio concurrente simulado
  await page.getByRole('button', {name: 'Guardar borrador'}).click();
  await page.getByText('Otra persona modificó esta ruta mientras la editabas').waitFor();
  await captura(page, '08-coordinador-conflicto-409');
  const notas = (await q("SELECT v.notes FROM route_versions v JOIN production_routes r ON (r.laboratory_id,r.id)=(v.laboratory_id,v.route_id) WHERE r.laboratory_id=$1 AND r.code='R-IMP-002' AND v.status='borrador'", [lab]))[0].notes;
  assert.notEqual(notas, `Nota de prueba ${tag}`, 'el guardado con revisión vieja no escribió');
  await page.getByRole('button', {name: 'Recargar la versión vigente'}).click();
  await page.getByText('Otra persona modificó esta ruta mientras la editabas').waitFor({state: 'detached'});
  await esperar(async () => (await page.getByLabel('Notas del borrador').inputValue()) === notas, 'el formulario muestra las notas vigentes del servidor');
  paso('coordinador: guardar con revisión desactualizada → 409 REVISION_CAMBIO, aviso de conflicto, nada escrito; «Recargar» trae la versión vigente');
  assert.deepEqual(errores, [], `errores de página: ${errores.join(' | ')}`);
  await ctxC.close();

  // ── 1b. Administración del laboratorio (todos los permisos de la semilla, incluido produccion.configurar) ──
  const {context: ctxA, page: pa, errores: erroresA} = await entrar('admin-lab');
  // Sedes apagadas: la estación tiene una sede asignada por SQL (con la revisión sumada, como exige el trigger) y la edición
  // por la interfaz, que ya no muestra el campo, no debe borrarla.
  await q(`UPDATE stations SET site_id=(SELECT id FROM sites WHERE laboratory_id=$1 AND code='centro'), revision=revision+1
    WHERE laboratory_id=$1 AND id=$2`, [lab, est.id]);
  await abrirRutas(pa);
  await irAEstaciones(pa);
  await accionEstacion(pa, nombreEst, 'Editar…');
  const dlgA = pa.getByRole('dialog');
  await dlgA.getByLabel('Descripción (opcional)').fill('Editada por administración (prueba)');
  // Sedes apagadas (SEDES_ACTIVAS=false): el diálogo ya no ofrece la sede.
  assert.equal(await dlgA.getByLabel('Sede').count(), 0, 'el diálogo de estación no muestra la sede');
  await dlgA.getByRole('button', {name: 'Guardar estación'}).click();
  await toast(pa, 'Estación actualizada');
  const porAdmin = (await q(`SELECT s.description,si.code AS sede FROM stations s LEFT JOIN sites si ON (si.laboratory_id,si.id)=(s.laboratory_id,s.site_id)
    WHERE s.laboratory_id=$1 AND s.id=$2`, [lab, est.id]))[0];
  assert.deepEqual(porAdmin, {description: 'Editada por administración (prueba)', sede: 'centro'}, 'editar otro campo conserva la sede oculta');
  const auditoria = (await q("SELECT u.display_name FROM audit_entries a JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.actor_id) WHERE a.laboratory_id=$1 AND a.entity_id=$2 ORDER BY a.occurred_at DESC LIMIT 1", [lab, est.id]))[0];
  assert.match(auditoria.display_name, /Admin/);
  assert.deepEqual(erroresA, []);
  paso('admin-lab: edita descripción de la estación (sin campo de sede; la sede asignada se conserva) → stations y audit_entries (actor administración) confirmados');
  await ctxA.close();

  // ── 2. Técnico (solo produccion.leer) ───────────────────────────────────────────────────────────
  const {context: ctxT, page: pt} = await entrar('tecnico');
  await abrirRutas(pt);
  await pt.locator(`[data-ruta="${ruta.code}"]`).waitFor();
  assert.equal(await pt.getByRole('button', {name: 'Nueva ruta'}).count(), 0);
  await pt.locator(`[data-ruta="${ruta.code}"]`).getByRole('button', {name: 'Ver ruta'}).click();
  await pt.getByText('Solo lectura').first().waitFor();
  assert.equal(await pt.getByLabel('Nombre de la ruta').isDisabled(), true);
  assert.equal(await pt.getByRole('button', {name: 'Guardar borrador'}).count(), 0);
  await captura(pt, '06-tecnico-solo-lectura');
  // Sin permisos de Configuración: el aviso de estaciones se muestra sin «Ir a Estaciones» y el módulo no aparece.
  await pt.getByTestId('rutas-aviso-estaciones').waitFor();
  assert.equal(await pt.getByTestId('rutas-aviso-estaciones').getByRole('button', {name: 'Ir a Estaciones'}).count(), 0);
  assert.equal(await tieneModulo(pt, 'Configuración'), false, 'Configuración no aparece sin permiso');
  const forzado = await pt.evaluate(async () => {
    const s = await (await fetch('/api/v1/session')).json();
    const r = await fetch('/api/v1/produccion/estaciones', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
      'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify({label: 'Intento sin permiso'})});
    return {status: r.status, body: await r.json()};
  });
  assert.equal(forzado.status, 403);
  assert.equal(forzado.body.code, 'NO_AUTORIZADO');
  assert.equal((await q("SELECT count(*)::int AS n FROM stations WHERE laboratory_id=$1 AND label='Intento sin permiso'", [lab]))[0].n, 0);
  paso('técnico: ve rutas en solo lectura, sin acceso a Configuración › Estaciones; un POST forzado recibe 403 NO_AUTORIZADO y no escribe');
  await ctxT.close();

  // ── 3. Finanzas (sin produccion.leer ni configuracion.leer) ────────────────────────────────────
  const {context: ctxF, page: pf} = await entrar('finanzas');
  await esperarModulo(pf, 'Finanzas');
  assert.equal(await tieneModulo(pf, 'Producción'), false, 'Producción no aparece sin permiso (ni en la barra ni en «Más»)');
  const lectura = await pf.evaluate(async () => (await fetch('/api/v1/produccion/rutas')).status);
  assert.equal(lectura, 403);
  paso('finanzas: el módulo Producción no se muestra y GET /api/v1/produccion/rutas responde 403');
  await ctxF.close();
  console.log(`\nRecorrido completo: ${pasos.length} pasos verificados (sufijo ${tag}).`);
} finally {
  await browser.close();
  await db.end();
}
