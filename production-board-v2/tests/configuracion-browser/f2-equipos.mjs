// Fase 2 · Equipos y activos, costos y acciones por cuello de botella, catálogo tipos_equipo y reglas de aviso de Equipos.
import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql } from './pw.mjs';
import { abrirModulo } from '../_modulos.mjs';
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
  await abrirModulo(page, 'Configuración');

  // 1. Mantenimiento y vida útil: dos ámbitos con un solo motivo.
  await irA(page, 'Equipos y activos');
  const r0 = [rev('equipos.mantenimiento'), rev('equipos.vida_util')];
  const man = page.getByRole('region', { name: 'Mantenimiento preventivo' });
  await man.getByLabel('Días de anticipación').fill('400');
  const vida = page.getByRole('region', { name: 'Vida útil y reposición' });
  const umbral = vigente('equipos.vida_util').umbral_evaluar_pct === 80 ? 81 : 80;
  await vida.getByLabel('Evaluar reposición al (%) de vida consumida').fill(String(umbral));
  await guardar(page, `Equipos ${sufijo}`, 'No se guardaron los cambios');
  await man.getByText(/365/).first().waitFor();
  assert.deepEqual([rev('equipos.mantenimiento'), rev('equipos.vida_util')], r0, 'nada se guarda si un ámbito tiene errores');
  await man.getByLabel('Días de anticipación').fill(vigente('equipos.mantenimiento').dias_recordatorio === 10 ? '11' : '10');
  await guardar(page, `Equipos ${sufijo}`);
  assert.ok([10, 11].includes(vigente('equipos.mantenimiento').dias_recordatorio));
  assert.equal(vigente('equipos.vida_util').umbral_evaluar_pct, umbral);
  assert.deepEqual([rev('equipos.mantenimiento'), rev('equipos.vida_util')], r0.map((r) => r + 1));
  ok(`400 días rechazado antes de enviar sin guardar ninguna sección; luego mantenimiento (10 días) y vida útil (${umbral} %) guardados con un motivo (BD revisiones ${r0.map((r) => r + 1).join(', ')})`);

  // 2. Catálogo tipos_equipo.
  const tipos = page.getByRole('region', { name: 'Tipos de equipo' });
  await tipos.getByRole('button', { name: 'Agregar' }).click();
  const dc = page.getByRole('dialog');
  await dc.getByLabel('Clave').fill(`rec-${sufijo}`);
  await dc.getByLabel('Nombre').fill(`Escáner de recorrido ${sufijo}`);
  await dc.getByRole('button', { name: 'Agregar' }).click();
  await page.getByText('Elemento agregado').waitFor();
  assert.equal(sql(`SELECT label||' | '||active FROM tech_catalog_items WHERE catalog_key='tipos_equipo' AND code='rec-${sufijo}'`), `Escáner de recorrido ${sufijo} | true`);
  ok('tipo de equipo agregado al catálogo tipos_equipo (BD)');

  // 3. Reglas de aviso de Equipos.
  await irA(page, 'Notificaciones');
  const ev = page.getByRole('region', { name: 'Eventos que generan aviso' });
  for (const t of ['Mantenimiento vencido', 'Mantenimiento próximo', 'Uso cerca del umbral de servicio', 'Bloqueo productivo por equipo']) await ev.getByRole('switch', { name: `Panel: ${t}` }).waitFor();
  const antes = sql("SELECT email FROM notification_rules WHERE kind='equipos.mantenimiento_vencido'");
  await ev.getByRole('switch', { name: 'Correo: Mantenimiento vencido' }).click();
  await page.getByText('Regla de aviso actualizada').waitFor();
  assert.equal(sql("SELECT email FROM notification_rules WHERE kind='equipos.mantenimiento_vencido'"), antes === 't' ? 'f' : 't');
  await ev.getByLabel('Destinatario de Bloqueo productivo por equipo').selectOption('produccion.supervisar');
  await page.waitForFunction(() => document.body.textContent.includes('Regla de aviso actualizada'));
  await page.waitForTimeout(600);
  assert.equal(sql("SELECT audience_permission FROM notification_rules WHERE kind='equipos.bloqueo'"), 'produccion.supervisar');
  ok('las 4 reglas de Equipos aparecen con nombre; correo de «Mantenimiento vencido» y destinatario de «Bloqueo» guardados (BD)');

  // 4. Costos de referencia y acciones sugeridas por cuello de botella.
  await irA(page, 'Estaciones y rutas');
  const costos = page.getByRole('region', { name: 'Costos de referencia del flujo' });
  await costos.getByLabel('Costo de demora por UP y día').fill('325.5');
  const acc = page.getByRole('region', { name: 'Acciones sugeridas por cuello de botella' });
  const est0 = vigente('produccion.acciones_restriccion').estaciones;
  const bloque = acc.locator('div.rounded-lg.border', { has: page.getByLabel('Estación 1', { exact: true }) });
  const accion = `Duplicar turno de prueba ${sufijo}`;
  await bloque.getByRole('button', { name: 'Agregar acción' }).click();
  const fila = bloque.locator('tbody tr').last();
  await fila.locator('input').nth(0).fill(accion);
  await fila.locator('select').nth(0).selectOption('elevar');
  await fila.locator('select').nth(1).selectOption('alto');
  await guardar(page, `Costos y acciones ${sufijo}`);
  assert.equal(vigente('produccion.costos').costo_demora_up_dia, 325.5);
  const clave = Object.keys(est0)[0];
  const est1 = vigente('produccion.acciones_restriccion').estaciones;
  assert.deepEqual(est1[clave].at(-1), { accion, tipo: 'elevar', esfuerzo: 'alto', impacto: null });
  assert.equal(est1[clave].length, est0[clave].length + 1);
  ok(`costo de demora $325.5 y acción nueva para «${clave}» (elevar, esfuerzo alto, sin impacto) guardados (BD)`);
  await shot(page, 'f2-acciones');
  console.log('errores de página:', errores.filter((x) => !x.includes('401')).join('\n') || 'ninguno');
} finally { await browser.close(); }
