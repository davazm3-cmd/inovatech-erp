// Fase 3 · Inteligencia de negocios como admin-lab: tablero, alertas (reglas entre campos y entre filas) y metas.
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
  if (esperado === 'Configuración guardada') await page.getByRole('region', { name: 'Cambios sin guardar' }).waitFor({ state: 'detached' });
  await page.getByText(esperado).first().waitFor();
}
try {
  const { page, errores } = await abrir(browser, 'admin-lab');
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  await irA(page, 'Inteligencia de negocios');
  const scopes = ['inteligencia.tablero', 'inteligencia.alertas', 'inteligencia.metas'];
  const r0 = scopes.map(rev);

  // 1. Tablero: periodo (incluye 30d y 90d), semanas base y un semáforo anidado.
  const tab = page.getByRole('region', { name: 'Parámetros del tablero' });
  const periodo = vigente('inteligencia.tablero').periodo_default === '90d' ? '30d' : '90d';
  await tab.getByLabel('Periodo por defecto').selectOption(periodo);
  await tab.getByLabel('Semanas base del pronóstico').fill('6');
  await tab.getByLabel('Tasa de retrabajo por línea (%) · Crítico').fill('25');

  // 2. Alertas: rango de la regla elegido entre los rangos del propio formulario; hueco entre rangos rechazado.
  const al = page.getByRole('region', { name: 'Alertas ejecutivas' });
  const opciones = await al.getByLabel('Clientes sin compra reciente · Rango de inactividad').locator('option').evaluateAll((os) => os.map((o) => o.value));
  assert.deepEqual(opciones, vigente('inteligencia.alertas').rangos_inactividad.map((r) => r.id), 'las opciones son los rangos de inactividad del formulario');
  await al.getByLabel('Clientes sin compra reciente · Rango de inactividad').selectOption('61-90');
  await al.getByLabel('Cartera vencida · Monto mínimo (MXN)').fill('7500');
  const cartera = al.locator('table').nth(1);
  const desde = cartera.locator('tbody tr').nth(1).locator('input').nth(2);
  const original = await desde.inputValue();
  await desde.fill(String(Number(original) + 1));

  // 3. Metas: un indicador nuevo y el margen (meta económica).
  const metas = page.getByRole('region', { name: 'Metas de indicadores' });
  const n = await metas.locator('select[aria-label^="Indicador "]').count();
  await metas.getByRole('button', { name: 'Agregar indicador' }).click();
  await metas.getByLabel(`Indicador ${n + 1}`).selectOption('calidad.fpy');
  await metas.getByLabel('Valor · calidad.fpy').fill('97.5');
  await metas.getByLabel('Valor · rentabilidad.margen_pct').fill('40');

  await guardar(page, `Inteligencia ${sufijo}`, 'No se guardaron los cambios');
  await al.getByText(`Debe empezar en ${original} (sigue al rango anterior).`).waitFor();
  assert.deepEqual(scopes.map(rev), r0, 'con el hueco no se guarda ninguna de las tres secciones');
  await desde.fill(original);
  await guardar(page, `Inteligencia ${sufijo}`);
  assert.deepEqual(scopes.map(rev), r0.map((r) => r + 1));
  const t = vigente('inteligencia.tablero');
  assert.equal(t.periodo_default, periodo);
  assert.equal(t.semanas_base_pronostico, 6);
  assert.equal(t.umbrales.tasa_retrabajo_linea_pct.critico, 25);
  const a = vigente('inteligencia.alertas');
  assert.equal(a.reglas.clientes_inactivos.rango, '61-90');
  assert.equal(a.reglas.cartera_vencida.monto_minimo, 7500);
  // Las reglas opcionales de la fase 2 (semilla 096) se conservan al guardar desde Configuración: el formulario las conoce.
  assert.deepEqual(['equipos_falla', 'mantenimiento_vencido', 'skus_reorden', 'material_por_faltar'].map((r) => a.reglas[r]?.severidad), ['critica', 'advertencia', 'advertencia', 'advertencia']);
  const m = vigente('inteligencia.metas').metas;
  assert.equal(m['calidad.fpy'], 97.5);
  assert.equal(m['rentabilidad.margen_pct'], 40);
  ok(`hueco entre rangos rechazado sin enviar; luego tablero (periodo ${periodo}, 6 semanas, crítico 25 %), alertas (rango 61-90, $7500) y metas (FPY 97.5, margen 40) guardados (BD revisiones ${r0.map((r) => r + 1).join(', ')})`);

  // 4. Quitar el rango que usa la regla: la regla queda apuntando a un rango inexistente y no se guarda.
  const inact = al.locator('table').nth(0);
  await inact.getByRole('button', { name: 'Quitar 61–90 días' }).click();
  await guardar(page, `Inteligencia ${sufijo}`, 'No se guardaron los cambios');
  await al.getByText('Ese rango no existe en «Rangos de inactividad».').waitFor();
  assert.equal(rev('inteligencia.alertas'), r0[1] + 1);
  await page.getByRole('region', { name: 'Cambios sin guardar' }).getByRole('button', { name: 'Descartar' }).click();
  await al.getByText('Ese rango no existe en «Rangos de inactividad».').waitFor({ state: 'detached' });
  ok('sin el rango 61-90 la regla de inactividad se marca y nada se guarda; «Descartar» restaura la versión vigente');

  await page.reload();
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  await irA(page, 'Inteligencia de negocios');
  assert.equal(await page.getByRole('region', { name: 'Parámetros del tablero' }).getByLabel('Periodo por defecto').inputValue(), periodo);
  await shot(page, 'f3-inteligencia');
  ok('tras recargar, los valores persisten');
  console.log('errores de página:', errores.filter((e) => !e.includes('401')).join('\n') || 'ninguno');
} finally { await browser.close(); }
