import {fechaDiaTexto} from '../../../../shared/fechas-texto.js';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {vigilarConexiones,dbConLaboratorio} from '../conexiones.js';
import {SEDES_ACTIVAS} from '../dominio/sedes.js';
import {z} from 'zod';
import {ApiError, authFor} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {readOnly, commandRoute, receiptFrom, requireAny, labScope, revision, shortText, optionalText, isoDate, fail, guarded, audit, transition, isoText} from '../comun.js';
import {ambito} from '../ajustes/index.js';
import {registrarTareaPlanificador} from '../planificador.js';
import {KPIS, KPI_META, KPI_ESTRATEGIA, PERIODOS, PERIODO_IDS, esEconomico} from '../dominio/inteligencia-kpis.js';
import {ECONOMIA, verEconomia, verCostos, permisosEconomia, puedeVer, contexto, ventana, periodoPublico, periodoPorDefecto, fuentes, finalizar, kpisHoy, agendaHoy, alertas, detalleAlerta, TIPOS_ALERTA,
  kpisProduccion, embudoProduccion, kpisCalidad, tendenciaCalidad, calidadPorLinea, ncPorSeveridad, kpisProductividad, productividadPorEstacion, regresosPorTipo,
  advertenciasProductividad, kpisRentabilidad, ingresoPorSede, ingresoPorLinea, canceladasEn, kpisClientes, topClientes, kpisFinanzas, agingCartera, cargadoCobradoMensual,
  kpisInventario, existenciasPorAlmacen, kpisLogistica, entregasPorSede, pronostico, precisionPronostico, retrabajosActivos, indicadores, fueraDeMeta,
  METODO_PRONOSTICO} from '../dominio/inteligencia.js';
import {ocultosPorConteo} from '../dominio/inventarios.js';
import {hechos} from '../dominio/inteligencia-hechos.js';
import {crearCacheSalud,crearCacheLectura} from '../dominio/salud-cache.js';
import {auditarInventario} from '../dominio/consistencia-inventario.js';
import {calcularSaludParalela} from '../dominio/salud-paralela.js';
import {crearTrazaSalud,asociarTrazaSalud} from '../dominio/salud-trace.js';
import {rentabilidadOrdenes, costoCanceladas, costoPosteriorCanceladas} from '../dominio/rentabilidad.js';
import {resumenCxp} from '../dominio/finanzas-cxp.js';
import {kpisEquipos} from '../dominio/inteligencia.js';
import {porPersona, consumoPorEstacion, rutasPeriodo, bultosEnRutaDetalle, equiposLista, equiposAlertas, equiposBloqueos, equiposPlanes, inventarioValor,
  inventarioReorden, inventarioProveedores, inventarioOrdenes, inventarioReportes, esReordenAlerta, OC_ABIERTAS} from '../dominio/inteligencia-modulos.js';
import {TIPOS_CAPTURA} from '../../../../shared/captura-catalogo.mjs';

// Inteligencia de Negocios. Lectura general con inteligencia.leer; la información económica solo con el permiso de su
// tipo (ventas: ordenes.economia o finanzas.leer; costos de inventario: inventario.costos) y el servidor la omite sin él. Escritura solo sobre
// entidades propias de BI (metas, estrategias, pronósticos) con inteligencia.gestionar. BI nunca escribe en los
// módulos fuente: no captura, corrige ni ejecuta decisiones.
const LEER = ['inteligencia.leer'];
const GESTIONAR = ['inteligencia.gestionar'];
const codigo = z.string().regex(/^[a-z][a-z0-9_]{1,30}$/);
const periodoQuery = z.strictObject({periodo: z.enum(PERIODO_IDS).optional()});
const idParam = z.strictObject({id: uuid});
const decimal = z.string().max(20).regex(/^-?(0|[1-9][0-9]{0,13})(\.[0-9]{1,4})?$/);
const avancePct = z.string().max(6).regex(/^(100(\.0{1,2})?|[1-9]?[0-9](\.[0-9]{1,2})?)$/);

const cabecera = (ctx, w = null) => ({corte: ctx.ahora, hoy: ctx.hoy, periodo: periodoPublico(w), economia_visible: ctx.economia, costos_visibles: ctx.costos,
  personas_visibles: ctx.personas, puede_gestionar: ctx.gestionar});
const ESPECIALIDADES = TIPOS_CAPTURA;
const codigoPersona = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/);
// Sección que depende de la lectura de otro módulo: datos o su estado (restringido, configuración pendiente, error).
const seccion = (res, fn, modulo, permiso = null) => (res.estado === 'ok' ? {estado: 'ok', ...fn(res.datos)}
  : {estado: res.estado === 'error' ? 'no_disponible' : res.estado, detalle: res.estado === 'restringido' ? (permiso ?? `Requiere permiso de lectura de ${modulo} para esta sección.`)
    : res.estado === 'configuracion_pendiente' ? `${modulo}: ${res.detalle ?? 'configuración pendiente'}` : `${modulo} no respondió (${res.detalle ?? 'sin detalle'}).`});
// Visibilidad económica de quien ejecuta un comando (para autorizar antes de abrir la transacción).
const visibilidad = auth => ({economia: verEconomia(auth), costos: verCostos(auth)});

// D-9 (David, 2026-12-16): las cifras de Inventarios que se calculan aquí dejan fuera lo que la persona cuenta a ciegas.
async function contextoConOcultos(c, config, auth, leer) {
  const ctx = await contexto(c, config, auth, leer);
  ctx.ocultos = (await ocultosPorConteo(c, config, auth)).lista;
  // La marca de la petición (lector de BI): cuántos ocultos tiene la persona y si la respuesta usó cifras de Inventarios.
  if (leer?.marca) {
    leer.marca.ocultos = ctx.ocultos.length;
    Object.defineProperty(ctx, 'marca', {value: leer.marca, enumerable: false});
  }
  return ctx;
}
async function contextoYVentana(c, config, auth, periodo, leer = null) {
  const ctx = await contextoConOcultos(c, config, auth, leer);
  return {ctx, w: await ventana(c, ctx, periodo ?? periodoPorDefecto(ctx))};
}

// ── Estrategias: lectura con valor vigente del indicador vinculado ─────────────────────────────────
const ESTRATEGIA_SQL = `SELECT st.id,st.code AS codigo,st.title AS titulo,st.description AS descripcion,st.kpi_id,st.baseline::text AS linea_base,st.target::text AS meta,
  st.progress_mode AS modo_avance,st.progress_pct::text AS avance_manual,st.status AS estado,st.responsible_user_id AS responsable_id,u.display_name AS responsable,
  st.start_date::text AS fecha_inicio,st.due_date::text AS fecha_limite,${isoText('st.created_at')} AS creada_at,${isoText('st.updated_at')} AS actualizada_at,
  ${isoText('st.closed_at')} AS cerrada_at,st.revision::text AS revision,cb.display_name AS creada_por,ub.display_name AS actualizada_por,
  (SELECT count(*) FROM bi_strategy_events e WHERE e.laboratory_id=st.laboratory_id AND e.strategy_id=st.id)::int AS eventos,
  ($2::date>st.due_date AND st.status IN ('en_curso','pausada')) AS vencida
  FROM bi_strategies st JOIN users u ON (u.laboratory_id,u.id)=(st.laboratory_id,st.responsible_user_id)
  JOIN users cb ON (cb.laboratory_id,cb.id)=(st.laboratory_id,st.created_by) JOIN users ub ON (ub.laboratory_id,ub.id)=(st.laboratory_id,st.updated_by)
  WHERE st.laboratory_id=$1`;
async function proyectarEstrategias(c, ctx, rows) {
  const ids = [...new Set(rows.filter(x => x.kpi_id).map(x => x.kpi_id))];
  const w = await ventana(c, ctx, periodoPorDefecto(ctx));
  const vigentes = ids.length ? Object.fromEntries((await indicadores(c, ctx, ids, w)).map(k => [k.id, k])) : {};
  for (const x of rows) {
    const def = x.kpi_id ? KPIS[x.kpi_id] : null;
    x.kpi = def ? {id: x.kpi_id, label: def.label, unidad: def.unidad, bueno: def.bueno, economico: def.economico} : null;
    const oculta = Boolean(x.kpi_id && !puedeVer(ctx, x.kpi_id));
    const k = x.kpi_id ? vigentes[x.kpi_id] : null;
    x.valor_actual = oculta ? null : k?.valor ?? null;
    x.valor_actual_periodo = k?.periodo ?? w.etiqueta;
    x.economia_oculta = oculta;
    if (oculta) {x.linea_base = null; x.meta = null;}
    if (x.modo_avance === 'manual') x.avance = x.avance_manual;
    else if (oculta || x.valor_actual === null) x.avance = null;
    else {
      x.avance = (await c.query(`SELECT CASE WHEN $3::numeric=$2::numeric THEN NULL
        ELSE least(100,greatest(0,round(($1::numeric-$2::numeric)/($3::numeric-$2::numeric)*100,1)))::text END AS a`, [x.valor_actual, x.linea_base, x.meta])).rows[0].a;
    }
    delete x.avance_manual;
  }
  return rows;
}
const estrategiaCampos = {
  titulo: shortText(200), descripcion: optionalText(2000),
  kpi_id: z.enum(KPI_ESTRATEGIA).nullable().optional().default(null),
  linea_base: decimal.nullable().optional().default(null), meta: decimal.nullable().optional().default(null),
  modo_avance: z.enum(['manual', 'kpi']), responsable_id: uuid, fecha_inicio: isoDate, fecha_limite: isoDate,
};
// zod 4: `.extend` descarta los refine, así que alta y edición se construyen desde la misma forma con las mismas reglas.
const reglasEstrategia = s => s.refine(v => v.fecha_limite >= v.fecha_inicio, 'la fecha límite no puede ser anterior al inicio')
  .refine(v => v.modo_avance === 'manual' || (v.kpi_id && v.linea_base !== null && v.meta !== null), 'el avance por indicador exige indicador, línea base y meta')
  .refine(v => v.kpi_id || (v.linea_base === null && v.meta === null), 'la línea base y la meta requieren un indicador vinculado');
const estrategiaBody = reglasEstrategia(z.strictObject(estrategiaCampos));
const estrategiaEdicion = reglasEstrategia(z.strictObject({...estrategiaCampos, expected_revision: revision, nota: optionalText(2000)}));
const TRANSICIONES = {en_curso: ['pausada', 'completada', 'cancelada'], pausada: ['en_curso', 'completada', 'cancelada']};

async function validarEstrategia(c, config, body) {
  if (!(await c.query('SELECT 1 FROM users WHERE laboratory_id=$1 AND id=$2 AND active', [config.labId, body.responsable_id])).rowCount) {
    fail(422, 'RESPONSABLE_INVALIDO', 'el responsable no es un usuario activo del laboratorio');
  }
  if (body.linea_base !== null && (await c.query('SELECT $1::numeric=$2::numeric AS igual', [body.linea_base, body.meta])).rows[0].igual) {
    fail(422, 'META_IGUAL_A_BASE', 'la meta debe ser distinta de la línea base');
  }
}
async function eventoEstrategia(c, config, {strategyId, type, actor, operation, note = null, data = {}}) {
  await c.query(`INSERT INTO bi_strategy_events(laboratory_id,id,strategy_id,type,note,data,actor_id,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
    [config.labId, randomUUID(), strategyId, type, note, data, actor, operation]);
}
async function estrategiaParaActualizar(c, config, id, expected) {
  const cur = (await c.query(`SELECT id,code,status,revision::text AS revision,kpi_id,progress_mode,progress_pct::text AS progress_pct FROM bi_strategies
    WHERE laboratory_id=$1 AND id=$2 FOR UPDATE`, [config.labId, id])).rows[0];
  if (!cur) fail(404, 'NO_ENCONTRADO');
  if (cur.revision !== expected) fail(409, 'REVISION_CAMBIO', `la estrategia cambió (revisión vigente ${cur.revision})`);
  if (['completada', 'cancelada'].includes(cur.status)) fail(409, 'ESTRATEGIA_CERRADA', `la estrategia está ${cur.status}`);
  return cur;
}

// Costo directo y margen del periodo con el cálculo de Finanzas (dominio/rentabilidad.js): totales y las órdenes de menor
// margen. Requiere ver costos de inventario (con método de costeo) y nómina; si no, se dice por qué. `costo_canceladas`
// (AUD-38): el costo de las órdenes canceladas que no cuentan como venta, aparte del costo directo (sin filas); cada costo en la
// fecha en que se conoce y lo conocido hasta la cancelación, en la de la cancelación (AUD-57, AUD-70). `costo_posterior_canceladas`
// (AUD-70): lo que se registra o se conoce de una cancelada en producción después de su cancelación, en el periodo en que se conoce
// (su orden lleva el costo que se conocía al cancelarse). Tampoco entra al costo directo ni al margen.
async function costosDelPeriodo(c, ctx, w) {
  if (!ctx.rent.material || !ctx.rent.mano_obra) {
    return {estado: !ctx.rent.metodo && ctx.costos ? 'configuracion_pendiente' : 'restringido',
      detalle: !ctx.rent.metodo && ctx.costos ? 'Falta el método de costeo de Inventarios (inventario.costeo).' : 'Lo ve quien tiene «Pagos y costos» (lo asigna el administrador del laboratorio en Configuración).'};
  }
  const r = await rentabilidadOrdenes(c, {lab: ctx.lab, tz: ctx.tz, desde: w.desde, hasta: w.hasta, vis: ctx.rent, limite: 8, orden: 'margen'});
  const ventana = {lab: ctx.lab, tz: ctx.tz, desde: w.desde, hasta: w.hasta, vis: ctx.rent, limite: 0};
  const {items, truncado, ...canceladas} = await costoCanceladas(c, ventana);
  const {items: _i, truncado: _t, ...posterior} = await costoPosteriorCanceladas(c, ventana);
  return {estado: 'ok', totales: r.totales, menor_margen: r.items.filter(o => o.margen !== null).map(o => ({order_id: o.order_id, folio: o.folio,
    cliente: o.customer_name, ingreso: o.ingreso, material: o.material, mano_obra: o.mano_obra, margen: o.margen, margen_pct: o.margen_pct})),
  costo_canceladas: canceladas, costo_posterior_canceladas: posterior};
}

// Lecturas de otros módulos sin anidar conexiones (H-11, ARQ-03). Inteligencia lee Inventarios y Equipos con su API (app.inject
// con la sesión de quien consulta), y cada una de esas lecturas toma su propia conexión del pool. Antes se hacían con la
// transacción de BI abierta: con tantas lecturas de BI simultáneas como conexiones, ninguna obtenía la segunda y el pool se
// agotaba (503 para todos). Ahora ninguna se hace con la transacción de BI abierta:
//  · cada intento corre la lectura de BI con las lecturas de módulo ya hechas; si pide una que falta, la recibe como «pendiente»,
//    el intento termina y se descarta (ROLLBACK: la conexión vuelve al pool), se lee lo que faltó y se repite;
//  · las lecturas que pidió la misma ruta (con los mismos parámetros) la última vez se hacen antes del primer intento, así que
//    lo normal es un solo intento.
// La respuesta es la misma: cada lectura de módulo sigue siendo la del módulo dueño, con sus permisos.
const INTENTOS_BI = 4;
const MAX_PREVISTAS = 200;
const PENDIENTE = Object.freeze({estado: 'error', detalle: 'lectura pendiente'});
class LecturaPendiente extends Error {}

export async function registrar({app, pool, config}) {
  const command = commandRoute(app, pool, config);
  const auxiliarSalud=vigilarConexiones(new pg.Pool({...dbConLaboratorio(config.db,config.labId),max:1,min:0}));
  app.addHook('onClose',async()=>{await auxiliarSalud.end();});
  // Refrescable (sprint 4a): la auditoría depende solo del laboratorio; el refrescador de lecturas la produce al arrancar.
  // Con la frescura de los reportes (P7 frescura) no se rehace tras cada COMMIT; Salud la lee exacta al calcular su foto.
  const auditoriaInventario=crearCacheLectura({nombre:'auditoria_inventario',limite:4,refrescables:app.lecturasRefrescables??null,
    semillas:[{lab:config.labId}],frescuraMs:config.frescura.reportesMs,
    calcular:(c,{lab})=>auditarInventario(c,{labId:lab},{lecturasConcurrentes:true,avisos:['SOBRANTE_ENTREGADO','EVENTOS_PENDIENTES']})});
  // Refrescable (P7, sprint 3): el refresco reutiliza las lecturas de otros módulos que hizo la petición original (su
  // lector solo sirve lo ya leído) y aborta sin guardar nada si alguna faltaba; la clave de Salud incluye el estado de
  // Equipos, así que si Equipos cambió el lector no encuentra la entrada refrescada y calcula con su propia lectura.
  // Frescura de reportes (P7 frescura, decisión de David 2026-10-17): Salud sirve su última foto hasta 15 min.
  const leerSalud=crearCacheSalud({calcular:(c,ctx)=>calcularSaludParalela(c,ctx,auxiliarSalud,
    {auditoriaInventario:(c2,q)=>auditoriaInventario(c2,q,undefined,{exacta:true})}),
    refrescables:app.lecturasRefrescables??null,frescuraMs:config.frescura.reportesMs,
    prepararRefresco:ctx=>({...ctx,leer:url=>Promise.resolve(ctx.leer(url)).then(r=>{
      if(r===PENDIENTE||r?.detalle===PENDIENTE.detalle)throw new Error(`Lectura de módulo no disponible para el refresco: ${url}`);
      return r;})})});
  // Una lectura de la API de otro módulo con la sesión de quien consulta (sin conexión de BI tomada).
  const inyectar = (req, url) => app.inject({method: 'GET', url, headers: {cookie: req.headers.cookie ?? ''}}).then(res => {
    let body = null;
    try {body = res.json();} catch {body = null;}
    if (res.statusCode === 200) return {estado: 'ok', datos: body};
    if (res.statusCode === 401 || res.statusCode === 403) return {estado: 'restringido', detalle: body?.code ?? null};
    if (res.statusCode === 409 && body?.code === 'CONFIGURACION_PENDIENTE') return {estado: 'configuracion_pendiente', detalle: body.message ?? null};
    return {estado: 'error', detalle: `HTTP ${res.statusCode}${body?.code ? ` ${body.code}` : ''}`};
  }, e => ({estado: 'error', detalle: String(e?.message ?? e).slice(0, 120)}));
  // URL de módulo que pidió cada ruta (con sus parámetros) la última vez: se leen antes del primer intento.
  const previstas = new Map();
  // Ruta de lectura de BI: sesión (401) → permiso (403) → manejador, como readRoute, con el lector de módulos de esta petición.
  const read = (path, permissions, handler, dependencias = []) => app.get(path, {config: {acceso: {permisos: [permissions].flat()}}}, async (req, reply) => {
    const leidas = new Map();
    const leerFuera = async urls => {for (const url of urls) if (!leidas.has(url)) leidas.set(url, await inyectar(req, url));};
    await leerFuera(previstas.get(req.url) ?? dependencias);
    for (let intento = 1; ; intento++) {
      const faltan = new Set(), usadas = new Set(), ultimo = intento === INTENTOS_BI;
      // En el último intento (nunca en la operación normal) lo que falte se lee como antes, para responder siempre.
      const marca = {ocultos: 0, usado: false};
      req.lectorBI = url => {
        usadas.add(url);
        return leidas.has(url) ? Promise.resolve(leidas.get(url)) : ultimo ? inyectar(req, url) : (faltan.add(url), Promise.resolve(PENDIENTE));
      };
      req.lectorBI.marca = marca;
      try {
        const res = await readOnly(pool, async c => {
          const auth = await authFor(c, config, req.cookies.innovatech_session);
          requireAny(auth, ...permissions);
          const out = await handler(c, req, auth, reply);
          if (faltan.size) throw new LecturaPendiente();
          // D-9 (David, 2026-12-16), un solo punto para Inteligencia: si la persona cuenta a ciegas y la respuesta usó cifras de
          // Inventarios (lecturas de su API, que ya filtran, o consultas propias marcadas), se marca como total parcial. La respuesta
          // de cada ruta es un objeto nuevo (nunca uno de caché): la marca es de esta persona y esta petición.
          if (out && typeof out === 'object' && !Array.isArray(out)) {
            const inventario = marca.usado || [...usadas].some(u => /^\/api\/v1\/(inventario|finanzas\/inventario)\//.test(u));
            out.partial_total = marca.ocultos > 0 && inventario;
          }
          return out;
        });
        if (previstas.size >= MAX_PREVISTAS && !previstas.has(req.url)) previstas.clear();
        // Unión con las anteriores: una respuesta servida desde la foto de Salud usa menos lecturas que su cálculo, y el
        // refresco por temporizador necesita todas las del cálculo en el contexto del último lector.
        previstas.set(req.url, [...new Set([...(previstas.get(req.url) ?? []), ...usadas])]);
        return res;
      } catch (e) {
        if (!faltan.size) throw e;
      }
      await leerFuera(faltan);
    }
  });
  const lector = req => req.lectorBI;

  // ── Resumen del módulo: periodo por defecto, permisos y estado de la configuración ──────────────
  read('/api/v1/inteligencia/resumen', LEER, async (c, req, auth) => {
    parse(z.strictObject({}), req.query ?? {});
    const ctx = await contextoConOcultos(c, config, auth, lector(req));
    return {...cabecera(ctx), periodo_default: periodoPorDefecto(ctx), periodo_default_configurado: Boolean(ctx.tablero?.periodo_default),
      periodos: Object.entries(PERIODOS).map(([id, p]) => ({id, etiqueta: p.etiqueta, comparador: p.comparador})),
      configuracion: {'inteligencia.tablero': Boolean(ctx.tablero), 'inteligencia.alertas': Boolean(ctx.alertasCfg), 'inteligencia.metas': ctx.metasRevision,
        'laboratorio.operacion': Boolean(ctx.inicioSemana)},
      umbrales: ctx.tablero?.umbrales ?? null, muestra_minima: ctx.tablero?.muestra_minima ?? null, cobertura_minima_pct: ctx.tablero?.cobertura_minima_pct ?? null};
  });

  // ── Hoy: instantánea del día, alertas, agenda y observaciones contra metas ───────────────────────
  read('/api/v1/inteligencia/hoy', LEER, async (c, req, auth) => {
    parse(z.strictObject({}), req.query ?? {});
    const ctx = await contextoConOcultos(c, config, auth, lector(req));
    const al = await alertas(c, ctx);
    const crudos = await kpisHoy(c, ctx);
    crudos.splice(3, 0, {id: 'hoy.alertas_criticas', valor: al.configurada ? String(al.items.filter(a => a.severidad === 'critica').length) : null, previo: undefined,
      periodo: 'Ahora', ...(al.configurada ? {cobertura: `${al.items.length} alerta(s) vigente(s) visibles para tu perfil`, nota: 'Sin histórico de alertas: se evalúan al momento.'}
        : {estado: 'configuracion_pendiente', detalle_estado: 'Configura las reglas de alerta (inteligencia.alertas).'})});
    const w = await ventana(c, ctx, periodoPorDefecto(ctx));
    const fpy = (await finalizar(c, ctx, (await kpisCalidad(c, ctx, w)).filter(k => k.id === 'calidad.fpy'), w))[0];
    return {...cabecera(ctx), kpis: await finalizar(c, ctx, crudos, null), alertas: al, agenda: await agendaHoy(c, ctx),
      observaciones: await fueraDeMeta(c, ctx, w), observaciones_periodo: periodoPublico(w), resumen: {fpy}, fuentes: await fuentes(c, ctx)};
  });

  read('/api/v1/inteligencia/alertas/:tipo', LEER, async (c, req, auth) => {
    const {tipo} = parse(z.strictObject({tipo: z.enum(TIPOS_ALERTA)}), req.params);
    const q = parse(z.strictObject({rango: z.string().regex(/^[a-z0-9][a-z0-9_+-]{0,19}$/).optional()}), req.query ?? {});
    if (tipo === 'cartera_vencida') requireAny(auth, ...ECONOMIA);
    const ctx = await contextoConOcultos(c, config, auth, lector(req));
    return {...cabecera(ctx), ...(await detalleAlerta(c, ctx, tipo, q.rango ?? null))};
  });

  // ── Pestañas con periodo ─────────────────────────────────────────────────────────────────────────
  read('/api/v1/inteligencia/produccion', LEER, async (c, req, auth) => {
    const q = parse(periodoQuery, req.query ?? {});
    const {ctx, w} = await contextoYVentana(c, config, auth, q.periodo, lector(req));
    return {...cabecera(ctx, w), kpis: await finalizar(c, ctx, await kpisProduccion(c, ctx, w), w), embudo: await embudoProduccion(c, ctx, w), fuentes: await fuentes(c, ctx)};
  });

  read('/api/v1/inteligencia/calidad', LEER, async (c, req, auth) => {
    const q = parse(periodoQuery, req.query ?? {});
    const {ctx, w} = await contextoYVentana(c, config, auth, q.periodo, lector(req));
    const tendencia = await tendenciaCalidad(c, ctx);
    return {...cabecera(ctx, w), kpis: await finalizar(c, ctx, await kpisCalidad(c, ctx, w), w),
      tendencia_semanal: tendencia, tendencia_estado: tendencia ? 'ok' : 'configuracion_pendiente',
      por_linea: await calidadPorLinea(c, ctx, w), por_severidad: await ncPorSeveridad(c, ctx, w), fuentes: await fuentes(c, ctx)};
  });

  read('/api/v1/inteligencia/productividad', LEER, async (c, req, auth) => {
    const q = parse(periodoQuery.extend({estacion: codigo.optional(), linea: codigo.optional(), empleado: codigoPersona.optional(), especialidad: z.enum(ESPECIALIDADES).optional()}),
      req.query ?? {});
    const {ctx, w} = await contextoYVentana(c, config, auth, q.periodo, lector(req));
    if (q.estacion && !(await c.query('SELECT 1 FROM stations WHERE laboratory_id=$1 AND code=$2', [config.labId, q.estacion])).rowCount) fail(400, 'DATOS_INVALIDOS', 'estación desconocida');
    if (q.linea && !(await c.query('SELECT 1 FROM production_lines WHERE laboratory_id=$1 AND code=$2', [config.labId, q.linea])).rowCount) fail(400, 'DATOS_INVALIDOS', 'línea desconocida');
    if (q.empleado && !(await c.query('SELECT 1 FROM staff_members WHERE laboratory_id=$1 AND employee_code=$2', [config.labId, q.empleado])).rowCount) {
      fail(400, 'DATOS_INVALIDOS', 'persona desconocida');
    }
    const filtros = {linea: q.linea ?? null, estacion: q.estacion ?? null};
    const estaciones = (await productividadPorEstacion(c, ctx, w, filtros)).filter(e => !filtros.estacion || e.estacion === filtros.estacion);
    // Consumo registrado en cada estación (Inventarios) y equipos operativos/disponibles por estación (Equipos).
    const ids = Object.fromEntries((await c.query('SELECT id,code FROM stations WHERE laboratory_id=$1', [config.labId])).rows.map(x => [x.id, x.code]));
    const consumo = Object.fromEntries((await consumoPorEstacion(c, ctx, w, {linea: filtros.linea})).map(x => [ids[x.clave], x]));
    const eq = await equiposLista(ctx);
    const equipos = {};
    if (eq.estado === 'ok') for (const i of eq.datos.items.filter(i => i.status !== 'retirado' && i.station_code)) {
      const x = (equipos[i.station_code] ||= {operativos: 0, disponibles: 0});
      x.operativos += 1; if (i.status === 'disponible') x.disponibles += 1;
    }
    for (const e of estaciones) {
      e.consumos = consumo[e.estacion]?.consumos ?? 0;
      e.consumo_costo = consumo[e.estacion]?.costo ?? null;
      e.equipos = eq.estado === 'ok' ? (equipos[e.estacion] ?? {operativos: 0, disponibles: 0}) : null;
    }
    // Por persona (Destajo): solo con permiso de lectura de Destajo o de Nómina.
    let personas;
    if (!ctx.personas) personas = {estado: 'restringido', detalle: 'La productividad por persona la ve quien tiene «Pagos y costos» (lo asigna el administrador del laboratorio en Configuración).'};
    else {
      const pp = await porPersona(c, ctx, w, filtros);
      personas = {estado: 'ok', participaciones: pp.participaciones, anuladas: pp.anuladas, total: pp.personas.length,
        opciones: {empleados: pp.personas.map(x => ({id: x.codigo, label: `${x.nombre} (${x.codigo})`})),
          especialidades: [...new Set(pp.personas.flatMap(x => x.especialidades ?? []))].sort()},
        filtros: {empleado: q.empleado ?? null, especialidad: q.especialidad ?? null},
        items: pp.personas.filter(x => (!q.empleado || x.codigo === q.empleado) && (!q.especialidad || (x.especialidades ?? []).includes(q.especialidad)))};
    }
    const regresos = await regresosPorTipo(c, ctx, w, filtros.linea);
    const nc = (await c.query(`SELECT count(*) FILTER (WHERE s.kind='calidad')::int AS calidad,count(*) FILTER (WHERE s.kind<>'calidad')::int AS otras
      FROM nonconformities x JOIN stations s ON (s.laboratory_id,s.id)=(x.laboratory_id,x.station_id) JOIN production_units pu ON (pu.laboratory_id,pu.id)=(x.laboratory_id,x.unit_id)
      JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
      WHERE x.laboratory_id=$1 AND x.created_at>=$2::timestamptz AND x.created_at<$3::timestamptz AND ($4::text IS NULL OR pl.code=$4)`, [config.labId, w.ini, w.fin, filtros.linea])).rows[0];
    const opciones = {
      estaciones: (await c.query('SELECT code AS id,label FROM stations WHERE laboratory_id=$1 AND active ORDER BY ordinal,code', [config.labId])).rows,
      lineas: (await c.query('SELECT code AS id,label FROM production_lines WHERE laboratory_id=$1 AND active ORDER BY code', [config.labId])).rows,
    };
    return {...cabecera(ctx, w), filtros, opciones, kpis: await finalizar(c, ctx, await kpisProductividad(c, ctx, w, filtros), w), por_estacion: estaciones,
      por_linea: await calidadPorLinea(c, ctx, w, filtros.linea), regresos, muestra_minima: ctx.tablero?.muestra_minima ?? null,
      advertencias: advertenciasProductividad(ctx, estaciones, regresos, nc),
      por_persona: personas, equipos_estado: eq.estado === 'ok' ? 'ok' : eq.estado, fuentes: await fuentes(c, ctx)};
  });

  // `canceladas` (AUD-25, R-194): órdenes canceladas antes de producción en el periodo (fecha de su cancelación) y el importe de
  // su cargo, que no cuentan en el ingreso de ningún periodo. `canceladas_en_produccion` (AUD-37): las canceladas en producción
  // en el periodo y su neto, que sí cuentan en el ingreso (cargo y notas, cada uno en su fecha). Las dos se muestran aparte.
  // `canceladas_se_cobra` (AUD-71, AUD-81): las decisiones «se cobra» y sus reversiones registradas en el periodo y lo que suman al
  // ingreso (ya dentro de él, aparte de las ventas normales).
  read('/api/v1/inteligencia/rentabilidad', LEER, async (c, req, auth) => {
    requireAny(auth, ...ECONOMIA);
    const q = parse(periodoQuery, req.query ?? {});
    const {ctx, w} = await contextoYVentana(c, config, auth, q.periodo, lector(req));
    const k = await canceladasEn(c, ctx, w.desde, w.hasta);
    return {...cabecera(ctx, w), kpis: await finalizar(c, ctx, await kpisRentabilidad(c, ctx, w), w), por_sede: await ingresoPorSede(c, ctx, w),
      por_linea: await ingresoPorLinea(c, ctx, w), canceladas: k.canceladas, canceladas_en_produccion: k.en_produccion, canceladas_se_cobra: k.se_cobra,
      costos: await costosDelPeriodo(c, ctx, w), fuentes: await fuentes(c, ctx)};
  });

  read('/api/v1/inteligencia/clientes', LEER, async (c, req, auth) => {
    const q = parse(periodoQuery, req.query ?? {});
    const {ctx, w} = await contextoYVentana(c, config, auth, q.periodo, lector(req));
    return {...cabecera(ctx, w), kpis: await finalizar(c, ctx, await kpisClientes(c, ctx, w), w), top: await topClientes(c, ctx, w),
      top_criterio: ctx.economia ? 'ingreso_cargado' : 'ordenes', fuentes: await fuentes(c, ctx)};
  });

  read('/api/v1/inteligencia/finanzas', LEER, async (c, req, auth) => {
    requireAny(auth, ...ECONOMIA);
    const q = parse(periodoQuery, req.query ?? {});
    const {ctx, w} = await contextoYVentana(c, config, auth, q.periodo, lector(req));
    const aging = await agingCartera(c, ctx);
    // AUD-40 (David, 2026-10-07): lo que sale de los precios de compra (comprometido, recibido sin factura y por conciliar) solo con
    // el permiso de cuentas por pagar o el de costos, como en Finanzas › Compras y CxP; quien solo lee Finanzas lo recibe nulo.
    const cxp = ctx.cxp ? await resumenCxp(c, config, ctx.hoy) : null;
    const preciosCompra = labScope(auth, 'finanzas.cxp') || labScope(auth, 'inventario.costos');
    return {...cabecera(ctx, w), kpis: await finalizar(c, ctx, await kpisFinanzas(c, ctx, w), w), aging, aging_estado: aging ? 'ok' : 'configuracion_pendiente',
      mensual: await cargadoCobradoMensual(c, ctx), cxp: cxp ? {estado: 'ok', ...cxp, ...(preciosCompra ? {} : {comprometido: null, recibido_sin_factura: null, por_conciliar: null})}
        : {estado: 'restringido', detalle: 'Las cuentas por pagar requieren finanzas.leer o finanzas.cxp.'},
      fuentes: await fuentes(c, ctx)};
  });

  read('/api/v1/inteligencia/logistica', LEER, async (c, req, auth) => {
    const q = parse(periodoQuery, req.query ?? {});
    const {ctx, w} = await contextoYVentana(c, config, auth, q.periodo, lector(req));
    const lista = await equiposLista(ctx), alertasEq = await equiposAlertas(ctx), bloqueos = await equiposBloqueos(ctx), planes = await equiposPlanes(ctx);
    return {...cabecera(ctx, w), kpis: await finalizar(c, ctx, await kpisLogistica(c, ctx, w), w), por_sede: await entregasPorSede(c, ctx, w),
      rutas: await rutasPeriodo(c, ctx, w), bultos_en_ruta: (await bultosEnRutaDetalle(c, ctx)).slice(0, 50),
      equipos: {kpis: await finalizar(c, ctx, await kpisEquipos(c, ctx), null),
        lista: seccion(lista, d => ({items: d.items.map(i => ({codigo: i.code, nombre: i.name, tipo: i.type_label, estado: i.status, estacion: i.station_label, ...(SEDES_ACTIVAS ? {sede: i.site_name} : {}),
          proximo_mantenimiento: i.next_due_on, ordenes_abiertas: i.open_work_orders, bloqueo: i.active_block ? i.active_block.code : null}))}), 'Equipos'),
        alertas: seccion(alertasEq, d => ({items: d.items.map(a => ({equipo: a.equipment_code, nombre: a.equipment_name, origen: a.origin, tipo: a.kind, nivel: a.level,
          fecha: a.date, texto: a.text}))}), 'Equipos'),
        bloqueos: seccion(bloqueos, d => ({unidades_afectadas: d.unidades_afectadas, items: d.items.map(b => ({codigo: b.code, equipo: b.equipment_code, nombre: b.equipment_name,
          estacion: b.station_label, desde: b.starts_at, hasta: b.ends_at, motivo: b.reason, unidades_afectadas: b.unidades_afectadas}))}), 'Equipos'),
        planes: seccion(planes, d => ({vencidos: d.items.filter(x => x.calendar_status === 'vencido').length, proximos: d.items.filter(x => x.calendar_status === 'proximo').length}), 'Equipos')},
      fuentes: await fuentes(c, ctx)};
  });

  // ── Pestañas al corte ────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inteligencia/inventario', LEER, async (c, req, auth) => {
    const q = parse(periodoQuery, req.query ?? {});
    const {ctx, w} = await contextoYVentana(c, config, auth, q.periodo, lector(req));
    const kpis = await finalizar(c, ctx, await kpisInventario(c, ctx, w), w);
    // Secciones de Inventarios (su API, con sus permisos): valuación (inventario.costos), reorden, compras y proveedores.
    const valor = ctx.costos ? seccion(await inventarioValor(ctx), d => ({metodo: d.method, totales: d.totals, por_estado: d.by_state,
      por_almacen: d.by_warehouse.map(x => ({codigo: x.warehouse_code, almacen: x.warehouse_name, tipo: x.warehouse_kind, valor: x.valor, skus: x.skus, posiciones: x.posiciones}))}), 'Inventarios')
      : {estado: 'restringido', detalle: 'La valuación del inventario requiere el permiso de costos de Inventarios.'};
    const reorden = seccion(await inventarioReorden(ctx), d => ({configurado: d.configurado, conteos: d.counts, skus_sin_punto: d.skus_sin_punto.length,
      items: d.items.filter(esReordenAlerta).map(x => ({sku: x.sku_code, material: x.sku_name, almacen: x.warehouse_name, estado: x.status, libre: x.l, minimo: x.min,
        pedido: x.on_order, sugerido: x.suggestion, unidad: x.unit, cobertura_dias: x.coverage_days}))}), 'Inventarios');
    const compras = seccion(await inventarioOrdenes(ctx), d => ({items: d.items.filter(o => OC_ABIERTAS.includes(o.status)).map(o => ({folio: o.folio, estado: o.status,
      proveedor: o.supplier, almacen: o.warehouse_name, fecha_esperada: o.expected_date, vencida: o.expected_date !== null && o.expected_date < ctx.hoy && o.status !== 'borrador',
      lineas: o.lines, lineas_recibidas: o.lines_received, total: o.total ?? null}))}), 'Inventarios',
    'Las órdenes de compra requieren el permiso de compras o el de costos de Inventarios.');
    const proveedores = seccion(await inventarioProveedores(ctx), d => ({items: d.items.map(x => ({codigo: x.code, nombre: x.name, categoria: x.category_label, calificacion: x.rating,
      entrega_dias: x.lead_time_days, skus: x.skus, oc_abiertas: x.open_orders, activo: x.active}))}), 'Inventarios');
    const reporte = await inventarioReportes(ctx, w);
    const consumo = seccion(reporte, d => ({costos_visibles: Boolean(d.costs?.visible), metodo: d.costs?.method ?? null,
      items: (d.consumo_por_articulo ?? []).slice(0, 10).map(x => ({sku: x.code, material: x.name, unidad: x.unit, cantidad: x.net_quantity, ordenes: x.orders, valor: x.valor ?? null}))}),
    'Inventarios');
    return {...cabecera(ctx, w), kpis, por_almacen: await existenciasPorAlmacen(c, ctx),
      valor, reorden, compras, proveedores, consumo, fuentes: await fuentes(c, ctx)};
  });

  read('/api/v1/inteligencia/salud', LEER, async (c, req, auth) => {
    const traza=crearTrazaSalud();
    try {
    // actualizar=1 (botón «Actualizar»): lectura exacta al momento; recalcula solo si algo cambió desde la última foto.
    const q = parse(z.strictObject({actualizar: z.literal('1').optional()}), req.query ?? {});
    const ctx = asociarTrazaSalud(await (traza?traza.medir('contexto',()=>contexto(c, config, auth, lector(req)))
      :contexto(c, config, auth, lector(req))),traza);
    if(traza){
      // Solo eventos atendibles por el dispatcher; material_surtido se difiere
      // deliberadamente. La sonda acota trabajo y no expone filas ni IDs.
      const pendientes=await traza.medir('cola',()=>c.query(`SELECT count(*)::int AS n FROM (
        SELECT 1 FROM business_events WHERE laboratory_id=$1 AND type='orden_enviada'
          AND published_at IS NULL AND quarantined_at IS NULL LIMIT 1001) q`,[ctx.lab]));
      traza.cola(pendientes.rows[0].n);
    }
    const meta = {};
    const s = await leerSalud(c, ctx, undefined, {exacta: q.actualizar === '1', meta});
    return {...cabecera(ctx), calculado_en: meta.calculado_en ?? new Date().toISOString(), kpis: await (traza?traza.medir('finalizar',()=>finalizar(c, ctx, s.kpis, null)):finalizar(c, ctx, s.kpis, null)), coberturas: s.coberturas, conflictos: s.conflictos, brechas: s.brechas,
      fuentes: s.fuentes, cobertura_minima_pct: s.cobertura_minima_pct};
    }finally{traza?.finish();}
  // Salud siempre mide Equipos. Leerlo antes evita descartar y repetir toda la
  // conciliación en la primera apertura, sin tomar una segunda conexión anidada.
  }, ['/api/v1/equipos']);

  read('/api/v1/inteligencia/operacional', LEER, async (c, req, auth) => {
    parse(z.strictObject({}), req.query ?? {});
    const ctx = await contextoConOcultos(c, config, auth, lector(req));
    const p = await pronostico(c, ctx), precision = await precisionPronostico(c, ctx);
    const registrado = p.configurado ? precision.historial.find(x => x.inicio === p.proxima.inicio) ?? null : null;
    const kpis = await finalizar(c, ctx, [
      {id: 'operacional.precision_pronostico', valor: precision.promedio, previo: undefined, periodo: 'Semanas cerradas',
        cobertura: `${precision.semanas_cerradas} semana(s) cerrada(s) con pronóstico${precision.semanas_excluidas ? ` · ${precision.semanas_excluidas} excluida(s) por pronóstico 0` : ''}`,
        sin_datos: 'Sin historial: aún no hay semanas cerradas con pronóstico registrado.'},
      p.configurado ? {id: 'operacional.pronostico_semana', valor: p.proyectado, previo: undefined, periodo: `Semana del ${fechaDiaTexto(p.proxima.inicio)}`, cobertura: `Promedio ${p.promedio} UP/semana`}
        : {id: 'operacional.pronostico_semana', valor: null, previo: undefined, estado: 'configuracion_pendiente', detalle_estado: p.detalle},
    ], null);
    const retrabajos = await retrabajosActivos(c, ctx);
    return {...cabecera(ctx), kpis, pronostico: {...p, registrado}, precision, retrabajos_activos: retrabajos.items, retrabajos_activos_total: retrabajos.total,
      umbrales: ctx.tablero?.umbrales ?? null};
  });

  // ── Detalle de hechos de un indicador ────────────────────────────────────────────────────────────
  read('/api/v1/inteligencia/hechos', LEER, async (c, req, auth) => {
    const q = parse(periodoQuery.extend({kpi: z.enum(Object.keys(KPIS)), estacion: codigo.optional(), linea: codigo.optional()}), req.query ?? {});
    if (esEconomico(q.kpi)) requireAny(auth, ...permisosEconomia(q.kpi));
    const {ctx, w} = await contextoYVentana(c, config, auth, q.periodo, lector(req));
    return {...cabecera(ctx, w), ...(await hechos(c, ctx, q.kpi, w, {linea: q.linea, estacion: q.estacion}))};
  });

  // ── Metas de indicadores (configuración versionada `inteligencia.metas`) ─────────────────────────
  read('/api/v1/inteligencia/metas', LEER, async (c, req, auth) => {
    parse(z.strictObject({}), req.query ?? {});
    const ctx = await contextoConOcultos(c, config, auth, lector(req));
    const meta = (await c.query(`SELECT s.revision::text AS revision,${isoText('v.created_at')} AS actualizado_at,u.display_name AS actualizado_por,v.reason AS motivo
      FROM settings_current s JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
      JOIN users u ON (u.laboratory_id,u.id)=(v.laboratory_id,v.actor_id) WHERE s.laboratory_id=$1 AND s.scope='inteligencia.metas'`, [config.labId])).rows[0] ?? null;
    const w = await ventana(c, ctx, periodoPorDefecto(ctx));
    const actuales = Object.fromEntries((await indicadores(c, ctx, KPI_META, w)).map(k => [k.id, k]));
    return {...cabecera(ctx, w), revision: meta?.revision ?? '0', actualizado_at: meta?.actualizado_at ?? null, actualizado_por: meta?.actualizado_por ?? null,
      motivo: meta?.motivo ?? null,
      items: KPI_META.map(id => {
        const def = KPIS[id], restringido = !puedeVer(ctx, id);
        return {kpi_id: id, label: def.label, unidad: def.unidad, bueno: def.bueno, economico: def.economico, pendiente: Boolean(def.pendiente), restringido,
          valor: restringido ? null : (ctx.metas[id] === undefined ? null : String(ctx.metas[id])), actual: restringido ? null : actuales[id]?.valor ?? null,
          actual_estado: actuales[id]?.estado ?? null};
      }),
      otd: {valor: ctx.metaOtd === null || ctx.metaOtd === undefined ? null : String(ctx.metaOtd), fuente: 'produccion.restricciones',
        detalle: 'La meta de entregas a tiempo se edita en la configuración de Producción (Cuello de botella y saturación).'}};
  });

  command('/api/v1/inteligencia/metas', {
    name: 'guardarMetasInteligencia', permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, metas: z.partialRecord(z.enum(KPI_META), decimal.nullable()).refine(m => Object.keys(m).length > 0, 'sin cambios'),
      motivo: shortText(500)}),
    authorize: async ({auth, body}) => {
      const vis = visibilidad(auth);
      if (Object.keys(body.metas).some(id => !puedeVer(vis, id))) throw new ApiError(403, 'NO_AUTORIZADO');
    },
    receipt: receiptFrom({operation_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const cur = (await c.query(`SELECT s.revision::text AS revision,v.payload FROM settings_current s
        JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
        WHERE s.laboratory_id=$1 AND s.scope='inteligencia.metas' FOR UPDATE OF s`, [config.labId])).rows[0];
      const actual = cur?.revision ?? '0';
      if (actual !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `las metas cambiaron (revisión vigente ${actual})`);
      // Fusión: las metas no enviadas (incluidas las económicas que el usuario no ve) se conservan.
      const metas = {...(cur?.payload?.metas ?? {})};
      for (const [id, v] of Object.entries(body.metas)) {
        if (v === null) delete metas[id];
        else metas[id] = Number(v);
      }
      const valid = ambito('inteligencia.metas').esquema.safeParse({metas});
      if (!valid.success) fail(422, 'DATOS_INVALIDOS', 'metas fuera de rango');
      const next = String(Number(actual) + 1);
      await guarded({'23505': [409, 'REVISION_CAMBIO', 'otra persona guardó las metas al mismo tiempo']}, async () => {
        await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [config.labId, 'inteligencia.metas', next, valid.data, auth.user_id, key, body.motivo]);
        if (cur) await c.query('UPDATE settings_current SET revision=$3 WHERE laboratory_id=$1 AND scope=$2', [config.labId, 'inteligencia.metas', next]);
        else await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3)', [config.labId, 'inteligencia.metas', next]);
      });
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'inteligencia', entity: 'configuracion', action: 'metas_guardadas',
        data: {scope: 'inteligencia.metas', revision: next, cambios: body.metas, motivo: body.motivo}});
      return {status: 200, result: {operation_id: key, revision: next}};
    },
  });

  // ── Estrategias ──────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inteligencia/estrategias', LEER, async (c, req, auth) => {
    parse(z.strictObject({}), req.query ?? {});
    const ctx = await contextoConOcultos(c, config, auth, lector(req));
    const rows = await proyectarEstrategias(c, ctx, (await c.query(`${ESTRATEGIA_SQL}
      ORDER BY CASE st.status WHEN 'en_curso' THEN 0 WHEN 'pausada' THEN 1 WHEN 'completada' THEN 2 ELSE 3 END,st.due_date,st.code`, [config.labId, ctx.hoy])).rows);
    return {...cabecera(ctx), items: rows, periodo_kpi: periodoPublico(await ventana(c, ctx, periodoPorDefecto(ctx))),
      kpis_disponibles: KPI_ESTRATEGIA.filter(id => puedeVer(ctx, id)).map(id => ({id, label: KPIS[id].label, unidad: KPIS[id].unidad, bueno: KPIS[id].bueno,
        economico: KPIS[id].economico}))};
  });

  read('/api/v1/inteligencia/estrategias/:id/historial', LEER, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const ctx = await contextoConOcultos(c, config, auth, lector(req));
    const st = (await c.query('SELECT kpi_id FROM bi_strategies WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rows[0];
    if (!st) throw new ApiError(404, 'NO_ENCONTRADO');
    const oculta = Boolean(st.kpi_id && !puedeVer(ctx, st.kpi_id));
    const items = (await c.query(`SELECT e.id,e.type AS tipo,e.note AS nota,e.data,${isoText('e.at')} AS at,u.display_name AS actor FROM bi_strategy_events e
      JOIN users u ON (u.laboratory_id,u.id)=(e.laboratory_id,e.actor_id) WHERE e.laboratory_id=$1 AND e.strategy_id=$2 ORDER BY e.at DESC,e.id`, [config.labId, id])).rows;
    if (oculta) for (const x of items) for (const k of ['linea_base', 'meta']) if (k in x.data) x.data[k] = null;
    return {items, economia_oculta: oculta};
  });

  command('/api/v1/inteligencia/estrategias', {
    name: 'crearEstrategia', permissions: GESTIONAR, schema: estrategiaBody,
    authorize: async ({auth, body}) => {
      if (body.kpi_id && !puedeVer(visibilidad(auth), body.kpi_id)) throw new ApiError(403, 'NO_AUTORIZADO');
    },
    receipt: receiptFrom({operation_id: z.string(), estrategia_id: z.string(), codigo: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      await validarEstrategia(c, config, body);
      const id = randomUUID();
      const st = (await c.query(`INSERT INTO bi_strategies(laboratory_id,id,title,description,kpi_id,baseline,target,progress_mode,responsible_user_id,start_date,due_date,
        created_by,operation_id,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$12) RETURNING code`,
      [config.labId, id, body.titulo, body.descripcion, body.kpi_id, body.linea_base, body.meta, body.modo_avance, body.responsable_id, body.fecha_inicio, body.fecha_limite,
        auth.user_id, key])).rows[0];
      await eventoEstrategia(c, config, {strategyId: id, type: 'creada', actor: auth.user_id, operation: key,
        data: {kpi_id: body.kpi_id, linea_base: body.linea_base, meta: body.meta, modo_avance: body.modo_avance, fecha_limite: body.fecha_limite}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'inteligencia', entity: 'estrategia', entityId: id, action: 'estrategia_creada',
        data: {codigo: st.code, kpi_id: body.kpi_id, modo_avance: body.modo_avance}});
      return {status: 201, result: {operation_id: key, estrategia_id: id, codigo: st.code, revision: '1'}};
    },
  });

  command('/api/v1/inteligencia/estrategias/:id', {
    name: 'editarEstrategia', params: idParam, permissions: GESTIONAR,
    schema: estrategiaEdicion,
    authorize: async ({auth, body}) => {
      if (body.kpi_id && !puedeVer(visibilidad(auth), body.kpi_id)) throw new ApiError(403, 'NO_AUTORIZADO');
    },
    receipt: receiptFrom({operation_id: z.string(), estrategia_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = await estrategiaParaActualizar(c, config, params.id, body.expected_revision);
      if (cur.kpi_id && !puedeVer(visibilidad(auth), cur.kpi_id)) fail(403, 'NO_AUTORIZADO', 'la estrategia está vinculada a un indicador económico');
      await validarEstrategia(c, config, body);
      const upd = (await c.query(`UPDATE bi_strategies SET title=$3,description=$4,kpi_id=$5,baseline=$6,target=$7,progress_mode=$8,responsible_user_id=$9,start_date=$10,due_date=$11,
        updated_by=$12,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`,
      [config.labId, params.id, body.titulo, body.descripcion, body.kpi_id, body.linea_base, body.meta, body.modo_avance, body.responsable_id, body.fecha_inicio,
        body.fecha_limite, auth.user_id])).rows[0];
      await eventoEstrategia(c, config, {strategyId: params.id, type: 'editada', actor: auth.user_id, operation: key, note: body.nota ?? null,
        data: {kpi_id: body.kpi_id, linea_base: body.linea_base, meta: body.meta, modo_avance: body.modo_avance, fecha_limite: body.fecha_limite}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'inteligencia', entity: 'estrategia', entityId: params.id, action: 'estrategia_editada',
        data: {codigo: cur.code}});
      return {status: 200, result: {operation_id: key, estrategia_id: params.id, revision: upd.revision}};
    },
  });

  command('/api/v1/inteligencia/estrategias/:id/avance', {
    name: 'registrarAvanceEstrategia', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, avance: avancePct, nota: optionalText(2000)}),
    receipt: receiptFrom({operation_id: z.string(), estrategia_id: z.string(), avance: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = await estrategiaParaActualizar(c, config, params.id, body.expected_revision);
      if (cur.progress_mode !== 'manual') fail(409, 'AVANCE_DERIVADO', 'el avance de esta estrategia se calcula con su indicador vinculado');
      const upd = (await c.query(`UPDATE bi_strategies SET progress_pct=$3,updated_by=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2
        RETURNING revision::text,progress_pct::text AS avance`, [config.labId, params.id, body.avance, auth.user_id])).rows[0];
      await eventoEstrategia(c, config, {strategyId: params.id, type: 'avance', actor: auth.user_id, operation: key, note: body.nota ?? null,
        data: {de: cur.progress_pct, a: upd.avance}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'inteligencia', entity: 'estrategia', entityId: params.id, action: 'estrategia_avance',
        data: {codigo: cur.code, de: cur.progress_pct, a: upd.avance}});
      return {status: 200, result: {operation_id: key, estrategia_id: params.id, avance: upd.avance, revision: upd.revision}};
    },
  });

  command('/api/v1/inteligencia/estrategias/:id/estado', {
    name: 'cambiarEstadoEstrategia', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, estado: z.enum(['en_curso', 'pausada', 'completada', 'cancelada']), nota: optionalText(2000)})
      .refine(v => v.estado !== 'cancelada' || v.nota, 'cancelar exige un motivo'),
    receipt: receiptFrom({operation_id: z.string(), estrategia_id: z.string(), estado: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = await estrategiaParaActualizar(c, config, params.id, body.expected_revision);
      transition(TRANSICIONES, cur.status, body.estado);
      const cierra = ['completada', 'cancelada'].includes(body.estado);
      const upd = (await c.query(`UPDATE bi_strategies SET status=$3,closed_at=CASE WHEN $4::boolean THEN clock_timestamp() ELSE NULL END,updated_by=$5,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, params.id, body.estado, cierra, auth.user_id])).rows[0];
      await eventoEstrategia(c, config, {strategyId: params.id, type: 'estado', actor: auth.user_id, operation: key, note: body.nota ?? null, data: {de: cur.status, a: body.estado}});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'inteligencia', entity: 'estrategia', entityId: params.id, action: `estrategia_${body.estado}`,
        data: {codigo: cur.code, de: cur.status}});
      return {status: 200, result: {operation_id: key, estrategia_id: params.id, estado: body.estado, revision: upd.revision}};
    },
  });

  // ── Pronóstico semanal: instantánea inmutable para medir precisión cuando la semana cierre ──────
  // AUD-122 (David, 2026-10-08): también es una tarea del planificador, con su interruptor apagado de fábrica: registra el
  // pronóstico de la próxima semana con el mismo cálculo y la misma auditoría que el botón, a nombre de la cuenta del sistema
  // (AUD-121), con `bitacora` (origen planificador y quién lo encendió). Si esa semana ya tiene pronóstico, no hace nada (el botón
  // responde 409); sin configuración, el planificador la omite (CONFIGURACION_PENDIENTE), como el botón. Botón y planificador a la
  // vez: toma un bloqueo consultivo antes de buscar el registrado, y la base repite «uno por semana».
  async function registrarPronosticoSemanal(c, auth, key, {semana = null, bitacora = null} = {}) {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('inteligencia.pronostico'))");
    const ctx = await contextoConOcultos(c, config, auth);
    const p = await pronostico(c, ctx);
    if (!p.configurado) fail(409, 'CONFIGURACION_PENDIENTE', p.detalle);
    if (semana !== null && p.proxima.inicio !== semana) fail(409, 'SEMANA_CAMBIO', `solo se registra el pronóstico de la próxima semana (inicia el ${fechaDiaTexto(p.proxima.inicio)})`);
    if ((await c.query('SELECT 1 FROM bi_forecast_snapshots WHERE laboratory_id=$1 AND method=$2 AND week_start=$3::date', [config.labId, METODO_PRONOSTICO, p.proxima.inicio])).rowCount) {
      if (semana === null) return {registrado: false, semana_inicio: p.proxima.inicio};
      fail(409, 'PRONOSTICO_YA_REGISTRADO', 'la semana ya tiene un pronóstico registrado');
    }
    const id = randomUUID();
    await guarded({bi_forecast_one_per_week: [409, 'PRONOSTICO_YA_REGISTRADO', 'la semana ya tiene un pronóstico registrado']}, () => c.query(
      `INSERT INTO bi_forecast_snapshots(laboratory_id,id,method,week_start,week_end,registered_on,predicted_units,base_weeks,inputs,created_by,operation_id)
       VALUES($1,$2,$3,$4::date,$5::date,$6::date,$7,$8,$9,$10,$11)`,
      [config.labId, id, METODO_PRONOSTICO, p.proxima.inicio, p.proxima.fin, ctx.hoy, p.promedio, p.semanas_base, {semanas: p.base, formula: p.formula}, auth.user_id, key]));
    await audit(c, config, {actor: auth.user_id, operation: key, module: 'inteligencia', entity: 'pronostico', entityId: id, action: 'pronostico_registrado',
      data: {semana_inicio: p.proxima.inicio, pronostico: p.promedio, semanas_base: String(p.semanas_base), ...(bitacora ?? {})}});
    return {registrado: true, pronostico_id: id, semana_inicio: p.proxima.inicio, semana_fin: p.proxima.fin, pronostico: p.promedio};
  }
  registrarTareaPlanificador(app, {id: 'inteligencia.pronostico', etiqueta: 'Pronóstico semanal', comando: 'registrarPronostico',
    ejecutar: async ({client, actor, key, bitacora}) => {
      const r = await registrarPronosticoSemanal(client, {user_id: actor, grants: []}, key, {bitacora});
      // Resultado como textos (lo guarda el registro de la ejecución).
      return r.registrado ? {registrado: 'si', semana_inicio: r.semana_inicio, pronostico: r.pronostico} : {registrado: 'no', semana_inicio: r.semana_inicio, motivo: 'ya registrado'};
    }});
  command('/api/v1/inteligencia/pronosticos', {
    name: 'registrarPronostico', permissions: GESTIONAR,
    schema: z.strictObject({semana_inicio: isoDate}),
    receipt: receiptFrom({operation_id: z.string(), pronostico_id: z.string(), semana_inicio: z.string(), semana_fin: z.string(), pronostico: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const r = await registrarPronosticoSemanal(c, auth, key, {semana: body.semana_inicio});
      return {status: 201, result: {operation_id: key, pronostico_id: r.pronostico_id, semana_inicio: r.semana_inicio, semana_fin: r.semana_fin, pronostico: r.pronostico}};
    },
  });
}
