// Fase 2 · Nómina por destajo (6 ámbitos) como admin-lab: formulario → API genérica de ajustes → BD → lectura de Destajo.
import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql } from './pw.mjs';
const sufijo = Date.now().toString(36).slice(-5);
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
const vigente = (scope) => JSON.parse(sql(`SELECT v.payload::text FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='${scope}'`));
const rev = (scope) => Number(sql(`SELECT revision FROM settings_current WHERE scope='${scope}'`));
async function guardar(page, motivo, esperado = 'Configuración guardada') {
  await page.getByLabel('Motivo del cambio').fill(motivo);
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  // Éxito: la barra desaparece cuando ya no queda ninguna sección modificada (un aviso anterior podría seguir visible).
  if (esperado === 'Configuración guardada') await page.getByRole('region', { name: 'Cambios sin guardar' }).waitFor({ state: 'detached' });
  await page.getByText(esperado).first().waitFor();
}
try {
  const { page, errores } = await abrir(browser, 'admin-lab');
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  await irA(page, 'Nómina por destajo');
  const cat = await page.evaluate(() => fetch('/api/v1/destajo/configuracion').then((r) => r.json()));
  const usadas = new Set(vigente('destajo.tarifas').tarifas.map((t) => `${t.estacion}|${t.linea}|${t.nodo ?? ''}`));
  const nodo = cat.catalogos.nodos.find((n) => n.line_code === 'implanto' && !usadas.has(`${n.station_code}|implanto|${n.node_code}`));
  assert.ok(nodo, 'hay un nodo publicado de Implanto sin tarifa propia');

  // 1. Tarifas: excepción por nodo en la pestaña Implanto, vigencia y validación de duplicados.
  const tar = page.getByRole('region', { name: 'Tarifas por destajo' });
  await tar.getByRole('tab', { name: /^Implanto/ }).click();
  const r0 = rev('destajo.tarifas');
  const total0 = vigente('destajo.tarifas').tarifas.length;
  await tar.getByRole('button', { name: 'Agregar tarifa' }).click();
  let fila = tar.locator('tbody tr').last();
  await fila.locator('select').nth(0).selectOption(nodo.station_code);
  await fila.locator('select').nth(1).selectOption(nodo.node_code);
  await fila.locator('input').nth(0).fill('35.50');
  await tar.getByLabel('Vigente desde').fill('2026-11-01');
  // Duplicado (misma estación, línea y nodo): se rechaza sin enviar y el aviso desaparece al quitarlo.
  await tar.getByRole('button', { name: 'Agregar tarifa' }).click();
  fila = tar.locator('tbody tr').last();
  await fila.locator('select').nth(0).selectOption(nodo.station_code);
  await fila.locator('select').nth(1).selectOption(nodo.node_code);
  await fila.locator('input').nth(0).fill('40');
  await guardar(page, `Tarifas ${sufijo}`, 'No se guardaron los cambios');
  await tar.getByText('Tarifa repetida para la misma estación, línea y nodo.').waitFor();
  assert.equal(rev('destajo.tarifas'), r0);
  await fila.getByRole('button', { name: /^Quitar/ }).click();
  await tar.getByText('Tarifa repetida para la misma estación, línea y nodo.').waitFor({ state: 'detached' });
  ok('tarifa duplicada rechazada en el cliente (BD sin cambios); el aviso desaparece al quitar la fila');
  await guardar(page, `Tarifas ${sufijo}`);
  const t = vigente('destajo.tarifas');
  assert.equal(rev('destajo.tarifas'), r0 + 1);
  assert.equal(t.vigente_desde, '2026-11-01');
  assert.equal(t.tarifas.length, total0 + 1);
  assert.deepEqual(t.tarifas.at(-1), { estacion: nodo.station_code, linea: 'implanto', nodo: nodo.node_code, responsable: '35.50', colaborador: null });
  ok(`tarifas: excepción por nodo ${nodo.node_code} (Implanto · ${nodo.station_code}) $35.50, colaborador sin tarifa, vigente 2026-11-01 (BD revisión ${r0 + 1})`);
  const leido = await page.evaluate(() => fetch('/api/v1/destajo/configuracion').then((r) => r.json()));
  assert.equal(leido.ambitos['destajo.tarifas'].revision, String(r0 + 1));
  assert.equal(leido.ambitos['destajo.tarifas'].versiones[0].vigente_desde, '2026-11-01');
  ok('el módulo Destajo lee la misma revisión y vigencia (GET /destajo/configuracion)');

  // 2. Reglas por especialidad: multiplicador general y % propio de una línea (multiplicadores heredados).
  const esp = page.getByRole('region', { name: 'Reglas por especialidad' });
  const porLinea0 = { ...vigente('destajo.reglas_especialidad').por_linea };
  const lin = cat.catalogos.lineas.find((l) => l.active && !porLinea0[l.code]) ?? cat.catalogos.lineas.find((l) => l.active);
  if (porLinea0[lin.code]) { // repetición del recorrido: se quita su bloque y se vuelve a agregar en el mismo cambio
    await esp.getByRole('button', { name: `Quitar ${lin.code}` }).click();
    delete porLinea0[lin.code];
  }
  const alta = vigente('destajo.reglas_especialidad').multiplicadores.alta === '1.35' ? '1.4' : '1.35';
  await esp.getByLabel('Alta', { exact: true }).fill(alta);
  await esp.getByRole('button', { name: 'Agregar línea' }).click();
  await esp.getByLabel(`Línea ${Object.keys(porLinea0).length + 1}`).selectOption(lin.code);
  await esp.getByRole('checkbox', { name: `Definir ${lin.label} · % de colaborador propio` }).click();
  await esp.getByLabel(`${lin.label} · % de colaborador propio`, { exact: true }).fill('40');
  await guardar(page, `Especialidad ${sufijo}`);
  const e = vigente('destajo.reglas_especialidad');
  assert.equal(e.multiplicadores.alta, alta);
  assert.deepEqual(e.por_linea, { ...porLinea0, [lin.code]: { porcentaje_colaborador_default: '40' } });
  ok(`reglas por especialidad: alta ×${alta} y ${lin.label} con 40 % propio, sin multiplicadores propios (BD)`);

  // 3. Reglas por estación: redondeo; «tiempo como trabajo» fijo en falso.
  const re = page.getByRole('region', { name: 'Reglas por estación' });
  assert.equal(await re.getByRole('switch', { name: 'Considerar tiempo como trabajo pagable' }).isDisabled(), true);
  const redondeo = vigente('destajo.reglas_estacion').redondeo === 'centavo' ? 'entero' : 'centavo';
  await re.getByLabel('Redondeo del pago por estación').selectOption(redondeo);
  await guardar(page, `Estación ${sufijo}`);
  const est = vigente('destajo.reglas_estacion');
  assert.equal(est.redondeo, redondeo);
  assert.equal(est.tiempo_como_trabajo, false);
  ok(`reglas por estación: redondeo «${redondeo}»; tiempo como trabajo bloqueado y guardado en falso (BD)`);

  // 4. Reglas por empleado: asignación nueva para una persona sin regla.
  const emp = page.getByRole('region', { name: 'Reglas por empleado / rol' });
  const usados = new Set(vigente('destajo.reglas_empleado').reglas.map((r) => r.staff_id));
  const persona = cat.catalogos.personal.find((p) => p.active && !usados.has(p.id));
  assert.ok(persona, 'hay personal activo sin regla');
  await emp.getByRole('button', { name: 'Nueva asignación' }).click();
  const tarjeta = emp.locator('div.rounded-lg.border.bg-background.p-3').last();
  await tarjeta.locator('select').nth(0).selectOption(persona.id);
  await tarjeta.getByText(persona.display_name, { exact: true }).waitFor();
  await tarjeta.locator('select').nth(1).selectOption('colaborador');
  await tarjeta.locator('select').nth(2).selectOption('media');
  await tarjeta.getByRole('group').getByRole('button', { name: 'Diseño' }).click();
  await tarjeta.getByRole('group').getByRole('button', { name: 'Acabado' }).click();
  await guardar(page, `Empleado ${sufijo}`);
  const regla = vigente('destajo.reglas_empleado').reglas.find((r) => r.staff_id === persona.id);
  assert.deepEqual(regla, { staff_id: persona.id, rol: 'colaborador', estaciones: ['diseno', 'acabado'], complejidad_base: 'media' });
  ok(`reglas por empleado: ${persona.display_name} colaborador en Diseño y Acabado, complejidad media (BD)`);

  // 5. Bonos y penalizaciones: regla nueva; clave inválida rechazada antes de enviar.
  const aj = page.getByRole('region', { name: 'Bonos y penalizaciones' });
  await aj.getByRole('button', { name: 'Agregar regla' }).click();
  const card = aj.locator('div.rounded-lg.border.bg-background.p-3').last();
  await card.locator('input').nth(0).fill('Bono Mal');
  await card.locator('input').nth(1).fill(`Bono de recorrido ${sufijo}`);
  await card.locator('select').nth(0).selectOption('bono');
  await card.locator('select').nth(1).selectOption('marca_bono_calidad');
  await card.locator('input').nth(2).fill('7.5');
  await card.locator('select').nth(2).selectOption('responsable');
  await guardar(page, `Bonos ${sufijo}`, 'No se guardaron los cambios');
  await card.getByText('Minúsculas, números y guiones (2 a 41).').waitFor();
  await card.locator('input').nth(0).fill(`bono-rec-${sufijo}`);
  await card.getByText('Minúsculas, números y guiones (2 a 41).').waitFor({ state: 'detached' });
  await guardar(page, `Bonos ${sufijo}`);
  const bono = vigente('destajo.ajustes').reglas.find((r) => r.codigo === `bono-rec-${sufijo}`);
  assert.deepEqual(bono, { codigo: `bono-rec-${sufijo}`, etiqueta: `Bono de recorrido ${sufijo}`, descripcion: null, tipo: 'bono', condicion: 'marca_bono_calidad', porcentaje: '7.5', aplica_a: 'responsable', activo: true });
  ok('bonos: clave inválida corregida en vivo; regla nueva activa 7.5 % al responsable (BD)');

  // 6. Política de nómina: al menos un método de pago.
  const pol = page.getByRole('region', { name: 'Política de nómina productiva' });
  const metodos = pol.getByRole('group', { name: 'Métodos de pago admitidos' });
  const antes = vigente('nomina.politica').metodos_pago;
  for (const m of antes) await metodos.getByRole('button', { name: m === 'efectivo' ? 'Efectivo' : 'Transferencia' }).click();
  await guardar(page, `Política ${sufijo}`, 'No se guardaron los cambios');
  assert.deepEqual(vigente('nomina.politica').metodos_pago, antes);
  const nuevos = antes.length === 1 && antes[0] === 'transferencia' ? ['transferencia', 'efectivo'] : ['transferencia'];
  for (const m of nuevos) await metodos.getByRole('button', { name: m === 'efectivo' ? 'Efectivo' : 'Transferencia' }).click();
  await guardar(page, `Política ${sufijo}`);
  assert.deepEqual(vigente('nomina.politica').metodos_pago, nuevos);
  ok(`política de nómina: sin métodos se rechaza en el cliente (BD sin cambios); queda [${nuevos.join(', ')}] (BD)`);

  // 7. Persistencia tras recargar.
  await page.reload();
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  await irA(page, 'Nómina por destajo');
  await page.getByRole('region', { name: 'Tarifas por destajo' }).getByRole('tab', { name: /^Implanto/ }).click();
  assert.equal(await page.getByRole('region', { name: 'Tarifas por destajo' }).getByLabel('Vigente desde').inputValue(), '2026-11-01');
  assert.equal(await page.getByRole('region', { name: 'Reglas por estación' }).getByLabel('Redondeo del pago por estación').inputValue(), redondeo);
  await shot(page, 'f2-destajo');
  ok('tras recargar, los valores persisten');
  console.log('errores de página:', errores.filter((x) => !x.includes('401')).join('\n') || 'ninguno');
} finally { await browser.close(); }
