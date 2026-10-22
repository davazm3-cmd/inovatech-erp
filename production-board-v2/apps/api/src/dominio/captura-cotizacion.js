import {ApiError} from '../security.js';
import {longitudTexto} from '../../../../shared/captura-textos.mjs';
import {textoPrecioCeroSinDeclarar, textoDescuentoDoble, textoDescuentoHeredadoMayorQueLinea, textoDescuentoMayorQueLinea, textoDescuentoSeQuitara,
  textoDescuentoSinMotivo, textoPorcentajeInvalido, textoMontoDescuentoInvalido, textoUrgenciaNoMarcada, textoPiezaAdicionalSinConcepto} from '../../../../shared/captura-textos-cotizacion.mjs';

// Componente interno de F3, SPEC §7.0 / R-96 a R-111. Todavía no registra rutas HTTP:
// un adaptador autorizado debe resolver catálogo, precios y cantidades clínicas en el servidor.
// No escribe tablas, crea cargos o reservas, ni importa el oráculo de pruebas.
// Decisión de David (2026-10-21), punto 28: precios y montos «hasta 2 decimales» (450, 450.5, 450.50); se normaliza a 2 decimales.
const MONEY = /^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/;
const dosDecimales = v => { const [e, d = ''] = v.split('.'); return `${e}.${d.padEnd(2, '0')}`; };
const PCT = /^(?:0|[1-9][0-9]{0,2})(?:\.[0-9]{1,4})?$/;
const URGENCY = /^(?:0|[1-9][0-9]{0,2})(?:\.[0-9]{1,2})?$/;
const STEPS = {centavo: '0.01', peso: '1.00', decena: '10.00'};
// SPEC §5.5: la celda se resuelve antes de cotizar en pieza/prótesis.
const UNITS = new Set(['pieza', 'unidad_puente', 'papel_puente', 'arcada', 'aparato', 'protesis', 'gancho', 'cantidad', 'celda']);
const reject = (code, message = code, status = 422) => {throw new ApiError(status, code, message);};
const text = v => typeof v === 'string' && v.trim().length > 0;
function money(v) {
  if (typeof v !== 'string' || !MONEY.test(v)) reject('FORMATO_INVALIDO', 'El importe debe ser texto decimal con hasta 2 decimales.');
  return dosDecimales(v);
}
// V-085: el monto de un descuento mal escrito es 400 FORMATO_INVALIDO con su texto literal; no se redondea.
function montoDescuento(v) {
  if (typeof v !== 'string' || !MONEY.test(v)) reject('FORMATO_INVALIDO', textoMontoDescuentoInvalido(), 400);
  return dosDecimales(v);
}
function pct(v, urgency = false) {
  if (typeof v !== 'string' || !(urgency ? URGENCY : PCT).test(v)
    || BigInt(v.split('.')[0]) > 100n || (v.split('.')[0] === '100' && /[1-9]/.test(v.split('.')[1] ?? ''))) {
    // V-084: 400 › FORMATO_INVALIDO. La urgencia (R-130) conserva su propio texto y estado.
    if (urgency) reject('FORMATO_INVALIDO', 'El porcentaje de urgencia admite de 0 a 100 y hasta dos decimales.');
    reject('FORMATO_INVALIDO', textoPorcentajeInvalido(), 400);
  }
  return v;
}
function reason(v, mensaje) {
  if (!text(v)) reject('MOTIVO_REQUERIDO', mensaje);
  const actual = longitudTexto(v);
  if (actual > 500) reject('TEXTO_DEMASIADO_LARGO', `El motivo admite hasta 500 caracteres; lleva ${actual}.`, 400);
}
function discount(d, concepto) {
  if (!d) return {pct: null, monto: null};
  if ((d.pct != null) === (d.monto != null)) reject('DESCUENTO_DOBLE', textoDescuentoDoble());
  if (d.motivo_codigo && d.motivo_codigo !== 'otro' && !text(d.motivo)) {/* R-236: el texto es opcional con motivo de la lista */}
  else reason(d.motivo, textoDescuentoSinMotivo({concepto}));
  return {pct: d.pct == null ? null : pct(d.pct), monto: d.monto == null ? null : montoDescuento(d.monto)};
}
const identity = l => [l.id, l.concepto_id, l.material_id ?? null, l.celda_id ?? null];
// V-319: qué cambió de la identidad del descuento (concepto, material o celda del removible).
function cambios(a, b) {
  const q = [];
  if ((a.concepto_id ?? null) !== (b.concepto_id ?? null)) q.push('el concepto');
  if ((a.material_id ?? null) !== (b.material_id ?? null)) q.push('el material');
  if ((a.celda_id ?? null) !== (b.celda_id ?? null)) q.push('la celda del removible');
  return q.length ? q : ['el concepto, el material o la celda'];
}
const cents = v => BigInt(v.replace('.', ''));
const fromCents = c => `${c < 0n ? '-' : ''}${(c < 0n ? -c : c) / 100n}.${String((c < 0n ? -c : c) % 100n).padStart(2, '0')}`;
const sameIdentity = (a, b) => identity(a).every((v, i) => v === identity(b)[i]);
const discountMetadata = d => d ? {pct: d.pct ?? null, monto: d.monto ?? null,
  motivo: d.motivo, motivo_codigo: d.motivo_codigo ?? null, motivo_etiqueta: d.motivo_etiqueta ?? null, actor_id: d.actor_id ?? null, revision: d.revision ?? null,
  registrado_en: d.registrado_en ?? null} : null;
async function numericQuery(c, sql, values) {
  try {return await c.query(sql, values);} catch (e) {
    if (e.code === '22003') reject('DATOS_INVALIDOS', 'El resultado excede el rango técnico de dinero numeric(14,2).');
    throw e;
  }
}

// Todos los cálculos usan numeric sin escala impuesta hasta el redondeo explícito.
// Se devuelve texto numeric(14,2); no se utilizan Number/parseFloat para dinero o %.
const LINES_SQL = `WITH input AS (
 SELECT * FROM jsonb_to_recordset($1::jsonb) AS i(
 idx int, trabajo int, lista text, especial text, excepcion text, conservado text, segmento_pct text, paso text,
 cantidad text, sin_cargo boolean, repeticion_pct text, repeticion_sin_cargo boolean,
 descuento_pct text, descuento_monto text, ajustes jsonb)
), price AS (
 SELECT *,CASE WHEN conservado IS NOT NULL THEN conservado::numeric
   WHEN especial IS NOT NULL THEN especial::numeric
   WHEN excepcion IS NOT NULL THEN excepcion::numeric
   WHEN segmento_pct IS NOT NULL THEN round(lista::numeric*(1-segmento_pct::numeric/100)/paso::numeric)*paso::numeric
   ELSE lista::numeric END AS precio FROM input
), gross AS (
 SELECT *,CASE WHEN precio IS NULL OR (precio=0 AND NOT sin_cargo) THEN NULL
   ELSE round(precio*cantidad::numeric,2) END AS bruto FROM price
), repetition AS (
 SELECT *,CASE WHEN repeticion_sin_cargo THEN bruto
   ELSE round(bruto*coalesce(repeticion_pct::numeric,0)/100,2) END AS trato FROM gross
), discounts AS (
 SELECT *,coalesce(descuento_monto::numeric,round((bruto-trato)*coalesce(descuento_pct::numeric,0)/100,2)) AS descuento,
   coalesce((SELECT sum((x->>'monto')::numeric*CASE WHEN x->>'signo'='menos' THEN -1 ELSE 1 END)
     FROM jsonb_array_elements(ajustes) x),0) AS ajuste FROM repetition
), net AS (
 SELECT *,bruto-trato-descuento+ajuste AS neto FROM discounts
)
SELECT idx,trabajo,precio::numeric(14,2)::text AS precio_unitario,
 bruto::numeric(14,2)::text AS importe,trato::numeric(14,2)::text AS trato_repeticion,
 descuento::numeric(14,2)::text AS descuento,ajuste::numeric(14,2)::text AS ajuste,
 neto::numeric(14,2)::text AS neto,neto<0 AS negativo FROM net ORDER BY idx`;
const TOTALS_SQL = `WITH input AS (
 SELECT * FROM jsonb_to_recordset($1::jsonb) AS i(idx int, subtotal text, base_dentista text, dentista_pct text, urgencia_pct text)
), dentist AS (
 SELECT *,round(base_dentista::numeric*dentista_pct::numeric/100,2) AS dd FROM input
), base AS (
 SELECT *,subtotal::numeric-dd AS base FROM dentist
), surcharge AS (
 SELECT *,round(base*coalesce(urgencia_pct::numeric,0)/100,2) AS recargo FROM base
)
SELECT idx,subtotal,base_dentista AS descuento_dentista_base,dd::numeric(14,2)::text AS descuento_dentista,
 base::numeric(14,2)::text AS base_recargo,recargo::numeric(14,2)::text AS recargo,
 (base+recargo)::numeric(14,2)::text AS total FROM surcharge ORDER BY idx`;

export async function cotizarCaptura(c, entrada) {
  const prices = entrada?.politicas?.precios, policy = entrada?.politicas?.descuento_dentista;
  if (typeof prices?.precio_por_segmento !== 'boolean' || !text(prices.revision)
    || typeof policy?.activo !== 'boolean' || typeof policy?.aplica_sobre_precio_especial !== 'boolean'
    || !text(policy.revision) || policy.tope_pct == null) reject('CONFIGURACION_PENDIENTE', undefined, 409);
  pct(policy.tope_pct);
  const dentist = pct(entrada.dentista?.descuento_pct ?? '0');
  // Comparación exacta mediante numeric, nunca convertir % a flotante.
  if (policy.activo && (await numericQuery(c, 'SELECT $1::numeric>$2::numeric AS exceso', [dentist, policy.tope_pct])).rows[0].exceso) {
    reject('DESCUENTO_FUERA_DE_RANGO');
  }
  if (!Array.isArray(entrada.trabajos) || !entrada.trabajos.length) reject('ORDEN_SIN_TRABAJOS');
  const segment = entrada.segmento;
  if (segment && typeof segment.activo !== 'boolean') reject('CONFIGURACION_PENDIENTE', undefined, 409);
  if (segment && prices.precio_por_segmento && segment.activo) {
    if (!text(segment.id) || !text(segment.revision) || !Array.isArray(segment.alcance)
      || !STEPS[segment.paso] || !Array.isArray(segment.excepciones)) reject('CONFIGURACION_PENDIENTE', undefined, 409);
    pct(segment.pct);
  }
  const rows = [], descriptors = [], warnings = [], pending = [], workIds = new Set(), inheritedRows = new Set(), nombres = [];
  entrada.trabajos.forEach((work, wi) => {
    if (!text(work.id) || workIds.has(work.id) || typeof work.urgente !== 'boolean'
      || !Array.isArray(work.lineas) || (!work.lineas.length && !work.incluidas?.length)) reject('DATOS_INVALIDOS');
    if(work.incluidas!=null&&(!Array.isArray(work.incluidas)||work.incluidas.some(l=>
      !text(l.concepto_id)||!text(l.concepto_revision)||!text(l.work_line_key)||!text(l.nombre)
      ||!['incluido','gancho'].includes(l.unidad))))reject('DATOS_INVALIDOS');
    workIds.add(work.id);
    // R-76 (decisión de David, 2026-10-21): pieza adicional sin concepto configurado = faltante explícito, sin precio inventado.
    if(work.faltantes!=null&&(!Array.isArray(work.faltantes)||work.faltantes.some(f=>f.codigo!=='PIEZA_ADICIONAL_SIN_CONCEPTO'||!text(f.work_line_key)||!/^[1-9][0-9]{0,11}$/.test(f.cantidad??''))))reject('DATOS_INVALIDOS');
    for(const f of work.faltantes??[])pending.push({codigo:f.codigo,trabajo_id:work.id,work_line_key:f.work_line_key,cantidad:f.cantidad,mensaje:textoPiezaAdicionalSinConcepto({n:wi+1,cantidad:f.cantidad})});
    if (!work.urgente && work.urgencia_pct != null) reject('URGENCIA_NO_MARCADA', textoUrgenciaNoMarcada({n: wi + 1}));
    if (work.urgente && work.urgencia_pct == null) pending.push({codigo: 'URGENCIA_SIN_PORCENTAJE', trabajo_id: work.id});
    if (work.urgencia_pct != null) pct(work.urgencia_pct, true);
    const ids = new Set();
    for (const line of work.lineas) {
      const pendingCell = line.pending === 'CELDA_INACTIVA' && line.unidad === 'celda' && line.cantidad === null;
      if(line.pending!=null&&!pendingCell)reject('DATOS_INVALIDOS');
      if(pendingCell)pending.push({codigo:'CELDA_INACTIVA',trabajo_id:work.id,linea_id:line.id});
      if (!text(line.id) || ids.has(line.id) || !text(line.concepto_id) || !text(line.concepto_revision)
        || !['principal', 'material', 'extra'].includes(line.clase)
        || (!pendingCell&&(typeof line.cantidad !== 'string' || !/^[1-9][0-9]{0,11}$/.test(line.cantidad)))) reject('DATOS_INVALIDOS');
      ids.add(line.id);
      if (line.unidad === 'incluido') reject('INCLUIDO_NO_COTIZABLE', 'Lo incluido es una anotación sin línea de precio.');
      if ((!pendingCell&&line.unidad==='celda') || !UNITS.has(line.unidad) || typeof line.sin_cargo !== 'boolean') reject('DATOS_INVALIDOS');
      const carried = line.precio_conservado;
      if(carried && (pendingCell || !['lista','especial','segmento (regla)','segmento (excepción)'].includes(carried.origen)
        || typeof carried.quote_revision!=='string' || !/^[1-9][0-9]{0,17}$/.test(carried.quote_revision)
        || !carried.referencias || typeof carried.referencias!=='object' || Array.isArray(carried.referencias)))reject('DATOS_INVALIDOS');
      const applicable = segment && segment.activo && prices.precio_por_segmento;
      const exception = applicable ? segment.excepciones.find(e => e.concepto_id === line.concepto_id && e.clave_precio === line.clave_precio) : null;
      const inScope = applicable && segment.alcance.includes(`${work.tipo}/${line.clase}`);
      const especial = pendingCell||line.precio_especial == null ? null : money(line.precio_especial);
      const lista = pendingCell||line.precio_lista == null ? null : money(line.precio_lista);
      const excepcion = !pendingCell&&exception ? money(exception.precio) : null;
      const origen = carried?.origen ?? (especial != null ? 'especial' : excepcion != null ? 'segmento (excepción)'
        : inScope && lista != null ? 'segmento (regla)' : 'lista');
      let d = line.descuento;
      const inherited = line.descuento_heredado;
      const nombre = line.nombre ?? line.concepto_id;
      if (inherited) {
        if (d) reject('DESCUENTO_DOBLE', textoDescuentoDoble());
        if (!sameIdentity(line, inherited.objetivo ?? {})) {
          warnings.push({codigo: 'DESCUENTO_RETIRADO', linea_id: line.id,
            mensaje: textoDescuentoSeQuitara({linea: nombre, que: cambios(line, inherited.objetivo ?? {})})});
        } else {d = inherited; inheritedRows.add(rows.length);}
      }
      const dis = discount(d, nombre);
      const repetition = line.repeticion;
      if (repetition && !['completo', 'descuento', 'sin_cargo'].includes(repetition.trato)) reject('CONFIGURACION_PENDIENTE', undefined, 409);
      if (repetition?.trato === 'descuento' && repetition.pct == null) reject('CONFIGURACION_PENDIENTE', undefined, 409);
      if (repetition) reason(repetition.motivo);
      const adjustments = line.ajustes ?? [];
      if (!Array.isArray(adjustments)) reject('DATOS_INVALIDOS');
      for (const a of adjustments) {a.monto = money(a.monto); reason(a.motivo); if (!['mas', 'menos'].includes(a.signo)) reject('DATOS_INVALIDOS');}
      if (line.sin_cargo) reason(line.motivo_sin_cargo);
      rows.push({idx: rows.length, trabajo: wi, lista, especial, excepcion, conservado:carried?money(carried.precio):null,
        segmento_pct: inScope ? segment.pct : null, paso: inScope ? STEPS[segment.paso] : '0.01',
        cantidad: line.cantidad, sin_cargo: line.sin_cargo === true,
        repeticion_pct: repetition?.trato === 'descuento' ? pct(repetition.pct) : null,
        repeticion_sin_cargo: repetition?.trato === 'sin_cargo', descuento_pct: dis.pct,
        descuento_monto: dis.monto, ajustes: adjustments});
      nombres.push(nombre);
      descriptors.push({id: line.id, concepto_id: line.concepto_id, concepto_revision: line.concepto_revision,
        unidad: line.unidad, clave_precio: line.clave_precio ?? null,
        material_id: line.material_id ?? null, material_revision: line.material_revision ?? null,
        celda_id: line.celda_id ?? null, celda_revision: line.celda_revision ?? null,
        cantidad: line.cantidad, sin_cargo: line.sin_cargo,
        motivo_sin_cargo: line.sin_cargo ? line.motivo_sin_cargo : null,
        sin_cargo_actor_id: line.sin_cargo ? line.sin_cargo_actor_id ?? null : null,
        descuento_aplicado: discountMetadata(d),
        trato_aplicado: repetition ? {trato: repetition.trato, pct: repetition.pct ?? null,
          motivo: repetition.motivo, actor_id: repetition.actor_id ?? null,
          revision: repetition.revision ?? null, original_id: repetition.original_id ?? null} : null,
        ajustes_aplicados: adjustments.map(a => ({monto: a.monto, signo: a.signo,
          motivo: a.motivo, actor_id: a.actor_id ?? null, revision: a.revision ?? null, registrado_en: a.registrado_en ?? null})),
        carried_from_quote_revision:carried?.quote_revision??null, origen, origen_referencias: {lista_id: line.referencias?.lista_id ?? null,
          lista_revision: line.referencias?.lista_revision ?? null,
          cliente_id: entrada.cliente?.id ?? null, cliente_revision: entrada.cliente?.revision ?? null,
          precio_especial_revision: line.referencias?.precio_especial_revision ?? null,
          politica_precios_revision: prices.revision,
          segmento_id: origen.startsWith('segmento') ? segment.id : null,
          segmento_revision: origen.startsWith('segmento') ? segment.revision : null,
          excepcion_revision: origen === 'segmento (excepción)' ? exception.revision ?? null : null,
          pct: origen === 'segmento (regla)' ? segment.pct : null,
          paso: origen === 'segmento (regla)' ? segment.paso : null,
          precio_lista: lista}});
      if(carried){
        const d=descriptors.at(-1),keys=['lista_id','lista_revision','cliente_id','cliente_revision','precio_especial_revision','politica_precios_revision','segmento_id','segmento_revision','excepcion_revision','pct','paso','precio_lista'];
        d.origen_referencias=Object.fromEntries(keys.map(k=>[k,carried.referencias[k]??null]));
      }
    }
  });
  const computed = (await numericQuery(c, LINES_SQL, [JSON.stringify(rows)])).rows;
  for (const r of computed) {
    if (r.negativo) {
      // V-083: la línea, lo que queda de ella (antes del descuento) y el descuento. Si lo que deja negativa la línea son
      // solo los ajustes (descuento en 0), la SPEC no da texto: queda el aviso técnico.
      const nombre = nombres[r.idx], restante = fromCents(cents(r.importe) - cents(r.trato_repeticion) + cents(r.ajuste));
      if (cents(r.descuento) === 0n) reject('DESCUENTO_MAYOR_QUE_LINEA', `La línea «${nombre}» quedaría negativa: importe ${r.importe}, trato ${r.trato_repeticion}, ajuste ${r.ajuste}.`);
      reject('DESCUENTO_MAYOR_QUE_LINEA', inheritedRows.has(r.idx)
        ? textoDescuentoHeredadoMayorQueLinea({descuento: r.descuento, concepto: nombre})
        : textoDescuentoMayorQueLinea({descuento: r.descuento, concepto: nombre, restante}));
    }
    if (r.neto == null) {
      // V-081 (R-103): un precio $0 que el concepto no declara «sin cargo» se trata como sin precio y se dice con su texto.
      const cero = r.precio_unitario != null && cents(r.precio_unitario) === 0n;
      pending.push({codigo: 'PRECIOS_PENDIENTES', trabajo_id: entrada.trabajos[r.trabajo].id, linea_id: descriptors[r.idx].id,
        ...(cero ? {causa: 'PRECIO_CERO_SIN_DECLARAR', mensaje: textoPrecioCeroSinDeclarar({concepto: nombres[r.idx]})} : {})});
      if (cero) descriptors[r.idx].precio_cero_sin_declarar = true;
    }
  }
  const workRows = [];
  for (const [wi, work] of entrada.trabajos.entries()) {
    const lines = computed.filter(l => l.trabajo === wi);
    const sums = (await numericQuery(c, `SELECT coalesce(sum(x.neto::numeric),0)::numeric(14,2)::text AS subtotal,
      coalesce(sum(x.neto::numeric) FILTER (WHERE x.elegible),0)::numeric(14,2)::text AS base
      FROM jsonb_to_recordset($1::jsonb) AS x(neto text,elegible boolean)`, [JSON.stringify(lines.map(l => ({neto: l.neto,
        elegible: policy.aplica_sobre_precio_especial || descriptors[l.idx].origen !== 'especial'})))])).rows[0];
    workRows.push({idx: wi, subtotal: sums.subtotal, base_dentista: sums.base,
      dentista_pct: policy.activo ? dentist : '0', urgencia_pct: work.urgente ? work.urgencia_pct : null});
  }
  const totals = (await numericQuery(c, TOTALS_SQL, [JSON.stringify(workRows)])).rows;
  const sum = (await numericQuery(c, `SELECT sum(x.subtotal::numeric)::numeric(14,2)::text AS subtotal,
    sum(x.descuento_dentista::numeric)::numeric(14,2)::text AS descuento_dentista,
    sum(x.recargo::numeric)::numeric(14,2)::text AS recargo,sum(x.total::numeric)::numeric(14,2)::text AS total
    FROM jsonb_to_recordset($1::jsonb) AS x(subtotal text,descuento_dentista text,recargo text,total text)`, [JSON.stringify(totals)])).rows[0];
  const missingWorkPrice = wi => computed.some(l=>l.trabajo===wi&&l.neto==null);
  const missingPrice = pending.some(p=>p.codigo==='PRECIOS_PENDIENTES');
  return {estado: pending.length ? 'sin_cotizar' : 'cotizada', pendientes: pending, avisos: warnings,
    trabajos: entrada.trabajos.map((w, wi) => ({id: w.id, incluidas: (w.incluidas??[]).map(l=>({concepto_id:l.concepto_id,concepto_revision:l.concepto_revision,unidad:l.unidad,nombre:l.nombre,work_line_key:l.work_line_key})), revision: w.revision ?? null, urgente: w.urgente,
      urgencia_pct: w.urgencia_pct ?? null, urgencia_actor_id: w.urgencia_actor_id ?? null,
      descuento_dentista_pct: workRows[wi].dentista_pct,
      politica_descuento_dentista_revision: policy.revision,
      subtotal: missingWorkPrice(wi)?null:totals[wi].subtotal, descuento_dentista_base: missingWorkPrice(wi)?null:totals[wi].descuento_dentista_base,
      descuento_dentista: missingWorkPrice(wi)?null:totals[wi].descuento_dentista, base_recargo: missingWorkPrice(wi)?null:totals[wi].base_recargo,
      recargo: missingWorkPrice(wi)||(w.urgente&&w.urgencia_pct==null)?null:totals[wi].recargo,
      estado: pending.some(p => p.trabajo_id === w.id) ? 'sin_cotizar' : 'cotizada',
      total: pending.some(p => p.trabajo_id === w.id) ? null : totals[wi].total,
      lineas: computed.filter(l => l.trabajo === wi).map(l => {
        const d = descriptors[l.idx];
        return {id: d.id, concepto_id: d.concepto_id, concepto_revision: d.concepto_revision,
          material_id: d.material_id, material_revision: d.material_revision,
          celda_id: d.celda_id, celda_revision: d.celda_revision,
          unidad: d.unidad, clave_precio: d.clave_precio, cantidad: d.cantidad,
          estado: l.neto == null ? 'sin_precio' : d.sin_cargo && l.precio_unitario === '0.00' ? 'sin_cargo' : 'precio',
          sin_cargo: d.sin_cargo && l.precio_unitario === '0.00', motivo_sin_cargo: d.motivo_sin_cargo,
          sin_cargo_actor_id: d.sin_cargo_actor_id, ...(d.precio_cero_sin_declarar ? {precio_cero_sin_declarar: true} : {}),
          carried_from_quote_revision:d.carried_from_quote_revision, origen: l.neto == null ? 'sin precio' : d.origen, origen_referencias: d.origen_referencias,
          descuento_aplicado: d.descuento_aplicado, trato_aplicado: d.trato_aplicado,
          ajustes_aplicados: d.ajustes_aplicados,
          precio_unitario: l.neto == null ? null : l.precio_unitario, importe: l.importe,
          trato_repeticion: l.trato_repeticion, descuento: l.descuento, ajuste: l.ajuste, neto: l.neto};
      })})),
    ...sum, subtotal: missingPrice?null:sum.subtotal, descuento_dentista: missingPrice?null:sum.descuento_dentista, recargo: pending.length?null:sum.recargo, total: pending.length ? null : sum.total};
}
