import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';

// AUD-86 (decisión de David del 2026-10-08), sobre PostgreSQL real con las rutas reales de /api/v1/archivos: la lectura de
// adjuntos de orden_compra admite también «aprobar compras». Solo ver y descargar; subir y retirar siguen con comprar o recibir.
// Un rol con solo aprobar compras ve las evidencias de la OC y las descarga, y no puede subir ni retirar; un rol sin ninguno de
// los permisos de la OC (solo leer inventario) sigue sin verlas. Datos sintéticos.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const PDF = Buffer.from('%PDF-1.4\n% cotizacion de prueba SINTETICA AUD-86\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1');

async function usuarioCon(nombre, permisos) {
  const uid = randomUUID(), rid = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `${nombre} ${sufijo} · SINTÉTICO`]);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rid, `${nombre} ${sufijo}`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rid, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, uid, rid]);
  return sesion(uid);
}

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  S.admin = await sesion('admin');
  S.soloAprueba = await usuarioCon('Solo aprueba compras AUD-86', ['inventario.aprobar_compras']);
  S.soloLee = await usuarioCon('Solo lee inventario AUD-86', ['inventario.leer']);
  S.comprador = await usuarioCon('Compra AUD-86', ['inventario.leer', 'inventario.comprar']);
});
after(async () => {await app.close(); await owner.end();});

const subir = (who, id, nombre = 'cotizacion.pdf') => http.raw(who, {method: 'POST',
  url: `/api/v1/archivos?entidad=orden_compra&id=${id}&nombre=${nombre}&visibilidad=interna`,
  payload: PDF, headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
const listar = (who, id) => http.get(who, `/api/v1/archivos?entidad=orden_compra&id=${id}`);
const descargar = (who, adjunto) => http.raw(who, {method: 'GET', url: `/api/v1/archivos/${adjunto}/contenido`});
const retirar = (who, adjunto) => http.post(who, `/api/v1/archivos/${adjunto}/retiro`, {reason: 'AUD-86 (prueba)'});

async function ocNueva() {
  const prv = await http.post(S.admin, '/api/v1/inventario/proveedores', {code: `PRV86-${randomUUID().slice(0, 8)}`, name: `Proveedor AUD-86 ${sufijo} · EJEMPLO`});
  assert.equal(prv.status, 201, JSON.stringify(prv.body));
  const sku = (await owner.query("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-TORNILLO'", [lab])).rows[0].id;
  const r = await http.post(S.comprador, '/api/v1/inventario/compras/ordenes', {supplier_id: prv.body.supplier_id, warehouse_id: ALMACEN_PRINCIPAL,
    lines: [{sku_id: sku, quantity: '2'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.purchase_order_id;
}

test('AUD-86: quien solo aprueba compras ve y descarga las evidencias de la OC; no puede subir ni retirar', async () => {
  const id = await ocNueva();
  // Quien compra sube la evidencia (como hoy).
  let r = await subir(S.comprador, id);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const adjunto = r.body.attachment_id;

  // Positivo: lista y descarga.
  r = await listar(S.soloAprueba, id);
  assert.deepEqual([r.status, r.body.items?.map(i => i.file_name)], [200, ['cotizacion.pdf']], JSON.stringify(r.body));
  r = await descargar(S.soloAprueba, adjunto);
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'application/pdf');
  assert.match(String(r.body), /AUD-86/);

  // Negativo: subir y retirar siguen con comprar o recibir.
  r = await subir(S.soloAprueba, id, 'otra.pdf');
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO']);
  r = await retirar(S.soloAprueba, adjunto);
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO'], 'lo lee, así que sabe que existe: 403, no 404');
  assert.deepEqual((await listar(S.comprador, id)).body.items.map(i => [i.file_name, i.withdrawn_at]), [['cotizacion.pdf', null]], 'sigue sin retirar');
});

test('AUD-86: sin comprar, costos, recibir ni aprobar compras, las evidencias de la OC siguen fuera de alcance', async () => {
  const id = await ocNueva();
  let r = await subir(S.comprador, id);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const adjunto = r.body.attachment_id;
  assert.equal((await listar(S.soloLee, id)).status, 403);
  assert.equal((await descargar(S.soloLee, adjunto)).status, 404, 'como si no existiera');
  // Quien compra sigue retirándola (como hoy).
  r = await retirar(S.comprador, adjunto);
  assert.deepEqual([r.status, r.body.withdrawn], [200, true], JSON.stringify(r.body));
  // Retirada: quien solo aprueba la ve como retirada al pedir los retirados y ya no la descarga.
  r = await http.get(S.soloAprueba, `/api/v1/archivos?entidad=orden_compra&id=${id}&incluir_retirados=1`);
  assert.equal(r.status, 200);
  assert.ok(r.body.items[0].withdrawn_at);
  assert.equal((await descargar(S.soloAprueba, adjunto)).status, 410);
});
