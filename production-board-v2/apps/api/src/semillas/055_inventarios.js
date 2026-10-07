import {DEFAULT_WAREHOUSE_ID} from '../config.js';
import {randomUUID} from 'node:crypto';
import {ADMIN_ID, RECEPCION_ID, sid, operacion, ajuste} from './_util.js';
import {demandSnapshot, RESERVATION_CONSUMER} from '../inventory.js';
import {keyAvailability} from '../stock-availability.js';
import {folio} from '../dominio/inventarios.js';
import {necesidadMaterial} from '../dominio/custodia.js';
import {auditarInventario} from '../dominio/consistencia-inventario.js';
import {excesoDeConsumo, lineaDemanda} from '../dominio/diferencias.js';

// Inventario SINTÉTICO del entorno erp (~210 días de historia), construido como una línea de tiempo: cada hecho se escribe
// en su instante y en orden, como lo escribirían los comandos y el despachador (mismas tablas, estados, bitácoras y
// eventos). Así el saldo, la disponibilidad que decide cada reserva y el costo congelado de cada movimiento (042, que corre
// en el orden en que se registran) son los de ese momento. La existencia inicial de 006/044 (LOTE-SINTETICO-001) es el
// primer hecho de la historia (seed.js la fecha al inicio).
//
// Recorridos (reglas aprobadas del 2026-10-04, docs/ERP-PENDIENTES.md §9–§11):
//  · todo evento orden_enviada se procesa: reservas por disponibilidad (reservada o faltante) y entrega del consumidor;
//  · el surtido entrega a la custodia de producción del trabajo cuando su unidad llega al primer nodo con material, y el
//    consumo descarga esa custodia al pasar por el nodo de cada material (las unidades que aún no llegan conservan su
//    reserva o su material asignado);
//  · excepciones: atribución de una unidad abierta (OT-0036 devuelve el disco que no usó; OT-0024 lo deja asignado a un
//    trabajo ya entregado), sustitución de un tornillo devuelto a cuarentena (OT-0027), pérdida de lo asignado con reposición
//    (OT-0014), consumo inutilizado por retrabajo (OT-0020), discos surtidos de un lote que después entra en recall y se
//    devuelven para sustituirlos (OT-0009), tornillos en faltante por un lote bloqueado y una OC en camino, lote vencido con
//    existencia, retención de inspección, mermas de almacén y conteos;
//  · diferencias entre lo estimado y lo consumido (D20): menor consumo con el sobrante devuelto y la diferencia aceptada
//    (OT-0025), consumo superior con motivo del catálogo (OT-0019), consumo cero «no fue necesario» confirmado por Calidad
//    (OT-0022), otro que espera su revisión técnica (OT-0016) y una cobertura duplicada con constancia (OT-0032);
//  · al final se audita la consistencia de cantidades y costos (dominio/consistencia-inventario.js): un fallo aborta la
//    semilla.
// Lotes, costos, proveedores y cantidades son de EJEMPLO.
const ALMACEN = 'a0000000-0000-4000-8000-000000000005';
const TECNICO = 'a0000000-0000-4000-8000-000000000003';
const CALIDAD = 'a0000000-0000-4000-8000-000000000004';
const COORDINACION = 'a0000000-0000-4000-8000-000000000002';
// Diferencias de la historia (D20). Cantidades y textos de EJEMPLO.
const D20 = {
  'o25|SKU-PORC-OPACA': {tipo: 'menor', sobrante: '2', motivo: 'Capas más delgadas que lo estimado; sobraron 2 g que volvieron al almacén (ejemplo).'},
  'o19|SKU-PORC-OPACA': {tipo: 'mayor', extra: '2', motivo: 'capa_adicional', nota: 'Se aplicó una capa adicional de opaco (ejemplo).'},
  'o22|SKU-TORNILLO': {tipo: 'cero', causa: 'no_necesario', almacen: 'CUARENTENA',
    motivo: 'El tornillo entregado no se usó en el caso; vuelve a cuarentena para que Calidad lo evalúe (ejemplo).',
    revision: 'Verificado con el técnico: el caso no requirió el tornillo entregado (ejemplo).'},
  'o16|SKU-COLORANTE': {tipo: 'cero', causa: 'no_necesario', motivo: 'El color se logró sin caracterización adicional (ejemplo).'},
  // Cobertura duplicada: después de aceptar el menor consumo se registra 1 g más con la constancia de quien consume (la
  // aceptación queda contradicha en 1 g; qué hacer con ella es D25, sin decidir).
  'o32|SKU-PORC-OPACA': {tipo: 'menor', sobrante: '2', motivo: 'Capas más delgadas que lo estimado; sobraron 2 g (ejemplo).', posterior: '1',
    nota: 'Se aplicó un retoque de opaco después de aceptar la diferencia (ejemplo).'},
};
const PRINCIPAL = 'a1a1a1a1-0000-4000-8000-000000000001';
const DAY = 86400000, H = 3600000, MIN = 60000;
// Cantidades en diezmilésimas (numeric(14,4)) para sumar y restar sin errores de coma flotante.
const n4 = s => Math.round(Number(s) * 10000);
const t4 = n => (n / 10000).toFixed(4);

export async function sembrar(c, config) {
  const lab = config.labId, tz = config.laboratoryTimezone, now = Date.now();
  const iso = ms => new Date(ms).toISOString();
  const at = dias => now - dias * DAY;
  const fechaDe = async ts => (await c.query('SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS d', [ts, tz])).rows[0].d;
  const hoy = await fechaDe(iso(now));
  const vence = async dias => (await c.query('SELECT ($1::date+$2::int)::text AS d', [hoy, dias])).rows[0].d;

  // 1. Almacenes: perfil del principal heredado, producción, salida y cuarentena (UUID determinista) y ubicaciones.
  const PRODUCCION = sid('almacen:PRODUCCION'), SALIDA = sid('almacen:SALIDA'), CUARENTENA = sid('almacen:CUARENTENA');
  await c.query(`INSERT INTO warehouses(laboratory_id,id,code,display_name) VALUES($1,$2,'PRODUCCION','Almacén de producción · unidades abiertas · SINTÉTICO'),
    ($1,$3,'SALIDA','Almacén de salida · producto terminado · SINTÉTICO'),($1,$4,'CUARENTENA','Cuarentena · material en evaluación de Calidad · SINTÉTICO')`,
  [lab, PRODUCCION, SALIDA, CUARENTENA]);
  for (const [wh, kind, sede, address, desc] of [
    [PRINCIPAL, 'materiales', 'centro', 'Planta baja · materiales y repuestos (dirección de ensayo)', 'Recibe compras, guarda lo reservado y surte a producción.'],
    [PRODUCCION, 'produccion', 'centro', 'Área de trabajo · fresadora (ensayo)', 'Unidades físicas abiertas (discos) de las que se atribuyen piezas.'],
    [SALIDA, 'salida', 'centro', 'Logística · listo para entrega (ensayo)', null],
    [CUARENTENA, 'cuarentena', 'centro', 'Jaula de cuarentena (ensayo)', 'Material devuelto, recibido o trasladado que espera la evaluación de Calidad; fuera del disponible.']]) {
    await c.query('INSERT INTO inventory_warehouse_profiles(laboratory_id,warehouse_id,kind,site_id,address,description) VALUES($1,$2,$3,$4,$5,$6)',
      [lab, wh, kind, sid(`sede:${sede}`), address, desc]);
  }
  const ubic = {};
  for (const [wh, code, label] of [[PRINCIPAL, 'A-01-03', 'Estante A-01 · nivel 3'], [PRINCIPAL, 'A-01-05', 'Estante A-01 · nivel 5'], [PRINCIPAL, 'A-02-04', 'Estante A-02 · nivel 4'],
    [PRINCIPAL, 'A-03-01', 'Estante A-03 · nivel 1'], [PRINCIPAL, 'A-04-02', 'Estante A-04 · nivel 2'], [PRINCIPAL, 'REF-01', 'Refrigerador 2–8 °C'],
    [PRODUCCION, 'P-01-01', 'Pasillo 1 · celda 1'], [PRODUCCION, 'P-01-02', 'Pasillo 1 · celda 2'], [PRODUCCION, 'P-02-01', 'Pasillo 2 · celda 1'], [SALIDA, 'S-01-01', 'Salida 1 · banda 1']]) {
    const id = sid(`ubicacion:${wh}:${code}`);
    ubic[code] = id;
    await c.query('INSERT INTO inventory_locations(laboratory_id,id,warehouse_id,code,label) VALUES($1,$2,$3,$4,$5)', [lab, id, wh, code, label]);
  }

  // 2. Catálogos técnicos del módulo (Configuración → Catálogos): categorías de inventario y el motivo de remanente.
  let ord = 0;
  for (const [code, label, description] of [['consumibles', 'Consumibles', 'Insumos de uso general (ejemplo).'], ['aleaciones', 'Aleaciones', null],
    ['ceramica', 'Cerámica y zirconia', null], ['acrilicos', 'Acrílicos y resinas', null], ['implantologia', 'Implantología', null], ['repuestos', 'Repuestos de equipo', null]]) {
    await c.query('INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,description,ordinal) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [lab, sid(`catalogo:categorias_inventario:${code}`), 'categorias_inventario', code, label, description, ord += 10]);
  }
  await c.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,description,ordinal) VALUES($1,$2,'motivos_merma','remanente','Remanente de unidad abierta',
    'Fracción no aprovechada al cerrar una unidad física (ejemplo).',70)`, [lab, sid('catalogo:motivos_merma:remanente')]);

  // 3. Proveedores de EJEMPLO (contactos en dominio .invalid).
  const PRV = {};
  for (const [code, name, cat, contact, lead, rating, active] of [
    ['PRV-A', 'Zirconia Andina · EJEMPLO', 'ceramica', 'Lucía Torres (ejemplo)', 5, 'A', true],
    ['PRV-B', 'Aleaciones del Centro · EJEMPLO', 'aleaciones', 'Mario Ruiz (ejemplo)', 7, 'B', true],
    ['PRV-C', 'Insumos Dentales del Norte · EJEMPLO', 'consumibles', 'Carla Vega (ejemplo)', 4, 'A', true],
    ['PRV-D', 'Importadora de Acrílicos · EJEMPLO', 'acrilicos', 'Óscar Lima (ejemplo)', 10, 'C', false]]) {
    PRV[code] = sid(`proveedor:${code}`);
    await c.query(`INSERT INTO inventory_suppliers(laboratory_id,id,code,name,category_code,contact_name,email,phone,lead_time_days,rating,active,notes)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [lab, PRV[code], code, name, cat, contact, `${code.toLowerCase()}@example.invalid`, '+52 00 0000 0000', lead, rating, active,
      active ? null : 'Inactivo: sin surtido reciente (ejemplo).']);
  }

  // 4. Artículos: perfil de los SKU heredados y dos artículos nuevos (repuesto y consumible).
  const skus = Object.fromEntries((await c.query('SELECT code,id,unit FROM skus WHERE laboratory_id=$1', [lab])).rows.map(s => [s.code, s]));
  for (const [code, name, unit] of [['SKU-FRESA-2MM', 'Fresa de fresado 2 mm · SINTÉTICA', 'unidad'], ['SKU-YESO-IV', 'Yeso tipo IV · SINTÉTICO', 'g']]) {
    const id = sid(`sku:${code}`);
    await c.query('INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,$4,$5,true)', [lab, id, code, name, unit]);
    skus[code] = {code, id, unit};
  }
  const codigoDe = Object.fromEntries(Object.values(skus).map(s => [s.id, s.code]));
  const perfiles = {
    'SKU-ZIR-DISCO': ['ceramica', 'Caja x 5 discos', 'Seco · temperatura ambiente', 'caja', '5', '480.0000', 'PRV-A', '8', 'restauraciones', 'zirconio'],
    'SKU-COCR': ['aleaciones', 'Bolsa x 1 kg', 'Seco · temperatura ambiente', 'bolsa', '1000', '1.2000', 'PRV-B', null, null, 'aleacion'],
    'SKU-PORC-OPACA': ['ceramica', 'Frasco x 50 g', 'Seco · temperatura ambiente', 'frasco', '50', '8.0000', 'PRV-A', null, null, 'porcelana'],
    'SKU-RESINA': ['acrilicos', 'Bote x 500 g', 'Refrigerado 2–8 °C', 'bote', '500', '3.0000', 'PRV-C', null, null, 'resina'],
    'SKU-TORNILLO': ['implantologia', 'Blíster x 10 piezas', 'Seco · temperatura ambiente', 'blíster', '10', '95.0000', 'PRV-C', null, null, 'tornillo'],
    'SKU-COLORANTE': ['consumibles', 'Frasco x 15 ml', 'Lejos de la luz', 'frasco', '15', '25.0000', 'PRV-C', null, null, 'colorante'],
    'SKU-FRESA-2MM': ['repuestos', 'Pieza', 'Gabinete de repuestos', null, null, '320.0000', 'PRV-C', null, null, 'fresa'],
    'SKU-YESO-IV': ['consumibles', 'Saco x 5 kg', 'Seco · temperatura ambiente', 'saco', '5000', '0.0400', 'PRV-C', null, null, 'default'],
  };
  for (const [code, [cat, pres, storage, pu, pf, cost, prv, yieldN, yieldL, photo]] of Object.entries(perfiles)) {
    await c.query(`INSERT INTO inventory_sku_profiles(laboratory_id,sku_id,category_code,presentation,storage,purchase_unit,purchase_factor,reference_cost,default_supplier_id,
      yield_per_unit,yield_label,photo_key,notes) VALUES($1,$2,$3,$4,$5,$6,$7::numeric,$8::numeric,$9,$10::numeric,$11,$12,'Costo de referencia de EJEMPLO')`,
    [lab, skus[code].id, cat, pres, storage, pu, pf, cost, PRV[prv], yieldN, yieldL, photo]);
  }
  for (const [code, min, max] of [['SKU-ZIR-DISCO', '8', '40'], ['SKU-COCR', '500', '3000'], ['SKU-PORC-OPACA', '120', '600'], ['SKU-RESINA', '200', '1000'],
    ['SKU-TORNILLO', '20', '80'], ['SKU-COLORANTE', '30', '150'], ['SKU-FRESA-2MM', '4', '16'], ['SKU-YESO-IV', '2000', '10000']]) {
    await c.query('INSERT INTO inventory_reorder_points(laboratory_id,sku_id,warehouse_id,min_qty,max_qty,updated_by) VALUES($1,$2,$3,$4::numeric,$5::numeric,$6)',
      [lab, skus[code].id, PRINCIPAL, min, max, ADMIN_ID]);
  }
  const lotes = {};
  for (const r of (await c.query("SELECT l.id,s.code FROM stock_lots l JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id) WHERE l.laboratory_id=$1 AND l.code='LOTE-SINTETICO-001'",
    [lab])).rows) lotes[`${r.code}:LOTE-SINTETICO-001`] = {id: r.id, sku: r.code};

  // ── Línea de tiempo ─────────────────────────────────────────────────────────────────────────────────────────────────
  // Cada hecho se agenda con su instante y se ejecuta en orden; un hecho puede agendar otros posteriores (p. ej. el
  // despachador procesa a los minutos el evento de material adicional que crea un comando).
  const cola = [];
  let reloj = -Infinity, secuencia = 0;
  const plan = (ms, nombre, fn) => {
    if (ms < reloj) throw new Error(`semilla de Inventarios: «${nombre}» quedaría antes de un hecho ya ocurrido`);
    if (ms > now) throw new Error(`semilla de Inventarios: «${nombre}» quedaría en el futuro`);
    cola.push({ms, i: secuencia++, nombre, fn});
  };
  const op = (actor, command, ms) => operacion(c, config, {actor, command, at: iso(ms)});
  const aviso = (ms, {kind, title, body, entity, entityId, audience, severity = 'info'}) => c.query(`INSERT INTO notifications(laboratory_id,id,created_at,kind,severity,module,title,body,
    entity,entity_id,audience_permission) VALUES($1,$2,$3,$4,$5,'inventarios',$6,$7,$8,$9,$10)`, [lab, randomUUID(), iso(ms), kind, severity, title, body.slice(0, 200), entity, entityId, audience]);

  // Movimiento del libro mayor (el disparador heredado mantiene stock_balances; ninguna salida deja saldo negativo).
  const mov = async ({type, sku, lot, wh, qty, ms, actor = ALMACEN, operation, reason, order = null, work = null}) => {
    const id = randomUUID();
    await c.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,order_id,work_id,actor_id,operation_id,reason,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7::numeric,$8,$9,$10,$11,$12,$13,$14)`, [lab, id, skus[sku].id, lot, wh, type, qty, skus[sku].unit, order, work, actor, operation, reason, iso(ms)]);
    return id;
  };
  // Recepción general (recibirMaterial) o contra OC (recibirOrdenCompra): crea los lotes y un movimiento por línea.
  const recibir = async (ms, {wh = PRINCIPAL, reference, lines}) => {
    const operation = await op(ALMACEN, lines.some(l => l.po) ? 'recibirOrdenCompra' : 'recibirMaterial', ms);
    const creados = [];
    for (const l of lines) {
      const id = sid(`lote:${l.sku}:${l.code}`);
      await c.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at,created_at) VALUES($1,$2,$3,$4,$5::date,$6)', [lab, id, skus[l.sku].id, l.code, await vence(l.vence), iso(ms)]);
      lotes[l.code] = {id, sku: l.sku};
      creados.push(id);
    }
    const reception = randomUUID();
    await c.query(`INSERT INTO stock_receptions(laboratory_id,id,actor_id,operation_id,warehouse_id,reference,lab_date,created_lot_ids,received_at)
      VALUES($1,$2,$3,$4,$5,$6,$7::date,$8::uuid[],$9)`, [lab, reception, ALMACEN, operation, wh, reference, await fechaDe(iso(ms)), creados, iso(ms)]);
    const movs = [];
    for (const l of lines) movs.push(await mov({type: 'recepcion', sku: l.sku, lot: lotes[l.code].id, wh, qty: l.qty, ms, operation, reason: `recepción ${reference}`}));
    return {reception, operation, movs};
  };
  // Traspaso (par de movimientos 'ajuste' ligados), como transferir.
  const transferir = async (ms, {lot, from, to, qty, purpose = 'traspaso', reason, operation}) => {
    const {sku, id} = lot;
    const fromCode = from === PRINCIPAL ? 'ALMACEN-PRINCIPAL' : 'PRODUCCION', toCode = to === PRODUCCION ? 'PRODUCCION' : 'ALMACEN-PRINCIPAL';
    const out = await mov({type: 'ajuste', sku, lot: id, wh: from, qty: `-${qty}`, ms, operation, reason: `transferencia a ${toCode}: ${reason}`});
    const inn = await mov({type: 'ajuste', sku, lot: id, wh: to, qty, ms, operation, reason: `transferencia desde ${fromCode}: ${reason}`});
    const t = randomUUID();
    await c.query(`INSERT INTO inventory_transfers(laboratory_id,id,sku_id,lot_id,unit,from_warehouse_id,to_warehouse_id,quantity,out_movement_id,in_movement_id,purpose,reason,created_by,
      operation_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9,$10,$11,$12,$13,$14,$15)`,
    [lab, t, skus[sku].id, id, skus[sku].unit, from, to, qty, out, inn, purpose, reason, ALMACEN, operation, iso(ms)]);
    return t;
  };
  // Merma de almacén con motivo del catálogo (registrarMerma).
  const merma = async (ms, {lot, wh, qty, motivo, station = null, staff = null, note}) => {
    const operation = await op(ALMACEN, 'registrarMerma', ms);
    const m = await mov({type: 'merma', sku: lot.sku, lot: lot.id, wh, qty: `-${qty}`, ms, operation, reason: `merma (${motivo}): ${note}`});
    await c.query(`INSERT INTO inventory_losses(laboratory_id,id,movement_id,kind,sku_id,lot_id,warehouse_id,unit,quantity,reason_code,station_id,staff_id,note,created_by,operation_id,created_at)
      VALUES($1,$2,$3,'merma',$4,$5,$6,$7,$8::numeric,$9,$10,$11,$12,$13,$14,$15)`, [lab, randomUUID(), m, skus[lot.sku].id, lot.id, wh, skus[lot.sku].unit, qty, motivo,
      station ? sid(`estacion:${station}`) : null, staff ? sid(`personal:${staff}`) : null, note, ALMACEN, operation, iso(ms)]);
  };
  const retener = async (ms, {lot, wh = null, kind, reason, recall = null, operation = null}) => c.query(`INSERT INTO inventory_lot_holds(laboratory_id,id,lot_id,sku_id,warehouse_id,kind,
    reason,recall_id,created_by,operation_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [lab, randomUUID(), lot.id, skus[lot.sku].id, wh, kind, reason, recall, ALMACEN,
    operation ?? await op(ALMACEN, 'retenerLote', ms), iso(ms)]);

  // ── Reservas: el consumidor del evento orden_enviada (inventoryReservationConsumer), en el instante del despacho ─────────
  // 'reservada' si la cantidad completa cabe en la existencia utilizable libre a esa fecha (stock-availability.js); si no,
  // 'faltante'. Una reserva pendiente por trabajo y artículo; las demás quedan como historia.
  // D1 (David, 2026-10-04): la reserva nace al aprobar. El evento de una orden aún sin aprobar se publica sin reservar
  // (publicarEvento) y su demanda se reserva al aprobarla (reservarEvento, como reservarAlAprobar).
  const reservas = new Map(); // `${work}|${sku}` → reserva pendiente o la última surtida
  async function reservarEvento(eventId, ms) {
    const e = (await c.query('SELECT id,order_id,content FROM business_events WHERE laboratory_id=$1 AND id=$2', [lab, eventId])).rows[0];
    const wh = e.content.warehouse_id, fecha = await fechaDe(iso(ms));
    const lineas = e.content.demand.flatMap(w => w.lines.map(l => ({work_id: w.work_id, ...l}))).sort((a, b) => (a.sku_id < b.sku_id ? -1 : a.sku_id > b.sku_id ? 1 : 0));
    let reserved = 0, shortages = 0;
    for (const l of lineas) {
      const {l: libre} = await keyAvailability(c, config, wh, l.sku_id, fecha);
      const status = n4(l.quantity) <= n4(libre) ? 'reservada' : 'faltante';
      const id = randomUUID();
      await c.query(`INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id,created_at,updated_at)
        VALUES($1,$2,$3,$4,$5,$6,$7::numeric,$8,$9,$10,$11,$11)`, [lab, id, e.order_id, l.work_id, l.sku_id, wh, l.quantity, l.unit, status, e.id, iso(ms)]);
      reservas.set(`${l.work_id}|${l.sku_id}`, {id, quantity: n4(l.quantity), fulfilled: 0, status, warehouse_id: wh, unit: l.unit});
      if (status === 'reservada') reserved++; else shortages++;
    }
    return {wh, fecha, lines: lineas.length, reserved, shortages};
  }
  async function publicarEvento(eventId, ms, outcome) {
    await c.query('UPDATE business_events SET published_at=$3 WHERE laboratory_id=$1 AND id=$2', [lab, eventId, iso(ms)]);
    await c.query('INSERT INTO event_deliveries(laboratory_id,event_id,consumer,outcome,delivered_at) VALUES($1,$2,$3,$4,$5)', [lab, eventId, RESERVATION_CONSUMER,
      {...outcome, resolution_version: null, resolution: null}, iso(ms)]);
  }
  async function procesarEvento(eventId, ms) {
    const r = await reservarEvento(eventId, ms);
    await publicarEvento(eventId, ms, {status: 'reserved', warehouse_id: r.wh, lab_date: r.fecha, lines: r.lines, reserved: r.reserved, shortages: r.shortages});
  }
  async function publicarSinReservar(eventId, ms) {
    const e = (await c.query('SELECT content FROM business_events WHERE laboratory_id=$1 AND id=$2', [lab, eventId])).rows[0];
    await publicarEvento(eventId, ms, {status: 'pendiente_aprobacion', warehouse_id: e.content.warehouse_id, lines: e.content.demand.flatMap(w => w.lines).length,
      reserved: 0, shortages: 0});
  }

  // Lotes elegibles para salir hacia producción a una fecha (stock-availability.js): con caducidad vigente, sin retención
  // activa en ese almacén ni de todo el laboratorio. Almacén surte en orden FEFO, pero deja al final lo que vence en menos de
  // una semana (no alcanzaría a consumirse).
  const elegibles = async (sku, wh, ms) => (await c.query(`SELECT b.lot_id,b.on_hand::text AS on_hand FROM stock_balances b JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id)
    WHERE b.laboratory_id=$1 AND b.sku_id=$2 AND b.warehouse_id=$3 AND b.on_hand>0 AND l.expires_at IS NOT NULL AND l.expires_at>=$4::date
      AND NOT EXISTS(SELECT 1 FROM inventory_lot_holds h WHERE h.laboratory_id=b.laboratory_id AND h.lot_id=b.lot_id AND h.released_at IS NULL
        AND (h.warehouse_id IS NULL OR h.warehouse_id=b.warehouse_id))
    ORDER BY (l.expires_at<$4::date+7),l.expires_at,l.code`, [lab, skus[sku].id, wh, await fechaDe(iso(ms))])).rows;
  // Restricciones de un lote a una fecha para consumir lo entregado (restriccionesDeLotes): vencido, o con retención de todo el
  // laboratorio o de un recall.
  const restringido = async (lotId, ms) => (await c.query(`SELECT (l.expires_at IS NULL OR l.expires_at<$3::date
      OR EXISTS(SELECT 1 FROM inventory_lot_holds h WHERE h.laboratory_id=l.laboratory_id AND h.lot_id=l.id AND h.released_at IS NULL
        AND (h.warehouse_id IS NULL OR h.recall_id IS NOT NULL))) AS r
    FROM stock_lots l WHERE l.laboratory_id=$1 AND l.id=$2`, [lab, lotId, await fechaDe(iso(ms))])).rows[0].r;

  // ── Surtido (surtirMaterial): entrega a la custodia de producción; un movimiento y una custodia por lote ──────────────────
  async function surtir(ms, {orderId, lineas}) {
    const operation = await op(ALMACEN, 'surtirMaterial', ms);
    const movements = [], updated = [];
    for (const {work_id, sku} of lineas) {
      const r = reservas.get(`${work_id}|${skus[sku].id}`);
      if (!r || !['reservada', 'faltante'].includes(r.status)) throw new Error(`semilla: sin reserva pendiente de ${sku} para ${work_id}`);
      let resta = r.quantity - r.fulfilled;
      for (const lote of await elegibles(sku, r.warehouse_id, ms)) {
        if (resta <= 0) break;
        const x = Math.min(resta, n4(lote.on_hand));
        const id = await mov({type: 'surtido', sku, lot: lote.lot_id, wh: r.warehouse_id, qty: `-${t4(x)}`, ms, operation, reason: `surtido de reserva ${r.id}`, order: orderId,
          work: work_id});
        await c.query(`INSERT INTO inventory_delivery_custody(laboratory_id,delivery_movement_id,order_id,work_id,sku_id,lot_id,warehouse_id,unit,delivered,assigned,created_at,updated_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::numeric,$9::numeric,$10,$10)`, [lab, id, orderId, work_id, skus[sku].id, lote.lot_id, r.warehouse_id, r.unit, t4(x), iso(ms)]);
        movements.push({movement_id: id, reservation_id: r.id, work_id, sku_id: skus[sku].id, lot_id: lote.lot_id, quantity: t4(x), unit: r.unit});
        resta -= x;
      }
      if (resta > 0) throw new Error(`semilla: sin existencia elegible para surtir ${sku} (${t4(resta)}) a ${work_id}`);
      const issued = r.quantity - r.fulfilled;
      r.fulfilled = r.quantity;
      r.status = 'surtida';
      await c.query("UPDATE stock_reservations SET fulfilled=quantity,status='surtida' WHERE laboratory_id=$1 AND id=$2", [lab, r.id]);
      updated.push({reservation_id: r.id, work_id, sku_id: skus[sku].id, unit: r.unit, issued: t4(issued), fulfilled: t4(r.quantity), quantity: t4(r.quantity), status: 'surtida'});
    }
    await c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content,created_at)
      VALUES($1,$2,$3,$4,$5,'material_surtido',1,'1',$6,$7)`, [lab, randomUUID(), orderId, ALMACEN, operation,
      {order_id: orderId, warehouse_id: PRINCIPAL, lab_date: await fechaDe(iso(ms)), reservations: updated, lines: movements, synthetic: true}, iso(ms)]);
  }

  // Custodias con material asignado de un trabajo y artículo, en orden de entrega.
  const asignadas = async (work_id, sku) => (await c.query(`SELECT delivery_movement_id,order_id,lot_id,warehouse_id,unit,assigned::text AS assigned FROM inventory_delivery_custody
    WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3 AND assigned>0 ORDER BY created_at,delivery_movement_id`, [lab, work_id, skus[sku].id])).rows;
  const entrada = async (ms, {delivery, kind, quantity, actor, operation, source = null, workRevision = null, returnId = null, reasonCode = null, note = null, consumptionId = null,
    movementId = null}) => (await c.query(`INSERT INTO inventory_custody_entries(laboratory_id,id,delivery_movement_id,kind,quantity,source,work_revision,return_id,reason_code,note,
      consumption_id,movement_id,created_by,operation_id,created_at) VALUES($1,$2,$3,$4,$5::numeric,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING ${folio('MC', 'number')} AS folio`,
  [lab, randomUUID(), delivery, kind, quantity, source, workRevision, returnId, reasonCode, note?.slice(0, 1000) ?? null, consumptionId, movementId, actor, operation, iso(ms)])).rows[0].folio;
  const moverCustodia = (ms, delivery, d) => c.query(`UPDATE inventory_delivery_custody SET assigned=assigned+$3::numeric,in_return=in_return+$4::numeric,returned=returned+$5::numeric,
      consumed=consumed+$6::numeric,lost=lost+$7::numeric,revision=revision+1,updated_at=$8 WHERE laboratory_id=$1 AND delivery_movement_id=$2`,
  [lab, delivery, d.assigned ?? '0', d.in_return ?? '0', d.returned ?? '0', d.consumed ?? '0', d.lost ?? '0', iso(ms)]);

  // ── Consumo desde la custodia (consumirMaterial sin almacén) ──────────────────────────────────────────────────────────
  // Como en consumirMaterial (D20): lo que lleve el real por encima del estimado exige el motivo del catálogo, y lo que cubra
  // material aceptado como diferencia, la constancia de quien consume (`cubre`).
  const exceso = async (up, sku, q, motivo, cubre = false) => {
    const ex = await excesoDeConsumo(c, config, {workId: up.work_id, skuId: skus[sku].id, quantity: q});
    if (n4(ex.exceso) > 0 && !motivo) throw new Error(`semilla: ${up.code} consumiría ${sku} por encima de lo estimado sin motivo`);
    if (n4(ex.cubierto) > 0 && !cubre) throw new Error(`semilla: ${up.code} cubriría lo aceptado de ${sku} sin constancia`);
    return {...(n4(ex.exceso) > 0 ? {q: ex.exceso, motivo} : {q: '0', motivo: null}), cubierto: ex.cubierto};
  };
  async function consumir(ms, {up, sku, quantity, station, staff, motivo = null}) {
    const operation = await op(TECNICO, 'consumirMaterial', ms);
    let resta = n4(quantity);
    for (const k of await asignadas(up.work_id, sku)) {
      if (resta <= 0) break;
      if (await restringido(k.lot_id, ms)) throw new Error(`semilla: ${up.code} consumiría ${sku} de un lote restringido`);
      const x = Math.min(resta, n4(k.assigned));
      const ex = await exceso(up, sku, t4(x), motivo);
      const co = (await c.query(`INSERT INTO inventory_consumptions(laboratory_id,id,movement_id,delivery_movement_id,order_id,work_id,production_unit_id,sku_id,lot_id,warehouse_id,
          unit,quantity,station_id,staff_id,note,created_by,operation_id,created_at,excess_quantity,excess_reason_code)
        VALUES($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9,$10,$11::numeric,$12,$13,'Consumo registrado en estación (ejemplo).',$14,$15,$16,$17::numeric,$18)
        RETURNING id,${folio('CON', 'number')} AS folio`,
      [lab, randomUUID(), k.delivery_movement_id, up.order_id, up.work_id, up.id, skus[sku].id, k.lot_id, k.warehouse_id, k.unit, t4(x), station, staff, TECNICO, operation, iso(ms),
        ex.q, ex.motivo])).rows[0];
      await entrada(ms, {delivery: k.delivery_movement_id, kind: 'consumido', quantity: t4(x), actor: TECNICO, operation, source: 'asignado', consumptionId: co.id,
        note: `${co.folio}: consumo de ${up.code}`});
      await moverCustodia(ms, k.delivery_movement_id, {assigned: `-${t4(x)}`, consumed: t4(x)});
      resta -= x;
    }
    if (resta > 0) throw new Error(`semilla: ${up.code} no tiene ${sku} asignado suficiente para consumir`);
  }

  // ── Consumo directo de un almacén (consumirMaterial con almacén): salida 'consumo' y su registro; lo que excede lleva motivo
  async function consumirDirecto(ms, {up, sku, quantity, station, staff, motivo = null, note, cubre = false}) {
    const operation = await op(TECNICO, 'consumirMaterial', ms);
    const lote = (await c.query(`SELECT b.lot_id FROM stock_balances b JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id)
      WHERE b.laboratory_id=$1 AND b.warehouse_id=$2 AND b.sku_id=$3 AND b.on_hand>=$4::numeric ORDER BY l.expires_at,l.code`, [lab, PRINCIPAL, skus[sku].id, quantity])).rows;
    let lot = null;
    for (const x of lote) if (!(await restringido(x.lot_id, ms))) { lot = x.lot_id; break; }
    if (!lot) throw new Error(`semilla: no hay ${sku} libre en el almacén principal para el consumo directo de ${up.code}`);
    const ex = await exceso(up, sku, quantity, motivo, cubre);
    const m = await mov({type: 'consumo', sku, lot, wh: PRINCIPAL, qty: `-${quantity}`, ms, actor: TECNICO, operation, reason: `consumo ${up.code}`, order: up.order_id,
      work: up.work_id});
    await c.query(`INSERT INTO inventory_consumptions(laboratory_id,id,movement_id,order_id,work_id,production_unit_id,sku_id,lot_id,warehouse_id,unit,quantity,station_id,staff_id,
        note,created_by,operation_id,created_at,excess_quantity,excess_reason_code,covered_accepted_quantity)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::numeric,$12,$13,$14,$15,$16,$17,$18::numeric,$19,$20::numeric)`,
    [lab, randomUUID(), m, up.order_id, up.work_id, up.id, skus[sku].id, lot, PRINCIPAL, skus[sku].unit, quantity, station, staff, note, TECNICO, operation, iso(ms), ex.q, ex.motivo,
      ex.cubierto]);
  }

  // ── Diferencias (aceptarDiferencia y revisarDiferencia, D20): Coordinación cierra el pendiente con causa y motivo; con
  //    consumo cero la cierra la revisión técnica de Calidad. Solo planificación: libera la reserva que sobra ───────────
  async function cerrarLinea(ms, {up, sku, folioDif, causa, actor, operation}) {
    const r = reservas.get(`${up.work_id}|${skus[sku].id}`);
    if (r && ['reservada', 'faltante'].includes(r.status)) {
      await c.query("UPDATE stock_reservations SET status='cancelada' WHERE laboratory_id=$1 AND id=$2", [lab, r.id]);
      await c.query(`INSERT INTO inventory_reservation_actions(laboratory_id,id,reservation_id,action,previous_status,reason,actor_id,operation_id,created_at)
        VALUES($1,$2,$3,'cancelada',$4,$5,$6,$7,$8)`, [lab, randomUUID(), r.id, r.status, `Diferencia ${folioDif} aceptada (${causa}): se libera lo que la reserva ya no cubre`,
        actor, operation, iso(ms)]);
      r.status = 'cancelada';
    }
    await reponer(ms, {work_id: up.work_id, sku, actor, operation, motivo: `Lo que la línea aún necesita tras la diferencia ${folioDif}`});
  }
  async function diferencia(ms, {up, sku, causa, motivo}) {
    const operation = await op(COORDINACION, 'aceptarDiferencia', ms);
    const l = await lineaDemanda(c, config, up.work_id, skus[sku].id);
    if (n4(l.pending) <= 0) throw new Error(`semilla: ${up.code} no tiene diferencia de ${sku}`);
    if ((await asignadas(up.work_id, sku)).some(k => n4(k.assigned) > 0)) throw new Error(`semilla: ${up.code} cerraría ${sku} con material asignado`);
    const cero = n4(l.consumed) === 0, estado = cero ? 'en_revision' : 'aceptada', id = sid(`diferencia:${up.code}:${sku}`);
    const f = (await c.query(`INSERT INTO inventory_demand_differences(laboratory_id,id,order_id,work_id,sku_id,unit,cause,quantity,estimated,consumed,pending_before,reason,
        requested_by,request_operation_id,requested_at,review_reasons,status)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9::numeric,$10::numeric,$8::numeric,$11,$12,$13,$14,$15::text[],$16) RETURNING ${folio('DIF', 'number')} AS folio`,
    [lab, id, up.order_id, up.work_id, skus[sku].id, skus[sku].unit, causa, l.pending, l.estimated, l.consumed, motivo, COORDINACION, operation, iso(ms),
      cero ? ['consumo_cero'] : [], estado])).rows[0].folio;
    if (estado === 'aceptada') await cerrarLinea(ms, {up, sku, folioDif: f, causa, actor: COORDINACION, operation});
    else {
      await aviso(ms, {kind: 'inventario.diferencia_revision', severity: 'advertencia', title: `Diferencia ${f} por revisar (trabajo ${up.position})`,
        body: `${sku}: no fue necesario · revisión por consumo cero`, entity: 'orden', entityId: up.order_id,
        audience: 'calidad.revisar_diferencias'});
    }
    return {id, folio: f};
  }
  async function revisar(ms, {up, sku, dif, causa, nota}) {
    const operation = await op(CALIDAD, 'revisarDiferencia', ms);
    await c.query(`UPDATE inventory_demand_differences SET status='aceptada',reviewed_by=$3,review_operation_id=$4,reviewed_at=$5,review_result='confirmada',review_note=$6
      WHERE laboratory_id=$1 AND id=$2`, [lab, dif.id, CALIDAD, operation, iso(ms), nota]);
    await cerrarLinea(ms, {up, sku, folioDif: dif.folio, causa, actor: CALIDAD, operation});
  }

  // ── Atribución de una unidad abierta (atribuirUnidad): consumo directo desde PRODUCCION, por piezas ────────────────────
  let unidadAbierta = null;
  async function atribuir(ms, {up, station, staff, pieces = 1}) {
    const operation = await op(TECNICO, 'atribuirUnidad', ms);
    const ou = unidadAbierta;
    const previas = ou.piezas;
    const q = Math.round(((previas + pieces) / ou.capacidad) * 10000) - Math.round((previas / ou.capacidad) * 10000);
    ou.piezas += pieces;
    // Aplica a la reserva pendiente del trabajo, si la hay (aplicarConsumo); surtida, no aplica nada.
    const r = reservas.get(`${up.work_id}|${skus['SKU-ZIR-DISCO'].id}`);
    const aplicado = r && ['reservada', 'faltante'].includes(r.status) ? Math.min(q, r.quantity - r.fulfilled) : 0;
    const m = await mov({type: 'consumo', sku: 'SKU-ZIR-DISCO', lot: ou.lot.id, wh: PRODUCCION, qty: `-${t4(q)}`, ms, actor: TECNICO, operation,
      reason: `consumo ${up.code} · ${ou.folio}`, order: up.order_id, work: up.work_id});
    await c.query(`INSERT INTO inventory_consumptions(laboratory_id,id,movement_id,order_id,work_id,production_unit_id,sku_id,lot_id,warehouse_id,unit,quantity,reservation_id,
        applied_to_reservation,station_id,staff_id,open_unit_id,pieces,note,created_by,operation_id,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'disco',$10::numeric,$11,$12::numeric,$13,$14,$15,$16::numeric,$17,$18,$19,$20)`,
    [lab, randomUUID(), m, up.order_id, up.work_id, up.id, skus['SKU-ZIR-DISCO'].id, ou.lot.id, PRODUCCION, t4(q), aplicado ? r.id : null, t4(aplicado), station, staff, ou.id, String(pieces),
      'Restauración fresada del disco abierto (ejemplo).', TECNICO, operation, iso(ms)]);
    if (aplicado) {
      r.fulfilled += aplicado;
      await c.query(`UPDATE stock_reservations SET fulfilled=fulfilled+$3::numeric,status=CASE WHEN fulfilled+$3::numeric=quantity THEN 'surtida' ELSE status END
        WHERE laboratory_id=$1 AND id=$2`, [lab, r.id, t4(aplicado)]);
      if (r.fulfilled === r.quantity) r.status = 'surtida';
    }
  }

  // ── Devolución por UP (devolverMaterial): lo asignado vuelve al almacén, por entrega y al costo de esa entrega ─────────
  async function devolverUp(ms, {up, sku, quantity, wh, whCode, motivo, note}) {
    const operation = await op(ALMACEN, 'devolverMaterial', ms);
    let resta = n4(quantity);
    for (const k of await asignadas(up.work_id, sku)) {
      if (resta <= 0) break;
      const x = Math.min(resta, n4(k.assigned));
      const m = await mov({type: 'devolucion', sku, lot: k.lot_id, wh, qty: t4(x), ms, operation, reason: `devolución ${up.code}`, order: up.order_id, work: up.work_id});
      await entrada(ms, {delivery: k.delivery_movement_id, kind: 'devuelto_up', quantity: t4(x), actor: ALMACEN, operation, movementId: m,
        note: `${motivo === 'sustitucion' ? 'Para sustituir' : 'Sobrante'}: devuelto por ${up.code} a ${whCode} · ${note}`});
      await moverCustodia(ms, k.delivery_movement_id, {assigned: `-${t4(x)}`, returned: t4(x)});
      resta -= x;
    }
    if (resta > 0) throw new Error(`semilla: ${up.code} no tiene ${sku} asignado para devolver`);
    if (motivo === 'sustitucion') await reponer(ms, {work_id: up.work_id, sku, actor: ALMACEN, operation, motivo: `Sustitución del material devuelto por ${up.code}`});
  }

  // ── Material adicional (reponerNecesidad → reservarAdicional): congela la necesidad en un evento orden_enviada nuevo que el
  //    despachador procesa a los minutos ─────────────────────────────────────────────────────────────────────────────────
  async function reponer(ms, {work_id, sku, actor, operation, motivo}) {
    const n = await necesidadMaterial(c, config, work_id, skus[sku].id);
    if (n4(n.need) <= 0) return null;
    const previa = reservas.get(`${work_id}|${skus[sku].id}`);
    let total = n4(n.need), cancelada = null;
    if (previa && ['reservada', 'faltante'].includes(previa.status)) {
      await c.query("UPDATE stock_reservations SET status='cancelada' WHERE laboratory_id=$1 AND id=$2", [lab, previa.id]);
      await c.query(`INSERT INTO inventory_reservation_actions(laboratory_id,id,reservation_id,action,previous_status,reason,actor_id,operation_id,created_at)
        VALUES($1,$2,$3,'cancelada',$4,$5,$6,$7,$8)`, [lab, randomUUID(), previa.id, previa.status, `${motivo}: se reserva de nuevo junto con el material adicional`, actor, operation, iso(ms)]);
      total += previa.quantity - previa.fulfilled;
      cancelada = previa.id;
      previa.status = 'cancelada';
    }
    const w = (await c.query(`SELECT w.id AS work_id,w.order_id,i.category,v.catalog_item_id,v.catalog_item_version,v.quantity::text AS quantity FROM works w
      JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_items i ON (i.laboratory_id,i.id)=(v.laboratory_id,v.catalog_item_id) WHERE w.laboratory_id=$1 AND w.id=$2`, [lab, work_id])).rows[0];
    const [demanda] = await demandSnapshot(c, config, [w]);
    const receta = demanda.lines.find(l => l.sku_id === skus[sku].id);
    const linea = {sku_id: skus[sku].id, sku_code: sku, quantity: t4(total), unit: skus[sku].unit, ...(receta ? {per_unit: receta.per_unit, route_node: receta.route_node} : {})};
    const revisionOrden = (await c.query('SELECT revision FROM orders WHERE laboratory_id=$1 AND id=$2', [lab, w.order_id])).rows[0].revision;
    const id = randomUUID();
    await c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content,created_at)
      VALUES($1,$2,$3,$4,$5,'orden_enviada',$6,'2',$7,$8)`, [lab, id, w.order_id, actor, operation, revisionOrden,
      {work_ids: [work_id], demand: [{...demanda, lines: [linea], warnings: [], material_adicional: {motivo, quantity: n.need, reservation_cancelled: cancelada}}],
        warehouse_id: DEFAULT_WAREHOUSE_ID, contract_version: '2', origin: 'material_adicional'}, iso(ms)]);
    plan(ms + 6 * MIN, `material adicional ${sku}`, t => procesarEvento(id, t));
    return {event_id: id, quantity: n.need};
  }

  // ── Datos de órdenes y producción (semilla 040): eventos sin publicar, unidades y su paso por los nodos de material ────────
  const ORDEN = {};
  for (let i = 1; i <= 36; i++) ORDEN[sid(`orden:o${String(i).padStart(2, '0')}`)] = `o${String(i).padStart(2, '0')}`;
  const eventos = (await c.query(`SELECT id,order_id,created_at,content FROM business_events WHERE laboratory_id=$1 AND type='orden_enviada' AND published_at IS NULL
    ORDER BY sequence`, [lab])).rows;
  const ups = (await c.query(`SELECT pu.id,pu.code,pu.order_id,pu.work_id,pu.status,pu.delivered_at,w.position,w.work_revision FROM production_units pu
    JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id) WHERE pu.laboratory_id=$1`, [lab])).rows;
  const upDe = new Map(ups.map(u => [u.work_id, u]));
  // Llegada a cada nodo (primera entrada) y salida (primer movimiento que lo deja), con la estación y quien lo trabajó.
  const nodos = new Map((await c.query(`SELECT pu.id AS unit_id,n.node_code,n.station_id,x.llega,y.sale,y.tecnico
    FROM production_units pu JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version)=(pu.laboratory_id,pu.route_id,pu.route_version)
    CROSS JOIN LATERAL (SELECT min(ev.at) AS llega FROM production_unit_events ev WHERE ev.laboratory_id=pu.laboratory_id AND ev.unit_id=pu.id AND ev.to_node=n.ordinal) x
    LEFT JOIN LATERAL (SELECT ev.at AS sale,ev.technician_staff_id AS tecnico FROM production_unit_events ev WHERE ev.laboratory_id=pu.laboratory_id AND ev.unit_id=pu.id
      AND ev.from_node=n.ordinal AND ev.to_node IS DISTINCT FROM n.ordinal AND ev.at>=x.llega ORDER BY ev.at LIMIT 1) y ON true
    WHERE pu.laboratory_id=$1 AND x.llega IS NOT NULL`, [lab])).rows.map(r => [`${r.unit_id}|${r.node_code}`,
    {llega: new Date(r.llega).getTime(), sale: r.sale ? new Date(r.sale).getTime() : null, station: r.station_id, tecnico: r.tecnico}]));
  const staffPorDefecto = sid('personal:EMP-02');

  // ── 5. Historia de almacén ──────────────────────────────────────────────────────────────────────────────────────────
  // Recepciones generales (sin documento de compra: costo promedio o de referencia) con caducidades de ejemplo para tener
  // todos los estados: vencido con existencia (CD-2025-0220), por vencer (RA-2026-0870) y vigentes.
  for (const [dias, reference, lines] of [
    [200, 'REM-2026-0102 (ejemplo)', [{sku: 'SKU-COLORANTE', code: 'CD-2025-0220', qty: '30', vence: -10}]],
    [70, 'REM-2026-0177 (ejemplo)', [{sku: 'SKU-ZIR-DISCO', code: 'ZR-2026-0790', qty: '8', vence: 80}]],
    [60, 'REM-2026-0180 (ejemplo)', [{sku: 'SKU-RESINA', code: 'RA-2026-0870', qty: '1000', vence: 25}, {sku: 'SKU-RESINA', code: 'RA-2026-0905', qty: '500', vence: 60}]],
    [50, 'REM-2026-0188 (ejemplo)', [{sku: 'SKU-COCR', code: 'MC-2026-0664', qty: '1000', vence: 500}]],
    [45, 'REM-2026-0191 (ejemplo)', [{sku: 'SKU-TORNILLO', code: 'TP-2026-0310', qty: '12', vence: 700}]],
    [40, 'REM-2026-0193 (ejemplo)', [{sku: 'SKU-COLORANTE', code: 'CD-2026-0300', qty: '45', vence: 300}]],
    [30, 'REM-2026-0201 (ejemplo)', [{sku: 'SKU-FRESA-2MM', code: 'FR-2026-0101', qty: '8', vence: 900}, {sku: 'SKU-YESO-IV', code: 'YS-2026-0450', qty: '10000', vence: 200}]],
    [5, 'REM-2026-0240 (ejemplo)', [{sku: 'SKU-PORC-OPACA', code: 'PO-2026-0950', qty: '100', vence: 350}]]]) {
    plan(at(dias), `recepción ${reference}`, (ms => () => recibir(ms, {reference, lines}))(at(dias)));
  }

  // OC de ejemplo con las reglas de 043: aprobación vigente (de la orden o heredada de su solicitud) antes del envío.
  async function aprobarYEnviar(id, {aprobo, aprobada, envio}) {
    await c.query(`UPDATE inventory_purchase_orders SET approval_status='aprobada',approval_basis=$3,approved_by=$4,approved_at=$5,
        approval_note=CASE WHEN $4::uuid IS NULL THEN NULL ELSE 'Aprobada (ejemplo).' END,approval_fingerprint=inventory_purchase_order_fingerprint(laboratory_id,id),
        revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [lab, id, aprobo ? 'orden' : 'solicitudes', aprobo, iso(aprobada)]);
    await c.query(`UPDATE inventory_purchase_orders SET status='enviada',sent_by=$3,sent_at=$4,send_policy=$5::jsonb,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`,
      [lab, id, ALMACEN, iso(envio), JSON.stringify({requiere_aprobacion: true, aprobador_distinto: false, revision: 1})]);
  }
  // OC-00001 (PRV-A): creada, aprobada por Administración, enviada y recibida completa hace 35 días con su costo de compra.
  const oc1 = sid('oc:1');
  plan(at(41), 'OC-00001', async () => {
    const operation = await op(ALMACEN, 'crearOrdenCompra', at(41));
    await c.query(`INSERT INTO inventory_purchase_orders(laboratory_id,id,supplier_id,warehouse_id,status,expected_date,notes,created_by,operation_id,created_at)
      VALUES($1,$2,$3,$4,'borrador',$5::date,'Pedido de reposición (ejemplo).',$6,$7,$8)`, [lab, oc1, PRV['PRV-A'], PRINCIPAL, await vence(-35), ALMACEN, operation, iso(at(41))]);
    await c.query(`INSERT INTO inventory_purchase_order_lines(laboratory_id,purchase_order_id,line,sku_id,unit,quantity,unit_cost) VALUES
      ($1,$2,1,$3,'disco',10,455.0000),($1,$2,2,$4,'g',200,7.5000)`, [lab, oc1, skus['SKU-ZIR-DISCO'].id, skus['SKU-PORC-OPACA'].id]);
    await aprobarYEnviar(oc1, {aprobo: ADMIN_ID, aprobada: at(40.5), envio: at(40)});
  });
  plan(at(35), 'recepción OC-00001', async ms => {
    const r1 = await recibir(new Date(ms).getTime(), {reference: 'OC-00001', lines: [{sku: 'SKU-ZIR-DISCO', code: 'ZR-2026-0841', qty: '10', vence: 400, po: true},
      {sku: 'SKU-PORC-OPACA', code: 'PO-2026-0835', qty: '200', vence: 300, po: true}]});
    const rec1 = randomUUID();
    await c.query('INSERT INTO inventory_purchase_receipts(laboratory_id,id,purchase_order_id,reception_id,created_by,operation_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [lab, rec1, oc1, r1.reception, ALMACEN, r1.operation, ms]);
    await c.query(`INSERT INTO inventory_purchase_receipt_lines(laboratory_id,receipt_id,line,purchase_order_id,po_line,movement_id,sku_id,lot_id,quantity,unit_cost) VALUES
      ($1,$2,1,$3,1,$4,$5,$6,10,455.0000),($1,$2,2,$3,2,$7,$8,$9,200,7.5000)`,
    [lab, rec1, oc1, r1.movs[0], skus['SKU-ZIR-DISCO'].id, lotes['ZR-2026-0841'].id, r1.movs[1], skus['SKU-PORC-OPACA'].id, lotes['PO-2026-0835'].id]);
    await c.query('UPDATE inventory_purchase_order_lines SET received_qty=quantity WHERE laboratory_id=$1 AND purchase_order_id=$2', [lab, oc1]);
    await c.query("UPDATE inventory_purchase_orders SET status='recibida',revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [lab, oc1]);
  });

  // Bloqueo del lote inicial de tornillos (aviso de posible defecto de rosca, sin dictamen): su existencia deja de ser
  // utilizable y las reservas posteriores de tornillos dependen del lote TP-2026-0310 y de la OC-00002 en camino.
  plan(at(20), 'bloqueo de tornillos', ms => retener(new Date(ms).getTime(), {lot: lotes['SKU-TORNILLO:LOTE-SINTETICO-001'], kind: 'bloqueo',
    reason: 'El proveedor reporta posible defecto de rosca en este lote; en espera de su dictamen (ejemplo).'}));

  // Unidad abierta: un disco de ZR-2026-0841 pasa a PRODUCCION para fresar restauraciones unitarias (abrirUnidad).
  plan(at(16), 'apertura de unidad', async ms => {
    const t = new Date(ms).getTime(), operation = await op(ALMACEN, 'abrirUnidad', t);
    const transfer = await transferir(t, {lot: lotes['ZR-2026-0841'], from: PRINCIPAL, to: PRODUCCION, qty: '1', purpose: 'apertura_unidad', reason: 'apertura de unidad física', operation});
    const id = sid('unidad-abierta:1');
    const f = (await c.query(`INSERT INTO inventory_open_units(laboratory_id,id,sku_id,lot_id,unit,warehouse_id,transfer_id,capacity,yield_label,machine,note,opened_by,operation_id,opened_at)
      VALUES($1,$2,$3,$4,'disco',$5,$6,8,'restauraciones','Fresadora CAD/CAM · EJEMPLO','Disco abierto para coronas unitarias (ejemplo).',$7,$8,$9) RETURNING ${folio('UA', 'number')} AS folio`,
    [lab, id, skus['SKU-ZIR-DISCO'].id, lotes['ZR-2026-0841'].id, PRODUCCION, transfer, ALMACEN, operation, ms])).rows[0].folio;
    unidadAbierta = {id, folio: f, lot: lotes['ZR-2026-0841'], capacidad: 8, piezas: 0};
  });

  // Conteo aprobado (15 días): tornillos de TP-2026-0310, 12 en sistema y 11 contados → ajuste −1 aprobado por Administración.
  plan(at(15), 'conteo CC-00001', async ms => {
    const t = new Date(ms).getTime(), operation = await op(ALMACEN, 'crearConteo', t - 0.2 * DAY);
    const k = sid('conteo:1');
    await c.query(`INSERT INTO inventory_counts(laboratory_id,id,warehouse_id,scope,blind,status,notes,created_by,operation_id,created_at,submitted_by,submitted_at,decided_by,decided_at,decision_note)
      VALUES($1,$2,$3,'articulo',false,'aprobado','Conteo cíclico mensual (ejemplo).',$4,$5,$6,$4,$7,$8,$7,'Diferencia confirmada con evidencia (ejemplo).')`,
    [lab, k, PRINCIPAL, ALMACEN, operation, iso(t - 0.2 * DAY), ms, ADMIN_ID]);
    const opA = await op(ADMIN_ID, 'decidirConteo', t);
    const m = await mov({type: 'ajuste', sku: 'SKU-TORNILLO', lot: lotes['TP-2026-0310'].id, wh: PRINCIPAL, qty: '-1', ms: t, actor: ADMIN_ID, operation: opA, reason: 'conteo CC-00001 línea 1'});
    await c.query(`INSERT INTO inventory_count_lines(laboratory_id,count_id,line,warehouse_id,sku_id,lot_id,unit,expected_qty,counted_qty,book_qty_at_count,counted_by,counted_at,adjustment_movement_id,note)
      VALUES($1,$2,1,$3,$4,$5,'unidad',12,11,12,$6,$7,$8,'Un blíster abierto sin registro (ejemplo).')`,
    [lab, k, PRINCIPAL, skus['SKU-TORNILLO'].id, lotes['TP-2026-0310'].id, ALMACEN, iso(t - 0.1 * DAY), m]);
  });

  // Mermas de almacén con motivo del catálogo.
  plan(at(8), 'merma de resina', ms => merma(new Date(ms).getTime(), {lot: lotes['RA-2026-0870'], wh: PRINCIPAL, qty: '15', motivo: 'manipulacion', staff: 'ALM-01',
    note: 'Derrame al fraccionar un bote en almacén (ejemplo).'}));
  plan(at(4), 'merma de porcelana', ms => merma(new Date(ms).getTime(), {lot: lotes['PO-2026-0835'], wh: PRINCIPAL, qty: '5', motivo: 'contaminacion', staff: 'ALM-01',
    note: 'Frasco contaminado al reenvasar (ejemplo).'}));
  // Retención por inspección de recepción pendiente (lote completo, sin mover existencia).
  plan(at(4.9), 'retención de inspección', ms => retener(new Date(ms).getTime(), {lot: lotes['PO-2026-0950'], wh: PRINCIPAL, kind: 'cuarentena',
    reason: 'Inspección de recepción pendiente (ejemplo).'}));
  // Conteo en revisión (2 días): yeso con diferencia fuera de tolerancia, pendiente de aprobación.
  plan(at(2), 'conteo CC-00002', async ms => {
    const t = new Date(ms).getTime(), operation = await op(ALMACEN, 'crearConteo', t - 0.1 * DAY);
    const k = sid('conteo:2');
    await c.query(`INSERT INTO inventory_counts(laboratory_id,id,warehouse_id,scope,blind,status,notes,created_by,operation_id,created_at,submitted_by,submitted_at)
      VALUES($1,$2,$3,'articulo',false,'en_revision','Conteo cíclico de consumibles (ejemplo).',$4,$5,$6,$4,$7)`, [lab, k, PRINCIPAL, ALMACEN, operation, iso(t - 0.1 * DAY), ms]);
    await c.query(`INSERT INTO inventory_count_lines(laboratory_id,count_id,line,warehouse_id,sku_id,lot_id,unit,expected_qty,counted_qty,book_qty_at_count,counted_by,counted_at,note)
      VALUES($1,$2,1,$3,$4,$5,'g',10000,9800,10000,$6,$7,'Saco con humedad, pesaje menor (ejemplo).')`, [lab, k, PRINCIPAL, skus['SKU-YESO-IV'].id, lotes['YS-2026-0450'].id, ALMACEN,
      iso(t - 0.05 * DAY)]);
  });
  // Conteo móvil conciliado (1 día) de la porcelana PO-2026-0835: el saldo de ese momento.
  plan(at(1), 'conteo CC-00003', async ms => {
    const operation = await op(ALMACEN, 'conteoMovil', new Date(ms).getTime());
    const k = sid('conteo:3');
    const saldo = (await c.query('SELECT on_hand::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3', [lab, lotes['PO-2026-0835'].id, PRINCIPAL])).rows[0].q;
    await c.query(`INSERT INTO inventory_counts(laboratory_id,id,warehouse_id,scope,blind,status,created_by,operation_id,created_at,submitted_by,submitted_at,decided_by,decided_at,decision_note)
      VALUES($1,$2,$3,'movil',false,'aprobado',$4,$5,$6,$4,$6,$4,$6,'Conteo conciliado: sin diferencias.')`, [lab, k, PRINCIPAL, ALMACEN, operation, ms]);
    await c.query(`INSERT INTO inventory_count_lines(laboratory_id,count_id,line,warehouse_id,sku_id,lot_id,unit,expected_qty,counted_qty,book_qty_at_count,counted_by,counted_at)
      VALUES($1,$2,1,$3,$4,$5,'g',$6::numeric,$6::numeric,$6::numeric,$7,$8)`, [lab, k, PRINCIPAL, skus['SKU-PORC-OPACA'].id, lotes['PO-2026-0835'].id, saldo, ALMACEN, ms]);
  });
  // Recall abierto (1 día) del lote ZR-2026-0790: bloquea el lote en todos los almacenes y en la custodia de producción.
  plan(at(1), 'recall RC-00001', async ms => {
    const operation = await op(ALMACEN, 'iniciarRecall', new Date(ms).getTime());
    const rc = sid('recall:1');
    await c.query(`INSERT INTO inventory_recalls(laboratory_id,id,lot_id,sku_id,reason,severity,opened_by,operation_id,opened_at) VALUES($1,$2,$3,$4,$5,'alta',$6,$7,$8)`,
      [lab, rc, lotes['ZR-2026-0790'].id, skus['SKU-ZIR-DISCO'].id, 'Aviso del proveedor por posible microfractura del lote (ejemplo).', ALMACEN, operation, ms]);
    await retener(new Date(ms).getTime(), {lot: lotes['ZR-2026-0790'], kind: 'bloqueo', reason: 'Recall RC-00001: aviso del proveedor (ejemplo).', recall: rc, operation});
  });

  // Compras en curso: solicitud en comparación (2 cotizaciones), solicitud en aprobación y OC-00002 de tornillos enviada.
  // Almacén pide; las cotizaciones (con su precio) las registra y elige quien tiene el permiso de costos, «Pagos y costos», de
  // fábrica la cuenta de Recepción (AUD-03 y AUD-21); Administración aprueba.
  plan(at(9), 'solicitud de tornillos', async () => {
    const s3 = sid('solicitud:3');
    await c.query(`INSERT INTO inventory_purchase_requests(laboratory_id,id,sku_id,unit,warehouse_id,quantity,origin,reason,requested_by,operation_id,created_at,revision)
      VALUES($1,$2,$3,'unidad',$4,40,'reorden','Reposición de tornillos de pilar: el lote inicial está bloqueado (ejemplo).',$5,$6,$7,1)`, [lab, s3, skus['SKU-TORNILLO'].id, PRINCIPAL,
      ALMACEN, await op(ALMACEN, 'crearSolicitudCompra', at(9)), iso(at(9))]);
  });
  plan(at(8.5), 'cotización de tornillos', async () => {
    const s3 = sid('solicitud:3'), q3 = sid('cotizacion:3');
    await c.query(`INSERT INTO inventory_purchase_quotes(laboratory_id,id,request_id,supplier_id,unit_cost,lead_time_days,created_by,operation_id,created_at) VALUES($1,$2,$3,$4,92.0000,4,$5,$6,$7)`,
      [lab, q3, s3, PRV['PRV-C'], RECEPCION_ID, await op(RECEPCION_ID, 'registrarCotizacion', at(8.5)), iso(at(8.5))]);
    await c.query('UPDATE inventory_purchase_requests SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, s3]);
    // AUD-33 (067): la solicitud guarda quién eligió la cotización (aquí, «Pagos y costos»).
    await c.query("UPDATE inventory_purchase_requests SET status='en_aprobacion',selected_quote_id=$3,selected_by=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2",
      [lab, s3, q3, RECEPCION_ID]);
  });
  plan(at(8), 'aprobación de tornillos', async () => {
    await op(ADMIN_ID, 'decidirSolicitudCompra', at(8));
    await c.query(`UPDATE inventory_purchase_requests SET status='aprobada',decided_by=$3,decided_at=$4,decision_note='Aprobada (ejemplo).',approval_kind='explicita',revision=revision+1
      WHERE laboratory_id=$1 AND id=$2`, [lab, sid('solicitud:3'), ADMIN_ID, iso(at(8))]);
  });
  plan(at(7.5), 'OC-00002', async () => {
    const oc2 = sid('oc:2');
    await c.query(`INSERT INTO inventory_purchase_orders(laboratory_id,id,supplier_id,warehouse_id,status,expected_date,created_by,operation_id,created_at)
      VALUES($1,$2,$3,$4,'borrador',$5::date,$6,$7,$8)`, [lab, oc2, PRV['PRV-C'], PRINCIPAL, await vence(3), ALMACEN, await op(ALMACEN, 'crearOrdenCompra', at(7.5)), iso(at(7.5))]);
    await c.query(`INSERT INTO inventory_purchase_order_lines(laboratory_id,purchase_order_id,line,sku_id,unit,quantity,unit_cost) VALUES($1,$2,1,$3,'unidad',40,92.0000)`,
      [lab, oc2, skus['SKU-TORNILLO'].id]);
    await c.query("UPDATE inventory_purchase_requests SET status='convertida',purchase_order_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [lab, sid('solicitud:3'), oc2]);
  });
  plan(at(7), 'envío de OC-00002', () => aprobarYEnviar(sid('oc:2'), {aprobo: null, aprobada: at(8), envio: at(7)}));
  plan(at(3), 'solicitud de resina', async () => {
    const s1 = sid('solicitud:1');
    await c.query(`INSERT INTO inventory_purchase_requests(laboratory_id,id,sku_id,unit,warehouse_id,quantity,origin,reason,requested_by,operation_id,created_at,revision)
      VALUES($1,$2,$3,'g',$4,1000,'reorden','Reposición de resina por consumo (ejemplo).',$5,$6,$7,1)`, [lab, s1, skus['SKU-RESINA'].id, PRINCIPAL, ALMACEN,
      await op(ALMACEN, 'crearSolicitudCompra', at(3)), iso(at(3))]);
  });
  plan(at(2.5), 'cotizaciones de resina', async () => {
    for (const [prv, cost, lead] of [['PRV-C', '2.8000', 4], ['PRV-A', '3.1000', 6]]) {
      await c.query(`INSERT INTO inventory_purchase_quotes(laboratory_id,id,request_id,supplier_id,unit_cost,lead_time_days,valid_until,note,created_by,operation_id,created_at)
        VALUES($1,$2,$3,$4,$5::numeric,$6,$7::date,'Cotización por correo (ejemplo).',$8,$9,$10)`, [lab, sid(`cotizacion:1:${prv}`), sid('solicitud:1'), PRV[prv], cost, lead,
        await vence(20), RECEPCION_ID, await op(RECEPCION_ID, 'registrarCotizacion', at(2.5)), iso(at(2.5))]);
      await c.query('UPDATE inventory_purchase_requests SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, sid('solicitud:1')]);
    }
  });
  plan(at(2), 'solicitud de colorante', async () => {
    const s2 = sid('solicitud:2');
    await c.query(`INSERT INTO inventory_purchase_requests(laboratory_id,id,sku_id,unit,warehouse_id,quantity,origin,reason,requested_by,operation_id,created_at,revision)
      VALUES($1,$2,$3,'ml',$4,150,'manual','Colorante para campaña de carillas (ejemplo).',$5,$6,$7,1)`, [lab, s2, skus['SKU-COLORANTE'].id, PRINCIPAL, ALMACEN,
      await op(ALMACEN, 'crearSolicitudCompra', at(2)), iso(at(2))]);
  });
  plan(at(1.9), 'cotización de colorante', async () => {
    const s2 = sid('solicitud:2'), q2 = sid('cotizacion:2');
    await c.query(`INSERT INTO inventory_purchase_quotes(laboratory_id,id,request_id,supplier_id,unit_cost,lead_time_days,created_by,operation_id,created_at) VALUES($1,$2,$3,$4,24.0000,4,$5,$6,$7)`,
      [lab, q2, s2, PRV['PRV-C'], RECEPCION_ID, await op(RECEPCION_ID, 'registrarCotizacion', at(1.9)), iso(at(1.9))]);
    await c.query('UPDATE inventory_purchase_requests SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, s2]);
    await c.query("UPDATE inventory_purchase_requests SET status='en_aprobacion',selected_quote_id=$3,selected_by=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2",
      [lab, s2, q2, RECEPCION_ID]);
  });

  // ── 6. Material de las órdenes ──────────────────────────────────────────────────────────────────────────────────────
  // D1: el evento se procesa a los 6 minutos. Si la orden ya está aprobada, reserva entonces; si no, se publica sin reservar y
  // reserva al aprobarse. Una orden que sigue en revisión no reserva ni se surte.
  const aprobacion = new Map((await c.query('SELECT order_id,approved_at FROM order_admin WHERE laboratory_id=$1 AND approved_at IS NOT NULL', [lab])).rows
    .map(r => [r.order_id, new Date(r.approved_at).getTime()]));
  for (const e of eventos) {
    const key = ORDEN[e.order_id];
    const tEvento = new Date(e.created_at).getTime(), tProceso = tEvento + 6 * MIN, tAprobada = aprobacion.get(e.order_id) ?? null;
    let tReserva = null;
    if (tAprobada !== null && tAprobada <= tProceso) {
      tReserva = tProceso;
      plan(tProceso, `reservas ${key}`, ms => procesarEvento(e.id, new Date(ms).getTime()));
    } else {
      plan(tProceso, `demanda ${key}`, ms => publicarSinReservar(e.id, new Date(ms).getTime()));
      if (tAprobada !== null) {
        tReserva = tAprobada + MIN;
        plan(tReserva, `reservas al aprobar ${key}`, ms => reservarEvento(e.id, new Date(ms).getTime()));
      }
    }
    if (tReserva === null) continue;
    const lineas = e.content.demand.flatMap(d => d.lines.map(l => {
      const up = upDe.get(d.work_id) ?? null, nodo = up ? nodos.get(`${up.id}|${l.route_node}`) ?? null : null;
      return {work_id: d.work_id, sku: codigoDe[l.sku_id], quantity: l.quantity, up, nodo};
    }));
    if (!lineas.length) continue;
    const alcanzadas = lineas.filter(l => l.nodo);
    const sinNodo = lineas.find(l => l.up?.status === 'entregada' && !l.nodo?.sale);
    if (sinNodo) throw new Error(`semilla: ${sinNodo.up.code} se entregó sin pasar por el nodo de ${sinNodo.sku}`);
    // Surtido: Almacén entrega todo lo de la orden cuando su unidad llega al primer nodo con material. OT-0009 (puente
    // urgente) se surte por adelantado, en diseño.
    let tSurtido = null;
    if (key === 'o09') tSurtido = tReserva + 2 * H;
    else if (alcanzadas.length) tSurtido = Math.max(Math.min(...alcanzadas.map(l => l.nodo.llega)) - 40 * MIN, tReserva + 10 * MIN);
    if (tSurtido === null) continue;
    plan(tSurtido, `surtido ${key}`, ms => surtir(new Date(ms).getTime(), {orderId: e.order_id, lineas}));
    for (const l of alcanzadas) {
      if (!l.nodo.sale) continue; // la unidad sigue en el nodo: lo entregado espera su consumo
      const tConsumo = l.nodo.llega + (l.nodo.sale - l.nodo.llega) / 2;
      const station = l.nodo.station, staff = l.nodo.tecnico ?? staffPorDefecto;
      if (l.sku === 'SKU-ZIR-DISCO' && (key === 'o36' || key === 'o24')) {
        // La restauración se fresa del disco abierto (una pieza); el disco entregado no se usa.
        plan(tConsumo, `atribución ${key}`, ms => atribuir(new Date(ms).getTime(), {up: l.up, station, staff}));
        if (key === 'o36') {
          plan(tConsumo + 30 * MIN, `devolución ${key}`, ms => devolverUp(new Date(ms).getTime(), {up: l.up, sku: l.sku, quantity: '1', wh: PRINCIPAL, whCode: 'ALMACEN-PRINCIPAL',
            motivo: 'excedente', note: 'Disco sin usar: la corona se fresó del disco abierto (ejemplo).'}));
        } else {
          // OT-0024 se entrega con el disco todavía asignado: queda a la vista de Almacén como sobrante (entregarUnidades avisa).
          plan(new Date(l.up.delivered_at).getTime(), `sobrante ${key}`, ms => aviso(new Date(ms).getTime(), {kind: 'inventario.custodia_sobrante',
            title: 'Material en custodia de un trabajo entregado', body: `trabajo ${l.up.position}: 1.0000 disco de SKU-ZIR-DISCO`, entity: 'orden', entityId: e.order_id,
            audience: 'inventario.surtir'}));
        }
        continue;
      }
      if (l.sku === 'SKU-TORNILLO' && key === 'o27') {
        // El tornillo entregado llegó con el blíster abierto: vuelve a cuarentena para que Calidad lo evalúe y se surte otro.
        const tSub = tSurtido + 10 * MIN;
        plan(tSub, `sustitución ${key}`, ms => devolverUp(new Date(ms).getTime(), {up: l.up, sku: l.sku, quantity: '1', wh: CUARENTENA, whCode: 'CUARENTENA', motivo: 'sustitucion',
          note: 'Blíster abierto: se duda de su esterilidad (ejemplo).'}));
        plan(tSub + 20 * MIN, `surtido adicional ${key}`, ms => surtir(new Date(ms).getTime(), {orderId: e.order_id, lineas: [l]}));
      }
      // Diferencias de la historia (D20): todo ocurre mientras la unidad sigue en el nodo del material, antes de Calidad.
      const d20 = D20[`${key}|${l.sku}`];
      const enNodo = f => tConsumo + (l.nodo.sale - tConsumo) * f;
      if (d20?.tipo === 'menor') {
        const usado = t4(n4(l.quantity) - n4(d20.sobrante));
        plan(tConsumo, `consumo ${key} ${l.sku}`, ms => consumir(new Date(ms).getTime(), {up: l.up, sku: l.sku, quantity: usado, station, staff}));
        plan(enNodo(0.3), `sobrante ${key} ${l.sku}`, ms => devolverUp(new Date(ms).getTime(), {up: l.up, sku: l.sku, quantity: d20.sobrante, wh: PRINCIPAL,
          whCode: 'ALMACEN-PRINCIPAL', motivo: 'excedente', note: d20.motivo}));
        plan(enNodo(0.6), `diferencia ${key} ${l.sku}`, ms => diferencia(new Date(ms).getTime(), {up: l.up, sku: l.sku, causa: 'menor_consumo', motivo: d20.motivo}));
        if (d20.posterior) {
          plan(enNodo(0.8), `consumo posterior ${key} ${l.sku}`, ms => consumirDirecto(new Date(ms).getTime(), {up: l.up, sku: l.sku, quantity: d20.posterior, station,
            staff, note: d20.nota, cubre: true}));
        }
        continue;
      }
      if (d20?.tipo === 'cero') {
        plan(enNodo(0.2), `sin consumo ${key} ${l.sku}`, ms => devolverUp(new Date(ms).getTime(), {up: l.up, sku: l.sku, quantity: l.quantity,
          wh: d20.almacen === 'CUARENTENA' ? CUARENTENA : PRINCIPAL, whCode: d20.almacen ?? 'ALMACEN-PRINCIPAL', motivo: 'excedente', note: d20.motivo}));
        plan(enNodo(0.4), `diferencia ${key} ${l.sku}`, async ms => {
          const dif = await diferencia(new Date(ms).getTime(), {up: l.up, sku: l.sku, causa: d20.causa, motivo: d20.motivo});
          if (d20.revision) plan(enNodo(0.7), `revisión ${key} ${l.sku}`, ms2 => revisar(new Date(ms2).getTime(), {up: l.up, sku: l.sku, dif, causa: d20.causa, nota: d20.revision}));
        });
        continue;
      }
      plan(tConsumo, `consumo ${key} ${l.sku}`, ms => consumir(new Date(ms).getTime(), {up: l.up, sku: l.sku, quantity: l.quantity, station, staff}));
      if (d20?.tipo === 'mayor') {
        plan(enNodo(0.5), `consumo superior ${key} ${l.sku}`, ms => consumirDirecto(new Date(ms).getTime(), {up: l.up, sku: l.sku, quantity: d20.extra, station, staff,
          motivo: d20.motivo, note: d20.nota}));
      }
    }

    // OT-0014 (en producción, procesando): se pierden 2 g de la resina entregada por un error de mezclado; la pérdida conserva
    // su costo y el trabajo recupera su necesidad (reserva adicional pendiente de surtir).
    if (key === 'o14') {
      plan(tSurtido + 3 * H, 'pérdida OT-0014', async ms => {
        const t = new Date(ms).getTime(), l = lineas.find(x => x.sku === 'SKU-RESINA');
        const operation = await op(ALMACEN, 'resolverMaterialEntregado', t);
        const [k] = await asignadas(l.work_id, l.sku);
        await entrada(t, {delivery: k.delivery_movement_id, kind: 'perdido', quantity: '2.0000', actor: ALMACEN, operation, source: 'asignado', workRevision: l.up.work_revision,
          reasonCode: 'mezclado', note: 'Mezcla fuera de proporción: se descartó antes de empacar (ejemplo).'});
        await moverCustodia(t, k.delivery_movement_id, {assigned: '-2.0000', lost: '2.0000'});
        await reponer(t, {work_id: l.work_id, sku: l.sku, actor: ALMACEN, operation, motivo: `Material del trabajo ${l.up.position} perdido`});
      });
    }
    // OT-0020 (retrabajo): Calidad rechazó la corona y debe caracterizarse de nuevo: el colorante consumido se inutiliza
    // (conserva su costo y deja de satisfacer la demanda), se reserva otra vez y Almacén lo entrega para el retrabajo.
    if (key === 'o20') {
      const l = lineas.find(x => x.sku === 'SKU-COLORANTE');
      const rw = (await c.query('SELECT id,code,created_at FROM reworks WHERE laboratory_id=$1 AND unit_id=$2 ORDER BY created_at LIMIT 1', [lab, l.up.id])).rows[0];
      if (!rw) throw new Error('semilla: OT-0020 no tiene retrabajo registrado');
      const tRw = new Date(rw.created_at).getTime();
      plan(tRw + 30 * MIN, 'inutilización OT-0020', async ms => {
        const t = new Date(ms).getTime(), operation = await op(CALIDAD, 'inutilizarConsumo', t);
        await c.query(`INSERT INTO inventory_consumption_inutilizations(laboratory_id,id,order_id,work_id,sku_id,unit,quantity,reason,rework_id,created_by,operation_id,created_at)
          VALUES($1,$2,$3,$4,$5,'ml',0.2,$6,$7,$8,$9,$10)`, [lab, randomUUID(), e.order_id, l.work_id, skus[l.sku].id, `Retrabajo ${rw.code}: la caracterización debe repetirse (ejemplo).`,
          rw.id, CALIDAD, operation, ms]);
        await reponer(t, {work_id: l.work_id, sku: l.sku, actor: CALIDAD, operation, motivo: `Retrabajo del trabajo ${l.up.position}: la caracterización debe repetirse`});
      });
      plan(tRw + 70 * MIN, 'surtido del retrabajo OT-0020', ms => surtir(new Date(ms).getTime(), {orderId: e.order_id, lineas: [l]}));
    }
    // OT-0009: los discos surtidos del lote en recall no se consumen; Almacén registra su devolución para sustituirlos (queda
    // por recibir) y el trabajo vuelve a reservar lo que necesita.
    if (key === 'o09') {
      plan(at(0.5), 'devolución por recall OT-0009', async ms => {
        const t = new Date(ms).getTime(), l = lineas[0];
        const operation = await op(ALMACEN, 'resolverMaterialEntregado', t);
        for (const k of (await asignadas(l.work_id, l.sku)).filter(x => x.lot_id === lotes['ZR-2026-0790'].id)) {
          const id = randomUUID(), nota = 'Motivo: sustitución · lote en recall RC-00001 (ejemplo).';
          const dev = (await c.query(`INSERT INTO inventory_delivery_returns(laboratory_id,id,delivery_movement_id,order_id,work_id,sku_id,lot_id,unit,quantity,note,registered_by,
              operation_id,registered_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::numeric,$10,$11,$12,$13) RETURNING ${folio('DEV', 'number')} AS folio`,
          [lab, id, k.delivery_movement_id, e.order_id, l.work_id, skus[l.sku].id, k.lot_id, k.unit, k.assigned, nota, ALMACEN, operation, ms])).rows[0];
          await entrada(t, {delivery: k.delivery_movement_id, kind: 'devolucion_registrada', quantity: k.assigned, actor: ALMACEN, operation, source: 'asignado',
            workRevision: l.up.work_revision, returnId: id, note: nota});
          await moverCustodia(t, k.delivery_movement_id, {assigned: `-${k.assigned}`, in_return: k.assigned});
          await aviso(t, {kind: 'inventario.devolucion_por_recibir', title: `Devolución ${dev.folio} por recibir`, entity: 'entrega', entityId: k.delivery_movement_id,
            body: `${k.assigned} ${k.unit} de la entrega del trabajo ${l.up.position}: confirme cantidad y recepción física`, audience: 'inventario.recibir'});
        }
        await reponer(t, {work_id: l.work_id, sku: l.sku, actor: ALMACEN, operation, motivo: `Material del trabajo ${l.up.position} devuelto para sustituirlo`});
      });
    }
  }

  // ── Ejecución en orden ───────────────────────────────────────────────────────────────────────────────────────────────
  while (cola.length) {
    cola.sort((a, b) => a.ms - b.ms || a.i - b.i);
    const hecho = cola.shift();
    reloj = hecho.ms;
    await hecho.fn(iso(hecho.ms));
  }

  for (const [code, loc] of [['ZR-2026-0841', 'A-01-03'], ['ZR-2026-0790', 'A-01-05'], ['PO-2026-0835', 'A-02-04'], ['RA-2026-0870', 'REF-01'], ['RA-2026-0905', 'REF-01'],
    ['MC-2026-0664', 'A-03-01'], ['TP-2026-0310', 'A-04-02'], ['CD-2026-0300', 'A-02-04'], ['CD-2025-0220', 'A-02-04'], ['FR-2026-0101', 'A-04-02'], ['YS-2026-0450', 'A-03-01'],
    ['PO-2026-0950', 'A-02-04']]) {
    await c.query('INSERT INTO inventory_lot_locations(laboratory_id,lot_id,warehouse_id,location_id,updated_by) VALUES($1,$2,$3,$4,$5)', [lab, lotes[code].id, PRINCIPAL, ubic[loc], ALMACEN]);
  }
  await c.query('INSERT INTO inventory_lot_locations(laboratory_id,lot_id,warehouse_id,location_id,updated_by) VALUES($1,$2,$3,$4,$5)', [lab, lotes['ZR-2026-0841'].id, PRODUCCION,
    ubic['P-01-01'], ALMACEN]);

  // 7. Configuración de EJEMPLO SINTÉTICA (el laboratorio la confirma o cambia en Configuración).
  const motivo = 'Valores de EJEMPLO SINTÉTICOS; decisión pendiente del laboratorio (ver informe del módulo Inventarios)';
  await ajuste(c, config, 'inventario.costeo', {metodo: 'promedio_ponderado', moneda: 'MXN'},
    'Valor inicial aprobado por David (D11, 2026-10-04): promedio ponderado; el laboratorio puede elegir otro método');
  await ajuste(c, config, 'inventario.caducidad', {ventana_dias: 90, umbral_critico_dias: 30, categorias_sin_caducidad: ['aleaciones', 'repuestos']}, motivo);
  await ajuste(c, config, 'inventario.reorden', {dias_historial_consumo: 30, critico_pct_minimo: 50}, motivo);
  await ajuste(c, config, 'inventario.conteos', {requiere_aprobacion: true, aprobador_distinto: false, tolerancia_pct: 0, conteo_ciego: false}, motivo);
  await ajuste(c, config, 'inventario.compras', {requiere_aprobacion: true, aprobador_distinto: false, tolerancia_recepcion_pct: 0}, motivo);
  await ajuste(c, config, 'inventario.reservas', {dias_sin_avance: 15}, motivo);
  for (const [kind, audience] of [['inventario.recall', 'inventario.leer'], ['inventario.conteo', 'inventario.ajustar'], ['inventario.compra', 'inventario.aprobar_compras'], ['inventario.compra_precios', 'inventario.costos']]) {
    await c.query('INSERT INTO notification_rules(laboratory_id,kind,panel,email,audience_permission) VALUES($1,$2,true,false,$3) ON CONFLICT DO NOTHING', [lab, kind, audience]);
  }

  // 8. La historia debe cuadrar en cantidades y costos (los costos se congelan al confirmar; aquí se verifica lo demás).
  const auditoria = await auditarInventario(c, config, {costos: false});
  if (!auditoria.ok) {
    throw new Error(`semilla de Inventarios inconsistente: ${auditoria.checks.filter(x => x.failures).map(x => `${x.code} (${x.failures}: ${JSON.stringify(x.examples)})`).join('; ')}`);
  }
}
