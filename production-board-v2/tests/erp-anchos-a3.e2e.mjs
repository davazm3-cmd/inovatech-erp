// Auditoría de UX, A3 (David, 2026-12-05): a 1012 px (y 1144 y 1444) el odontograma de la Captura se escala sin barra de scroll
// horizontal ni piezas cortadas, y el folio y los insignias de Equipos › Mantenimiento no se parten en dos renglones.
// MODIFICA datos (equipo y falla de ejemplo): solo contra base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso uxf2c --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-anchos-a3.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';
import {abrirModulo, abrirVistaEquipos} from './_modulos.mjs';
import {dentistaDeCliente, elegirDentista} from './_selector-dentista.mjs';

const env = process.env;
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME ?? '')) throw new Error('Exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (arnés aislado).');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '') || !env.ERP_OIDC_PORT) throw new Error('Exige la web del arnés (3021–3029) y su OIDC.');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: env.ERP_DB_NAME, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const ANCHOS = [1012, 1144, 1444];
const sufijo = Date.now().toString(36).toUpperCase().slice(-6);
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {
  try {
    await db.query(`UPDATE equipment_blocks SET released_at=clock_timestamp(),released_by=created_by,release_note='fin de la prueba',revision=revision+1
      WHERE released_at IS NULL AND equipment_id IN (SELECT id FROM equipment WHERE code LIKE $1)`, [`A3-${sufijo}`]);
  } finally {await browser?.close(); await db.end();}
});

async function entrar(usuario, ancho, ruta = '/') {
  const context = await browser.newContext({viewport: {width: ancho, height: 900}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}${ruta}`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === String(env.ERP_OIDC_PORT));
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  return {context, page, errores};
}

for (const ancho of ANCHOS) {
  test(`Captura a ${ancho} px: el odontograma se escala sin scroll horizontal y deja 18 y 28 dentro`, {timeout: 180000}, async () => {
    const sel = (await db.query("SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001' LIMIT 1")).rows[0];
    assert.ok(sel, 'contexto de recepción sembrado');
    const {context, page, errores} = await entrar('recepcion', ancho, `/captura/ordenes?context=${sel.context_id}`);
    const opcion = await dentistaDeCliente(db, sel.customer_id);
    await page.getByRole('combobox', {name: /Dentista solicitante/}).waitFor({timeout: 60000});
    // La base del arnés no trae calendario, duplicados ni repetición: el aviso flotante «Antes de empezar» (#349) aparece al
    // centro y tapa el formulario a este ancho. Se cierra con «Entendido», como lo haría quien captura.
    await page.waitForLoadState('networkidle');
    const entendido = page.locator('[data-capture-id="captura.aviso-configuracion.cerrar-01"]');
    if (await entendido.count()) await entendido.click();
    const contexto = page.getByRole('combobox', {name: /Contexto de captura/});
    if (await contexto.count()) await contexto.selectOption(sel.context_id);
    await elegirDentista(page, opcion.nombre, {cliente: opcion.cliente});
    await page.getByRole('radiogroup', {name: 'Tipo del trabajo 1'}).getByRole('radio', {name: 'Fija', exact: true}).check();
    const material = page.getByRole('combobox', {name: 'Material del trabajo 1'});
    await material.selectOption({index: 1});
    const contenedor = page.locator('.captura-simple-odontograma').first();
    await contenedor.waitFor();
    const medidas = await contenedor.evaluate(el => ({sw: el.scrollWidth, cw: el.clientWidth, ov: getComputedStyle(el).overflowX}));
    assert.ok(medidas.sw <= medidas.cw + 1, `sin scroll horizontal (scrollWidth ${medidas.sw} > clientWidth ${medidas.cw})`);
    assert.notEqual(medidas.ov, 'auto');
    const caja = await contenedor.boundingBox();
    for (const pieza of ['18', '28', '38', '48']) {
      const b = await contenedor.locator('.captura-simple-boca button').filter({hasText: new RegExp(`^${pieza}$`)}).boundingBox();
      assert.ok(b, `pieza ${pieza} visible`);
      assert.ok(b.x >= caja.x - 1 && b.x + b.width <= caja.x + caja.width + 1, `pieza ${pieza} dentro del contenedor a ${ancho} px`);
    }
    for (const lado of ['Derecha', 'Izquierda']) {
      const b = await contenedor.locator('.captura-simple-lado').filter({hasText: lado}).boundingBox();
      assert.ok(b.x >= caja.x - 1 && b.x + b.width <= caja.x + caja.width + 1, `«${lado}» dentro del contenedor`);
    }
    // Los clics siguen funcionando con la escala.
    const diente = contenedor.locator('.captura-simple-boca button').filter({hasText: /^18$/});
    await diente.click();
    assert.equal(await diente.getAttribute('aria-pressed'), 'true', 'el clic en 18 lo marca con la escala aplicada');
    const k = await contenedor.locator('.captura-simple-boca').evaluate(el => el.getBoundingClientRect().width / el.offsetWidth);
    assert.ok(k <= 1.001 && (ancho > 1144 || k < 1), `escala ${k} a ${ancho} px`);
    assert.deepEqual(errores, []);
    await context.close();
  });

  test(`Equipos › Mantenimiento a ${ancho} px: folio, estado y tabla en un solo renglón`, {timeout: 180000}, async () => {
    const {context, page, errores} = await entrar('admin-lab', ancho);
    await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
    const code = `A3-${sufijo}`;
    const r = await page.evaluate(async ({code, ancho}) => {
      const s = await (await fetch('/api/v1/session')).json();
      const h = {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token};
      const post = async (path, body) => {const x = await fetch(`/api/v1${path}`, {method: 'POST', headers: {...h, 'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)}); return {status: x.status, body: await x.json().catch(() => null)};};
      const eq = await post('/equipos', {code: `${code}-${ancho}`, name: `Equipo A3 ${ancho} · SINTÉTICO`, type_code: 'fresadora'});
      if (eq.status !== 201) return {eq};
      return {eq, f: await post(`/equipos/${eq.body.equipment_id}/fallas`, {origin: 'falla', severity: 'alta', title: `Falla A3 ${ancho} (SINTÉTICA)`})};
    }, {code, ancho});
    assert.equal(r.eq.status, 201, JSON.stringify(r));
    assert.equal(r.f.status, 201, JSON.stringify(r.f));
    await abrirModulo(page, 'Equipos');
    await abrirVistaEquipos(page, 'mantenimiento');
    const tabla = page.locator('table').first();
    await tabla.locator('tbody tr').first().waitFor();
    const m = await tabla.evaluate(t => {
      const cont = t.parentElement, caja = cont.getBoundingClientRect();
      const renglones = el => {const rg = document.createRange(); rg.selectNodeContents(el); return new Set([...rg.getClientRects()].map(x => Math.round(x.top))).size;};
      const folios = [...t.querySelectorAll('tbody tr td:first-child')].map(td => ({texto: td.textContent, renglones: renglones(td)}));
      const insignias = [...t.querySelectorAll('tbody tr span.rounded-full')].map(s => ({texto: s.textContent, renglones: renglones(s)}));
      return {folios, insignias, desborda: t.scrollWidth > cont.clientWidth + 1, tablaDentro: t.getBoundingClientRect().right <= caja.right + 1};
    });
    assert.ok(m.folios.length > 0 && m.folios.some(f => /^OTM-\d+/.test(f.texto)), `hay folios OTM: ${JSON.stringify(m.folios)}`);
    for (const f of m.folios) assert.equal(f.renglones, 1, `folio ${f.texto} en un solo renglón`);
    for (const i of m.insignias) assert.equal(i.renglones, 1, `insignia ${i.texto} en un solo renglón`);
    assert.equal(m.desborda, false, 'la tabla no desborda su contenedor');
    assert.deepEqual(errores, []);
    await context.close();
  });
}
