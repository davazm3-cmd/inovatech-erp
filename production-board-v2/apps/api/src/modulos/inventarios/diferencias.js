import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../../security.js';
import {parse, uuid} from '../../contracts.js';
import {receiptFrom, shortText, optionalText, fail, audit, notify, isoText, cursorFor, page, cursorParam, limitParam, KEY, positiveQuantity,
  labScope, revision} from '../../comun.js';
import {MODULO, LEER, folio, compara, calcula, proyeccionMaterialValida, ocultosPorConteo} from '../../dominio/inventarios.js';
import {criterioAplicable} from '../../dominio/custodia.js';
import {CAUSAS, RAZONES_REVISION, MOTIVOS_NO_CONFIRMACION, lineaDemanda, custodiaDeLinea, requisitosAplicables, aplicarCierre} from '../../dominio/diferencias.js';
import {reponerNecesidad} from '../../dominio/custodia.js';
import {crearCacheLectura,frescuraDeLista} from '../../dominio/salud-cache.js';
import {opcionesLista} from '../../dominio/marca-autor.js';
import {demandaOriginalValida,DEMANDA_ORIGINAL_SQL} from '../../dominio/demanda-original.js';

// Diferencias entre lo estimado por la receta y lo consumido (D20, aprobada por David el 2026-10-04 con E1-2, E2-1, E3-2,
// E4-2 y E5-2; migración 045; docs/ERP-PENDIENTES.md §11.12).
// - Aceptar (produccion.aceptar_diferencias; quien registró el consumo puede aceptar su propia diferencia si tiene el
//   permiso): cierra el pendiente de planificación de una línea (trabajo, versión vigente y artículo) con causa, motivo y
//   responsable. Antes, lo entregado de ese artículo en la custodia del trabajo debe estar resuelto (consumo, devolución o
//   pérdida). Salvo una sustitución, cierra todo el pendiente.
// - Revisión técnica (calidad.revisar_diferencias, Calidad o el responsable técnico autorizado; aceptar no la concede):
//   obligatoria con consumo cero, sustitución, requisito técnico registrado o material que no puede medirse. Confirma la
//   diferencia o no la confirma con motivo: la solicitud regresa a quien la registró y la línea sigue pendiente, sin mover
//   material (no es una devolución de material). «Consumo pendiente de registrar» es un motivo para no confirmar.
// - Efectos (dominio/diferencias.js, aplicarCierre): solo la planificación. Se libera la reserva que sobra; no hay consumo,
//   merma, movimiento ni cargo, y la custodia y lo retenido no cambian. No sustituye la aprobación técnica del producto.
// - Correcciones: una administrativa (cabecera, fechas, prioridad, sede) no cambia la versión del trabajo y lo aceptado sigue
//   aplicando. Una técnica o de cantidad (variante, cantidad, descripción, instrucciones o datos dentales) crea una versión
//   nueva: la diferencia sigue siendo historia de su versión, la línea se reevalúa en la vigente (previous_difference_id) y
//   lo que ya no cierra se reserva de nuevo por la vía normal (modulos/correccion-ordenes.js).
// - Límites: la aceptación ordinaria cierra todo el pendiente de la línea (la sustitución, solo lo sustituido); una línea
//   atendida por una unidad abierta queda fuera de D20 mientras D7 siga sin decidir.
// - Cobertura duplicada (D25, David 2026-10-30, opción B; migración 272): un consumo posterior que cubre lo aceptado deja la
//   línea «por revisar». Quien tiene produccion.aceptar_diferencias ratifica o revoca cada diferencia con motivo, en un registro
//   nuevo (inventory_difference_reviews); la diferencia no se edita. Ratificar deja la parte vigente; revocar la saca de lo
//   aceptado y lo que la línea vuelva a necesitar se reserva por la vía normal. Una contradicción posterior abre otra revisión.
const ACEPTAR = ['produccion.aceptar_diferencias'];
const REVISAR = ['calidad.revisar_diferencias'];
const idParam = z.strictObject({id: uuid});
const codigo = z.string().trim().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/);
const ESTADOS = ['por_cerrar', 'en_revision', 'aceptadas', 'no_confirmadas', 'cobertura_duplicada', 'cobertura_por_revisar', 'exceso', 'reevaluar', 'fuera_d20', 'todas'];

const DIF_COLS = `d.id,${folio('DIF', 'd.number')} AS folio,d.order_id,d.work_id,d.work_revision::text AS work_revision,d.sku_id,s.code AS sku_code,d.unit,d.cause,
  d.quantity::text AS quantity,d.estimated::text AS estimated,d.consumed::text AS consumed,d.pending_before::text AS pending_before,d.reason,d.status,
  d.review_reasons,d.requirements,d.requirements_confirmed,d.requested_by,ru.display_name AS requested_by_name,${isoText('d.requested_at')} AS requested_at,
  d.reviewed_by,vu.display_name AS reviewed_by_name,${isoText('d.reviewed_at')} AS reviewed_at,d.review_result,d.review_reason,d.review_note,d.below_requirement_reason,
  (d.return_entry_id IS NOT NULL) AS from_return,
  d.substitute_sku_id,ss.code AS substitute_sku_code,d.substitute_unit,
  d.requirement_note,d.previous_difference_id,(SELECT ${folio('DIF', 'p.number')} FROM inventory_demand_differences p
    WHERE p.laboratory_id=d.laboratory_id AND p.id=d.previous_difference_id) AS previous_folio,
  (d.work_revision=w.work_revision) AS vigente,
  coalesce((SELECT jsonb_agg(jsonb_build_object('consumption_id',co.id,'folio',${folio('CON', 'co.number')},'quantity',co.quantity::text,'unit',co.unit)
    ORDER BY co.number) FROM inventory_difference_consumptions x JOIN inventory_consumptions_net co ON (co.laboratory_id,co.id)=(x.laboratory_id,x.consumption_id)
    WHERE x.laboratory_id=d.laboratory_id AND x.difference_id=d.id),'[]'::jsonb) AS substitute_consumptions,
  coalesce((SELECT jsonb_agg(jsonb_build_object('outcome',v.outcome,'reason',v.reason,'duplicated',v.duplicated::text,'by',vu2.display_name,
    'at',${isoText('v.created_at')}) ORDER BY v.created_at)
    FROM inventory_difference_reviews v JOIN users vu2 ON (vu2.laboratory_id,vu2.id)=(v.laboratory_id,v.created_by)
    WHERE v.laboratory_id=d.laboratory_id AND v.difference_id=d.id),'[]'::jsonb) AS coverage_reviews`;
const DIF_FROM = `inventory_demand_differences d JOIN skus s ON (s.laboratory_id,s.id)=(d.laboratory_id,d.sku_id)
  JOIN works w ON (w.laboratory_id,w.id)=(d.laboratory_id,d.work_id) JOIN users ru ON (ru.laboratory_id,ru.id)=(d.laboratory_id,d.requested_by)
  LEFT JOIN users vu ON (vu.laboratory_id,vu.id)=(d.laboratory_id,d.reviewed_by) LEFT JOIN skus ss ON (ss.laboratory_id,ss.id)=(d.laboratory_id,d.substitute_sku_id)`;
const diferencia = r => ({
  id: r.id, folio: r.folio, work_revision: r.work_revision, vigente: r.vigente, sku_code: r.sku_code, unit: r.unit, cause: r.cause, cause_label: CAUSAS[r.cause],
  quantity: r.quantity, estimated: r.estimated, consumed: r.consumed, pending_before: r.pending_before, reason: r.reason, status: r.status,
  review_reasons: r.review_reasons, requirements: r.requirements, requested_by: r.requested_by_name, requested_by_id: r.requested_by, requested_at: r.requested_at,
  review: r.reviewed_by ? {by: r.reviewed_by_name, by_id: r.reviewed_by, at: r.reviewed_at, result: r.review_result, reason: r.review_reason,
    reason_label: r.review_reason ? MOTIVOS_NO_CONFIRMACION[r.review_reason] : null, note: r.review_note, requirements_confirmed: r.requirements_confirmed,
    below_requirement_reason: r.below_requirement_reason} : null,
  // AUD-118: ligada a una devolución por excedente (aceptada en el paso, AUD-14 a, o parcial en revisión técnica).
  from_return: r.from_return,
  substitution: r.substitute_sku_id ? {sku_id: r.substitute_sku_id, sku_code: r.substitute_sku_code, unit: r.substitute_unit, quantity: r.quantity,
    requirement_note: r.requirement_note, consumptions: r.substitute_consumptions} : null,
  previous: r.previous_difference_id ? {id: r.previous_difference_id, folio: r.previous_folio} : null,
  // D25: revisiones por cobertura duplicada (ratificada o revocada); revocada deja de contar como aceptado.
  coverage_reviews: r.coverage_reviews ?? [], revoked: (r.coverage_reviews ?? []).some(v => v.outcome === 'revocada'),
});

// Trabajo vigente bloqueado (orden común: trabajo → custodias → claves de inventario → reservas) con su producto y cantidad.
// Primero la fila del trabajo, sola; después, en otra consulta (otra instantánea), su versión vigente. Si una corrección la
// cambió mientras se esperaba el bloqueo, con un join en la misma consulta PostgreSQL revalidaría la fila nueva contra la
// versión anterior de work_versions y el trabajo parecería inexistente.
async function trabajoBloqueado(c, config, workId) {
  if (!(await c.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, workId])).rowCount) {
    fail(404, 'NO_ENCONTRADO', 'trabajo inexistente');
  }
  return (await c.query(`SELECT w.id,w.order_id,w.position,w.work_revision::text AS work_revision,(w.retired_at IS NOT NULL) AS retirado,
      v.catalog_item_id,v.quantity::text AS work_quantity,oa.folio
    FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(w.laboratory_id,w.order_id)
    WHERE w.laboratory_id=$1 AND w.id=$2`, [config.labId, workId])).rows[0];
}
const demandaEnCurso = async (c, config, w) => (await c.query(`SELECT 1 FROM business_events e WHERE e.laboratory_id=$1 AND e.order_id=$2 AND e.type='orden_enviada'
  AND e.published_at IS NULL AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.content->'work_ids')='array' THEN e.content->'work_ids'
    ELSE '[]'::jsonb END) x WHERE x=$3::text) LIMIT 1`, [config.labId, w.order_id, w.id])).rowCount > 0;
// La custodia que impide cerrar es la del material de la línea y, en una sustitución, también la del material utilizado: lo
// entregado de esos artículos al trabajo (asignado o por resolver) puede ser consumo aún no registrado. La custodia de otras
// líneas del trabajo no bloquea esta: su control es el de su propia línea y el estado de materiales del trabajo (compuerta
// de Calidad), que no cambia por aceptar una diferencia.
async function exigirCustodiaResuelta(c, config, w, sku, rol = 'línea') {
  const k = await custodiaDeLinea(c, config, w.id, sku.id);
  if (await compara(c, k.assigned, '>', '0') || await compara(c, k.pending, '>', '0')) {
    fail(409, 'CUSTODIA_POR_RESOLVER', `${sku.code}${rol === 'sustituto' ? ' (material utilizado en la sustitución)' : ''}: el trabajo ${w.position} tiene `
      + `${k.assigned} ${sku.unit} asignados y ${k.pending} por resolver en su custodia; regístralo como consumo, devuélvelo al almacén o resuélvelo antes de `
      + 'cerrar la diferencia');
  }
  return k;
}

export function registrarDiferencias({read, command, config, app}) {
  // Refrescable (sprint 4a): el productor solo usa el cliente y el contexto que recibe.
  // LIS-30 (David, 2026-11-20): la lista acepta una foto de hasta 30 s para quien no acaba de escribir.
  const leerDiferencias=crearCacheLectura({nombre:'diferencias',limite:16,refrescables:app?.lecturasRefrescables??null,
    ...frescuraDeLista(config)});
  // ── Aceptar una diferencia ─────────────────────────────────────────────────────────────────────────────────────────
  command('/api/v1/inventario/diferencias', {
    name: 'aceptarDiferencia', permissions: ACEPTAR,
    schema: z.strictObject({
      // La versión del trabajo y el pendiente que vio quien acepta: una corrección o un consumo que llegue antes se detectan.
      work_id: uuid, sku_id: uuid, cause: z.enum(Object.keys(CAUSAS)), reason: shortText(1000), expected_work_revision: revision, expected_pending: positiveQuantity,
      substitution: z.strictObject({sku_id: uuid, quantity: positiveQuantity, consumption_ids: z.array(uuid).min(1).max(20), requirement_note: optionalText(500)})
        .nullable().optional().default(null),
      previous_difference_id: uuid.nullable().optional().default(null),
    }).refine(b => (b.cause === 'sustitucion') === (b.substitution !== null), 'la sustitución lleva el material utilizado, su consumo y la cantidad sustituida'),
    receipt: receiptFrom({operation_id: z.string(), difference_id: z.string(), folio: z.string(), status: z.string(), quantity: z.string(), unit: z.string(),
      review_reasons: z.array(z.string()), reservation_released: z.object({reservation_id: z.string(), previous_status: z.string(), quantity: z.string()}).nullable(),
      additional_reservation: z.object({sku_code: z.string(), quantity: z.string(), additional: z.string()}).nullable()}),
    execute: async ({client: c, auth, key, body}) => {
      const w = await trabajoBloqueado(c, config, body.work_id);
      if (w.retirado) fail(409, 'TRABAJO_RETIRADO', `el trabajo ${w.position} está retirado: no tiene demanda que cerrar`);
      if (w.work_revision !== body.expected_work_revision) {
        fail(409, 'VERSION_DISTINTA', `el trabajo ${w.position} cambió de versión (corrección): se consultó la ${body.expected_work_revision} y la vigente es la `
          + `${w.work_revision}; vuelve a consultar la línea`);
      }
      const sku = (await c.query('SELECT id,code,unit FROM skus WHERE laboratory_id=$1 AND id=$2', [config.labId, body.sku_id])).rows[0];
      if (!sku) fail(422, 'DATOS_INVALIDOS', 'artículo inexistente');
      if (await demandaEnCurso(c, config, w)) fail(409, 'DEMANDA_PENDIENTE', 'Inventarios aún no procesa la demanda de este trabajo; reintenta en unos segundos');
      const l = await lineaDemanda(c, config, w.id, sku.id);
      if (!(await compara(c, l.estimated, '>', '0'))) fail(422, 'SIN_DEMANDA', `el trabajo ${w.position} no tiene estimado de ${sku.code}`);
      if (l.open_unit) fail(409, 'LINEA_UNIDAD_ABIERTA', `${sku.code}: la línea la atendió una unidad abierta (rendimiento estimado, D7 sin decidir); no tiene diferencia que aceptar`);
      if (!(await compara(c, l.pending, '>', '0'))) {
        fail(409, 'SIN_DIFERENCIA', `${sku.code}: la línea no tiene pendiente (estimado ${l.estimated}, real ${l.consumed}, aceptado ${l.accepted})`);
      }
      if (!(await compara(c, l.pending, '=', body.expected_pending))) fail(409, 'PENDIENTE_CAMBIO', `el pendiente de ${sku.code} cambió: ahora es ${l.pending} ${sku.unit}`);
      const enRevision = (await c.query(`SELECT ${folio('DIF', 'number')} AS folio FROM inventory_demand_differences WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3
        AND work_revision=$4 AND status='en_revision'`, [config.labId, w.id, sku.id, w.work_revision])).rows[0];
      if (enRevision) fail(409, 'DIFERENCIA_EN_REVISION', `la diferencia ${enRevision.folio} de esta línea espera su revisión técnica`);
      await exigirCustodiaResuelta(c, config, w, sku);
      const cero = !(await compara(c, l.consumed, '>', '0'));
      if (body.cause === 'menor_consumo' && cero) {
        fail(422, 'CAUSA_NO_APLICA', 'sin consumo registrado no hay menor consumo: elige «no fue necesario» o sustitución; si falta registrar el consumo, regístralo');
      }
      if (body.cause === 'no_necesario' && !cero) fail(422, 'CAUSA_NO_APLICA', 'con consumo registrado, la diferencia es un menor consumo');
      // Sustitución: material utilizado (otro artículo), su consumo real en esta versión y la cantidad del previsto que sustituye.
      let cantidad = l.pending, sustituto = null, consumos = [];
      if (body.cause === 'sustitucion') {
        const s = body.substitution;
        sustituto = (await c.query('SELECT id,code,unit FROM skus WHERE laboratory_id=$1 AND id=$2', [config.labId, s.sku_id])).rows[0];
        if (!sustituto || sustituto.id === sku.id) fail(422, 'DATOS_INVALIDOS', 'el material utilizado debe ser otro artículo');
        await exigirCustodiaResuelta(c, config, w, sustituto, 'sustituto');
        if (!(await compara(c, s.quantity, '<=', l.pending))) fail(409, 'CANTIDAD_EXCEDE_PENDIENTE', `${sku.code}: pendiente ${l.pending} ${sku.unit}; se pidió sustituir ${s.quantity}`);
        cantidad = await calcula(c, '$1::numeric(14,4)', [s.quantity]);
        const ids = [...new Set(s.consumption_ids)];
        consumos = (await c.query(`SELECT co.id,${folio('CON', 'co.number')} AS folio,co.sku_id,co.work_revision::text AS work_revision,(co.quantity>0) AS vigente,
            EXISTS(SELECT 1 FROM inventory_difference_consumptions x JOIN inventory_demand_differences y ON (y.laboratory_id,y.id)=(x.laboratory_id,x.difference_id)
              WHERE x.laboratory_id=co.laboratory_id AND x.consumption_id=co.id AND y.status<>'no_confirmada') AS ligado
          FROM inventory_consumptions_net co WHERE co.laboratory_id=$1 AND co.work_id=$2 AND co.id=ANY($3::uuid[])`, [config.labId, w.id, ids])).rows;
        if (consumos.length !== ids.length) fail(422, 'DATOS_INVALIDOS', 'un consumo indicado no pertenece al trabajo');
        for (const co of consumos) {
          if (!co.vigente) fail(422, 'DATOS_INVALIDOS', `${co.folio} se corrigió por completo: ya no es consumo`);
          if (co.sku_id !== sustituto.id) fail(422, 'DATOS_INVALIDOS', `${co.folio} no es consumo de ${sustituto.code}`);
          if (co.work_revision !== w.work_revision) fail(409, 'VERSION_DISTINTA', `${co.folio} es de otra versión del trabajo`);
          if (co.ligado) fail(409, 'CONSUMO_YA_LIGADO', `${co.folio} ya justifica otra sustitución`);
        }
      }
      let previa = null;
      if (body.previous_difference_id) {
        previa = (await c.query(`SELECT id,${folio('DIF', 'number')} AS folio,work_id,sku_id,work_revision::text AS work_revision FROM inventory_demand_differences
          WHERE laboratory_id=$1 AND id=$2`, [config.labId, body.previous_difference_id])).rows[0];
        if (!previa || previa.work_id !== w.id || previa.sku_id !== sku.id || BigInt(previa.work_revision) >= BigInt(w.work_revision)) {
          fail(422, 'DATOS_INVALIDOS', 'la diferencia que se reevalúa debe ser de esta línea y de una versión anterior del trabajo');
        }
      }
      // Requisitos técnicos registrados: la aceptación no los omite. Un mínimo no se cierra por debajo (salvo que la revisión
      // técnica autorice una sustitución); toda línea con requisito pasa por revisión.
      const requisitos = await requisitosAplicables(c, config, {skuId: sku.id, productId: w.catalog_item_id, workQuantity: w.work_quantity});
      if (body.cause !== 'sustitucion') {
        for (const r of requisitos.filter(x => x.tipo === 'minimo')) {
          if (!(await compara(c, l.consumed, '>=', r.minimo))) {
            fail(409, 'REQUISITO_TECNICO', `${r.codigo}: el requisito técnico exige al menos ${r.minimo} ${sku.unit} de ${sku.code}; el consumo registrado es ${l.consumed}. `
              + 'Aceptar la diferencia no lo omite');
          }
        }
      }
      const criterio = await criterioAplicable(c, config, sku.id);
      const razones = [...(cero ? ['consumo_cero'] : []), ...(body.cause === 'sustitucion' ? ['sustitucion'] : []), ...(requisitos.length ? ['requisito_tecnico'] : []),
        ...(criterio?.metodo_medicion === 'no_soportado' ? ['no_medible'] : [])];
      const estado = razones.length ? 'en_revision' : 'aceptada';
      const id = randomUUID();
      const fila = (await c.query(`INSERT INTO inventory_demand_differences(laboratory_id,id,order_id,work_id,sku_id,unit,cause,quantity,estimated,consumed,pending_before,
          reason,requested_by,request_operation_id,review_reasons,requirements,status,substitute_sku_id,substitute_unit,requirement_note,previous_difference_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9::numeric,$10::numeric,$11::numeric,$12,$13,$14,$15::text[],$16::jsonb,$17,$18,$19,$20,$21)
        RETURNING ${folio('DIF', 'number')} AS folio,work_revision::text AS work_revision`,
      [config.labId, id, w.order_id, w.id, sku.id, sku.unit, body.cause, cantidad, l.estimated, l.consumed, l.pending, body.reason, auth.user_id, key, razones,
        JSON.stringify(requisitos), estado, sustituto?.id ?? null, sustituto?.unit ?? null, body.substitution?.requirement_note || null, previa?.id ?? null])).rows[0];
      for (const co of consumos) {
        await c.query('INSERT INTO inventory_difference_consumptions(laboratory_id,difference_id,consumption_id) VALUES($1,$2,$3)', [config.labId, id, co.id]);
      }
      let efectos = {liberada: null, adicional: null};
      if (estado === 'aceptada') {
        efectos = await aplicarCierre(c, config, {work: {id: w.id, order_id: w.order_id, position: w.position, retirado: false}, skuId: sku.id, folio: fila.folio,
          causa: body.cause, auth, key});
      } else {
        await notify(c, config, {kind: 'inventario.diferencia_revision', severity: 'advertencia', module: MODULO,
          title: `Diferencia ${fila.folio} por revisar (${w.folio}, trabajo ${w.position})`,
          body: `${sku.code}: ${CAUSAS[body.cause]} · ${cantidad} ${sku.unit} · revisión por ${razones.map(r => RAZONES_REVISION[r]).join(', ')}`.slice(0, 500),
          entity: 'orden', entityId: w.order_id, audience: 'calidad.revisar_diferencias'});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'diferencia', entityId: id,
        action: estado === 'aceptada' ? 'diferencia_aceptada' : 'diferencia_en_revision',
        data: {folio: fila.folio, order: w.folio, work_id: w.id, work_revision: fila.work_revision, sku: sku.code, cause: body.cause, quantity: cantidad,
          estimated: l.estimated, consumed: l.consumed, review_reasons: razones, requirements: requisitos.map(r => r.codigo),
          substitute: sustituto ? {sku: sustituto.code, consumptions: consumos.map(co => co.folio)} : null, previous: previa?.folio ?? null,
          reservation_released: efectos.liberada, additional_reservation: efectos.adicional}});
      return {status: 201, result: {operation_id: key, difference_id: id, folio: fila.folio, status: estado, quantity: cantidad, unit: sku.unit, review_reasons: razones,
        reservation_released: efectos.liberada, additional_reservation: efectos.adicional}};
    },
  });

  // ── Revisión técnica ───────────────────────────────────────────────────────────────────────────────────────────────
  command('/api/v1/inventario/diferencias/:id/revision', {
    name: 'revisarDiferencia', params: idParam, permissions: REVISAR,
    schema: z.strictObject({result: z.enum(['confirmada', 'no_confirmada']), reason_code: z.enum(Object.keys(MOTIVOS_NO_CONFIRMACION)).nullable().optional().default(null),
      note: shortText(1000), requirements_confirmed: z.array(codigo).max(50).optional().default([]), below_requirement_reason: optionalText(1000)})
      .refine(b => (b.result === 'no_confirmada') === (b.reason_code !== null), 'no confirmar exige el motivo; confirmar no lo lleva')
      .refine(b => b.result === 'confirmada' || !b.below_requirement_reason, 'el motivo para confirmar debajo del requisito técnico solo va al confirmar'),
    receipt: receiptFrom({operation_id: z.string(), difference_id: z.string(), folio: z.string(), status: z.string(),
      reservation_released: z.object({reservation_id: z.string(), previous_status: z.string(), quantity: z.string()}).nullable(),
      additional_reservation: z.object({sku_code: z.string(), quantity: z.string(), additional: z.string()}).nullable(),
      below_requirement: z.array(z.string())}),
    execute: async ({client: c, auth, key, params, body}) => {
      const pre = (await c.query('SELECT work_id FROM inventory_demand_differences WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!pre) fail(404, 'NO_ENCONTRADO');
      const w = await trabajoBloqueado(c, config, pre.work_id);
      const d = (await c.query(`SELECT d.id,${folio('DIF', 'd.number')} AS folio,d.sku_id,s.code AS sku_code,d.unit,d.cause,d.quantity::text AS quantity,
          d.consumed::text AS consumed,d.status,d.work_revision::text AS work_revision,d.requirements,d.substitute_sku_id,d.substitute_unit,ss.code AS substitute_code,
          d.return_entry_id
        FROM inventory_demand_differences d LEFT JOIN skus ss ON (ss.laboratory_id,ss.id)=(d.laboratory_id,d.substitute_sku_id)
          JOIN skus s ON (s.laboratory_id,s.id)=(d.laboratory_id,d.sku_id) WHERE d.laboratory_id=$1 AND d.id=$2 FOR UPDATE OF d`, [config.labId, params.id])).rows[0];
      if (d.status !== 'en_revision') fail(409, 'TRANSICION_INVALIDA', `la diferencia ${d.folio} ya fue revisada (${d.status})`);
      const sku = {id: d.sku_id, code: d.sku_code, unit: d.unit};
      let efectos = {liberada: null, adicional: null};
      const debajo = [];
      const motivoDebajo = body.below_requirement_reason || null;
      if (body.result === 'confirmada') {
        if (d.work_revision !== w.work_revision) {
          fail(409, 'VERSION_DISTINTA', `el trabajo ${w.position} cambió de versión (${w.work_revision}); la diferencia ${d.folio} es de la versión ${d.work_revision}: `
            + 'no la confirma y reevalúala en la versión vigente');
        }
        if (w.retirado) fail(409, 'TRABAJO_RETIRADO', `el trabajo ${w.position} está retirado`);
        const l = await lineaDemanda(c, config, w.id, d.sku_id);
        if (l.open_unit || !(await compara(c, l.pending, '>=', d.quantity))) {
          fail(409, 'PENDIENTE_CAMBIO', `${d.sku_code}: desde la solicitud cambió la línea (pendiente ${l.pending}, la diferencia cierra ${d.quantity}); no la confirma y solicita de nuevo`);
        }
        if (d.cause !== 'sustitucion' && !(await compara(c, l.consumed, '=', d.consumed))) {
          fail(409, 'PENDIENTE_CAMBIO', `${d.sku_code}: desde la solicitud se registró consumo (${d.consumed} → ${l.consumed}); no la confirma y solicita de nuevo`);
        }
        // AUD-118: la diferencia ligada a una devolución parcial por excedente cubre lo devuelto (ya en el almacén), no lo que el
        // trabajo conserva en su custodia: esa custodia es la del resto de la línea, que sigue pendiente (D20), y no impide confirmarla.
        if (!d.return_entry_id) await exigirCustodiaResuelta(c, config, w, sku);
        if (d.cause === 'sustitucion') await exigirCustodiaResuelta(c, config, w, {id: d.substitute_sku_id, code: d.substitute_code, unit: d.substitute_unit}, 'sustituto');
        const faltan = d.requirements.map(r => r.codigo).filter(x => !body.requirements_confirmed.includes(x));
        if (faltan.length) fail(422, 'REQUISITOS_SIN_CONFIRMAR', `confirma el cumplimiento de los requisitos técnicos ${faltan.join(', ')} o no confirma la diferencia`);
        // AUD-119 (David, 2026-10-08; migración 077): con el consumo debajo de un requisito técnico «mínimo», Calidad la confirma solo
        // con el motivo obligatorio (below_requirement_reason); la diferencia y la bitácora guardan la marca «debajo del requisito
        // técnico». Sin motivo, el rechazo de siempre. El motivo no se acepta si el consumo no queda debajo de ningún mínimo.
        if (d.cause !== 'sustitucion') {
          for (const r of d.requirements.filter(x => x.tipo === 'minimo')) {
            if (!(await compara(c, l.consumed, '>=', r.minimo))) {
              if (!motivoDebajo) {
                fail(409, 'REQUISITO_TECNICO', `${r.codigo}: exige al menos ${r.minimo} ${d.unit}; consumido ${l.consumed}. Para confirmarla debajo del requisito `
                  + 'técnico, escribe el motivo');
              }
              debajo.push(r.codigo);
            }
          }
        }
        if (motivoDebajo && !debajo.length) {
          fail(422, 'DATOS_INVALIDOS', `el consumo de ${d.sku_code} no queda debajo de ningún requisito técnico mínimo: confirma sin el motivo de «debajo del requisito técnico»`);
        }
        await c.query(`UPDATE inventory_demand_differences SET status='aceptada',reviewed_by=$3,review_operation_id=$4,reviewed_at=clock_timestamp(),review_result='confirmada',
          review_note=$5,requirements_confirmed=$6::text[],below_requirement_reason=$7 WHERE laboratory_id=$1 AND id=$2`, [config.labId, d.id, auth.user_id, key, body.note,
          d.requirements.length ? d.requirements.map(r => r.codigo) : null, debajo.length ? motivoDebajo : null]);
        // AUD-118: la diferencia ligada a una devolución parcial cierra la línea solo si cubre todo lo que sigue pendiente; si no, la
        // reserva abierta de la línea (lo que falta entregar) sigue haciendo falta y no se toca, como en AUD-14 (a).
        if (!d.return_entry_id || await compara(c, d.quantity, '=', l.pending)) {
          efectos = await aplicarCierre(c, config, {work: {id: w.id, order_id: w.order_id, position: w.position, retirado: false}, skuId: d.sku_id, folio: d.folio,
            causa: d.cause, auth, key});
        }
      } else {
        // No confirmar: la solicitud regresa a quien la registró. Nada más cambia: ni la línea, ni la custodia, ni existencias.
        await c.query(`UPDATE inventory_demand_differences SET status='no_confirmada',reviewed_by=$3,review_operation_id=$4,reviewed_at=clock_timestamp(),review_result='no_confirmada',
          review_reason=$5,review_note=$6 WHERE laboratory_id=$1 AND id=$2`, [config.labId, d.id, auth.user_id, key, body.reason_code, body.note]);
      }
      const estado = body.result === 'confirmada' ? 'aceptada' : 'no_confirmada';
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'diferencia', entityId: d.id,
        action: estado === 'aceptada' ? 'diferencia_confirmada' : 'diferencia_no_confirmada',
        data: {folio: d.folio, order: w.folio, sku: d.sku_code, result: body.result, reason: body.reason_code, requirements_confirmed: body.requirements_confirmed,
          reservation_released: efectos.liberada, additional_reservation: efectos.adicional,
          ...(debajo.length ? {below_requirement: true, below_requirement_codes: debajo, below_requirement_reason: motivoDebajo} : {})}});
      return {status: 200, result: {operation_id: key, difference_id: d.id, folio: d.folio, status: estado, reservation_released: efectos.liberada,
        additional_reservation: efectos.adicional, below_requirement: debajo}};
    },
  });

  // ── Cobertura duplicada: ratificar o revocar (D25) ──────────────────────────────────────────────────────────────────
  // La diferencia es aceptada, de la versión vigente y no revocada; su línea tiene cobertura duplicada mayor que la que esta
  // diferencia ya ratificó. Quien revisa ve la cobertura duplicada (expected_duplicated): si otro consumo llega antes, se detecta.
  command('/api/v1/inventario/diferencias/:id/cobertura', {
    name: 'revisarCoberturaDiferencia', params: idParam, permissions: ACEPTAR,
    schema: z.strictObject({result: z.enum(['ratificada', 'revocada']), reason: shortText(1000), expected_duplicated: positiveQuantity}),
    receipt: receiptFrom({operation_id: z.string(), difference_id: z.string(), folio: z.string(), result: z.string(), duplicated: z.string(),
      additional_reservation: z.object({sku_code: z.string(), quantity: z.string(), additional: z.string()}).nullable()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const pre = (await c.query('SELECT work_id FROM inventory_demand_differences WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!pre) fail(404, 'NO_ENCONTRADO');
      const w = await trabajoBloqueado(c, config, pre.work_id);
      const d = (await c.query(`SELECT d.id,${folio('DIF', 'd.number')} AS folio,d.sku_id,s.code AS sku_code,d.unit,d.status,d.work_revision::text AS work_revision,
          d.quantity::text AS quantity,d.requested_by,
          EXISTS(SELECT 1 FROM inventory_difference_reviews v WHERE v.laboratory_id=d.laboratory_id AND v.difference_id=d.id AND v.outcome='revocada') AS revocada,
          (SELECT max(v.duplicated)::text FROM inventory_difference_reviews v WHERE v.laboratory_id=d.laboratory_id AND v.difference_id=d.id
            AND v.outcome='ratificada') AS ratificada
        FROM inventory_demand_differences d JOIN skus s ON (s.laboratory_id,s.id)=(d.laboratory_id,d.sku_id)
        WHERE d.laboratory_id=$1 AND d.id=$2 FOR UPDATE OF d`, [config.labId, params.id])).rows[0];
      if (d.status !== 'aceptada') fail(409, 'TRANSICION_INVALIDA', `la diferencia ${d.folio} no está aceptada (${d.status}): no hay aceptación que revisar`);
      if (d.revocada) fail(409, 'DIFERENCIA_REVOCADA', `la diferencia ${d.folio} ya fue revocada`);
      if (d.work_revision !== w.work_revision) {
        fail(409, 'VERSION_DISTINTA', `la diferencia ${d.folio} es de la versión ${d.work_revision} del trabajo ${w.position}; la vigente es la ${w.work_revision}`);
      }
      const l = await lineaDemanda(c, config, w.id, d.sku_id);
      if (!(await compara(c, l.duplicated, '>', '0'))) fail(409, 'SIN_COBERTURA_DUPLICADA', `${d.sku_code}: ningún consumo contradice la diferencia ${d.folio}`);
      if (!(await compara(c, l.duplicated, '=', body.expected_duplicated))) {
        fail(409, 'COBERTURA_CAMBIO', `la cobertura duplicada de ${d.sku_code} cambió: ahora es ${l.duplicated} ${d.unit}; vuelve a consultar la línea`);
      }
      if (body.result === 'ratificada' && d.ratificada && !(await compara(c, l.duplicated, '>', d.ratificada))) {
        fail(409, 'YA_RATIFICADA', `la diferencia ${d.folio} ya se ratificó con ${d.ratificada} ${d.unit} de cobertura duplicada; nada nuevo la contradice`);
      }
      await c.query(`INSERT INTO inventory_difference_reviews(laboratory_id,id,difference_id,work_id,outcome,reason,duplicated,created_by,operation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7::numeric,$8,$9)`, [config.labId, randomUUID(), d.id, w.id, body.result, body.reason, l.duplicated, auth.user_id, key]);
      // Revocar: la diferencia deja de contar como aceptado; si la línea vuelve a necesitar material, se reserva por la vía normal.
      let adicional = null;
      if (body.result === 'revocada') {
        const r = await reponerNecesidad(c, config, {work: {id: w.id, order_id: w.order_id, position: w.position, retirado: w.retirado}, skuId: d.sku_id,
          motivo: `Lo que la línea vuelve a necesitar al revocar la diferencia ${d.folio}`.slice(0, 200), auth, key});
        adicional = r ? {sku_code: r.sku_code, quantity: r.quantity, additional: r.additional} : null;
      }
      if (d.requested_by !== auth.user_id) {
        await notify(c, config, {kind: 'inventario.diferencia_contradicha', severity: 'info', module: MODULO,
          title: `Diferencia ${d.folio} ${body.result} (${w.folio}, trabajo ${w.position})`,
          body: `${d.sku_code}: ${body.reason}`.slice(0, 500), entity: 'orden', entityId: w.order_id, audienceUserId: d.requested_by});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'diferencia', entityId: d.id,
        action: body.result === 'ratificada' ? 'diferencia_ratificada' : 'diferencia_revocada',
        data: {folio: d.folio, order: w.folio, sku: d.sku_code, quantity: d.quantity, duplicated: l.duplicated, reason: body.reason, additional_reservation: adicional}});
      return {status: 201, result: {operation_id: key, difference_id: d.id, folio: d.folio, result: body.result, duplicated: l.duplicated,
        additional_reservation: adicional}};
    },
  });

  // ── Lecturas ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  // Líneas de material de los trabajos vigentes: las de su demanda, las que tienen consumo en la versión vigente (un artículo
  // sin estimado es todo exceso) y las que tienen diferencias registradas en cualquier versión.
  const unidadesLinea = work => `coalesce((SELECT jsonb_agg(jsonb_build_object('id',pu.id,'code',pu.code,'status',pu.status) ORDER BY pu.unit_number)
    FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.work_id=${work}),'[]'::jsonb)`;
  const custodiaLinea = (work, sku) => `(SELECT jsonb_build_object('assigned',coalesce(sum(k.assigned),0)::numeric(14,4)::text,
    'pending',coalesce(sum(k.pending),0)::numeric(14,4)::text,'in_return',coalesce(sum(k.in_return),0)::numeric(14,4)::text,
    'rejected',coalesce(sum(k.rejected),0)::numeric(14,4)::text) FROM inventory_delivery_custody k
    WHERE k.laboratory_id=$1 AND k.work_id=${work} AND k.sku_id=${sku})`;
  const nodoPasado = (work,node) => `EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.work_id=${work} AND (pu.status<>'en_flujo'
    OR EXISTS(SELECT 1 FROM route_nodes rn WHERE (rn.laboratory_id,rn.route_id,rn.version)=(pu.laboratory_id,pu.route_id,pu.route_version)
      AND rn.node_code=${node} AND rn.ordinal<pu.node_ordinal)))`;
  // El corte solo necesita la clave de material y el nodo originales. Se usan
  // únicamente con ambas guardas; el fallback conserva la selección canónica.
  const demandasSql = proyeccionD20 => proyeccionD20 ? DEMANDA_ORIGINAL_SQL : `
      SELECT DISTINCT ON (e.order_id,d->>'work_id') e.order_id,d
      FROM business_events e CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(e.content->'demand')='array' THEN e.content->'demand' ELSE '[]'::jsonb END) d
      WHERE e.laboratory_id=$1 AND e.type='orden_enviada' AND (e.content->>'origin') IS DISTINCT FROM 'material_adicional'
      ORDER BY e.order_id,d->>'work_id',e.sequence DESC`;
  const lineasSql = (presentacion = true, proyeccionD20 = false) => `WITH demandas AS MATERIALIZED (${demandasSql(proyeccionD20)}), obras AS (
      SELECT w.laboratory_id,w.id AS work_id,w.order_id,w.position,w.work_revision,cv.display_name AS work_name,oa.folio
      FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version)
      JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(w.laboratory_id,w.order_id)
      WHERE w.laboratory_id=$1 AND w.retired_at IS NULL AND ($2::uuid IS NULL OR w.id=$2) AND ($3::uuid IS NULL OR w.order_id=$3)),
    pares AS (SELECT work_id,sku_id,max(route_node) AS route_node FROM (
        ${proyeccionD20 ? `SELECT o.work_id,u.sku_id::uuid AS sku_id,u.route_node FROM obras o
        JOIN demandas u ON u.order_id=o.order_id AND u.work_id=o.work_id::text` : `SELECT o.work_id,(l->>'sku_id')::uuid AS sku_id,l->>'route_node' AS route_node FROM obras o
        JOIN demandas u ON u.order_id=o.order_id AND u.d->>'work_id'=o.work_id::text
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(u.d->'lines')='array' THEN u.d->'lines' ELSE '[]'::jsonb END
          || CASE WHEN jsonb_typeof(u.d->'material_coverage')='array' THEN u.d->'material_coverage' ELSE '[]'::jsonb END) l
        -- H-P7-01: una línea con un artículo que no es uuid (evento malformado, p. ej. en cuarentena) se descarta, como en
        -- la proyección de la 099 (pg_input_is_valid); antes la conversión fallaba y la lista entera respondía 500. No cambia
        -- qué evento cuenta como demanda (081: la cuarentena no cambia la demanda).
        WHERE pg_input_is_valid(l->>'sku_id','uuid')`}
        UNION ALL SELECT co.work_id,co.sku_id,NULL FROM inventory_consumptions co JOIN obras o ON o.work_id=co.work_id
          WHERE co.laboratory_id=$1 AND co.work_revision=o.work_revision
        UNION ALL SELECT d.work_id,d.sku_id,NULL FROM inventory_demand_differences d JOIN obras o ON o.work_id=d.work_id WHERE d.laboratory_id=$1) x
      WHERE ($4::uuid IS NULL OR sku_id=$4) GROUP BY work_id,sku_id),
    dif_agr AS (SELECT d.work_id,d.sku_id,
      count(*) FILTER (WHERE d.work_revision=o.work_revision AND d.status='en_revision')::int AS en_revision,
      count(*) FILTER (WHERE d.work_revision=o.work_revision AND d.status='aceptada')::int AS aceptadas,
      (array_agg(d.status ORDER BY d.number DESC) FILTER (WHERE d.work_revision=o.work_revision))[1] AS ultimo,
      count(*) FILTER (WHERE d.work_revision<o.work_revision AND d.status<>'no_confirmada')::int AS anteriores,
      count(*)::int AS registros,
      -- D25: la cobertura duplicada que ya ratificó cada diferencia aceptada vigente (no revocada); la línea está «por revisar»
      -- mientras su cobertura duplicada supere la que ratificó alguna de ellas.
      min(coalesce((SELECT max(v.duplicated) FROM inventory_difference_reviews v WHERE v.laboratory_id=d.laboratory_id AND v.difference_id=d.id
        AND v.outcome='ratificada'),0)) FILTER (WHERE d.work_revision=o.work_revision AND d.status='aceptada' AND NOT EXISTS(SELECT 1
        FROM inventory_difference_reviews v WHERE v.laboratory_id=d.laboratory_id AND v.difference_id=d.id AND v.outcome='revocada')) AS ratificada
      FROM inventory_demand_differences d JOIN obras o ON o.work_id=d.work_id
      WHERE d.laboratory_id=$1 GROUP BY d.work_id,d.sku_id),
    base AS (SELECT o.*,p.sku_id,p.route_node,s.code AS sku_code,s.display_name AS sku_name,s.unit,
        coalesce(ml.estimated,0)::numeric(14,4) AS estimated,coalesce(ml.consumed,0)::numeric(14,4) AS consumed,
        coalesce(ml.accepted,0)::numeric(14,4) AS accepted,coalesce(ml.accepted_effective,0)::numeric(14,4) AS accepted_effective,
        coalesce(ml.duplicated,0)::numeric(14,4) AS duplicated,coalesce(ml.pending,0)::numeric(14,4) AS pending,
        coalesce(ml.excess,0)::numeric(14,4) AS excess,coalesce(ml.open_unit,false) AS open_unit,
        ${presentacion ? `${unidadesLinea('o.work_id')} AS units,` : ''}
        ${presentacion ? `${nodoPasado('o.work_id','p.route_node')} AS node_passed,` : ''}
        CASE WHEN coalesce(ml.pending,0)=0 OR coalesce(ml.open_unit,false) OR coalesce(ml.duplicated,0)>0 OR coalesce(da.en_revision,0)>0 THEN false
          WHEN coalesce(ml.consumed,0)>0 THEN true ELSE ${nodoPasado('o.work_id','p.route_node')} END AS node_for_status,
        ${presentacion ? `${custodiaLinea('o.work_id', 'p.sku_id')} AS custody,` : ''}
        coalesce(da.en_revision,0) AS en_revision,coalesce(da.aceptadas,0) AS aceptadas,da.ultimo,
        coalesce(da.anteriores,0) AS anteriores,coalesce(da.registros,0) AS registros,
        (coalesce(ml.duplicated,0)>0 AND coalesce(ml.duplicated,0)>coalesce(da.ratificada,0)) AS coverage_pending
      FROM obras o JOIN pares p ON p.work_id=o.work_id JOIN skus s ON (s.laboratory_id,s.id)=($1,p.sku_id)
      LEFT JOIN ${proyeccionD20 ? '(SELECT * FROM health_material_facts WHERE laboratory_id=$1)' : `inventory_material_lines($1,CASE WHEN $2::uuid IS NULL AND $3::uuid IS NULL THEN NULL
        ELSE ARRAY(SELECT work_id FROM obras) END)`} ml ON (ml.work_id,ml.sku_id)=(o.work_id,p.sku_id)
      LEFT JOIN dif_agr da ON (da.work_id,da.sku_id)=(o.work_id,p.sku_id)),
    lineas AS (SELECT b.*,CASE WHEN b.en_revision>0 THEN 'en_revision' WHEN b.open_unit THEN 'unidad_abierta'
        WHEN b.duplicated>0 THEN 'cobertura_duplicada' WHEN b.pending=0 AND b.accepted>0 THEN 'aceptada' WHEN b.pending=0 THEN 'completa'
        WHEN b.anteriores>0 AND b.aceptadas=0 AND b.ultimo IS NULL THEN 'reevaluar' WHEN b.ultimo='no_confirmada' THEN 'no_confirmada'
        WHEN b.node_for_status OR b.consumed>0 THEN 'por_cerrar' ELSE 'en_curso' END AS line_status FROM base b)
    SELECT * FROM lineas WHERE CASE $5::text WHEN 'por_cerrar' THEN line_status IN ('por_cerrar','no_confirmada') WHEN 'en_revision' THEN line_status='en_revision'
      WHEN 'aceptadas' THEN aceptadas>0 WHEN 'no_confirmadas' THEN line_status='no_confirmada' WHEN 'cobertura_duplicada' THEN duplicated>0
      WHEN 'cobertura_por_revisar' THEN coverage_pending WHEN 'exceso' THEN excess>0 WHEN 'reevaluar' THEN line_status='reevaluar' WHEN 'fuera_d20' THEN open_unit
      WHEN 'cualquiera' THEN true ELSE (line_status NOT IN ('en_curso','completa','unidad_abierta') OR excess>0 OR registros>0) END
      AND ($6::text IS NULL OR folio ILIKE $6 OR sku_code ILIKE $6 OR sku_name ILIKE $6 OR work_name ILIKE $6)`;
  const linea = r => ({work_id: r.work_id, order_id: r.order_id, folio: r.folio, position: r.position, work_name: r.work_name, work_revision: String(r.work_revision),
    units: r.units, sku: {id: r.sku_id, code: r.sku_code, name: r.sku_name, unit: r.unit}, estimated: String(r.estimated), real: String(r.consumed),
    accepted: String(r.accepted), accepted_effective: String(r.accepted_effective), duplicated: String(r.duplicated), pending: String(r.pending),
    excess: String(r.excess), open_unit: r.open_unit, custody: r.custody, status: r.line_status,
    node_passed: r.node_passed, in_review: r.en_revision, previous_versions: r.anteriores,
    coverage_review: Number(r.duplicated) > 0 ? (r.coverage_pending ? 'por_revisar' : 'ratificada') : null});
  const filtrosLista = {estado: z.enum(ESTADOS).optional().default('todas'), q: z.string().trim().max(100).optional(), order_id: uuid.optional(), work_id: uuid.optional(),
    sku_id: uuid.optional()};
  const args = q => [config.labId, q.work_id ?? null, q.order_id ?? null, q.sku_id ?? null, q.estado, q.q ? `%${q.q}%` : null];
  const permisos = auth => ({aceptar: labScope(auth, 'produccion.aceptar_diferencias'), revisar: labScope(auth, 'calidad.revisar_diferencias')});

  read('/api/v1/inventario/diferencias', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({...filtrosLista, limit: limitParam(500, 100), cursor: cursorParam}), req.query ?? {});
    const codec = cursorFor({route: 'diferencias', ...q, limit: undefined, cursor: undefined});
    const cur = codec.decode(q.cursor, [KEY, KEY, KEY]);
    const estadoSql = `CASE $5::text WHEN 'por_cerrar' THEN line_status IN ('por_cerrar','no_confirmada') WHEN 'en_revision' THEN line_status='en_revision'
      WHEN 'aceptadas' THEN aceptadas>0 WHEN 'no_confirmadas' THEN line_status='no_confirmada' WHEN 'cobertura_duplicada' THEN duplicated>0
      WHEN 'cobertura_por_revisar' THEN coverage_pending WHEN 'exceso' THEN excess>0 WHEN 'reevaluar' THEN line_status='reevaluar' WHEN 'fuera_d20' THEN open_unit
      WHEN 'cualquiera' THEN true ELSE (line_status NOT IN ('en_curso','completa','unidad_abierta') OR excess>0 OR registros>0) END`;
    // LIS-30: `calculado_en` es la hora de la instantánea de la foto (hasta 30 s antes; exacta para su autor).
    const meta = {};
    // D-9 (David, 2026-12-16): filas y totales dejan fuera lo que la persona cuenta a ciegas; la lista de ocultos va en la clave
    // de la foto, así nadie recibe la de otra persona.
    const ocultos = [...(await ocultosPorConteo(c, config, auth)).lista].sort();
    const data = await leerDiferencias(c,{lab:config.labId,filtros:q,ocultos},async c=> {
      // Una guarda ausente, incompleta o inválida conserva el SQL canónico completo.
      const proyeccionD20 = await proyeccionMaterialValida(c, config.labId) && await demandaOriginalValida(c,config.labId);
      return (await c.query(`WITH base AS MATERIALIZED (${lineasSql(false, proyeccionD20)}),
      seleccion AS (SELECT * FROM base WHERE ${estadoSql.replace('$5', '$11')} AND sku_id<>ALL($12::uuid[])
        AND ($7::text IS NULL OR (folio,lpad(position::text,6,'0'),sku_code)>($7::text,$8::text,$9::text))
        ORDER BY folio,position,sku_code LIMIT $10),
      presentadas AS (SELECT r.*,${nodoPasado('r.work_id','r.route_node')} AS node_passed,
        ${unidadesLinea('r.work_id')} AS units,${custodiaLinea('r.work_id', 'r.sku_id')} AS custody FROM seleccion r),
      cuenta AS (SELECT line_status,count(*)::int AS n,count(*) FILTER (WHERE excess>0)::int AS exceso,
        count(*) FILTER (WHERE duplicated>0)::int AS duplicada,count(*) FILTER (WHERE coverage_pending)::int AS por_revisar FROM base WHERE ${estadoSql.replace('$5', "'todas'")} AND sku_id<>ALL($12::uuid[]) GROUP BY line_status)
      SELECT coalesce((SELECT jsonb_agg(to_jsonb(r)||jsonb_build_object('estimated',r.estimated::text,'consumed',r.consumed::text,
        'accepted',r.accepted::text,'accepted_effective',r.accepted_effective::text,'duplicated',r.duplicated::text,
        'pending',r.pending::text,'excess',r.excess::text) ORDER BY r.folio,r.position,r.sku_code) FROM presentadas r),'[]'::jsonb) AS filas,
        coalesce((SELECT jsonb_agg(cu) FROM cuenta cu),'[]'::jsonb) AS cuenta,
        (SELECT count(*)::int FROM base WHERE open_unit AND sku_id<>ALL($12::uuid[])) AS fuera`,
      [...args({...q, estado: 'cualquiera'}), cur?.[0] ?? null, cur?.[1] ?? null, cur?.[2] ?? null, q.limit + 1, q.estado, ocultos])).rows[0];
    },{...opcionesLista(config,auth.user_id),meta});
    const rows = data.filas, cuenta = data.cuenta, fuera = data.fuera;
    const out = page(rows, q.limit, codec, r => [r.folio, String(r.position).padStart(6, '0'), r.sku_code]);
    return {items: out.items.map(linea), next_cursor: out.next_cursor, counts: Object.fromEntries(cuenta.map(r => [r.line_status, r.n])),
      excess_lines: cuenta.reduce((s, r) => s + r.exceso, 0), duplicated_lines: cuenta.reduce((s, r) => s + r.duplicada, 0),
      coverage_pending_lines: cuenta.reduce((s, r) => s + r.por_revisar, 0), excluded_lines: fuera,
      permissions: permisos(auth), calculado_en: meta.calculado_en ?? new Date().toISOString(), partial_total: ocultos.length > 0};
  });

  // Detalle de una línea: cantidades, custodia, reserva abierta, requisitos técnicos aplicables, consumos de la versión vigente
  // (con su exceso y motivo), historia de sus diferencias y los consumos de otro artículo que podrían justificar una sustitución.
  read('/api/v1/inventario/diferencias/linea', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({work_id: uuid, sku_id: uuid}), req.query ?? {});
    const [l] = (await c.query(`SELECT * FROM (${lineasSql()}) x`, [config.labId, q.work_id, null, q.sku_id, 'cualquiera', null])).rows;
    const w = (await c.query(`SELECT w.id,w.position,w.work_revision::text AS work_revision,v.catalog_item_id,v.quantity::text AS work_quantity,(w.retired_at IS NOT NULL) AS retirado
      FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) WHERE w.laboratory_id=$1 AND w.id=$2`,
    [config.labId, q.work_id])).rows[0];
    if (!w || !l) throw new ApiError(404, 'NO_ENCONTRADO');
    const requisitos = await requisitosAplicables(c, config, {skuId: q.sku_id, productId: w.catalog_item_id, workQuantity: w.work_quantity});
    const criterio = await criterioAplicable(c, config, q.sku_id);
    const reserva = (await c.query(`SELECT r.id,r.status,r.quantity::text AS quantity,r.fulfilled::text AS fulfilled,(r.quantity-r.fulfilled)::numeric(14,4)::text AS pending,
        wh.code AS warehouse_code FROM stock_reservations r JOIN warehouses wh ON (wh.laboratory_id,wh.id)=(r.laboratory_id,r.warehouse_id)
      WHERE r.laboratory_id=$1 AND r.work_id=$2 AND r.sku_id=$3 AND r.status IN ('reservada','faltante')`, [config.labId, q.work_id, q.sku_id])).rows[0] ?? null;
    const consumos = (await c.query(`SELECT co.id,${folio('CON', 'co.number')} AS folio,co.quantity::text AS quantity,co.captured_quantity::text AS captured_quantity,
        co.corrected_quantity::text AS corrected_quantity,co.unit,co.excess_quantity::text AS excess_quantity,
        co.covered_accepted_quantity::text AS covered_accepted_quantity,
        co.excess_reason_code,t.label AS excess_reason_label,(co.delivery_movement_id IS NOT NULL) AS desde_custodia,co.open_unit_id IS NOT NULL AS unidad_abierta,
        u.display_name AS registered_by,${isoText('co.created_at')} AS at,pu.code AS unit_code
      FROM inventory_consumptions_net co JOIN works w ON (w.laboratory_id,w.id)=(co.laboratory_id,co.work_id) JOIN users u ON (u.laboratory_id,u.id)=(co.laboratory_id,co.created_by)
      LEFT JOIN production_units pu ON (pu.laboratory_id,pu.id)=(co.laboratory_id,co.production_unit_id)
      LEFT JOIN tech_catalog_items t ON (t.laboratory_id,t.catalog_key,t.code)=(co.laboratory_id,co.excess_reason_catalog,co.excess_reason_code)
      WHERE co.laboratory_id=$1 AND co.work_id=$2 AND co.sku_id=$3 AND co.work_revision=w.work_revision ORDER BY co.number`, [config.labId, q.work_id, q.sku_id])).rows;
    const diferencias = (await c.query(`SELECT ${DIF_COLS} FROM ${DIF_FROM} WHERE d.laboratory_id=$1 AND d.work_id=$2 AND d.sku_id=$3 ORDER BY d.number DESC`,
      [config.labId, q.work_id, q.sku_id])).rows.map(diferencia);
    // Consumos de otro artículo en la versión vigente del trabajo que aún no justifican una sustitución vigente.
    const candidatos = (await c.query(`SELECT co.id,${folio('CON', 'co.number')} AS folio,co.sku_id,s.code AS sku_code,s.display_name AS sku_name,co.quantity::text AS quantity,
        co.unit,co.excess_quantity::text AS excess_quantity,co.excess_reason_code
      FROM inventory_consumptions_net co JOIN works w ON (w.laboratory_id,w.id)=(co.laboratory_id,co.work_id) JOIN skus s ON (s.laboratory_id,s.id)=(co.laboratory_id,co.sku_id)
      WHERE co.laboratory_id=$1 AND co.work_id=$2 AND co.sku_id<>$3 AND co.work_revision=w.work_revision AND co.open_unit_id IS NULL AND co.quantity>0
        AND NOT EXISTS(SELECT 1 FROM inventory_difference_consumptions x JOIN inventory_demand_differences y ON (y.laboratory_id,y.id)=(x.laboratory_id,x.difference_id)
          WHERE x.laboratory_id=co.laboratory_id AND x.consumption_id=co.id AND y.status<>'no_confirmada') ORDER BY co.number`, [config.labId, q.work_id, q.sku_id])).rows;
    return {line: linea(l), requirements: requisitos, measurable: criterio?.metodo_medicion !== 'no_soportado', reservation: reserva, consumptions: consumos,
      differences: diferencias, substitute_candidates: candidatos, causes: CAUSAS, review_reasons: RAZONES_REVISION, no_confirmation_reasons: MOTIVOS_NO_CONFIRMACION,
      permissions: permisos(auth)};
  });

  // Registro de diferencias (CSV): cada solicitud con su línea, causa, responsables, revisión y sustitución. Mismo formato que
  // las demás exportaciones de Inventarios.
  read('/api/v1/inventario/diferencias.csv', LEER, async (c, req, auth, reply) => {
    const q = parse(z.strictObject({dia_desde: z.iso.date().optional(), dia_hasta: z.iso.date().optional()}), req.query ?? {});
    const rows = (await c.query(`SELECT ${DIF_COLS},oa.folio AS order_folio,wk.position,
        (SELECT ml.duplicated::text FROM inventory_material_line(d.laboratory_id,d.work_id,d.sku_id) ml) AS line_duplicated FROM ${DIF_FROM}
        JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(d.laboratory_id,d.order_id) JOIN works wk ON (wk.laboratory_id,wk.id)=(d.laboratory_id,d.work_id)
      WHERE d.laboratory_id=$1 AND ($2::date IS NULL OR d.requested_at>=($2::date::timestamp AT TIME ZONE $4)) AND ($3::date IS NULL OR d.requested_at<(($3::date+1)::timestamp AT TIME ZONE $4))
        AND d.sku_id<>ALL($5::uuid[])
      ORDER BY d.number LIMIT 50001`, [config.labId, q.dia_desde ?? null, q.dia_hasta ?? null, config.laboratoryTimezone,
      (await ocultosPorConteo(c, config, auth)).lista])).rows; // D-9: el archivo deja fuera lo que la persona cuenta a ciegas
    if (rows.length > 50000) fail(422, 'EXPORTACION_EXCEDIDA', 'la exportación excede 50000 filas; acótela con días');
    const fmtFechaHora = new Intl.DateTimeFormat('sv-SE', {timeZone: config.laboratoryTimezone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'});
    const fechaHora = ts => (ts ? fmtFechaHora.format(new Date(ts)).slice(0, 16) : '');
    const celda = v => {
      let s = v === null || v === undefined ? '' : String(v);
      if (!/^-?\d+(\.\d+)?$/.test(s) && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = ['Folio', 'Orden', 'Trabajo', 'Versión', 'Vigente', 'Artículo', 'Unidad', 'Estimado', 'Consumido al solicitar', 'Cantidad cerrada', 'Causa', 'Motivo',
      'Solicitó', 'Fecha', 'Estado', 'Revisión requerida por', 'Revisó', 'Fecha de revisión', 'Resultado', 'Motivo de no confirmación', 'Nota de revisión',
      'Material utilizado', 'Consumos del material utilizado', 'Requisito sustituido', 'Requisitos técnicos', 'Reevalúa a',
      'Cobertura duplicada de la línea (versión vigente)', 'Debajo del requisito técnico (motivo)'];
    const lineas = [head.map(celda).join(',')];
    for (const r of rows) {
      const x = diferencia(r);
      lineas.push([x.folio, r.order_folio, r.position, x.work_revision, x.vigente ? 'sí' : 'no', x.sku_code, x.unit, x.estimated, x.consumed, x.quantity, x.cause_label,
        x.reason, x.requested_by, fechaHora(x.requested_at), x.status, x.review_reasons.map(k => RAZONES_REVISION[k]).join(' | '), x.review?.by ?? '',
        fechaHora(x.review?.at), x.review?.result ?? '', x.review?.reason_label ?? '', x.review?.note ?? '', x.substitution?.sku_code ?? '',
        (x.substitution?.consumptions ?? []).map(co => `${co.folio} (${co.quantity} ${co.unit})`).join(' | '), x.substitution?.requirement_note ?? '',
        x.requirements.map(q2 => `${q2.codigo}${q2.minimo ? ` ≥ ${q2.minimo}` : ''}`).join(' | '), x.previous?.folio ?? '',
        x.vigente && x.status === 'aceptada' && Number(r.line_duplicated) > 0 ? r.line_duplicated : '', x.review?.below_requirement_reason ?? ''].map(celda).join(','));
    }
    const hoy = (await c.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="diferencias-consumo-${hoy}.csv"`);
    return reply.send(`\uFEFF${lineas.join('\r\n')}\r\n`);
  });
}
