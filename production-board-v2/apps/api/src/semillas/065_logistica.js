import {randomUUID} from 'node:crypto';
import {sid, operacion, ajuste} from './_util.js';

// Semilla SINTÉTICA de Logística (perfil erp, primera inicialización). Todo es EJEMPLO: celdas, receta de empaque,
// capacidad de ruta, ventanas, tránsito por zona y umbrales vienen del prototipo y se confirman en Configuración.
// Los hechos de ejemplo (envío, ruta, recolecciones, efectivo en custodia) se escriben como los escribirían los
// comandos y se apoyan en las órdenes de la semilla 040 (o21 lista en Entrega; o22 queda lista para consolidar).
const LOGISTICA = 'a0000000-0000-4000-8000-000000000006';
const FINANZAS = 'a0000000-0000-4000-8000-000000000007';
const H = 3600000;

export async function sembrar(c, config) {
  const lab = config.labId;
  const iso = ms => new Date(ms).toISOString();
  const now = Date.now();
  const today = (await c.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
  const yesterday = (await c.query('SELECT ($1::date-1)::text AS d', [today])).rows[0].d;

  // 1. El permiso logistica.leer de Finanzas (confirmar el efectivo desde Logística → Caja) vive en la propuesta de roles
  //    de 010_base_erp.js.

  // 2. Configuración de EJEMPLO (valores del prototipo).
  await ajuste(c, config, 'logistica.empaque', {exigir_numero_sello: false, receta: [
    {id: 'caja-rigida', etiqueta: 'Caja rígida con espuma', obligatorio: true}, {id: 'bolsa-sellada', etiqueta: 'Bolsa sellada anti-humedad', obligatorio: true},
    {id: 'etiqueta', etiqueta: 'Etiqueta con folio y destino', obligatorio: true}, {id: 'foto-contenido', etiqueta: 'Fotografía de contenido', obligatorio: false},
    {id: 'sello-seguridad', etiqueta: 'Sello de seguridad numerado', obligatorio: true}]});
  await ajuste(c, config, 'logistica.despacho', {consolidar_por_ruta: true, capacidad_bultos_ruta: 6, exceder_capacidad: 'bloquear',
    exigir_ubicacion_antes_de_ruta: true, ventana_preferida: 'am', ventanas: [{id: 'manana', etiqueta: 'Mañana', inicio: '09:00', fin: '11:00'},
      {id: 'mediodia', etiqueta: 'Mediodía', inicio: '13:00', fin: '15:00'}, {id: 'tarde', etiqueta: 'Tarde', inicio: '16:00', fin: '18:00'}]});
  await ajuste(c, config, 'logistica.entrega', {exigir_evidencia: true, permitir_entrega_parcial: true});
  await ajuste(c, config, 'logistica.alertas', {horas_bulto_sin_ubicar: 4, horas_en_ruta_sin_acuse: 8, horas_efectivo_en_custodia: 24,
    horas_riesgo_entrega: 6, dias_recoleccion_sin_vincular: 1});
  await ajuste(c, config, 'logistica.transito', {minutos_por_zona: {norte: 95, centro: 40, sur: 120}, minutos_por_defecto: 60});

  // 3. Catálogo técnico de tipos de incidencia (del prototipo) y reglas de aviso (correo: solo preferencia).
  let ord = 0;
  for (const [code, label] of [['ausencia', 'Ausencia del receptor'], ['direccion', 'Dirección no localizada'], ['rechazo', 'Rechazo de bulto'],
    ['danado', 'Bulto dañado'], ['cobro', 'Cobro no realizado'], ['otro', 'Otra']]) {
    await c.query('INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,ordinal) VALUES($1,$2,$3,$4,$5,$6)',
      [lab, sid(`catalogo:incidencias_logistica:${code}`), 'incidencias_logistica', code, label, ord += 10]);
  }
  for (const [kind, audience] of [['logistica.incidencia', 'logistica.leer'], ['logistica.devolucion', 'logistica.leer'], ['logistica.entrega_atrasada', 'logistica.leer'],
    ['logistica.bulto_sin_custodio', 'logistica.leer'], ['logistica.bulto_sin_acuse', 'logistica.leer'], ['logistica.recoleccion_sin_vincular', 'logistica.leer'],
    ['logistica.efectivo_sin_entregar', 'logistica.caja'], ['logistica.caja_diferencia', 'logistica.caja'], ['logistica.efectivo_por_recibir', 'finanzas.cobranza'],
    ['logistica.ruta_publicada', 'logistica.operar']]) {
    await c.query('INSERT INTO notification_rules(laboratory_id,kind,panel,email,audience_permission) VALUES($1,$2,true,false,$3) ON CONFLICT DO NOTHING', [lab, kind, audience]);
  }

  // 4. Celdas del almacén de salida (2 pasillos × 8, una por bulto). A-06 y B-04 bloqueadas de ejemplo.
  for (const aisle of ['A', 'B']) {
    for (let i = 1; i <= 8; i++) {
      const code = `${aisle}-0${i}`;
      const blocked = code === 'A-06' || code === 'B-04';
      await c.query('INSERT INTO logistics_cells(laboratory_id,id,code,capacity,blocked,block_reason) VALUES($1,$2,$3,1,$4,$5)',
        [lab, sid(`celda:${code}`), code, blocked, blocked ? 'Anaquel en mantenimiento (ejemplo)' : null]);
    }
  }

  const staff = Object.fromEntries((await c.query("SELECT employee_code,id FROM staff_members WHERE laboratory_id=$1 AND employee_code LIKE 'MEN-%'", [lab])).rows
    .map(r => [r.employee_code, r.id]));
  const custodia = async (packageId, seq, ms, type, custodian, extra = {}) => c.query(`INSERT INTO logistics_custody_events(laboratory_id,id,package_id,seq,type,custodian_kind,
    custodian_staff_id,cell_id,route_id,detail,actor_id,at,data) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [lab, randomUUID(), packageId, seq, type, custodian,
    extra.staff ?? null, extra.cell ?? null, extra.route ?? null, extra.detail ?? null, LOGISTICA, iso(ms), extra.data ?? {}]);
  const evento = (orderId, ms, type, title) => c.query(`INSERT INTO order_events(laboratory_id,id,order_id,at,actor_id,type,title) VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [lab, randomUUID(), orderId, iso(ms), LOGISTICA, type, title]);

  // 5. Envío de ejemplo para la orden o21 (UP lista en Entrega): bulto sellado y ubicado en A-02, ruta publicada hoy.
  const unit = (await c.query(`SELECT pu.id,pu.code,o.customer_id,oa.folio FROM production_units pu JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id) WHERE pu.laboratory_id=$1 AND pu.order_id=$2 AND pu.status='lista'`,
    [lab, sid('orden:o21')])).rows[0];
  if (unit && staff['MEN-01']) {
    const dest = (await c.query(`SELECT cu.display_name,cp.address,cp.zone_code,cp.site_id FROM customers cu LEFT JOIN customer_profiles cp
      ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cu.laboratory_id=$1 AND cu.id=$2`, [lab, unit.customer_id])).rows[0];
    const routeId = sid('logistica:ruta:ejemplo-1'), shipmentId = sid('logistica:envio:ejemplo-1'), packageId = sid('logistica:bulto:ejemplo-1');
    await c.query(`INSERT INTO logistics_routes(laboratory_id,id,route_date,courier_staff_id,zone_code,site_id,capacity_bultos,window_start,window_end,notes,created_by,created_at)
      VALUES($1,$2,$3,$4,$5,$6,6,'13:00','18:00','Ruta de ejemplo (semilla sintética)',$7,$8)`, [lab, routeId, today, staff['MEN-01'], dest.zone_code, dest.site_id, LOGISTICA, iso(now - 2 * H)]);
    await c.query(`INSERT INTO logistics_shipments(laboratory_id,id,customer_id,destination_name,delivery_address,zone_code,site_id,window_date,window_start,window_end,
      notes,created_by,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'13:00','15:00','Envío de ejemplo (semilla sintética)',$9,$10)`,
      [lab, shipmentId, unit.customer_id, dest.display_name, dest.address, dest.zone_code, dest.site_id, today, LOGISTICA, iso(now - 3 * H)]);
    const receta = (await c.query("SELECT v.revision,v.payload FROM settings_current s JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope='logistica.empaque'", [lab])).rows[0];
    const checklist = receta.payload.receta.map(i => ({id: i.id, label: i.etiqueta, required: i.obligatorio, done: true, done_by: LOGISTICA, done_at: iso(now - 2.6 * H)}));
    await c.query(`INSERT INTO logistics_packages(laboratory_id,id,shipment_id,description,weight_kg,recipe_revision,checklist,created_by,created_at)
      VALUES($1,$2,$3,'Carillas de porcelana · estuche (ejemplo)','0.4',$4,$5,$6,$7)`, [lab, packageId, shipmentId, receta.revision, JSON.stringify(checklist), LOGISTICA, iso(now - 3 * H)]);
    await c.query('INSERT INTO logistics_shipment_units(laboratory_id,id,shipment_id,unit_id,package_id,added_by,added_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [lab, randomUUID(), shipmentId, unit.id, packageId, LOGISTICA, iso(now - 3 * H)]);
    await c.query(`UPDATE logistics_packages SET status='sellado',sealed_at=$3,sealed_by=$4,seal_number='SEL-0001-EJ',revision=revision+1 WHERE laboratory_id=$1 AND id=$2`,
      [lab, packageId, iso(now - 2.5 * H), LOGISTICA]);
    await c.query('UPDATE logistics_packages SET cell_id=$3,located_at=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, packageId, sid('celda:A-02'), iso(now - 2.2 * H)]);
    await custodia(packageId, 1, now - 3 * H, 'creado', 'laboratorio', {detail: 'Bulto abierto en el área de empaque'});
    await custodia(packageId, 2, now - 3 * H, 'unidad_agregada', 'laboratorio', {detail: `${unit.code} · ${unit.folio}`, data: {unit_id: unit.id}});
    await custodia(packageId, 3, now - 2.5 * H, 'sellado', 'laboratorio', {detail: 'Sello SEL-0001-EJ'});
    await custodia(packageId, 4, now - 2.2 * H, 'ubicado', 'almacen', {cell: sid('celda:A-02'), detail: 'Almacén de salida · celda A-02 (sin movimiento de existencias de Inventarios)'});
    await c.query('UPDATE logistics_shipments SET route_id=$3,stop_sequence=1,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, shipmentId, routeId]);
    await c.query("UPDATE logistics_routes SET status='publicada',published_at=$3,published_by=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2",
      [lab, routeId, iso(now - 1.5 * H), LOGISTICA]);
    await evento(sid('orden:o21'), now - 3 * H, 'logistica_consolidada', `${unit.code} consolidada en el envío de ejemplo`);
  }

  // 6. Recolecciones de ejemplo (entrada de impresiones/modelos). Ninguna crea órdenes; una queda vinculada a la orden o08.
  const pickups = [
    {key: 'rc1', customer: 'cliente:CL-01', date: today, w: ['09:00', '10:30'], courier: 'MEN-02', status: 'recibida', expected: 3, collected: 3, received: 3, link: 'orden:o08', hours: 5},
    {key: 'rc2', customer: 'cliente:CL-02', date: today, w: ['10:30', '12:00'], courier: 'MEN-02', status: 'recolectada', expected: 2, collected: 2, hours: 2},
    {key: 'rc3', customer: 'cliente:CL-04', date: today, w: ['13:30', '15:00'], courier: 'MEN-01', status: 'programada', expected: 4},
    {key: 'rc4', customer: 'cliente:DOC-09', date: today, w: ['15:00', '16:00'], courier: null, status: 'programada', expected: 1},
    {key: 'rc5', customer: 'cliente:CL-03', date: yesterday, w: ['12:00', '13:30'], courier: 'MEN-01', status: 'recibida', expected: 1, collected: 1, received: 1, hours: 28},
  ];
  for (const p of pickups) {
    const cu = (await c.query(`SELECT cu.display_name,cp.address,cp.zone_code FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND cu.id=$2`, [lab, sid(p.customer)])).rows[0];
    if (!cu) continue;
    const id = sid(`logistica:recoleccion:${p.key}`);
    const at = p.hours ? iso(now - p.hours * H) : null;
    await c.query(`INSERT INTO logistics_pickups(laboratory_id,id,customer_id,origin_name,address,zone_code,pickup_date,window_start,window_end,courier_staff_id,expected_cases,
      collected_cases,collected_at,received_cases,received_at,received_by,status,notes,created_by,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
      [lab, id, sid(p.customer), cu.display_name, cu.address, cu.zone_code, p.date, p.w[0], p.w[1], p.courier ? staff[p.courier] : null, p.expected,
        p.collected ?? null, p.collected ? at : null, p.received ?? null, p.received ? at : null, p.received ? LOGISTICA : null, p.status,
        'Recolección de ejemplo (semilla sintética)', LOGISTICA, iso(now - 30 * H)]);
    if (p.link) {
      await c.query('INSERT INTO logistics_pickup_orders(laboratory_id,id,pickup_id,order_id,linked_by,linked_at) VALUES($1,$2,$3,$4,$5,$6)',
        [lab, randomUUID(), id, sid(p.link), LOGISTICA, at]);
      await evento(sid(p.link), now - p.hours * H, 'recoleccion_vinculada', 'Recolección de ejemplo vinculada (casos recibidos)');
    }
  }

  // 7. Custodia de efectivo de ejemplo: cobro de saldo de o36 en custodia del mensajero y cobro de o26 entregado a
  //    Finanzas pendiente de confirmar. Importe = saldo del cargo de la orden (sin pagos en la semilla). No son pagos.
  for (const [key, order, courier, hours, entregado] of [['cj1', 'o36', 'MEN-02', 30, false], ['cj2', 'o26', 'MEN-01', 48, true]]) {
    const ch = (await c.query(`SELECT ch.customer_id,(ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0))::text AS saldo
      FROM charges ch WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, sid(`orden:${order}`)])).rows[0];
    if (!ch || Number(ch.saldo) <= 0 || !staff[courier]) continue;
    const op = await operacion(c, config, {actor: LOGISTICA, command: 'registrarEfectivo', at: iso(now - hours * H)});
    const id = sid(`logistica:efectivo:${key}`);
    await c.query(`INSERT INTO logistics_cash_custody(laboratory_id,id,customer_id,order_id,courier_staff_id,amount,receipt_reference,note,collected_at,recorded_by,operation_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,'Cobro de saldo pendiente (ejemplo sintético)',$8,$9,$10)`, [lab, id, ch.customer_id, sid(`orden:${order}`), staff[courier], ch.saldo,
      `RCB-${key.toUpperCase()}-EJ`, iso(now - hours * H), LOGISTICA, op]);
    await c.query(`INSERT INTO logistics_cash_events(laboratory_id,id,custody_id,seq,type,amount,note,actor_id,operation_id,at) VALUES($1,$2,$3,1,'registrado',$4,'Registro de ejemplo',$5,$6,$7)`,
      [lab, randomUUID(), id, ch.saldo, LOGISTICA, op, iso(now - hours * H)]);
    if (entregado) {
      const op2 = await operacion(c, config, {actor: LOGISTICA, command: 'entregarEfectivo', at: iso(now - 20 * H)});
      await c.query(`UPDATE logistics_cash_custody SET status='entregado',handed_over_at=$3,handed_over_by=$4,handover_note='Entrega a Finanzas (ejemplo)',revision=revision+1
        WHERE laboratory_id=$1 AND id=$2`, [lab, id, iso(now - 20 * H), LOGISTICA]);
      await c.query(`INSERT INTO logistics_cash_events(laboratory_id,id,custody_id,seq,type,amount,note,actor_id,operation_id,at) VALUES($1,$2,$3,2,'entregado_finanzas',$4,NULL,$5,$6,$7)`,
        [lab, randomUUID(), id, ch.saldo, LOGISTICA, op2, iso(now - 20 * H)]);
    }
  }
  void FINANZAS;
}
