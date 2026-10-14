import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner} from './helpers.js';
import {cotizarCaptura} from '../src/dominio/captura-cotizacion.js';

// Sondas financieras independientes de SPEC §7.0; no importar ni copiar calc-spec.
// No acreditan la transformación clínica de los 70 casos ni las 44 sondas completas.
after(() => owner.end());
const line = (changes = {}) => ({id: 'l1', concepto_id: 'c1', concepto_revision: '1',
  clase: 'principal', unidad: 'pieza', cantidad: '2', precio_lista: '450.00',
  precio_especial: null, sin_cargo: false, referencias: {lista_id: 'lista', lista_revision: '1'}, ...changes});
const input = () => ({politicas: {precios: {precio_por_segmento: true, revision: '1'},
  descuento_dentista: {activo: false, aplica_sobre_precio_especial: false, tope_pct: '100', revision: '1'}},
  dentista: {id: 'd1', descuento_pct: null}, segmento: null,
  trabajos: [{id: 'w1', revision: '1', tipo: 'fija', urgente: true, urgencia_pct: '30', lineas: [line()]}]});
const quote = i => cotizarCaptura(owner, i);
const rejects = (i, code) => assert.rejects(quote(i), e => e.code === code);
const segment = changes => ({id: 's1', revision: '7', activo: true, pct: '10', paso: 'decena',
  alcance: ['fija/principal'], excepciones: [], ...changes});

test('§7.0 / S05, S43: recargo al final, textual, sin alterar entrada', async () => {
  const i = input(), before = structuredClone(i), r = await quote(i);
  assert.deepEqual([r.subtotal, r.recargo, r.total], ['900.00', '270.00', '1170.00']);
  assert.deepEqual(i, before);
  i.trabajos[0].urgencia_pct = '30.5';
  assert.equal((await quote(i)).total, '1174.50');
  i.trabajos[0].urgencia_pct = null;
  const pending = await quote(i);
  assert.equal(pending.total, null);
  assert.equal(pending.pendientes[0].codigo, 'URGENCIA_SIN_PORCENTAJE');
});
test('R130: porcentajes urgencia0/100 admitidos; >100/más2dec no se recortan', async () => {
  const i = input();
  for (const [pct, total] of [['0', '900.00'], ['100', '1800.00']]) {
    i.trabajos[0].urgencia_pct = pct;
    assert.equal((await quote(i)).total, total);
  }
  for (const pct of ['100.01', '30.125', '101', '-1', 30]) {
    i.trabajos[0].urgencia_pct = pct;
    await rejects(i, 'FORMATO_INVALIDO');
  }
  i.trabajos[0].urgente = false; i.trabajos[0].urgencia_pct = '0';
  await rejects(i, 'URGENCIA_NO_MARCADA');
});
test('R111 / S31: ambas políticas y todos sus campos son explícitos', async () => {
  for (const key of ['precios', 'descuento_dentista']) {
    const i = input(); delete i.politicas[key]; await rejects(i, 'CONFIGURACION_PENDIENTE');
  }
  const i = input(); delete i.politicas.precios.precio_por_segmento;
  await rejects(i, 'CONFIGURACION_PENDIENTE');
});
test('R96 / S07: segmento redondea por paso antes de multiplicar', async () => {
  for (const [paso, price] of [['centavo', '405.00'], ['peso', '405.00'], ['decena', '410.00']]) {
    const i = input(); i.segmento = segment({paso});
    const r = await quote(i);
    assert.equal(r.trabajos[0].lineas[0].precio_unitario, price);
    assert.equal(r.trabajos[0].lineas[0].origen_referencias.segmento_revision, '7');
  }
  const i = input(); i.segmento = segment({paso: 'peso'});
  i.trabajos[0].lineas[0].precio_lista = '4.35'; i.segmento.pct = '50';
  assert.equal((await quote(i)).trabajos[0].lineas[0].precio_unitario, '2.00');
});
test('R97–99 / S11–13: precio especial por línea, excepción fuera alcance, segmento inactivo', async () => {
  const i = input(); i.segmento = segment({excepciones: [{concepto_id: 'c2', precio: '350.00'}]});
  i.trabajos[0].lineas = [line({precio_especial: '850.00'}),
    line({id: 'l2', concepto_id: 'c2', clase: 'extra', cantidad: '1', precio_lista: '400.00'})];
  const r = await quote(i);
  assert.deepEqual(r.trabajos[0].lineas.map(l => [l.precio_unitario, l.origen]),
    [['850.00', 'especial'], ['350.00', 'segmento (excepción)']]);
  i.segmento.activo = false;
  assert.equal((await quote(i)).trabajos[0].lineas[1].precio_unitario, '400.00');
});
test('R96: línea fuera alcance y política apagada usan lista', async () => {
  const i = input(); i.segmento = segment({alcance: []});
  assert.equal((await quote(i)).total, '1170.00');
  i.segmento.alcance = ['fija/principal']; i.politicas.precios.precio_por_segmento = false;
  assert.equal((await quote(i)).total, '1170.00');
});
test('S01–03: sin precio nunca equivale0; sin cargo explícito exige motivo', async () => {
  const i = input(); i.trabajos[0].lineas[0].precio_lista = null;
  let r = await quote(i); assert.equal(r.total, null);
  assert.equal(r.trabajos[0].lineas[0].neto, null);
  i.trabajos[0].lineas[0].precio_lista = '0.00';
  assert.equal((await quote(i)).total, null);
  i.trabajos[0].lineas[0].sin_cargo = true;
  await rejects(i, 'MOTIVO_REQUERIDO');
  i.trabajos[0].lineas[0].motivo_sin_cargo = 'Ensayo autorizado';
  r = await quote(i); assert.equal(r.total, '0.00');
});
test('R-220: motivo de sin cargo acepta 500 puntos de código y rechaza 501 sin recortar', async () => {
  const i = input();
  i.trabajos[0].lineas[0].sin_cargo = true;
  i.trabajos[0].lineas[0].motivo_sin_cargo = '😀'.repeat(500);
  assert.equal((await quote(i)).trabajos[0].lineas[0].motivo_sin_cargo, i.trabajos[0].lineas[0].motivo_sin_cargo);
  i.trabajos[0].lineas[0].motivo_sin_cargo += 'x';
  await assert.rejects(quote(i), e => e.code === 'TEXTO_DEMASIADO_LARGO' && e.status === 400 && /501/.test(e.message));
});
test('R104/105 / S08–09: monto XOR pct, descuento mayor rechaza sin piso0', async () => {
  const i = input(); i.trabajos[0].lineas[0].descuento = {pct: '10', motivo: 'Ensayo'};
  assert.equal((await quote(i)).total, '1053.00');
  i.trabajos[0].lineas[0].descuento.monto = '20.00';
  await rejects(i, 'DESCUENTO_DOBLE');
  i.trabajos[0].lineas[0].descuento = {monto: '901.00', motivo: 'Ensayo'};
  await rejects(i, 'DESCUENTO_MAYOR_QUE_LINEA');
});
test('§7.0: repetición → descuento → ajuste → dentista → urgencia', async () => {
  const i = input(); i.trabajos[0].lineas = [line({cantidad: '1', precio_lista: '100.00',
    repeticion: {trato: 'descuento', pct: '20', motivo: 'Ensayo'},
    descuento: {pct: '10', motivo: 'Ensayo'}, ajustes: [{monto: '8.00', signo: 'mas', motivo: 'Ensayo'}]})];
  i.politicas.descuento_dentista.activo = true; i.dentista.descuento_pct = '10';
  i.trabajos[0].urgencia_pct = '20';
  const r = await quote(i), l = r.trabajos[0].lineas[0];
  assert.deepEqual([l.importe, l.trato_repeticion, l.descuento, l.ajuste, l.neto], ['100.00', '20.00', '8.00', '8.00', '80.00']);
  assert.deepEqual([r.descuento_dentista, r.recargo, r.total], ['8.00', '14.40', '86.40']);
});
test('R110 / S10: porcentajes positivos mitadarriba antes de restar/sumar', async () => {
  const i = input(); i.trabajos[0].urgente = false; i.trabajos[0].urgencia_pct = null;
  i.trabajos[0].lineas = [line({cantidad: '1', precio_lista: '55.00', descuento: {pct: '7.3', motivo: 'Ensayo'}})];
  assert.equal((await quote(i)).total, '50.98');
  i.trabajos[0].lineas[0].precio_lista = '4.35'; i.trabajos[0].lineas[0].descuento = null;
  i.trabajos[0].urgente = true; i.trabajos[0].urgencia_pct = '50';
  assert.deepEqual([(await quote(i)).recargo, (await quote(i)).total], ['2.18', '6.53']);
});
test('R107 / S32: dentista excluye especiales según configuración', async () => {
  const i = input(); i.politicas.descuento_dentista.activo = true; i.dentista.descuento_pct = '10';
  i.trabajos[0].urgente = false; i.trabajos[0].urgencia_pct = null;
  i.trabajos[0].lineas = [line({cantidad: '1', precio_especial: '850.00'}), line({id: 'l2', cantidad: '1'})];
  assert.equal((await quote(i)).descuento_dentista, '45.00');
  i.politicas.descuento_dentista.aplica_sobre_precio_especial = true;
  assert.equal((await quote(i)).descuento_dentista, '130.00');
  i.politicas.descuento_dentista.tope_pct = '5'; await rejects(i, 'DESCUENTO_FUERA_DE_RANGO');
});
test('R235 / S41/44: heredado se quita por identidad; caída precio no recorta', async () => {
  const i = input(), l = i.trabajos[0].lineas[0];
  l.descuento_heredado = {objetivo: {id: 'l1', concepto_id: 'anterior'}, monto: '1000.00', motivo: 'Ensayo'};
  const r = await quote(i); assert.equal(r.total, '1170.00'); assert.equal(r.avisos[0].codigo, 'DESCUENTO_RETIRADO');
  l.descuento_heredado.objetivo.concepto_id = 'c1';
  await rejects(i, 'DESCUENTO_MAYOR_QUE_LINEA');
});
test('R108 / S27: urgencia y redondeo por trabajo, suma exacta sin redondeo final', async () => {
  const i = input(); i.trabajos[0].lineas = [line({cantidad: '1', precio_lista: '2100.00'})];
  i.trabajos.push({id: 'w2', tipo: 'fija', urgente: false, urgencia_pct: null,
    lineas: [line({cantidad: '1', precio_lista: '1700.00'})]});
  const r = await quote(i);
  assert.deepEqual(r.trabajos.map(w => w.recargo), ['630.00', '0.00']);
  assert.equal(r.total, '4430.00');
});
test('R92/93/110: rechaza dinero numérico/cantidad noentera/incluido', async () => {
  for (const change of [{precio_lista: 450}, {cantidad: '1.5'}, {cantidad: '0'}, {unidad: 'incluido'}]) {
    const i = input(); Object.assign(i.trabajos[0].lineas[0], change);
    await assert.rejects(quote(i), e => ['FORMATO_INVALIDO', 'DATOS_INVALIDOS', 'INCLUIDO_NO_COTIZABLE'].includes(e.code));
  }
});
test('R114: conserva metadatos explícitos, sin propagar campos libres', async () => {
  const i = input(); i.cliente = {id: 'cliente', revision: '4'};
  Object.assign(i.trabajos[0].lineas[0], {material_id: 'm', material_revision: '3',
    celda_id: 'celda', celda_revision: '5', clave_precio: 'pilar', dato_no_permitido: 'no propagar',
    descuento: {pct: '10', motivo: 'Ensayo', actor_id: 'actor', revision: '2', secreto: 'no propagar'},
    repeticion: {trato: 'completo', motivo: 'Ensayo repetición', actor_id: 'autor', revision: '6', original_id: 'original'},
    ajustes: [{monto: '1.00', signo: 'mas', motivo: 'Ensayo ajuste', actor_id: 'ajustador', revision: '8'}]});
  i.trabajos[0].lineas[0].referencias.dato_no_permitido = 'no propagar';
  const l = (await quote(i)).trabajos[0].lineas[0];
  assert.deepEqual([l.unidad, l.clave_precio, l.material_id, l.material_revision, l.celda_id, l.celda_revision],
    ['pieza', 'pilar', 'm', '3', 'celda', '5']);
  assert.equal(l.descuento_aplicado.actor_id, 'actor');
  assert.equal(l.descuento_aplicado.revision, '2');
  assert.equal(l.trato_aplicado.original_id, 'original');
  assert.equal(l.ajustes_aplicados[0].motivo, 'Ensayo ajuste');
  assert.equal(l.origen_referencias.cliente_revision, '4');
  assert.equal(l.dato_no_permitido, undefined);
  assert.equal(l.descuento_aplicado.secreto, undefined);
  assert.equal(l.origen_referencias.dato_no_permitido, undefined);
});
test('R91: unidad cerrada de§5.5; no libre, celda sin resolver ni texto ausente', async () => {
  for (const unidad of ['pieza', 'unidad_puente', 'papel_puente', 'arcada', 'aparato', 'protesis', 'gancho', 'cantidad']) {
    const i = input(); i.trabajos[0].lineas[0].unidad = unidad;
    assert.equal((await quote(i)).trabajos[0].lineas[0].unidad, unidad);
  }
  for (const unidad of ['libre', 'celda', '', undefined]) {
    const i = input(); i.trabajos[0].lineas[0].unidad = unidad; await rejects(i, 'DATOS_INVALIDOS');
  }
});
test('R102: trabajo sin precio no exhibe total parcial; otros conservan su cotización', async () => {
  const i = input(); i.trabajos[0].lineas.push(line({id: 'l2', precio_lista: null}));
  i.trabajos.push({id: 'w2', tipo: 'fija', urgente: false, urgencia_pct: null, lineas: [line({cantidad: '1'})]});
  const r = await quote(i);
  assert.equal(r.total, null);
  assert.deepEqual(r.trabajos.map(w => [w.estado, w.total]), [['sin_cotizar', null], ['cotizada', '450.00']]);
  assert.equal(r.trabajos[0].lineas[1].precio_unitario, null);
  assert.equal(r.trabajos[0].lineas[1].importe, null);
});
test('R130: trabajo urgente sin porcentaje no exhibe total aparentemente completo', async () => {
  const i = input(); i.trabajos[0].urgencia_pct = null;
  i.trabajos.push({id: 'w2', tipo: 'fija', urgente: false, urgencia_pct: null, lineas: [line({cantidad: '1'})]});
  const r = await quote(i);
  assert.equal(r.trabajos[0].total, null); assert.equal(r.trabajos[0].recargo, null);
  assert.equal(r.trabajos[1].total, '450.00'); assert.equal(r.total, null);
});
test('R103: sin_cargo es booleano; cero sin marca no se presenta como precio0', async () => {
  for (const sin_cargo of ['true', 1, null, undefined]) {
    const i = input(); i.trabajos[0].lineas[0].sin_cargo = sin_cargo; await rejects(i, 'DATOS_INVALIDOS');
  }
  const i = input(); i.trabajos[0].lineas[0].precio_lista = '0.00';
  const l = (await quote(i)).trabajos[0].lineas[0];
  assert.deepEqual([l.estado, l.precio_unitario, l.importe, l.neto, l.sin_cargo], ['sin_precio', null, null, null, false]);
  i.trabajos[0].lineas[0].sin_cargo = true;
  i.trabajos[0].lineas[0].motivo_sin_cargo = 'Ensayo';
  assert.equal((await quote(i)).trabajos[0].lineas[0].estado, 'sin_cargo');
});
test('R110: desbordes numeric(14,2) son rechazo determinista, no errorSQL503', async () => {
  const i = input(); i.trabajos[0].lineas[0].precio_lista = '999999999999.99';
  await assert.rejects(quote(i), e => e.code === 'DATOS_INVALIDOS' && e.status === 422);
  i.trabajos[0].lineas[0].cantidad = '1';
  await assert.rejects(quote(i), e => e.code === 'DATOS_INVALIDOS' && e.status === 422);
  i.trabajos[0].urgente = false; i.trabajos[0].urgencia_pct = null;
  i.trabajos[0].lineas = [line({cantidad: '1', precio_lista: '600000000000.00'}),
    line({id: 'l2', cantidad: '1', precio_lista: '600000000000.00'})];
  await assert.rejects(quote(i), e => e.code === 'DATOS_INVALIDOS' && e.status === 422);
});
test('R96/111: segmento presente requiere activo booleano, sin suponer política', async () => {
  for (const activo of ['false', 'true', null, undefined]) {
    const i = input(); i.segmento = segment({activo});
    await assert.rejects(quote(i), e => e.code === 'CONFIGURACION_PENDIENTE' && e.status === 409);
  }
});
test('R111/203: trato de repetición con descuento exige porcentaje configurado', async () => {
  for (const pct of [null, undefined]) {
    const i = input();
    i.trabajos[0].lineas[0].repeticion = {trato: 'descuento', pct, motivo: 'Ensayo'};
    await assert.rejects(quote(i), e => e.code === 'CONFIGURACION_PENDIENTE' && e.status === 409);
  }
});

test('R108: una línea sin precio deja subtotal y bases del trabajo desconocidos',async()=>{
 const i=input();i.trabajos[0].lineas.push(line({id:'sin-precio',concepto_id:'c2',precio_lista:null}));
 const r=await quote(i),w=r.trabajos[0];
 assert.equal(w.subtotal,null);assert.equal(w.descuento_dentista_base,null);
 assert.equal(w.descuento_dentista,null);assert.equal(w.base_recargo,null);
 assert.equal(w.recargo,null);assert.equal(w.total,null);
 assert.equal(w.lineas[0].neto,'900.00');assert.equal(w.lineas[1].neto,null);
 assert.equal(r.total,null);
});

test('R76: celda inactiva no fabrica cantidad, precio ni bases',async()=>{
 const i=input();i.trabajos[0].urgente=false;i.trabajos[0].urgencia_pct=null;
 i.trabajos[0].lineas=[line({unidad:'celda',cantidad:null,pending:'CELDA_INACTIVA',precio_lista:null,clave_precio:'unilateral_1_3'})];
 const r=await quote(i),w=r.trabajos[0];
 assert.equal(r.total,null);assert.equal(w.subtotal,null);assert.equal(w.lineas[0].cantidad,null);
 assert.equal(w.lineas[0].precio_unitario,null);assert.equal(w.lineas[0].neto,null);
 assert.ok(r.pendientes.some(p=>p.codigo==='CELDA_INACTIVA'));
 await rejects({...i,trabajos:[{...i.trabajos[0],lineas:[{...i.trabajos[0].lineas[0],pending:null}]}]},'DATOS_INVALIDOS');
});
test('R93: trabajo sólo incluido conserva anotaciones sin inventar líneas con precio cero',async()=>{
 const i=input();i.trabajos[0].urgente=false;i.trabajos[0].urgencia_pct=null;i.trabajos[0].lineas=[];
 const included={concepto_id:'extra-incluido',concepto_revision:'1',unidad:'incluido',nombre:'Extra incluido SINTÉTICO',work_line_key:'line-incluida'};
 i.trabajos[0].incluidas=[included];
 const r=await quote(i);assert.equal(r.total,'0.00');assert.equal(r.estado,'cotizada');
 assert.deepEqual(r.trabajos[0].lineas,[]);assert.deepEqual(r.trabajos[0].incluidas,[included]);
 const empty=input();empty.trabajos[0].lineas=[];await rejects(empty,'DATOS_INVALIDOS');
});

test('R95: precio guardado de concepto inactivo no recibe nuevamente el descuento de segmento',async()=>{
 const i=input();i.trabajos[0].urgente=false;i.trabajos[0].urgencia_pct=null;i.segmento=segment({pct:'20',paso:'centavo'});
 i.trabajos[0].lineas[0].precio_conservado={precio:'405.00',origen:'segmento (regla)',quote_revision:'3',referencias:{lista_id:'lista-original',segmento_revision:'7',politica_precios_revision:'1',precio_lista:'450.00',pct:'10',paso:'centavo'}};
 i.trabajos[0].lineas[0].precio_lista='600.00';
 const r=await quote(i),l=r.trabajos[0].lineas[0];assert.equal(l.precio_unitario,'405.00');assert.equal(l.neto,'810.00');assert.equal(r.total,'810.00');
 assert.equal(l.carried_from_quote_revision,'3');assert.equal(l.origen,'segmento (regla)');assert.equal(l.origen_referencias.segmento_revision,'7');assert.equal(l.origen_referencias.pct,'10');
});
test('R95/R107: origen especial conservado sigue excluido del descuento del dentista',async()=>{
 const i=input();i.trabajos[0].urgente=false;i.trabajos[0].urgencia_pct=null;i.dentista.descuento_pct='10';i.politicas.descuento_dentista.activo=true;
 i.trabajos[0].lineas[0].precio_conservado={precio:'100.00',origen:'especial',quote_revision:'1',referencias:{precio_especial_revision:'9'}};
 const r=await quote(i);assert.equal(r.total,'200.00');assert.equal(r.trabajos[0].descuento_dentista,'0.00');
});
