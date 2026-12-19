import {randomUUID} from 'node:crypto';
import {currentSettings, fail, notify} from '../comun.js';
import {MODULO, bloquearClaves, calcula, compara, codigoCatalogo} from './inventarios.js';
import {reponerNecesidad} from './custodia.js';

// Diferencias entre lo estimado por la receta y lo consumido (D20, aprobada por David el 2026-10-04; migración 045).
// Cada línea de demanda (trabajo, versión vigente y artículo) separa el estimado, el real y lo aceptado
// (inventory_material_line). Aquí viven las reglas comunes a los comandos, las lecturas y la semilla.

export const CAUSAS = {menor_consumo: 'Menor consumo', no_necesario: 'No fue necesario', sustitucion: 'Sustitución autorizada'};
export const RAZONES_REVISION = {consumo_cero: 'consumo cero', sustitucion: 'sustitución', requisito_tecnico: 'requisito técnico', no_medible: 'material que no puede medirse'};
// Motivos para no confirmar una diferencia en la revisión técnica: la solicitud regresa a quien la registró y la línea sigue
// pendiente. No es una devolución de material: no hay movimientos, custodia ni existencias que cambien.
export const MOTIVOS_NO_CONFIRMACION = {pendiente_registro: 'Consumo pendiente de registrar', informacion_insuficiente: 'Información insuficiente',
  requisito_no_cumplido: 'Requisito técnico no cumplido', causa_incorrecta: 'Causa incorrecta', otro: 'Otro'};
export const ALCANCE_REQUISITOS = 'calidad.requisitos_tecnicos';
export const CATALOGO_EXCESO = 'motivos_consumo_adicional';

// Línea de demanda de un artículo en la versión vigente de un trabajo. Cantidades como texto numeric(14,4).
export async function lineaDemanda(c, config, workId, skuId) {
  return (await c.query(`SELECT estimated::text AS estimated,consumed::text AS consumed,accepted::text AS accepted,accepted_effective::text AS accepted_effective,
    duplicated::text AS duplicated,pending::text AS pending,excess::text AS excess,open_unit FROM inventory_material_line($1,$2,$3)`, [config.labId, workId, skuId])).rows[0];
}

// Material del artículo en la custodia del trabajo (bloqueado: orden común trabajo → custodias). Asignado y por resolver
// impiden cerrar la línea: lo entregado conserva su cantidad, responsable y estado hasta que se resuelva su destino.
export async function custodiaDeLinea(c, config, workId, skuId) {
  const filas = (await c.query(`SELECT assigned::text AS assigned,pending::text AS pending,in_return::text AS in_return,rejected::text AS rejected
    FROM inventory_delivery_custody WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3 ORDER BY delivery_movement_id FOR UPDATE`, [config.labId, workId, skuId])).rows;
  const suma = async campo => calcula(c, `coalesce((SELECT sum(v::numeric) FROM unnest($1::text[]) v),0)::numeric(14,4)`, [filas.map(f => f[campo])]);
  return {assigned: await suma('assigned'), pending: await suma('pending'), in_return: await suma('in_return'), rejected: await suma('rejected')};
}

// Requisitos técnicos explícitos (calidad.requisitos_tecnicos) que aplican a un artículo en el producto de un trabajo: los del
// artículo o de su familia, generales o de ese producto. Un mínimo se expresa por unidad del producto: el de la línea es
// mínimo × cantidad del trabajo. Sin requisitos registrados, ninguno: la receta nunca es un mínimo.
export async function requisitosAplicables(c, config, {skuId, productId, workQuantity}) {
  const ajuste = await currentSettings(c, config, ALCANCE_REQUISITOS);
  const lista = ajuste?.payload?.requisitos ?? [];
  if (!lista.length) return [];
  const art = (await c.query(`SELECT s.code,p.category_code FROM skus s LEFT JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id)
    WHERE s.laboratory_id=$1 AND s.id=$2`, [config.labId, skuId])).rows[0];
  const out = [];
  for (const r of lista) {
    if (r.articulo ? r.articulo !== art.code : r.categoria !== art.category_code) continue;
    if (r.producto !== null && r.producto !== productId) continue;
    const minimo = r.tipo === 'minimo' ? await calcula(c, 'round($1::numeric*$2::numeric,4)::numeric(14,4)', [r.minimo_por_unidad, workQuantity]) : null;
    out.push({codigo: r.codigo, tipo: r.tipo, descripcion: r.descripcion, referencia: r.referencia ?? null, minimo, settings_revision: ajuste.revision});
  }
  return out;
}

// Efecto de un consumo nuevo sobre su línea (versión vigente; incluye lo registrado antes en la misma transacción), en dos
// partes que no se solapan:
//  · exceso: lo que lleva el real por encima del estimado (E5-2). Sin estimado (artículo fuera de la receta), todo excede.
//  · cubierto: lo que cubre material que una diferencia aceptada declaró no consumido. Con aceptado A, la cobertura duplicada
//    de la línea es A − mín(A, máx(0, estimado − real)); cubierto es lo que este consumo le agrega.
export async function excesoDeConsumo(c, config, {workId, skuId, quantity}) {
  return (await c.query(`SELECT (greatest(0,l.consumed+$4::numeric-l.estimated)-greatest(0,l.consumed-l.estimated))::numeric(14,4)::text AS exceso,
      ((l.accepted-least(l.accepted,greatest(0,l.estimated-l.consumed-$4::numeric)))-(l.accepted-least(l.accepted,greatest(0,l.estimated-l.consumed))))
        ::numeric(14,4)::text AS cubierto,
      l.estimated::text AS estimated,l.consumed::text AS consumed,l.accepted::text AS accepted,l.accepted_effective::text AS accepted_effective
    FROM inventory_material_line($1,$2,$3) l`, [config.labId, workId, skuId, quantity])).rows[0];
}
// El consumo superior a lo estimado exige un motivo del catálogo (D20, E5-2); sin exceso no se guarda ninguno.
export async function motivoDeExceso(c, config, {exceso, motivo, sku, estimado}) {
  if (!(await compara(c, exceso, '>', '0'))) return null;
  if (!motivo) {
    fail(422, 'MOTIVO_EXCESO_REQUERIDO', `${sku.code}: el consumo supera lo estimado (${estimado} ${sku.unit}) en ${exceso} ${sku.unit}; elige el motivo del catálogo`);
  }
  await codigoCatalogo(c, config, CATALOGO_EXCESO, motivo, 'motivo');
  return motivo;
}

// Un consumo que cubre material que una diferencia aceptada declaró no consumido se registra solo con la constancia explícita
// de quien consume (regla 8: una aceptación y un consumo nunca quedan en contradicción silenciosa, tampoco si llegan a la vez).
// No es un motivo de exceso: la diferencia no cambia y la línea queda con cobertura duplicada «por revisar» (D25, 277): quien
// tiene produccion.aceptar_diferencias la ratifica o la revoca con motivo, y quien aceptó cada diferencia (quien la registró y, si
// pasó por revisión técnica, quien la confirmó) recibe un aviso.
// Devuelve la cantidad cubierta.
export async function constanciaDeCobertura(c, config, {cubierto, confirmado, sku, workId, skuId, auth = null}) {
  if (!(await compara(c, cubierto, '>', '0'))) return '0.0000';
  const difs = (await c.query(`SELECT string_agg('DIF-'||lpad(d.number::text,greatest(5,length(d.number::text)),'0'),', ' ORDER BY d.number) AS folios,
      sum(d.quantity)::numeric(14,4)::text AS aceptado,array_remove(array_cat(array_agg(DISTINCT d.requested_by),array_agg(DISTINCT d.reviewed_by)),NULL) AS aceptaron,min(d.order_id::text)::uuid AS order_id
    FROM inventory_demand_differences d JOIN works w ON (w.laboratory_id,w.id)=(d.laboratory_id,d.work_id)
    WHERE d.laboratory_id=$1 AND d.work_id=$2 AND d.sku_id=$3 AND d.status='aceptada' AND d.work_revision=w.work_revision
      AND NOT EXISTS(SELECT 1 FROM inventory_difference_reviews v WHERE v.laboratory_id=d.laboratory_id AND v.difference_id=d.id AND v.outcome='revocada')`,
  [config.labId, workId, skuId])).rows[0];
  if (!confirmado) {
    fail(409, 'CUBRE_DIFERENCIA_ACEPTADA', `${sku.code}: la línea tiene ${difs.aceptado} ${sku.unit} aceptados como diferencia (${difs.folios}); este consumo cubre ${cubierto} `
      + `${sku.unit} que esa diferencia declaró no consumido. Para registrarlo, confirma que lo sabe: la diferencia queda como historia y la línea, con cobertura `
      + 'duplicada hasta su revisión');
  }
  // D25: aviso a quien aceptó (menos a quien registra el consumo, que ya lo sabe por la constancia).
  for (const usuario of [...new Set(difs.aceptaron ?? [])].filter(u => u && u !== auth?.user_id)) {
    await notify(c, config, {kind: 'inventario.diferencia_contradicha', severity: 'advertencia', module: MODULO,
      title: `Un consumo contradice la diferencia ${difs.folios}`.slice(0, 200),
      body: `${sku.code}: se consumieron ${cubierto} ${sku.unit} que la diferencia aceptada declaró no consumidos. Ratifícala o revócala en Diferencias de consumo.`.slice(0, 500),
      entity: 'orden', entityId: difs.order_id, audienceUserId: usuario});
  }
  return calcula(c, '$1::numeric(14,4)', [cubierto]);
}

// Efectos de una diferencia aceptada (o confirmada por la revisión técnica): solo la planificación. La reserva abierta de la
// línea se cancela con su acción registrada y lo que la línea aún necesite (una sustitución parcial) se reserva de nuevo por la
// vía normal. No hay consumo, merma, movimiento ni cargo; la custodia y lo retenido no cambian.
export async function aplicarCierre(c, config, {work, skuId, folio, causa, auth, key}) {
  const abierta = (await c.query(`SELECT id,sku_id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3
    AND status IN ('reservada','faltante')`, [config.labId, work.id, skuId])).rows[0];
  let liberada = null;
  if (abierta) {
    await bloquearClaves(c, config, [{sku_id: abierta.sku_id, warehouse_id: abierta.warehouse_id}]);
    const r = (await c.query(`SELECT id,status,(quantity-fulfilled)::numeric(14,4)::text AS pendiente FROM stock_reservations WHERE laboratory_id=$1 AND id=$2
      AND status IN ('reservada','faltante') FOR UPDATE`, [config.labId, abierta.id])).rows[0];
    if (r) {
      await c.query("UPDATE stock_reservations SET status='cancelada' WHERE laboratory_id=$1 AND id=$2", [config.labId, r.id]);
      await c.query(`INSERT INTO inventory_reservation_actions(laboratory_id,id,reservation_id,action,previous_status,reason,actor_id,operation_id)
        VALUES($1,$2,$3,'cancelada',$4,$5,$6,$7)`, [config.labId, randomUUID(), r.id, r.status,
        `Diferencia ${folio} aceptada (${CAUSAS[causa].toLowerCase()}): se libera lo que la reserva ya no cubre`.slice(0, 500), auth.user_id, key]);
      liberada = {reservation_id: r.id, previous_status: r.status, quantity: r.pendiente};
    }
  }
  const adicional = await reponerNecesidad(c, config, {work, skuId, motivo: `Lo que la línea aún necesita tras la diferencia ${folio}`.slice(0, 200), auth, key});
  return {liberada, adicional: adicional ? {sku_code: adicional.sku_code, quantity: adicional.quantity, additional: adicional.additional} : null};
}
