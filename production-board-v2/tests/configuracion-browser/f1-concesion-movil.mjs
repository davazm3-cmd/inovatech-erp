import assert from 'node:assert/strict';
import { chromium, abrir, irA, sql, DIR } from './pw.mjs';
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
try {
  // 1. Concesión de pagos manuales (componente ya integrado): retirar y volver a conceder, con confirmación del servidor.
  const { page, errores } = await abrir(browser, 'admin-lab');
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  await irA(page, 'Usuarios, roles y permisos');
  const panel = page.getByRole('region', { name: 'Concesión de pagos manuales' });
  const ctx = sql("SELECT id FROM order_contexts WHERE user_id='a0000000-0000-4000-8000-000000000001' AND kind='lab_admin'");
  await panel.getByLabel('Contexto administrativo').selectOption(ctx);
  const fin = sql("SELECT id FROM order_contexts WHERE user_id='a0000000-0000-4000-8000-000000000007' AND kind='lab_admin'");
  const tarjeta = panel.getByTestId(`manual-grant-${fin}`);
  await tarjeta.waitFor();
  const antes = sql(`SELECT count(*) FROM order_context_grants WHERE context_id='${fin}' AND permission='payments.manual.record'`);
  const eventos = Number(sql(`SELECT count(*) FROM manual_payment_grant_events WHERE target_context_id='${fin}'`));
  const accion = antes === '1' ? 'Retirar facultad' : 'Conceder facultad';
  await tarjeta.getByRole('button', { name: accion }).click();
  await panel.getByRole('dialog').getByRole('button', { name: 'Confirmar cambio' }).click();
  await panel.getByText(/Operación .* confirmada/).waitFor();
  assert.equal(sql(`SELECT count(*) FROM order_context_grants WHERE context_id='${fin}' AND permission='payments.manual.record'`), antes === '1' ? '0' : '1');
  assert.equal(Number(sql(`SELECT count(*) FROM manual_payment_grant_events WHERE target_context_id='${fin}'`)), eventos + 1);
  ok(`concesión de pagos manuales: «${accion}» confirmada por el servidor (BD + evento de historial)`);
  const inversa = antes === '1' ? 'Conceder facultad' : 'Retirar facultad';
  await tarjeta.getByRole('button', { name: inversa }).click();
  await panel.getByRole('dialog').getByRole('button', { name: 'Confirmar cambio' }).click();
  await page.waitForFunction(([n, ctxId]) => true, [0, fin]);
  await panel.getByText(/Operación .* confirmada/).waitFor();
  await page.waitForTimeout(500);
  assert.equal(sql(`SELECT count(*) FROM order_context_grants WHERE context_id='${fin}' AND permission='payments.manual.record'`), antes);
  ok('concesión restaurada a su estado inicial');
  await tarjeta.getByRole('button', { name: 'Consultar estado e historial' }).click();
  await panel.getByText(/Historial de/).waitFor();
  ok('historial de la concesión visible');
  console.log('errores de página:', errores.filter((e) => !e.includes('401')).join('\n') || 'ninguno');

  // 2. Vista móvil (390 px): cajón de categorías y contenido.
  const m = await abrir(browser, 'admin-lab', { width: 390, height: 844 });
  await m.page.getByRole('button', { name: 'Configuración', exact: true }).click().catch(async () => {
    // En móvil la pestaña puede quedar fuera de vista: se navega por el desplazamiento del menú de módulos.
    await m.page.getByRole('button', { name: 'Configuración', exact: true }).scrollIntoViewIfNeeded();
    await m.page.getByRole('button', { name: 'Configuración', exact: true }).click();
  });
  await m.page.getByRole('button', { name: 'Categorías', exact: true }).click();
  await m.page.locator('.fixed.inset-0').getByRole('button', { name: 'Precios y segmentos', exact: true }).click();
  await m.page.getByRole('heading', { name: 'Precios y segmentos', level: 2 }).waitFor();
  await m.page.screenshot({ path: `${DIR}/m1-movil.png` });
  ok('móvil: el cajón de categorías navega a «Precios y segmentos»');
} finally { await browser.close(); }
