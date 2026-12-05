// Fase 3 · resumen lateral con datos reales: secciones cambiadas recientemente (revisión y autor) y últimos cambios de la auditoría.
import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql, abrirPlegable } from './pw.mjs';
import { abrirModulo } from '../_modulos.mjs';
const sufijo = Date.now().toString(36).slice(-5);
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
const humano = (t) => t.charAt(0).toUpperCase() + t.slice(1).replace(/_/g, ' ');
try {
  const { page, errores } = await abrir(browser, 'admin-lab');
  await abrirModulo(page, 'Configuración');
  await irA(page, 'Inteligencia de negocios');
  const tab = page.getByRole('region', { name: 'Parámetros del tablero' });
  await tab.locator('[data-scope]').waitFor();
  const actual = await tab.getByLabel('Semanas base del pronóstico').inputValue();
  await tab.getByLabel('Semanas base del pronóstico').fill(actual === '8' ? '7' : '8');
  await page.getByLabel('Motivo del cambio').fill(`Resumen ${sufijo}`);
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByRole('region', { name: 'Cambios sin guardar' }).waitFor({ state: 'detached' });
  const revision = sql("SELECT revision FROM settings_current WHERE scope='inteligencia.tablero'");
  // SPEC-CONFIGURACION RC-02: «Secciones cambiadas recientemente» y «Últimos cambios» abren cerrados y su lista solo existe abierta.
  assert.equal(await page.getByTestId('cfg-panel-recientes').getAttribute('data-abierto'), 'no', 'cerrado al inicio');
  assert.equal(await page.getByRole('list', { name: 'Secciones cambiadas recientemente' }).count(), 0, 'cerrado: sin lista montada');
  await abrirPlegable(page, 'cfg-panel-recientes');
  const recientes = page.getByRole('list', { name: 'Secciones cambiadas recientemente' });
  await recientes.locator('li').first().getByText(`rev. ${revision}`).waitFor();
  const primero = await recientes.locator('li').first().innerText();
  assert.match(primero, /Parámetros del tablero de Inteligencia/);
  assert.match(primero, /Ana García · Admin SINTÉTICA/);
  ok(`«Secciones cambiadas recientemente» muestra primero Inteligencia · rev. ${revision} con su autor (BD)`);
  const ultima = sql('SELECT action||\' | \'||module FROM audit_entries ORDER BY occurred_at DESC, id DESC LIMIT 1').split(' | ');
  assert.equal(await page.getByTestId('cfg-panel-auditoria').getAttribute('data-abierto'), 'no', 'cerrado al inicio');
  await abrirPlegable(page, 'cfg-panel-auditoria');
  const auditoria = page.getByRole('list', { name: 'Últimos cambios de la auditoría' });
  await page.waitForFunction(([a]) => document.querySelector('[aria-label="Últimos cambios de la auditoría"] li')?.textContent.includes(a), [humano(ultima[0])]);
  const top = await auditoria.locator('li').first().innerText();
  assert.match(top, new RegExp(humano(ultima[0])));
  ok(`«Últimos cambios (auditoría)» muestra primero «${humano(ultima[0])}» del módulo ${ultima[1]} (= último registro de audit_entries)`);
  await auditoria.locator('li').first().getByRole('button').click();
  await page.getByRole('heading', { name: 'Seguridad y auditoría', level: 2 }).waitFor();
  ok('un cambio de la auditoría navega a «Seguridad y auditoría»');
  await shot(page, 'f3-resumen');
  console.log('errores de página:', errores.filter((e) => !e.includes('401')).join('\n') || 'ninguno');
} finally { await browser.close(); }
