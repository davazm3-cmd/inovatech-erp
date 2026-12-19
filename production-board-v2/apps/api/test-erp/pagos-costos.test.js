import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS} from './helpers.js';
import {PAGOS_Y_COSTOS, ROLES} from '../src/semillas/010_base_erp.js';

// DEC-5 (David, 2026-10-05; docs/ERP-PENDIENTES.md §11.23): ver pagos y costos es el rol «Pagos y costos», que el
// administrador del laboratorio da o quita por usuario desde Configuración (comando real asignarRol). De fábrica ninguna cuenta
// sembrada lo tiene (David, 2026-12-08: Recepción ve Órdenes, Logística y Dentistas, no Finanzas ni Inventarios); las pruebas usan un
// usuario sintético con «Atención a clientes» + «Pagos y costos». Incluye aprobar y pagar la nómina, y Coordinación registra el
// destajo sin ver montos.
let app, http, rol, pagador;
const S = {};
const lab = config.labId;
// Cuentas sembradas sin «Pagos y costos». Administración los trae de fábrica desde el 2026-12-18 (David), por su rol y no por este.
const SEMBRADOS = ['recepcion', 'coordinador', 'tecnico', 'calidad', 'almacen', 'logistica', 'finanzas', 'lectura'];
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of [...SEMBRADOS, 'admin']) S[u] = await sesion(u);
  rol = (await owner.query("SELECT id FROM roles WHERE laboratory_id=$1 AND label='Pagos y costos'", [lab])).rows[0]?.id;
  // Usuario sintético con «Pagos y costos» (antes lo tenía la cuenta de Recepción): es el caso que estas pruebas ejercitan.
  pagador = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, pagador, `Atención con pagos · prueba SINTÉTICA ${pagador.slice(0, 6)}`]);
  await owner.query("INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT $1,$2,id FROM roles WHERE laboratory_id=$1 AND label='Atención a clientes'", [lab, pagador]);
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, pagador, rol]);
  S.pagador = await sesion(pagador);
});
after(async () => {await app.close(); await owner.end();});

const estado = async (who, url) => (await http.get(who, url)).status;
// Permisos efectivos de la sesión: los mismos que el servidor evalúa en cada solicitud.
const pagosDe = async who => {
  const caps = new Set((await http.get(who, '/api/v1/session')).body.lab_capabilities);
  return PAGOS_Y_COSTOS.filter(p => caps.has(p));
};
const asignar = (usuario, miembro) => http.post(S.admin, `/api/v1/configuracion/usuarios/${usuario}/roles`, {role_id: rol, miembro});
const PAGOS = ['/api/v1/nomina/periodos', '/api/v1/nomina/pagos', '/api/v1/inventario/valor', '/api/v1/finanzas/inventario/valuacion'];

test('de fábrica: «Pagos y costos» tiene sus permisos y ninguna cuenta sembrada lo tiene (tampoco Recepción); Dirección trae sus permisos y Administración los de ver (sin aprobar ni pagar la nómina)', async () => {
  assert.ok(rol, 'el rol de fábrica existe');
  const permisos = (await owner.query('SELECT permission FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2 ORDER BY permission', [lab, rol])).rows;
  assert.deepEqual(permisos.map(r => r.permission), [...PAGOS_Y_COSTOS].sort());
  // Ningún otro rol sembrado los incluye, salvo Dirección (David, 2026-10-22: «todo» incluye Pagos y costos) y, desde el
  // 2026-12-18, Administración con los de ver (David: «Administración ve todas las funciones del ERP»; no aprueba ni paga la
  // nómina, AUD-23).
  const etiquetas = Object.values(ROLES).map(r => r.label).filter(l => l !== 'Pagos y costos');
  const otros = (await owner.query(`SELECT r.label,rp.permission FROM role_permissions rp JOIN roles r ON (r.laboratory_id,r.id)=(rp.laboratory_id,rp.role_id)
    WHERE rp.laboratory_id=$1 AND r.label=ANY($2::text[]) AND rp.permission=ANY($3::text[])`, [lab, etiquetas, PAGOS_Y_COSTOS])).rows;
  const VER = ['destajo.leer', 'inventario.costos', 'nomina.leer'];
  const traen = {[ROLES.administracion.label]: VER, [ROLES.direccion.label]: [...PAGOS_Y_COSTOS].sort()};
  assert.deepEqual(otros.filter(r => !(r.label in traen)), []);
  for (const [l, esperados] of Object.entries(traen)) assert.deepEqual(otros.filter(r => r.label === l).map(r => r.permission).sort(), esperados, l);
  for (const who of SEMBRADOS) assert.deepEqual(await pagosDe(S[who]), [], who);
  assert.deepEqual((await pagosDe(S.admin)).sort(), VER, 'Administración, por su rol: ver, sin aprobar ni pagar');
  assert.deepEqual(await pagosDe(S.pagador), PAGOS_Y_COSTOS, 'el usuario sintético con el rol sí');
  // Configuración → Usuarios, filtrado por el rol, muestra a quién se le asignó; el rol se puede asignar (no es protegido).
  const con = (await http.get(S.admin, `/api/v1/configuracion/usuarios?rol=${rol}&limit=200`)).body.items.map(u => u.id);
  assert.deepEqual(con.filter(id => Object.values(USERS).includes(id)), []);
  assert.ok(con.includes(pagador), 'Configuración → Usuarios lo lista');
  const definicion = (await http.get(S.admin, '/api/v1/configuracion/roles')).body.items.find(x => x.id === rol);
  assert.equal(definicion.asignable, true);
});

test('quien tiene «Pagos y costos» ve nómina, valuación y destajo con montos (Recepción no; Administración los ve desde el 2026-12-18); Coordinación registra el destajo sin montos', async () => {
  for (const url of [...PAGOS, '/api/v1/destajo/configuracion']) assert.equal(await estado(S.pagador, url), 200, url);
  for (const who of SEMBRADOS) {
    for (const url of PAGOS) assert.equal(await estado(S[who], url), 403, `${who} ${url}`);
  }
  // Administración de fábrica (David, 2026-12-18) entra a nómina, valuación y destajo con montos (sin aprobar ni pagar).
  for (const url of PAGOS) assert.equal(await estado(S.admin, url), 200, `admin ${url}`);
  assert.equal((await http.get(S.admin, '/api/v1/destajo/unidades')).body.montos_visibles, true, 'Administración ve los montos');
  const rec = (await http.get(S.pagador, '/api/v1/destajo/unidades?filtro=pagables')).body;
  assert.equal(rec.montos_visibles, true);
  const unidad = rec.items.find(x => x.destajo.estimado !== null);
  assert.ok(unidad, 'hay destajo pagable con estimado');
  const d = (await http.get(S.pagador, `/api/v1/destajo/unidades/${unidad.unit_id}`)).body;
  const pagables = d.visitas.map(v => v.participacion?.calculo).filter(k => k?.resultado === 'pagable');
  assert.ok(pagables.length > 0 && pagables.every(k => k.lineas.every(l => l.monto !== null)), 'quien tiene el rol ve los montos por persona');
  assert.equal(d.puede_registrar, false, 'quien ve pagos no registra: el destajo lo registra Coordinación');
  for (const who of ['coordinador']) {
    const lista = (await http.get(S[who], '/api/v1/destajo/unidades')).body;
    assert.equal(lista.montos_visibles, false, who);
    assert.equal(lista.resumen.estimado_total, null, who);
    // PRU-12: la lista trae unidades y alguna con personas; si no, «sin montos» no probaría nada.
    assert.ok(lista.items.length > 0 && lista.items.some(x => x.destajo.por_persona.length > 0), `${who}: lista con personas`);
    assert.ok(lista.items.every(x => x.destajo.estimado === null && x.destajo.por_persona.every(p => p.monto === null)), `${who}: lista sin montos`);
    const det = (await http.get(S[who], `/api/v1/destajo/unidades/${unidad.unit_id}`)).body;
    assert.deepEqual([det.montos_visibles, det.puede_registrar], [false, true], who);
    const calculos = det.visitas.filter(v => v.participacion?.calculo).map(v => v.participacion.calculo);
    assert.ok(calculos.length > 0 && calculos.some(k => k.lineas.length > 0), `${who}: detalle con líneas por persona`);
    assert.ok(calculos.every(k => k.tarifa === null && k.monto_estacion === null && k.lineas.every(l => l.monto === null && l.bruto === null)), `${who}: detalle sin montos`);
    // Las personas que generan pago sí se ven (para registrar), sin su importe.
    assert.ok(calculos.some(k => k.lineas.length > 0));
  }
  for (const who of ['tecnico', 'calidad', 'almacen', 'logistica', 'finanzas', 'lectura']) assert.equal(await estado(S[who], '/api/v1/destajo/unidades'), 403, who);
  // Finanzas, que de fábrica ya no lee Destajo, sigue nombrando las líneas en sus estimaciones (catálogo sin importes).
  assert.equal(await estado(S.finanzas, '/api/v1/produccion/lineas'), 200);
  // Inteligencia: sin «Pagos y costos», la productividad por persona se restringe y lo dice.
  const bi = (await http.get(S.coordinador, '/api/v1/inteligencia/productividad?periodo=90d')).body;
  assert.equal(bi.por_persona.estado, 'restringido');
  assert.match(bi.por_persona.detalle, /«Pagos y costos»/);
});

test('el administrador da «Pagos y costos» a un supervisor de estación y se lo quita a quien lo tenía; aplica en la sesión abierta', async () => {
  // Supervisor de estación sintético (rol Técnico de producción).
  const id = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, id, `Supervisor de escaneo · prueba SINTÉTICA ${id.slice(0, 6)}`]);
  await owner.query("INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT $1,$2,id FROM roles WHERE laboratory_id=$1 AND label='Técnico de producción'", [lab, id]);
  const sup = await sesion(id);
  assert.equal(await estado(sup, '/api/v1/nomina/periodos'), 403);
  try {
    let r = await asignar(id, true);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.changed, true);
    // Sin volver a iniciar sesión: los permisos se leen en cada solicitud.
    assert.deepEqual(await pagosDe(sup), PAGOS_Y_COSTOS);
    for (const url of PAGOS) assert.equal(await estado(sup, url), 200, url);
    assert.equal((await http.get(sup, '/api/v1/destajo/unidades')).body.montos_visibles, true);
    // Queda registrado quién hizo el cambio.
    const op = (await owner.query('SELECT actor_id,command FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, r.body.operation_id])).rows;
    assert.deepEqual(op, [{actor_id: USERS.admin, command: 'asignarRol'}]);

    r = await asignar(pagador, false);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(await pagosDe(S.pagador), []);
    for (const url of [...PAGOS, '/api/v1/destajo/unidades']) assert.equal(await estado(S.pagador, url), 403, url);
    // Conserva lo suyo (órdenes y clientes).
    assert.equal(await estado(S.pagador, '/api/v1/tablero/ordenes'), 200);
    // Nadie cambia sus propios roles: si la cuenta de Administración debe ver pagos, se lo da otro administrador.
    r = await asignar(USERS.admin, true);
    assert.deepEqual([r.status, r.body.code], [403, 'AUTOMODIFICACION_NO_PERMITIDA']);
  } finally {
    await asignar(pagador, true);
    await asignar(id, false);
  }
  assert.deepEqual(await pagosDe(S.pagador), PAGOS_Y_COSTOS, 'lo recupera');
  assert.deepEqual(await pagosDe(sup), []);
});

test('Recepción (David, 2026-12-08): ve Órdenes, Logística y Dentistas; ningún permiso que abra Finanzas, Inventarios ni Producción', async () => {
  const caps = new Set((await http.get(S.recepcion, '/api/v1/session')).body.lab_capabilities);
  // Lecturas que abren cada módulo en el menú (apps/web/src/lib/orderConfig.js, MODULES) y que Recepción no debe tener.
  const noDebe = ['produccion.leer', 'calidad.leer', 'inventario.leer', 'inventario.costos', 'inventario.comprar', 'inventario.aprobar_compras',
    'equipos.leer', 'finanzas.leer', 'nomina.leer', 'destajo.leer', 'inteligencia.leer', 'configuracion.leer', 'configuracion.usuarios'];
  assert.deepEqual(noDebe.filter(p => caps.has(p)), []);
  assert.ok(['ordenes.leer', 'logistica.leer', 'dentistas.leer'].every(p => caps.has(p)), [...caps].join(','));
  assert.deepEqual(await pagosDe(S.recepcion), []);
  for (const url of [...PAGOS, '/api/v1/destajo/unidades']) assert.equal(await estado(S.recepcion, url), 403, url);
  assert.equal(await estado(S.recepcion, '/api/v1/tablero/ordenes'), 200);
  // Cancelar (David, 2026-12-08, ACC-01) le abre la lista «sin avance» (herramienta para decidir qué cancelar): sin columnas de costo y sin
  // abrirle Inventarios; el ajuste inventario.reservas lo puede leer pero no escribir.
  const sinAvance = await http.get(S.recepcion, '/api/v1/tablero/ordenes/sin-avance');
  assert.equal(sinAvance.status, 200, JSON.stringify(sinAvance.body));
  assert.equal(sinAvance.body.can_cancel, true);
  assert.deepEqual(JSON.stringify(sinAvance.body).match(/"[a-z_]*(cost|precio|price|amount|importe|valor)[a-z_]*"/gi) ?? [], []);
  assert.ok(!caps.has('inventario.leer') && !caps.has('inventario.configurar') && !caps.has('configuracion.gestionar'));
  const ajuste = await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.reservas');
  const escritura = await http.post(S.recepcion, '/api/v1/configuracion/ajustes/inventario.reservas', {expected_revision: ajuste.body.revision, payload: {dias_sin_avance: 30}, reason: 'Prueba SINTÉTICA'});
  assert.equal(escritura.status, 403, JSON.stringify(escritura.body));
});
