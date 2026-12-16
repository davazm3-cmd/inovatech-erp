import {z} from 'zod';
import {ApiError} from '../security.js';
import {ESTADO_GENERAL_SQL, UNIDADES_LATERAL} from './ordenes.js';
import {porDecidir} from './ingreso-neto.js';

// Dominio CRM (clínicas y dentistas). Catálogos cerrados que repiten los CHECK de 021, búsqueda insensible a acentos,
// consultas DERIVADAS de órdenes y de cuentas por cobrar (solo lectura) y traducción de los rechazos de las funciones
// controladas crm_* y del disparador de transición (030). Ninguna política de negocio vive aquí: las transiciones,
// los estados iniciales y la admisión de independientes se leen de la configuración versionada.

export const ESTADOS = ['prospecto', 'activo', 'suspendido', 'inactivo'];
export const CANALES = ['whatsapp', 'telefono', 'email', 'app'];
export const ESPECIALIDADES = ['prostodoncia', 'removible', 'implantologia', 'ortodoncia', 'endodoncia', 'general'];
export const CLASIFICACIONES = ['a', 'b', 'c', 'riesgo', 'nuevo'];
export const VISIBILIDAD = ['ordenes', 'estado_cuenta', 'historial', 'tipos_trabajo', 'alertas'];
export const QUIEN_CREA = ['dentistas', 'solo_clinica', 'ambos'];
export const QUIEN_APRUEBA = ['clinica', 'laboratorio', 'ambos'];
export const ESTADOS_ORDEN = ['en-revision', 'aprobada', 'en-proceso', 'terminada', 'entregada'];

// ── Validación de entradas (mismos límites que los CHECK de la base) ──────────────────────────────────────────
// Texto opcional: vacío o solo espacios → null.
export const blank = schema => z.preprocess(v => (typeof v === 'string' && v.trim() === '' ? null : v), schema.nullable().optional());
export const texto = max => blank(z.string().trim().max(max));
export const correo = blank(z.string().trim().max(255).regex(/^[^@\s]{1,64}@[^@\s]{1,190}$/));
export const telefono = texto(40);
export const codigo = blank(z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/));
export const zona = blank(z.string().trim().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/));
export const unicos = schema => z.array(schema).refine(v => new Set(v).size === v.length, 'elementos repetidos');
export const contacto = z.strictObject({
  nombre: z.string().trim().min(1).max(160), rol: texto(120), telefono, email: correo,
  es_facturacion: z.boolean().optional().default(false), es_principal: z.boolean().optional().default(false),
});
export const preferencias = z.strictObject({
  tecnicas: z.array(z.string().trim().min(1).max(200)).max(20),
  entrega: z.strictObject({horario: texto(120), frecuencia: texto(120), via: texto(120), observaciones: texto(500)}),
  comunicacion: z.strictObject({horario: texto(120), reportes: texto(120), copia: texto(200)}),
});

// ── Búsqueda insensible a mayúsculas y acentos (español), sin extensiones: misma normalización en SQL y JS ────
const CON = 'áàäâãéèëêíìïîóòöôõúùüûñç', SIN = 'aaaaaeeeeiiiiooooouuuunc';
export const fold = expr => `translate(lower(${expr}),'${CON}','${SIN}')`;
export const foldText = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
// Una sola regla de cliente repetido para el alta individual, su edición y la importación desde Excel (decisión de David,
// 2026-10-22, pendiente 4: «Unifica»): el código no se repite y el nombre tampoco, comparado sin acentos ni mayúsculas, contra
// todos los clientes del laboratorio. `excluir` deja fuera al propio cliente cuando se edita.
export async function clientesExistentes(c, lab, excluir = null) {
  const codigos = new Set((await c.query('SELECT code FROM customer_profiles WHERE laboratory_id=$1 AND code IS NOT NULL AND customer_id IS DISTINCT FROM $2',
    [lab, excluir])).rows.map(r => r.code));
  const nombres = new Set((await c.query('SELECT display_name FROM customers WHERE laboratory_id=$1 AND id IS DISTINCT FROM $2', [lab, excluir])).rows
    .map(r => foldText(r.display_name)));
  return {codigos, nombres, nombreRepetido: n => nombres.has(foldText(n)), codigoRepetido: k => !!k && codigos.has(k)};
}

// Doctores: el nombre tampoco se repite (David, 2026-12-15), con la misma comparación que la importación desde Excel. Una persona que
// atiende en varias clínicas es un solo doctor asociado a cada una. `excluir` deja fuera al propio doctor cuando se edita.
export async function dentistaRepetido(c, lab, nombre, excluir = null) {
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`importarDentistas:${lab}`]); // la misma cola que la importación
  const buscado = foldText(nombre);
  return (await c.query('SELECT display_name FROM dentists WHERE laboratory_id=$1 AND id IS DISTINCT FROM $2', [lab, excluir])).rows.some(r => foldText(r.display_name) === buscado);
}

// ── Consultas derivadas ───────────────────────────────────────────────────────────────────────────────────────
// Órdenes con estado general DERIVADO (mismo criterio que el tablero), sin importes ni detalle clínico. $1 = laboratorio.
export const ORDENES_SQL = `SELECT o.id AS order_id,o.customer_id,h.requesting_dentist_id AS dentist_id,o.submitted_at,oa.folio,oa.delivered_at,
  oa.committed_due_date,o.capture_schema,oa.review_status,${ESTADO_GENERAL_SQL} AS estado_general
 FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
 JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
 ${UNIDADES_LATERAL}
 WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL`;

// Trabajos de la orden (alias o): resumen legible y categorías distintas.
export const TRABAJO_SQL = `(SELECT string_agg(cv.display_name||CASE WHEN v.quantity<>1 THEN ' ×'||v.quantity::text ELSE '' END,' · ' ORDER BY w.position)
  FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version)
  WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id AND w.retired_at IS NULL)`;
export const CATEGORIAS_SQL = `(SELECT coalesce(array_agg(DISTINCT ci.category ORDER BY ci.category),'{}') FROM works w
  JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(v.laboratory_id,v.catalog_item_id)
  WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id AND w.retired_at IS NULL)`;

// Cargos con saldo (importe − aplicaciones − notas de crédito) y facturado neto (importe − notas de crédito).
// AUD-73 (David, 2026-10-08; Dentistas igual que Finanzas, AUD-68): `por_decidir` marca el cargo con saldo de una orden cancelada
// antes de producción sin decisión «se cobra» (porDecidir, AUD-59 y AUD-69). Sigue en el saldo, pero no en ningún vencido de
// Dentistas (economía, alerta del portal, estado de cobro y estado de cuenta): se informa aparte.
// Dinero en numeric de PostgreSQL. $1 = laboratorio.
export const CARGOS_SQL = `SELECT ch.id,ch.customer_id,ch.order_id,ch.kind,ch.folio,ch.concept,ch.amount,ch.issued_on,ch.due_date,ch.created_at,
  coalesce(cr.total,0) AS credited,ch.amount-coalesce(ap.total,0)-coalesce(cr.total,0) AS balance,
  (ch.amount-coalesce(ap.total,0)-coalesce(cr.total,0)>0 AND ${porDecidir('$1', 'ch.order_id', 'ch.id')}) AS por_decidir
 FROM charges ch
 LEFT JOIN LATERAL (SELECT sum(a.amount) AS total FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id) ap ON true
 LEFT JOIN LATERAL (SELECT sum(x.amount) AS total FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id) cr ON true
 WHERE ch.laboratory_id=$1`;
export const dinero = expr => `coalesce(${expr},0)::numeric(14,2)::text`;

// Estado de cobro derivado (nunca almacenado): sin-cargos | al-corriente | pendiente | vencido. `vencido` llega sin lo por
// decidir (AUD-73): un saldo que solo es por decidir da «pendiente».
export function estadoCobro({cargos, saldo, vencido}) {
  if (!Number(cargos)) return 'sin-cargos';
  if (Number(vencido) > 0) return 'vencido';
  return Number(saldo) > 0 ? 'pendiente' : 'al-corriente';
}

// Estado que vería la clínica (vista previa del portal, captura y Dentistas) a partir del estado general derivado del tablero.
// AUD-106 (David, 2026-10-08; R-188 y §9.6 de la SPEC): «Aceptada» (aprobada, sin producción) ya no sale como «En revisión», y la
// orden devuelta con observaciones sale «Devuelta» (estadoParaClinica): «En revisión» solo mientras el laboratorio la revisa.
export const ESTADO_EXTERNO = {'en-revision': 'en_revision', aprobada: 'aceptada', 'en-proceso': 'en_produccion', terminada: 'terminada', entregada: 'entregada',
  cancelada: 'cancelada'};
export const ESTADOS_CLINICA = ['en_revision', 'devuelta', 'aceptada', 'en_produccion', 'terminada', 'entregada', 'cancelada'];
// El tablero agrupa en «en-revision» la orden en revisión y la devuelta (review_status «requiere_correccion»); para la clínica se
// separan con el estado de la revisión. Un estado general desconocido es un error del código, nunca un estado supuesto.
export function estadoParaClinica(estadoGeneral, reviewStatus) {
  if (estadoGeneral === 'en-revision' && reviewStatus === 'requiere_correccion') return 'devuelta';
  const estado = ESTADO_EXTERNO[estadoGeneral];
  if (!estado) throw new Error(`estado general desconocido: ${estadoGeneral}`);
  return estado;
}

// ── Rechazos de la base ───────────────────────────────────────────────────────────────────────────────────────
// Las funciones crm_* y el disparador de transición levantan 'CODIGO: detalle'; se convierten en rechazos terminales.
const RECHAZOS = {NO_AUTORIZADO: 403, DATOS_INVALIDOS: 422, TIPO_INMUTABLE: 409, CLIENTE_INEXISTENTE: 404, DENTISTA_INEXISTENTE: 404,
  TRANSICION_INVALIDA: 409, CONFIGURACION_PENDIENTE: 409};
const RESTRICCIONES = {
  customer_profiles_code: [409, 'CODIGO_DUPLICADO', 'ya existe un cliente con ese código'],
  dentist_profiles_code: [409, 'CODIGO_DUPLICADO', 'ya existe un dentista con ese código'],
  // R-30/CA-018 (104): un dentista tiene a lo más un cliente activo.
  capture_dentist_one_active_customer: [409, 'DENTISTA_CON_CLIENTE_ACTIVO', 'el dentista ya tiene un cliente activo'],
};
export async function sql(c, text, params) {
  try {return await c.query(text, params);}
  catch (e) {
    if (e?.code === 'P0001') {
      const code = /^([A-Z_]+)/.exec(String(e.message))?.[1];
      if (code && RECHAZOS[code]) throw new ApiError(RECHAZOS[code], code, String(e.message).slice(0, 300));
    }
    const hit = RESTRICCIONES[e?.constraint];
    if (hit) throw new ApiError(hit[0], hit[1], `${hit[1]}: ${hit[2]}`);
    throw e;
  }
}

// ── Configuración que el módulo necesita (versionada; sin valores por defecto) ─────────────────────────────
export function transicionPermitida(cfg, de, a) {return Array.isArray(cfg?.transiciones?.[de]) && cfg.transiciones[de].includes(a);}
