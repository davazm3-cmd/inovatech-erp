import assert from 'node:assert/strict';
import { chromium, abrir, irA, sql } from './pw.mjs';
const sufijo = Date.now().toString(36).slice(-5);
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
const vigente = (scope) => sql(`SELECT v.revision||' | '||v.payload::text||' | '||v.reason FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='${scope}'`);
const rev = (scope) => Number(sql(`SELECT revision FROM settings_current WHERE scope='${scope}'`));
try {
  const { page, errores } = await abrir(browser, 'admin-lab');
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();

  // 1. Tres ámbitos de una categoría con un solo «Guardar cambios» (un motivo, una versión nueva por ámbito).
  await irA(page, 'Estaciones y rutas');
  const antes = ['produccion.tablero', 'produccion.plazos', 'produccion.restricciones'].map(rev);
  const tablero = page.getByRole('region', { name: 'Reglas del tablero' });
  await tablero.locator('[data-scope]').waitFor();
  const sw = tablero.getByRole('switch', { name: 'Mostrar entregadas en el tablero' });
  const estabaMarcado = (await sw.getAttribute('aria-checked')) === 'true';
  await sw.click();
  const plazos = page.getByRole('region', { name: 'Plazos sugeridos de compromiso' });
  // (Fase 2: la clave es un selector de líneas reales; se cambia el valor de una línea existente.)
  const diasFija = JSON.parse(sql("SELECT v.payload::text FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='produccion.plazos'")).dias_por_linea.fija === 10 ? 11 : 10;
  await plazos.getByLabel('Valor (días) · fija').fill(String(diasFija));
  await plazos.getByLabel('Alta').fill('0.9');
  const restr = page.getByRole('region', { name: 'Cuello de botella y saturación' });
  await restr.getByLabel('Meta de entregas a tiempo (%)').fill('96.5');
  await page.getByText('Tienes cambios sin guardar en 3 secciones').waitFor();
  await page.getByLabel('Motivo del cambio').fill(`Ajuste de producción ${sufijo}`);
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByRole('region', { name: 'Cambios sin guardar' }).waitFor({ state: 'detached' });
  await page.locator('[data-sonner-toast]').getByText('Configuración guardada').first().waitFor();
  const despues = ['produccion.tablero', 'produccion.plazos', 'produccion.restricciones'].map(rev);
  assert.deepEqual(despues, antes.map((r) => r + 1));
  const t = JSON.parse(sql("SELECT v.payload::text FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='produccion.tablero'"));
  const p = JSON.parse(sql("SELECT v.payload::text FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='produccion.plazos'"));
  const r = JSON.parse(sql("SELECT v.payload::text FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='produccion.restricciones'"));
  assert.equal(t.mostrar_entregadas, !estabaMarcado);
  assert.equal(p.dias_por_linea.fija, diasFija);
  assert.equal(p.factor_prioridad.alta, 0.9);
  assert.equal(r.meta_otd, 96.5);
  assert.equal(sql(`SELECT count(DISTINCT scope) FROM settings_versions WHERE reason='Ajuste de producción ${sufijo}'`), '3');
  ok('3 ámbitos guardados con un solo motivo: tablero (interruptor), plazos (registro + grupo) y restricciones (decimal); revisión +1 cada uno');

  // 2. Selector numérico (seguridad.privacidad), entero (finanzas.credito) y selector de texto (laboratorio.operacion).
  await irA(page, 'Seguridad y auditoría');
  await page.getByRole('region', { name: 'Privacidad y datos' }).getByLabel('Retención de historial de órdenes').selectOption('7');
  await page.getByLabel('Motivo del cambio').fill(`Privacidad ${sufijo}`);
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByRole('region', { name: 'Cambios sin guardar' }).waitFor({ state: 'detached' });
  await page.getByText('Configuración guardada').first().waitFor();
  assert.match(vigente('seguridad.privacidad'), /"retencion_anios": 7/);
  ok('seguridad.privacidad: retención de 7 años guardada como número (BD)');
  await irA(page, 'Finanzas y cobranza');
  await page.getByRole('region', { name: 'Política de crédito' }).getByLabel('Días de crédito por defecto').fill('45');
  await page.getByLabel('Motivo del cambio').fill(`Crédito ${sufijo}`);
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByText(/Política de crédito · revisión/).waitFor();
  assert.match(vigente('finanzas.credito'), /"dias_credito_default": 45/);
  ok('finanzas.credito: 45 días (BD)');
  await irA(page, 'Laboratorio');
  await page.getByRole('region', { name: 'Parámetros de operación' }).getByLabel('Inicio de semana').selectOption('domingo');
  await page.getByLabel('Motivo del cambio').fill(`Semana ${sufijo}`);
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByText(/Parámetros de operación · revisión/).waitFor();
  assert.match(vigente('laboratorio.operacion'), /"dia_inicio_semana": "domingo"/);
  ok('laboratorio.operacion: inicio de semana domingo (BD)');
  await page.reload();
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  await irA(page, 'Laboratorio');
  assert.equal(await page.getByRole('region', { name: 'Parámetros de operación' }).getByLabel('Inicio de semana').inputValue(), 'domingo');
  ok('tras recargar, los valores persisten');
  console.log('errores de página:', errores.filter((e) => !e.includes('401')).join('\n') || 'ninguno');
} finally { await browser.close(); }
