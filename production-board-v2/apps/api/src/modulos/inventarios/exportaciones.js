import {z} from 'zod';
import {parse, uuid} from '../../contracts.js';
import {cursorFor, page, cursorParam, limitParam, isoText, KEY, fail} from '../../comun.js';
import {LEER, COSTOS, fechaLaboratorio, metodoCosteo, POSICIONES_SQL, POSICION_COLS, ocultosPorConteo} from '../../dominio/inventarios.js';
import {EXISTENCIAS_FILTROS, existenciasConsulta, KARDEX_FILTROS, kardexConsulta, valorPorArticuloSql, costeoDe} from './lecturas.js';
import {NO_CADUCA} from '../../dominio/caducidad.js';
import {fechaDiaTexto} from '../../../../../shared/fechas-texto.js';

// Exportaciones CSV de Inventarios (seguimiento de la auditoría, C11.15) y saldo por posición a una fecha (C11.03).
// Mismo formato que la exportación de órdenes: UTF-8 con BOM, coma como separador y CRLF (Excel la abre directamente).
// Un texto que empieza con = + - @ se neutraliza (inyección de fórmulas); un número se exporta tal cual. Los costos solo
// se exportan a quien tiene inventario.costos y con un método de costeo vigente. Una exportación nunca se trunca: si
// excede el máximo, se pide acotarla con filtros.
const MAX_FILAS = 50000;
// D18: un lote «no caduca» se exporta así, no con la fecha especial de PostgreSQL.
const caducidadCsv = x => (x === NO_CADUCA ? 'No caduca' : x);
const NUMERO = /^-?\d+(\.\d+)?$/;
export const celda = v => {
  let s = v === null || v === undefined ? '' : String(v);
  if (!NUMERO.test(s) && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function enviarCsv(reply, nombre, encabezado, filas) {
  if (filas.length > MAX_FILAS) fail(422, 'EXPORTACION_EXCEDIDA', `la exportación excede ${MAX_FILAS} filas; acótala con filtros (almacén, artículo o días)`);
  const lineas = [encabezado.map(celda).join(','), ...filas.map(f => f.map(celda).join(','))];
  reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${nombre}"`);
  return reply.send(`\uFEFF${lineas.join('\r\n')}\r\n`);
}
const ESTADO = {disponible: 'Disponible', reservado: 'Reservado', cuarentena: 'Cuarentena', caducado: 'Caducado', danado: 'Dañado', bloqueado: 'Bloqueado'};
const TIPO = {recepcion: 'Recepción', carga_inicial: 'Carga inicial', transferencia: 'Transferencia', surtido: 'Surtido', consumo: 'Consumo', devolucion: 'Devolución',
  merma: 'Merma', baja: 'Baja', ajuste: 'Ajuste', correccion: 'Corrección'};
const METODO = {estandar: 'Estándar', promedio_ponderado: 'Promedio ponderado', identificado_por_lote: 'Identificado por lote'};
const PROCEDENCIA = {compra: 'Compra', carga_inicial: 'Carga inicial', entrega: 'Costo de su entrega', correccion: 'Costo de lo corregido', promedio: 'Promedio',
  referencia: 'Referencia', estandar: 'Estándar', sin_costo: 'Sin costo'};
// Documento de origen de un movimiento del kardex (ORIGEN_MOVIMIENTO_SQL).
const documento = o => [
  o?.transfer && `${o.transfer.folio} (${o.transfer.direction === 'salida' ? 'a' : 'desde'} ${o.transfer.counterpart_code})`,
  o?.count?.folio,
  o?.loss && `${o.loss.folio}${o.loss.reason_label ? ` · ${o.loss.reason_label}` : ''}`,
  o?.consumption?.folio,
  o?.reception && `Recepción${o.reception.reference ? ` ${o.reception.reference}` : ''}`,
  o?.initial_load && `${o.initial_load.folio} · ${o.initial_load.reference}`,
  o?.correction && `${o.correction.folio} · ${o.correction.reason}`,
  o?.purchase_order && `${o.purchase_order.folio}${o.purchase_order.supplier ? ` · ${o.purchase_order.supplier}` : ''}`,
].filter(Boolean).join(' | ');

// Saldo por posición (artículo × lote × almacén) al cierre de un día del laboratorio: la suma de los movimientos del libro
// mayor registrados antes de que termine ese día. Solo cantidades: el valor a una fecha depende del método de costeo y del
// cierre de periodos (decisiones D11 y D12, abiertas).
const SALDOS_FILTROS = {fecha: z.iso.date(), q: z.string().trim().max(100).optional(), warehouse_id: uuid.optional(), sku_id: uuid.optional(), lot_id: uuid.optional()};
const SALDOS_SQL = `SELECT * FROM (SELECT m.sku_id,s.code AS sku_code,s.display_name AS sku_name,s.unit,m.lot_id,l.code AS lot_code,l.expires_at::text AS expires_at,
    m.warehouse_id,w.code AS warehouse_code,w.display_name AS warehouse_name,sum(m.quantity) AS q,max(m.created_at) AS ultimo
  FROM stock_movements m JOIN skus s ON (s.laboratory_id,s.id)=(m.laboratory_id,m.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(m.laboratory_id,m.lot_id)
  JOIN warehouses w ON (w.laboratory_id,w.id)=(m.laboratory_id,m.warehouse_id)
  WHERE m.laboratory_id=$1 AND m.created_at<(($2::date+1)::timestamp AT TIME ZONE $3)
    AND ($4::uuid IS NULL OR m.warehouse_id=$4) AND ($5::uuid IS NULL OR m.sku_id=$5) AND ($6::uuid IS NULL OR m.lot_id=$6)
    AND ($7::text IS NULL OR s.code ILIKE $7 OR s.display_name ILIKE $7 OR l.code ILIKE $7 OR w.code ILIKE $7)
  GROUP BY m.sku_id,s.code,s.display_name,s.unit,m.lot_id,l.code,l.expires_at,m.warehouse_id,w.code,w.display_name HAVING sum(m.quantity)<>0) x`;
async function saldosConsulta(c, config, q) {
  const hoy = await fechaLaboratorio(c, config);
  if (q.fecha > hoy) fail(400, 'DATOS_INVALIDOS', `la fecha no puede ser posterior a hoy (${fechaDiaTexto(hoy)})`);
  return {hoy, args: [config.labId, q.fecha, config.laboratoryTimezone, q.warehouse_id ?? null, q.sku_id ?? null, q.lot_id ?? null, q.q ? `%${q.q}%` : null]};
}

export function registrarExportaciones({read, config}) {
  // Un formateador por exportación: crearlo por fila cuesta CPU y memoria.
  const formateadorFechaHora = () => {
    const fmt = new Intl.DateTimeFormat('sv-SE', {timeZone: config.laboratoryTimezone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'});
    return ts => fmt.format(new Date(ts)).slice(0, 16);
  };

  // Existencias vigentes con los filtros de la pestaña Existencias.
  read('/api/v1/inventario/existencias.csv', LEER, async (c, req, auth, reply) => {
    const q = parse(z.strictObject(EXISTENCIAS_FILTROS), req.query ?? {});
    const fecha = await fechaLaboratorio(c, config);
    const costeo = await costeoDe(c, config, auth);
    const {where, args} = existenciasConsulta(config, fecha, costeo.metodo, q, (await ocultosPorConteo(c, config, auth)).lista);
    const rows = (await c.query(`${POSICIONES_SQL} SELECT ${POSICION_COLS} FROM costed WHERE ${where} ORDER BY sku_code,lot_code,warehouse_code LIMIT ${MAX_FILAS + 1}`,
      args)).rows;
    const costos = !!costeo.metodo;
    return enviarCsv(reply, `existencias-${fecha}.csv`,
      ['Código', 'Artículo', 'Unidad', 'Lote', 'Vence', 'Almacén', 'Ubicación', 'Estado', 'Existencia', 'Reservado', 'Libre',
        ...(costos ? ['Costo unitario', 'Valor', 'Procedencia del costo', 'Método de costeo'] : [])],
      rows.map(r => [r.sku_code, r.sku_name, r.unit, r.lot_code, caducidadCsv(r.expires_at), r.warehouse_code, r.location_code ?? '', ESTADO[r.state] ?? r.state,
        r.on_hand, r.reserved, r.free,
        ...(costos ? [r.unit_cost, r.value, PROCEDENCIA[r.cost_source] ?? r.cost_source, METODO[costeo.metodo]] : [])]));
  });

  // Kardex con los filtros de la pestaña Movimientos, en orden cronológico; con costos, el costo congelado del movimiento.
  read('/api/v1/inventario/kardex.csv', LEER, async (c, req, auth, reply) => {
    const q = parse(z.strictObject(KARDEX_FILTROS), req.query ?? {});
    const costeo = await costeoDe(c, config, auth);
    const k = kardexConsulta(config, q);
    const ocultos = await ocultosPorConteo(c, config, auth);
    const n = k.args.length;
    const rows = (await c.query(`SELECT k.*,mc.unit_cost::text AS unit_cost,mc.cost_source,round(k.quantity::numeric*mc.unit_cost,2)::text AS importe
      FROM (${k.sql}) k LEFT JOIN inventory_movement_costs($1,$${n + 1}::text) mc ON mc.movement_id=k.id ORDER BY k.ts,k.id LIMIT ${MAX_FILAS + 1}`,
    [...k.args, costeo.metodo])).rows.filter(r => ocultos.visible(r.sku_id));
    const costos = !!costeo.metodo;
    const fecha = await fechaLaboratorio(c, config);
    const fechaHora = formateadorFechaHora();
    return enviarCsv(reply, `kardex-${fecha}.csv`,
      ['Fecha y hora', 'Tipo', 'Código', 'Artículo', 'Lote', 'Almacén', 'Cantidad', 'Unidad', 'Documento', 'Orden', 'UP', 'Estación', 'Registró', 'Motivo',
        ...(costos ? ['Costo unitario', 'Importe', 'Procedencia del costo', 'Método de costeo'] : [])],
      rows.map(r => [fechaHora(r.ts), TIPO[r.kind] ?? r.kind, r.sku_code, r.sku_name, r.lot_code, r.warehouse_code, r.quantity, r.unit, documento(r.origin),
        r.origin?.order?.folio ?? '', r.origin?.unit?.code ?? '', r.origin?.station ?? '', r.origin?.staff ?? r.actor, r.reason ?? '',
        ...(costos ? [r.unit_cost, r.importe, PROCEDENCIA[r.cost_source] ?? r.cost_source ?? '', METODO[costeo.metodo]] : [])]));
  });

  // Valor por artículo: existencia de almacén y, aparte, lo entregado a producción que sigue en custodia (inventario en proceso).
  read('/api/v1/inventario/valor.csv', [COSTOS], async (c, req, auth, reply) => {
    parse(z.strictObject({}), req.query ?? {});
    const metodo = await metodoCosteo(c, config, auth);
    if (!metodo) fail(409, 'CONFIGURACION_PENDIENTE', 'el laboratorio no ha configurado inventario.costeo (método de costeo)');
    const fecha = await fechaLaboratorio(c, config);
    const ocultos = await ocultosPorConteo(c, config, auth);
    const articulos = (await c.query(valorPorArticuloSql('s.code'), [config.labId, fecha, metodo])).rows.filter(a => ocultos.visible(a.id));
    const custodia = new Map((await c.query(`SELECT sku_id,sum(open_qty)::text AS cantidad,round(sum(open_qty*unit_cost),2)::text AS valor,
      count(*) FILTER (WHERE unit_cost IS NULL)::int AS sin_costo FROM inventory_custody_value($1,$2::text) GROUP BY sku_id`, [config.labId, metodo])).rows.map(r => [r.sku_id, r]));
    return enviarCsv(reply, `valor-inventario-${fecha}.csv`,
      ['Código', 'Artículo', 'Unidad', 'Existencia en almacén', 'Disponible', 'Valor en almacén', 'Posiciones sin costo', 'Procedencia del costo',
        'En custodia de producción', 'Valor en custodia', 'Entregas sin costo', 'Método de costeo'],
      articulos.map(a => {
        const k = custodia.get(a.id);
        return [a.code, a.name, a.unit, a.existencia, a.disponible, a.valor === null ? '' : String(a.valor), a.sin_costo, PROCEDENCIA[a.cost_source] ?? a.cost_source ?? '',
          k?.cantidad ?? '0', k?.valor ?? (k ? '' : '0.00'), k?.sin_costo ?? 0, METODO[metodo]];
      }));
  });

  // Saldo por posición a una fecha (cantidades).
  read('/api/v1/inventario/saldos', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({...SALDOS_FILTROS, limit: limitParam(500, 200), cursor: cursorParam}), req.query ?? {});
    const {hoy, args} = await saldosConsulta(c, config, q);
    const codec = cursorFor({route: 'saldos', ...q, limit: undefined, cursor: undefined});
    const cur = codec.decode(q.cursor, [KEY, KEY, KEY]);
    const n = args.length;
    const rows = (await c.query(`${SALDOS_SQL} WHERE ($${n + 1}::text IS NULL OR (x.sku_code,x.lot_code,x.warehouse_code)>($${n + 1}::text,$${n + 2}::text,$${n + 3}::text))
      ORDER BY x.sku_code,x.lot_code,x.warehouse_code LIMIT $${n + 4}`, [...args, cur?.[0] ?? null, cur?.[1] ?? null, cur?.[2] ?? null, q.limit + 1])).rows;
    const total = (await c.query(`SELECT count(*)::int AS n FROM (${SALDOS_SQL}) t`, args)).rows[0].n;
    const out = page(rows, q.limit, codec, r => [r.sku_code, r.lot_code, r.warehouse_code]);
    const ocultos = await ocultosPorConteo(c, config, auth);
    out.items = out.items.filter(r => ocultos.visible(r.sku_id));
    const corte = (await c.query(`SELECT ${isoText('(($1::date+1)::timestamp AT TIME ZONE $2)')} AS t`, [q.fecha, config.laboratoryTimezone])).rows[0].t;
    return {fecha: q.fecha, lab_date: hoy, cut_at: corte, timezone: config.laboratoryTimezone, total,
      items: out.items.map(r => ({sku: {id: r.sku_id, code: r.sku_code, name: r.sku_name, unit: r.unit}, lot: {id: r.lot_id, code: r.lot_code, expires_at: r.expires_at},
        warehouse: {id: r.warehouse_id, code: r.warehouse_code, name: r.warehouse_name}, on_hand: String(r.q), last_movement_at: new Date(r.ultimo).toISOString()})),
      next_cursor: out.next_cursor, blind_count: ocultos.aviso};
  });
  read('/api/v1/inventario/saldos.csv', LEER, async (c, req, auth, reply) => {
    const q = parse(z.strictObject(SALDOS_FILTROS), req.query ?? {});
    const {args} = await saldosConsulta(c, config, q);
    const ocultos = await ocultosPorConteo(c, config, auth);
    const rows = (await c.query(`${SALDOS_SQL} ORDER BY x.sku_code,x.lot_code,x.warehouse_code LIMIT ${MAX_FILAS + 1}`, args)).rows.filter(r => ocultos.visible(r.sku_id));
    const fechaHora = formateadorFechaHora();
    return enviarCsv(reply, `saldos-al-${q.fecha}.csv`, ['Saldo al cierre del día', 'Código', 'Artículo', 'Unidad', 'Lote', 'Vence', 'Almacén', 'Existencia', 'Último movimiento'],
      rows.map(r => [q.fecha, r.sku_code, r.sku_name, r.unit, r.lot_code, caducidadCsv(r.expires_at), r.warehouse_code, String(r.q), fechaHora(r.ultimo)]));
  });
}
