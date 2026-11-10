import {DEFAULT_WAREHOUSE_ID} from '../config.js';
import {randomUUID} from 'node:crypto';
import {demandSnapshot} from '../inventory.js';
import {cotizar} from '../dominio/ordenes.js';
import {ADMIN_ID, RECEPCION_ID, FINANZAS_ID, sid, operacion, ajuste} from './_util.js';

// Historia SINTÉTICA de ~1 mes para que el tablero, la analítica y las finanzas tengan hechos que mostrar. Las filas
// se escriben como las escribirían los comandos (mismas tablas, estados y eventos), con marcas de tiempo pasadas.
// Los pacientes son nombres ficticios del prototipo. Ninguna fila se presenta como dato real.
const COORDINADOR = 'a0000000-0000-4000-8000-000000000002';
const TECNICO = 'a0000000-0000-4000-8000-000000000003';
const CALIDAD = 'a0000000-0000-4000-8000-000000000004';
const LOGISTICA = 'a0000000-0000-4000-8000-000000000006';
const TECNICOS = ['EMP-01', 'EMP-02', 'EMP-03', 'EMP-04', 'EMP-05', 'EMP-06'];

// [clave, cliente, dentista, paciente, trabajos [[variante, cantidad]], prioridad, días atrás, etapa, opciones]
// Etapas: revision · correccion · aprobada · en:<estación> · calidad · rechazada · retrabajo · regreso · lista · entregada
const ESCENARIOS = [
  ['o01', 'CL-01', 'DOC-01', 'Valeria Campos', [['Corona de zirconio', '1']], 'urgente', 0.12, 'revision'],
  ['o02', 'CL-01', 'DOC-02', 'Rodrigo Salinas', [['Prótesis total', '1']], 'normal', 0.18, 'revision'],
  ['o03', 'CL-02', 'DOC-03', 'Elena Gutiérrez', [['Corona sobre implante', '1']], 'alta', 0.25, 'revision'],
  ['o04', 'CL-03', 'DOC-05', 'Marco Antonio Ruiz', [['Carilla de porcelana', '1']], 'normal', 0.35, 'correccion'],
  ['o05', 'CL-04', 'DOC-06', 'Carmen Delgado', [['Puente metal-cerámica', '3']], 'alta', 1.0, 'aprobada'],
  ['o06', 'CL-02', 'DOC-04', 'José Luis Peña', [['Esquelético', '1']], 'normal', 1.2, 'en:recepcion'],
  ['o07', 'CL-04', 'DOC-07', 'Ana María Solís', [['Corona sobre implante', '1']], 'urgente', 0.45, 'en:escaneo'],
  ['o08', 'CL-01', 'DOC-01', 'Lucía Mendoza', [['Prótesis parcial flexible', '1']], 'normal', 0.7, 'en:recepcion'],
  ['o09', 'CL-01', 'DOC-02', 'Fernando Aguilar', [['Puente de zirconio', '4']], 'urgente', 1.6, 'en:diseno'],
  ['o10', 'CL-02', 'DOC-03', 'Patricia Núñez', [['Corona de zirconio', '1']], 'normal', 1.8, 'en:diseno', {pago: 'total'}],
  ['o11', 'CL-03', 'DOC-05', 'Raúl Ortega', [['Prótesis híbrida', '1']], 'alta', 5.0, 'en:diseno', {anticipo: '5000.00'}],
  ['o12', 'CL-04', 'DOC-06', 'Gabriela Fuentes', [['Rebase de prótesis', '1']], 'normal', 1.7, 'en:diseno'],
  ['o13', 'CL-02', 'DOC-04', 'Miguel Ángel Torres', [['Corona metal-cerámica', '1']], 'normal', 5.1, 'en:produccion'],
  ['o14', 'CL-04', 'DOC-07', 'Daniela Rojas', [['Prótesis parcial acrílica', '1']], 'alta', 5.3, 'en:produccion'],
  ['o15', 'DOC-09', 'DOC-09', 'Sergio Vargas', [['Rebase de prótesis', '1']], 'normal', 6.0, 'en:produccion', {pago: 'total'}],
  ['o16', 'CL-01', 'DOC-01', 'Isabel Contreras', [['Corona de zirconio', '1']], 'normal', 6.1, 'calidad'],
  ['o17', 'CL-01', 'DOC-02', 'Alberto Sánchez', [['Barra de fijación', '1'], ['Prótesis híbrida', '1']], 'alta', 6.3, 'calidad', {rechazarPrimera: true}],
  ['o18', 'CL-02', 'DOC-03', 'Rosa María León', [['Prótesis total', '1']], 'alta', 7.0, 'regreso'],
  ['o19', 'CL-03', 'DOC-05', 'Jorge Huamán', [['Puente metal-cerámica', '2']], 'normal', 6.5, 'calidad', {pago: 'total'}],
  ['o20', 'CL-04', 'DOC-06', 'Paula Quispe', [['Corona de zirconio', '1']], 'normal', 7.2, 'retrabajo'],
  ['o21', 'CL-04', 'DOC-06', 'Teresa Miranda', [['Carilla de porcelana', '2']], 'normal', 7.5, 'lista', {pago: 'total'}],
  ['o22', 'CL-02', 'DOC-04', 'Óscar Benítez', [['Corona sobre implante', '1']], 'alta', 7.7, 'lista'],
  ['o23', 'CL-04', 'DOC-07', 'Norma Castillo', [['Prótesis parcial acrílica', '1']], 'normal', 8.0, 'en:acabado'],
  ['o24', 'CL-01', 'DOC-02', 'Diego Salazar', [['Corona de zirconio', '1']], 'normal', 10, 'entregada', {entregaDias: 3, pago: 'total'}],
  ['o25', 'CL-02', 'DOC-03', 'Marta Ríos', [['Puente metal-cerámica', '3']], 'alta', 11, 'entregada', {entregaDias: 4, pago: 'total'}],
  ['o26', 'CL-03', 'DOC-05', 'Luis Fernández', [['Esquelético', '1']], 'normal', 13, 'entregada', {entregaDias: 2, tarde: true}],
  ['o27', 'CL-04', 'DOC-06', 'Carla Méndez', [['Corona sobre implante', '1']], 'urgente', 12, 'entregada', {entregaDias: 6, pago: 'total'}],
  ['o28', 'DOC-10', 'DOC-10', 'Tomás Reyes', [['Prótesis parcial flexible', '1']], 'normal', 40, 'entregada', {entregaDias: 31}],
  ['o29', 'CL-06', 'DOC-08', 'Laura Pineda', [['Prótesis parcial flexible', '1']], 'normal', 36, 'entregada', {entregaDias: 28}],
  ['o30', 'CL-01', 'DOC-01', 'Víctor Hugo Díaz', [['Esquelético', '1']], 'normal', 21, 'entregada', {entregaDias: 15, pago: 'total'}],
  ['o31', 'CL-02', 'DOC-04', 'Mónica Aguirre', [['Inlay de composite', '1']], 'normal', 0.05, 'revision'],
  ['o32', 'CL-03', 'DOC-05', 'Armando Robles', [['Corona metal-cerámica', '2']], 'normal', 17, 'entregada', {entregaDias: 9, pago: 'parcial'}],
  ['o33', 'CL-01', 'DOC-02', 'Gloria Sandoval', [['Prótesis total', '1']], 'alta', 19, 'entregada', {entregaDias: 10, pago: 'total'}],
  ['o34', 'CL-02', 'DOC-03', 'Ernesto Valdés', [['Corona de zirconio', '1']], 'normal', 24, 'entregada', {entregaDias: 18, pago: 'total'}],
  ['o35', 'CL-04', 'DOC-07', 'Adriana Lozano', [['Prótesis total', '1']], 'normal', 26, 'entregada', {entregaDias: 20, tarde: true, pago: 'total'}],
  ['o36', 'DOC-09', 'DOC-09', 'Ramiro Castañeda', [['Corona de zirconio', '1']], 'urgente', 15, 'entregada', {entregaDias: 11}],
  // DOC-09 es el cliente de ejemplo «inactivo de 1 a 30 días»: esta orden vieja, sin material, hace que nunca cuente como
  // cliente nuevo del mes (la alerta los excluye), así la prueba de alertas no depende del día del mes.
  ['o37', 'DOC-09', 'DOC-09', 'Sergio Vargas', [['Rebase de prótesis', '1']], 'normal', 45, 'entregada', {entregaDias: 43}],
];

// Pseudoaleatorio determinista: la semilla produce siempre la misma historia.
function rnd(key) {let h = 2166136261; for (const ch of key) {h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619);} return ((h >>> 0) % 10000) / 10000;}

export async function sembrar(c, config) {
  // Días en «Por aceptar» antes de avisar: valor confirmado por David (decisión del 2026-10-22), no de fábrica; la instalación real no lo siembra.
  await ajuste(c, config, 'ordenes.alertas', {dias_por_aceptar: 1}, 'Decisión de David del 2026-10-22: avisar tras 1 día en Por aceptar');
  const lab = config.labId, nowMs = Date.now(), H = 3600000;
  const iso = ms => new Date(ms).toISOString();
  const capacidad = (await c.query("SELECT v.payload FROM settings_current s JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope='produccion.capacidad'", [lab])).rows[0].payload.estaciones;
  const plazos = (await c.query("SELECT v.payload FROM settings_current s JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope='produccion.plazos'", [lab])).rows[0].payload;
  const ctxFinanzas = sid(`contexto:lab_admin:${FINANZAS_ID}`);
  const dateOf = async ms => (await c.query('SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS d', [iso(ms), config.laboratoryTimezone])).rows[0].d;

  async function evento(orderId, ms, actor, type, title, extra = {}) {
    await c.query('INSERT INTO order_events(laboratory_id,id,order_id,at,actor_id,kind,type,title,detail,station_id,unit_id,data) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
      [lab, randomUUID(), orderId, iso(ms), actor, extra.kind ?? 'ocurrido', type, title, extra.detail ?? null, extra.station ?? null, extra.unit ?? null, extra.data ?? {}]);
  }
  async function eventoUP(unit, ms, ev) {
    unit.seq += 1;
    await c.query(`INSERT INTO production_unit_events(laboratory_id,id,unit_id,seq,type,from_node,to_node,from_station_id,to_station_id,return_type,cause,note,technician_staff_id,actor_id,operation_id,at,data)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`, [lab, randomUUID(), unit.id, unit.seq, ev.type, ev.fromNode ?? null, ev.toNode ?? null,
      ev.fromStation ?? null, ev.toStation ?? null, ev.returnType ?? null, ev.cause ?? null, ev.note ?? null, ev.technician ?? null, ev.actor, ev.op ?? null, iso(ms), ev.data ?? {}]);
  }
  async function mover(unit, node, ms, quality) {
    const status = node.station_kind === 'entrega' && quality === 'aprobada' ? 'lista' : 'en_flujo';
    await c.query(`UPDATE production_units SET node_ordinal=$3,station_id=$4,entered_at=$5,started_at=NULL,status=$6,quality_status=$7,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`,
      [lab, unit.id, node.ordinal, node.station_id, iso(ms), status, quality]);
    unit.node = node; unit.quality = quality; unit.status = status;
    await eventoUP(unit, ms, {type: 'entrada', toNode: node.ordinal, toStation: node.station_id, actor: TECNICO});
    if (status === 'lista') await eventoUP(unit, ms, {type: 'lista', toNode: node.ordinal, toStation: node.station_id, actor: CALIDAD});
  }
  async function inspeccionar(unit, ms, outcome, nc) {
    const op = await operacion(c, config, {actor: CALIDAD, command: 'inspeccionarUnidad', at: iso(ms)});
    unit.attempts += 1;
    const inspection = randomUUID();
    await c.query(`INSERT INTO quality_inspections(laboratory_id,id,unit_id,attempt,checklist_id,checklist_version,results,outcome,notes,materials_complete,materials_justification,inspector_id,operation_id,at)
      VALUES($1,$2,$3,$4,$5,1,$6,$7,$8,false,$9,$10,$11,$12)`, [lab, inspection, unit.id, unit.attempts, sid('checklist:inspeccion-final'),
      JSON.stringify(['ajuste', 'oclusion', 'color', 'acabado', 'identificacion'].map(id => ({item_id: id, checked: outcome === 'aprobada' || id !== 'ajuste'}))),
      outcome, null, outcome === 'aprobada' ? 'Materiales surtidos fuera del sistema durante el ensayo (semilla)' : null, CALIDAD, op, iso(ms)]);
    await c.query('UPDATE production_units SET quality_status=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, unit.id, outcome]);
    unit.quality = outcome;
    await eventoUP(unit, ms, {type: outcome === 'aprobada' ? 'calidad_aprobada' : 'calidad_rechazada', fromNode: unit.node.ordinal, fromStation: unit.node.station_id,
      actor: CALIDAD, op, data: {attempt: String(unit.attempts)}});
    let ncRow = null;
    if (outcome === 'rechazada') {
      ncRow = (await c.query(`INSERT INTO nonconformities(laboratory_id,id,unit_id,order_id,inspection_id,severity,category_code,description,station_id,detected_by,operation_id,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,code`, [lab, randomUUID(), unit.id, unit.orderId, inspection, nc.severity, nc.category, nc.description,
        unit.node.station_id, CALIDAD, op, iso(ms)])).rows[0];
      await c.query(`INSERT INTO notifications(laboratory_id,id,created_at,kind,severity,module,title,body,entity,entity_id,audience_permission)
        VALUES($1,$2,$3,'calidad.rechazo','advertencia','calidad',$4,$5,'unidad',$6,'calidad.leer')`, [lab, randomUUID(), iso(ms), `${unit.code} rechazada en inspección (${ncRow.code})`, nc.description, unit.id]);
    }
    await evento(unit.orderId, ms, CALIDAD, outcome === 'aprobada' ? 'calidad_liberada' : 'calidad_rechazada',
      outcome === 'aprobada' ? `${unit.code} liberada por Calidad` : `${unit.code} rechazada (${ncRow.code})`, {station: unit.node.station_id, unit: unit.id});
    return ncRow;
  }
  // Avanza nodo a nodo hasta que se cumpla `stop(node)`; los tiempos salen de los estándares configurados.
  async function avanzarHasta(unit, startMs, stop, maxMs) {
    let t = startMs;
    while (!stop(unit.node)) {
      const next = unit.nodes.find(n => n.ordinal === unit.node.ordinal + 1);
      if (!next) break;
      const std = capacidad[unit.node.station_code] ?? {espera_base_horas: 1, minutos_estandar: 20};
      const step = (std.espera_base_horas * (0.5 + rnd(`${unit.code}${unit.node.ordinal}w`)) + (unit.node.estimated_minutes ?? std.minutos_estandar) / 60) * H;
      if (t + step > maxMs) break;
      t += step;
      if (unit.node.station_kind === 'calidad' && unit.quality !== 'aprobada') await inspeccionar(unit, t - 0.25 * H, 'aprobada');
      const tech = sid(`personal:${TECNICOS[Math.floor(rnd(`${unit.code}${unit.node.ordinal}t`) * TECNICOS.length)]}`);
      await eventoUP(unit, t, {type: 'salida', fromNode: unit.node.ordinal, fromStation: unit.node.station_id, toNode: next.ordinal, toStation: next.station_id,
        technician: tech, actor: TECNICO, data: {participacion: {responsable_staff_id: tech, colaboradores: [], evidencia: true, completitud: 'completa'}}});
      await mover(unit, next, t, next.station_kind === 'calidad' ? 'pendiente' : unit.quality);
      await evento(unit.orderId, t, TECNICO, 'up_avanzo', `${unit.code} → ${next.station_label}`, {station: next.station_id, unit: unit.id});
    }
    return t;
  }

  for (const [key, customerKey, dentistKey, patient, works, priority, dias, etapa, opts = {}] of ESCENARIOS) {
    const orderId = sid(`orden:${key}`), customerId = sid(`cliente:${customerKey}`), dentistId = sid(`dentista:${dentistKey}`);
    const contextId = sid('contexto:recepcion:global');
    const t0 = nowMs - dias * 86400000;
    // 1. Alta (como enviarOrden v2, capturada por Recepción para el cliente explícito).
    await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,created_at,submitted_at,contract_version,customer_id,capture_context_id)
      VALUES($1,$2,$3,$3,$4,$4,2,$5,$6)`, [lab, orderId, RECEPCION_ID, iso(t0), customerId, contextId]);
    await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,origin_channel,received_at)
      VALUES($1,$2,1,$3,$4,'recepcion_laboratorio',$5)`, [lab, orderId, patient, dentistId, iso(t0)]);
    const workRows = [];
    let pos = 0;
    for (const [variant, qty] of works) {
      const item = (await c.query(`SELECT i.id,i.category,i.current_version FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
        WHERE i.laboratory_id=$1 AND v.display_name=$2`, [lab, `${variant} · EJEMPLO`])).rows[0];
      const workId = sid(`trabajo:${key}:${pos += 1}`);
      await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,$4)', [lab, workId, orderId, pos]);
      await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details)
        VALUES($1,$2,1,$3,$4,$5,'unidad','sin-detalles-v1','{}')`, [lab, workId, item.id, item.current_version, qty]);
      await c.query("INSERT INTO work_assignments VALUES($1,$2,1,'pendiente','RUTA_OPERATIVA_PENDIENTE')", [lab, workId]);
      workRows.push({work_id: workId, client_work_key: randomUUID(), category: item.category, catalog_item_id: item.id, catalog_item_version: item.current_version, quantity: qty});
    }
    const opAlta = randomUUID();
    await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,requesting_dentist_id,order_id,status,http_status,result,created_at,contract_version,customer_id,context_id)
      VALUES($1,$2,$3,'enviarOrden',$4,$5,$6,'confirmed',201,$7,$8,2,$9,$10)`, [lab, RECEPCION_ID, opAlta, `semilla-${opAlta}`, dentistId, orderId,
      {operation_id: opAlta, order_id: orderId, revision: '1', header_revision: '1', works: workRows.map(w => ({client_work_key: w.client_work_key, work_id: w.work_id, work_revision: '1'}))},
      iso(t0), customerId, contextId]);
    const demand = await demandSnapshot(c, config, workRows);
    // Demanda congelada en el evento orden_enviada, sin publicar: la semilla de Inventarios (055) la procesa en orden con el
    // resto de su historia (reservas, surtido, consumo), como lo haría el despachador.
    await c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content,created_at)
      VALUES($1,$2,$3,$4,$5,'orden_enviada',1,'2',$6,$7)`, [lab, sid(`evento:${key}`), orderId, RECEPCION_ID, opAlta,
      {work_ids: workRows.map(w => w.work_id), demand, warehouse_id: DEFAULT_WAREHOUSE_ID, contract_version: '2', customer_id: customerId, context_id: contextId},
      iso(t0)]);
    if (etapa === 'revision') continue;
    if (etapa === 'correccion') {
      const op = await operacion(c, config, {actor: COORDINADOR, command: 'revisarOrden', at: iso(t0 + 1.5 * H)});
      const obs = 'Falta fotografía con guía de color y confirmar pieza (ejemplo).';
      await c.query("INSERT INTO order_reviews(laboratory_id,id,order_id,outcome,observations,actor_id,operation_id,at) VALUES($1,$2,$3,'requiere_correccion',$4,$5,$6,$7)",
        [lab, randomUUID(), orderId, obs, COORDINADOR, op, iso(t0 + 1.5 * H)]);
      await c.query("UPDATE order_admin SET review_status='requiere_correccion',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2", [lab, orderId]);
      await evento(orderId, t0 + 1.5 * H, COORDINADOR, 'revision_con_observaciones', 'Revisión: requiere corrección', {detail: obs});
      continue;
    }
    // 2. Aprobación con importe congelado, cargo y anticipos.
    const tA = t0 + 2 * H;
    if (opts.anticipo) {
      const opP = await operacion(c, config, {actor: FINANZAS_ID, command: 'registrarPago', at: iso(t0 + 1 * H)});
      await c.query(`INSERT INTO payments(laboratory_id,id,customer_id,amount,method,reference,received_on,context_id,recorded_by,operation_id,created_at)
        VALUES($1,$2,$3,$4,'transferencia',$5,$6,$7,$8,$9,$10)`, [lab, sid(`pago:anticipo:${key}`), customerId, opts.anticipo, `SPEI-${key.toUpperCase()}-ANT`,
        await dateOf(t0 + 1 * H), ctxFinanzas, FINANZAS_ID, opP, iso(t0 + 1 * H)]);
    }
    const quote = await cotizar(c, config, orderId);
    const linea = (await c.query(`SELECT DISTINCT pl.code FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_item_routing r ON (r.laboratory_id,r.catalog_item_id)=(v.laboratory_id,v.catalog_item_id) JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id)
      WHERE w.laboratory_id=$1 AND w.order_id=$2`, [lab, orderId])).rows.map(r => r.code);
    const plazo = Math.ceil(Math.max(...linea.map(l => plazos.dias_por_linea[l] ?? 7)) * plazos.factor_prioridad[priority]);
    const approvedDate = await dateOf(tA);
    const committed = (await c.query('SELECT ($1::date+$2::int)::text AS d', [approvedDate, plazo])).rows[0].d;
    const opA = await operacion(c, config, {actor: COORDINADOR, command: 'aprobarOrden', at: iso(tA)});
    await c.query(`INSERT INTO order_reviews(laboratory_id,id,order_id,outcome,priority,committed_due_date,actor_id,operation_id,at) VALUES($1,$2,$3,'conforme',$4,$5,$6,$7,$8)`,
      [lab, randomUUID(), orderId, priority, committed, COORDINADOR, opA, iso(tA)]);
    for (const l of quote.lines) {
      await c.query('INSERT INTO order_price_lines(laboratory_id,order_id,work_id,catalog_item_id,quantity,unit_price,line_amount) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [lab, orderId, l.work_id, l.catalog_item_id, l.quantity, l.unit_price, l.line_amount]);
    }
    const site = (await c.query('SELECT site_id,credit_days FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2', [lab, customerId])).rows[0];
    await c.query(`UPDATE order_admin SET review_status='revisada_conforme',priority=$3,committed_due_date=$4,site_id=$5,amount=$6,amount_source='lista',price_list_id=$7,discount_pct=$8,
      approved_at=$9,approved_by=$10,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2`,
      [lab, orderId, priority, committed, site.site_id, quote.total, quote.price_list_id, quote.discount_pct, iso(tA), COORDINADOR]);
    const chargeId = sid(`cargo:${key}`);
    await c.query('INSERT INTO customer_account_state(laboratory_id,customer_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [lab, customerId]);
    await c.query(`INSERT INTO charges(laboratory_id,id,customer_id,order_id,kind,concept,amount,issued_on,due_date,created_by,operation_id,created_at)
      SELECT $1,$2,$3,$4,'orden','Orden '||oa.folio,$5,$6::date,$6::date+$7::int,$8,$9,$10 FROM order_admin oa WHERE oa.laboratory_id=$1 AND oa.order_id=$4`,
      [lab, chargeId, customerId, orderId, quote.total, approvedDate, site.credit_days ?? 30, COORDINADOR, opA, iso(tA)]);
    if (opts.anticipo) {
      await c.query('INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id,created_at) VALUES($1,$2,$3,$4,least($5::numeric,$6::numeric),$7,$8,$9)',
        [lab, randomUUID(), sid(`pago:anticipo:${key}`), chargeId, opts.anticipo, quote.total, COORDINADOR, opA, iso(tA)]);
    }
    await c.query('UPDATE customer_account_state SET revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2', [lab, customerId]);
    await evento(orderId, tA, COORDINADOR, 'orden_aprobada', 'Orden aprobada (revisión conforme)', {detail: `Compromiso ${committed} · prioridad ${priority}`});
    if (etapa === 'aprobada') continue;
    // 3. Incorporación: una UP por trabajo, en el primer nodo de su ruta publicada.
    const tI = tA + 0.5 * H;
    const units = [];
    for (const w of workRows) {
      const route = (await c.query(`SELECT r.route_id,r.line_id,v.version FROM catalog_item_routing r JOIN route_versions v ON (v.laboratory_id,v.route_id)=(r.laboratory_id,r.route_id)
        WHERE r.laboratory_id=$1 AND r.catalog_item_id=$2 AND v.status='publicada'`, [lab, w.catalog_item_id])).rows[0];
      const nodes = (await c.query(`SELECT n.ordinal,n.node_code,n.label,n.estimated_minutes,n.station_id,s.code AS station_code,s.kind AS station_kind,s.label AS station_label
        FROM route_nodes n JOIN stations s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.station_id) WHERE n.laboratory_id=$1 AND n.route_id=$2 AND n.version=$3 ORDER BY n.ordinal`,
        [lab, route.route_id, route.version])).rows;
      const unitId = sid(`up:${key}:${w.work_id}`);
      const row = (await c.query(`INSERT INTO production_units(laboratory_id,id,order_id,work_id,line_id,route_id,route_version,node_ordinal,station_id,entered_at,created_by,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$10) RETURNING code`, [lab, unitId, orderId, w.work_id, route.line_id, route.route_id, route.version, nodes[0].ordinal,
        nodes[0].station_id, iso(tI), COORDINADOR])).rows[0];
      const unit = {id: unitId, code: row.code, orderId, nodes, node: nodes[0], quality: 'pendiente', status: 'en_flujo', seq: 0, attempts: 0};
      await eventoUP(unit, tI, {type: 'creada', toNode: nodes[0].ordinal, toStation: nodes[0].station_id, actor: COORDINADOR, data: {work_id: w.work_id}});
      await eventoUP(unit, tI, {type: 'entrada', toNode: nodes[0].ordinal, toStation: nodes[0].station_id, actor: COORDINADOR});
      units.push(unit);
    }
    await c.query("UPDATE order_admin SET incorporation_status='incorporada',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2", [lab, orderId]);
    await evento(orderId, tI, COORDINADOR, 'orden_incorporada', 'Orden incorporada a producción', {data: {units: units.map(u => u.code)}});
    // 4. Avance según la etapa.
    const limite = nowMs - 0.3 * H;
    const entregaMs = opts.entregaDias !== undefined ? nowMs - opts.entregaDias * 86400000 : null;
    for (const [i, unit] of units.entries()) {
      if (etapa.startsWith('en:')) await avanzarHasta(unit, tI, n => n.station_code === etapa.slice(3), limite);
      else if (['calidad', 'rechazada', 'retrabajo', 'regreso'].includes(etapa)) {
        let t = await avanzarHasta(unit, tI, n => n.station_kind === 'calidad', limite - 6 * H);
        if (etapa === 'calidad' && opts.rechazarPrimera && i === 0) {
          await inspeccionar(unit, t + 1 * H, 'rechazada', {severity: 'mayor', category: 'ajuste', description: 'Ajuste insuficiente en la conexión de la barra (ejemplo).'});
        }
        if (etapa === 'retrabajo' || etapa === 'regreso') {
          const nc = etapa === 'retrabajo' ? await inspeccionar(unit, t + 1 * H, 'rechazada', {severity: 'menor', category: 'estetica', description: 'Color fuera de la guía solicitada (ejemplo).'}) : null;
          const back = [...unit.nodes].reverse().find(n => n.ordinal < unit.node.ordinal && n.station_code === (etapa === 'retrabajo' ? 'acabado' : 'diseno'));
          t += 2 * H;
          const op = await operacion(c, config, {actor: etapa === 'retrabajo' ? CALIDAD : TECNICO, command: etapa === 'retrabajo' ? 'crearRetrabajo' : 'regresarUnidad', at: iso(t)});
          const causa = etapa === 'retrabajo' ? 'Corregir color según guía (ejemplo)' : 'Ajuste insuficiente en prueba (ejemplo)';
          await eventoUP(unit, t, {type: 'regreso', fromNode: unit.node.ordinal, fromStation: unit.node.station_id, toNode: back.ordinal, toStation: back.station_id,
            returnType: 'retrabajo', cause: causa, actor: etapa === 'retrabajo' ? CALIDAD : TECNICO, op});
          const rw = (await c.query(`INSERT INTO reworks(laboratory_id,id,unit_id,order_id,nonconformity_id,origin,reason,station_id,assigned_staff_id,status,created_by,operation_id,created_at,started_at)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'en_proceso',$10,$11,$12,$12) RETURNING id,code`, [lab, randomUUID(), unit.id, orderId, nc?.id ?? null,
            etapa === 'retrabajo' ? 'no-conformidad' : 'regreso-tablero', causa, back.station_id, sid('personal:EMP-03'), etapa === 'retrabajo' ? CALIDAD : TECNICO, op, iso(t)])).rows[0];
          await eventoUP(unit, t, {type: 'retrabajo_iniciado', toNode: back.ordinal, toStation: back.station_id, cause: causa, actor: TECNICO, op, data: {rework_id: rw.id, code: rw.code}});
          await mover(unit, back, t, 'pendiente');
          await evento(orderId, t, TECNICO, 'up_regresada', `${unit.code} regresada a ${back.station_label}`, {detail: causa, station: back.station_id, unit: unit.id, data: {tipo: 'retrabajo'}});
          if (etapa === 'retrabajo') {
            await c.query(`INSERT INTO notifications(laboratory_id,id,created_at,kind,severity,module,title,body,entity,entity_id,audience_permission)
              VALUES($1,$2,$3,'calidad.retrabajo','advertencia','calidad',$4,$5,'unidad',$6,'produccion.leer')`, [lab, randomUUID(), iso(t), `Retrabajo ${rw.code} · ${unit.code}`, causa, unit.id]);
          }
        }
      } else if (etapa === 'lista' || etapa === 'entregada') {
        await avanzarHasta(unit, tI, n => n.station_kind === 'entrega', (entregaMs ?? limite) - 0.5 * H);
      }
    }
    if (etapa === 'entregada' && units.every(u => u.status === 'lista')) {
      const tE = entregaMs;
      const op = await operacion(c, config, {actor: LOGISTICA, command: 'entregarOrden', at: iso(tE)});
      const deliveryId = sid(`entrega:${key}`);
      await c.query(`INSERT INTO order_deliveries(laboratory_id,id,order_id,delivered_at,received_by,evidence,source,actor_id,operation_id,created_at)
        VALUES($1,$2,$3,$4,'Recepción de la clínica (ejemplo)','Firma y fotografía (ejemplo)','tablero',$5,$6,$4)`, [lab, deliveryId, orderId, iso(tE), LOGISTICA, op]);
      for (const unit of units) {
        await c.query('INSERT INTO order_delivery_units(laboratory_id,delivery_id,unit_id) VALUES($1,$2,$3)', [lab, deliveryId, unit.id]);
        await c.query("UPDATE production_units SET status='entregada',delivered_at=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [lab, unit.id, iso(tE)]);
        await eventoUP(unit, tE, {type: 'entregada', fromNode: unit.node.ordinal, fromStation: unit.node.station_id, actor: LOGISTICA, op, data: {delivery_id: deliveryId}});
      }
      await c.query('UPDATE order_admin SET delivered_at=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId, iso(tE)]);
      await evento(orderId, tE, LOGISTICA, 'orden_entregada', 'Orden entregada', {detail: 'Recibe: Recepción de la clínica (ejemplo)'});
      // Entregas tardías: la fecha compromiso confirmada al aprobar quedó antes de la entrega (dato para OTD).
      if (opts.tarde) {
        const d = await dateOf(tE);
        await c.query("UPDATE order_admin SET committed_due_date=$3::date-2,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 AND committed_due_date>=$3::date", [lab, orderId, d]);
      }
    }
    // 5. Cobro: pagos aplicados después de la aprobación.
    if (opts.pago) {
      const pagoMs = Math.min(nowMs - 0.5 * H, (entregaMs ?? tA) + 1.5 * 86400000);
      const opP = await operacion(c, config, {actor: FINANZAS_ID, command: 'registrarPago', at: iso(pagoMs)});
      const monto = opts.pago === 'total' ? quote.total : (await c.query('SELECT round($1::numeric/2,2)::text AS m', [quote.total])).rows[0].m;
      const paymentId = sid(`pago:${key}`);
      await c.query(`INSERT INTO payments(laboratory_id,id,customer_id,amount,method,reference,received_on,context_id,recorded_by,operation_id,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [lab, paymentId, customerId, monto, rnd(key) > 0.5 ? 'transferencia' : 'efectivo',
        rnd(key) > 0.5 ? `SPEI-${key.toUpperCase()}` : null, await dateOf(pagoMs), ctxFinanzas, FINANZAS_ID, opP, iso(pagoMs)]);
      await c.query('INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [lab, randomUUID(), paymentId, chargeId, monto, FINANZAS_ID, opP, iso(pagoMs)]);
      await c.query('UPDATE customer_account_state SET revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2', [lab, customerId]);
    }
  }
  // Avisos de saldo vencido (fecha de corte = hoy del laboratorio).
  const vencidos = (await c.query(`SELECT ch.folio,cu.display_name,ch.customer_id FROM charges ch JOIN customers cu ON (cu.laboratory_id,cu.id)=(ch.laboratory_id,ch.customer_id)
    WHERE ch.laboratory_id=$1 AND ch.due_date<(now() AT TIME ZONE $2)::date
      AND ch.amount>coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)`, [lab, config.laboratoryTimezone])).rows;
  for (const v of vencidos) {
    await c.query(`INSERT INTO notifications(laboratory_id,id,kind,severity,module,title,body,entity,entity_id,audience_permission)
      VALUES($1,$2,'finanzas.vencido','critica','finanzas',$3,$4,'cliente',$5,'finanzas.leer')`, [lab, randomUUID(), `Cargo ${v.folio} vencido`, v.display_name, v.customer_id]);
  }
  void ADMIN_ID;
}
