import {
  ExternalLink,
  SearchX,
  Loader2,
  AlertTriangle,
  Lock,
  RotateCcw,
  Info,
  TrendingUp,
  TrendingDown,
  Minus,
  ChevronRight,
  Database,
  PlugZap,
  Settings2,
  Target,
  FlaskConical,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Cajon } from '@/components/ui/cajon';
import { PiePanel } from '@/components/ui/pie-panel';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { enlaceDeIndicador } from '@/lib/inteligenciaEnlaces';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { AvisoTotalParcial } from '@/components/inventarios/ui';
import { describeError } from '@/lib/api';
import { fecha as fechaLab, fechaHora as fechaHoraLab } from '@/lib/fechas';

// Presentación de los indicadores que calcula el servidor (Inteligencia de Negocios). Los valores llegan como texto
// calculado en PostgreSQL; aquí solo se formatean para leerlos. Ninguna cifra se calcula ni se completa en el navegador.
const LOCALE = 'es-MX';

export const money = (v) => (v == null || v === '' || Number.isNaN(Number(v))
  ? '—'
  : Number(v).toLocaleString(LOCALE, { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 }));
export const num = (v, opts = {}) => (v == null || v === '' || Number.isNaN(Number(v)) ? '—' : Number(v).toLocaleString(LOCALE, { maximumFractionDigits: 2, ...opts }));
export const pct = (v) => (v == null ? '—' : `${num(v, { maximumFractionDigits: 1 })}%`);

export const valorConUnidad = (valor, unidad) => {
  if (valor == null) return '—';
  if (unidad === 'MXN') return money(valor);
  if (unidad === '%') return pct(valor);
  if (unidad === 'días') return `${num(valor, { maximumFractionDigits: 1 })} días`;
  return `${num(valor)}${unidad ? ` ${unidad}` : ''}`;
};

// 'infinity' es la caducidad de un lote «no caduca» (D18).
export const fechaCorta = (d) => (d === 'infinity' ? 'No caduca' : d ? fechaLab(d) : '—');
export const instante = (iso) => (iso ? fechaHoraLab(iso) : '—');
export const tiempoRelativo = (iso, ahora = Date.now()) => {
  if (!iso) return null;
  const min = Math.max(0, Math.round((ahora - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} d`;
};
export const periodoTexto = (p) => {
  if (!p) return '';
  const rango = p.desde === p.hasta ? fechaCorta(p.desde) : `${fechaCorta(p.desde)} – ${fechaCorta(p.hasta)}`;
  return `${p.etiqueta} · ${rango}`;
};

// ── Comparador: delta en la unidad del indicador (puntos porcentuales para %) y color según lo favorable ──
export const Comparador = ({ comp, unidad }) => {
  if (!comp) return null;
  const { etiqueta, delta, delta_pct: deltaPct, tipo_delta: tipo, direccion, bueno, valor_anterior: anterior } = comp;
  if (delta == null) {
    return <span className="text-xs text-muted-foreground">Sin dato {etiqueta?.replace(/^vs\.\s*/, 'en ')}</span>;
  }
  const Icon = direccion === 'up' ? TrendingUp : direccion === 'down' ? TrendingDown : Minus;
  // Si lo favorable es «sin dirección» (flat) o no hubo cambio, el movimiento se muestra neutro.
  const favorable = bueno === 'flat' || direccion === 'flat' ? null : direccion === bueno;
  const tone = favorable == null ? 'text-muted-foreground' : favorable ? 'text-emerald-700' : 'text-red-700';
  const abs = Math.abs(Number(delta));
  const sign = direccion === 'up' ? '+' : direccion === 'down' ? '−' : '';
  const cantidad = tipo === 'pp' ? `${num(abs, { maximumFractionDigits: 1 })} pp` : unidad === 'MXN' ? money(abs) : `${num(abs)}${unidad ? ` ${unidad}` : ''}`;
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1 text-xs font-medium', tone)}
      title={`Valor anterior: ${valorConUnidad(anterior, unidad)}${deltaPct != null ? ` · variación ${deltaPct}%` : ''}`}>
      <Icon className="h-3 w-3" />
      {direccion === 'flat' ? 'Sin cambio' : `${sign}${cantidad}`} <span className="font-normal text-muted-foreground">{etiqueta}</span>
    </span>
  );
};

const ESTADO_KPI = {
  sin_datos: { icon: SearchX, titulo: 'Sin datos', tone: 'border-slate-200 bg-slate-50 text-slate-600' },
  restringido: { icon: Lock, titulo: 'Restringido', tone: 'border-amber-200 bg-amber-50 text-amber-800' },
  pendiente_modulo: { icon: PlugZap, titulo: 'Pendiente de módulo', tone: 'border-sky-200 bg-sky-50 text-sky-800' },
  configuracion_pendiente: { icon: Settings2, titulo: 'Configuración pendiente', tone: 'border-violet-200 bg-violet-50 text-violet-800' },
};

const MetaBadge = ({ meta, unidad }) => {
  if (!meta) return null;
  const tone = meta.cumple == null ? 'border-slate-200 bg-slate-50 text-slate-600' : meta.cumple ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-orange-200 bg-orange-50 text-orange-700';
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs font-medium', tone)} title={meta.etiqueta}>
      <Target className="h-2.5 w-2.5" /> Meta {valorConUnidad(meta.valor, unidad)}{meta.cumple == null ? '' : meta.cumple ? ' · cumple' : ' · no cumple'}
    </span>
  );
};

// Nota llana de lo «por decidir» (órdenes canceladas antes de producción con saldo): la parte de la cobertura del servidor que lo
// dice, sin el resto de la cobertura técnica (RB-30, AUD-59/AUD-68).
const notaPorDecidir = (cobertura) => {
  const m = /(sin|incluye) (\$[\d.,]+ de \d+ orden\(es\) cancelada\(s\) · por decidir(?:, vencidas)?)/.exec(cobertura || '');
  return m ? `${m[1] === 'sin' ? 'No incluye' : 'Incluye'} ${m[2]}` : null;
};

// ── Tarjeta KPI: valor, comparador, meta, fórmula, periodo, frescura, cobertura y acceso a los hechos ───────────
export const KpiCard = ({ kpi, onDrilldown, fuentes, className }) => {
  const estado = ESTADO_KPI[kpi.estado];
  return (
    <div className={cn('group flex flex-col rounded-xl border bg-card p-4 transition-shadow hover:shadow-sm', className)} data-kpi={kpi.id}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[12px] font-medium leading-tight text-foreground">{kpi.label}</p>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          {kpi.estimado && (
            <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-xs font-medium text-violet-700" title="Es una estimación, no un dato medido">
              <FlaskConical className="h-2.5 w-2.5" /> estimación
            </span>
          )}
          {kpi.nota && (
            <span title={kpi.nota} className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-700">
              <Info className="h-2.5 w-2.5" /> nota
            </span>
          )}
        </div>
      </div>

      {estado && kpi.estado !== 'sin_datos' ? (
        <div className={cn('mt-2 flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs leading-snug', estado.tone)} data-estado={kpi.estado}>
          <estado.icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div>
            <p className="font-semibold">{estado.titulo}</p>
            {kpi.detalle_estado && <p className="mt-0.5 opacity-90">{kpi.detalle_estado}</p>}
          </div>
        </div>
      ) : (
        <>
          <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-foreground" data-valor={kpi.valor ?? ''}>
            {kpi.estado === 'sin_datos' ? <span className="text-base font-semibold text-muted-foreground">Sin datos</span> : valorConUnidad(kpi.valor, kpi.unidad)}
          </p>
          {kpi.estado === 'sin_datos' && kpi.detalle_estado && <p className="text-xs text-muted-foreground">{kpi.detalle_estado}</p>}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Comparador comp={kpi.comparador} unidad={kpi.unidad} />
            <MetaBadge meta={kpi.meta} unidad={kpi.unidad} />
          </div>
        </>
      )}

      {notaPorDecidir(kpi.cobertura) && (
        <p className="mt-2 text-xs leading-snug text-muted-foreground" data-por-decidir>{notaPorDecidir(kpi.cobertura)}</p>
      )}

      {kpi.periodo && (
        <div className="mt-3 border-t pt-2.5 text-xs leading-relaxed text-muted-foreground">
          <span><span className="font-medium text-foreground/70">Periodo:</span> {kpi.periodo}</span>
        </div>
      )}

      {kpi.hechos && onDrilldown && (
        <button
          type="button"
          onClick={() => onDrilldown(kpi)}
          className="mt-3 inline-flex items-center gap-1 self-start rounded-md px-1.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/5"
        >
          Ver detalle
          <ChevronRight className="h-3 w-3" />
        </button>
      )}
    </div>
  );
};

export const KpiGrid = ({ kpis, onDrilldown, fuentes, columns = 4 }) => {
  const cols = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-2 lg:grid-cols-3', 4: 'sm:grid-cols-2 lg:grid-cols-4' }[columns];
  return (
    <div className={cn('grid grid-cols-1 gap-3', cols)}>
      {kpis.map((k) => <KpiCard key={k.id} kpi={k} onDrilldown={onDrilldown} fuentes={fuentes} />)}
    </div>
  );
};

export const Section = ({ title, description, action, children, className }) => (
  <section className={cn('flex flex-col gap-3', className)}>
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="text-sm font-semibold tracking-tight text-foreground">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
    {children}
  </section>
);

const SEV = {
  critica: 'border-red-200 bg-red-50 text-red-700',
  crítica: 'border-red-200 bg-red-50 text-red-700',
  advertencia: 'border-amber-200 bg-amber-50 text-amber-700',
  info: 'border-sky-200 bg-sky-50 text-sky-700',
  alta: 'border-orange-200 bg-orange-50 text-orange-700',
  media: 'border-amber-200 bg-amber-50 text-amber-700',
  baja: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};
const SEV_LABEL = { critica: 'Crítica', advertencia: 'Advertencia', info: 'Info', alta: 'Alta', media: 'Media', baja: 'Baja' };
export const SevBadge = ({ severidad, children }) => (
  <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium', SEV[severidad] || 'border-slate-200 bg-slate-50 text-slate-700')}>
    {children || SEV_LABEL[severidad] || severidad}
  </span>
);

// ── Estados de una vista ─────────────────────────────────────────────────────────────────────────────
const Estado = ({ icon: Icon, tone, title, description, action }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
    <div className={cn('flex h-12 w-12 items-center justify-center rounded-2xl border', tone)}>
      <Icon className="h-5 w-5" />
    </div>
    <p className="mt-4 text-sm font-semibold">{title}</p>
    {description && <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">{description}</p>}
    {action}
  </div>
);
export const EmptyState = ({ icon = SearchX, title, description, action }) => <Estado icon={icon} tone="bg-card text-muted-foreground" title={title} description={description} action={action} />;
export const LoadingState = ({ label = 'Cargando…' }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
    <Loader2 className="h-6 w-6 animate-spin text-primary" />
    <p className="mt-3 text-xs text-muted-foreground">{label}</p>
  </div>
);
export const ErrorState = ({ title = 'No se pudo cargar la información', description, onRetry }) => (
  <Estado icon={AlertTriangle} tone="border-red-200 bg-red-50 text-red-700" title={title}
    description={description || 'No se pudo leer la información. Intenta de nuevo.'}
    action={onRetry && (
      <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={onRetry}>
        <RotateCcw className="h-3.5 w-3.5" /> Reintentar
      </Button>
    )} />
);
export const RestrictedState = ({ title = 'Acceso restringido', description }) => (
  <Estado icon={Lock} tone="border-amber-200 bg-amber-50 text-amber-700" title={title}
    description={description || 'Tu sesión no puede ver esta información. Pide acceso al responsable del laboratorio.'} />
);
export const ConfigPendiente = ({ title = 'Configuración pendiente', description }) => (
  <Estado icon={Settings2} tone="border-violet-200 bg-violet-50 text-violet-600" title={title} description={description} />
);
// Bloque compacto para secciones que dependen de un módulo aún no conectado (hoy: Finanzas fase 2).
export const PendienteModulo = ({ titulo = 'Pendiente de módulo', detalle, className }) => (
  <div className={cn('flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs leading-relaxed text-sky-900', className)} data-estado="pendiente_modulo">
    <PlugZap className="mt-0.5 h-4 w-4 shrink-0" />
    <div>
      <p className="font-semibold">{titulo}</p>
      {detalle && <p className="mt-0.5 opacity-90">{detalle}</p>}
    </div>
  </div>
);
export const AvisoSinDatos = ({ children }) => (
  <div className="flex items-center gap-2 rounded-xl border border-dashed bg-muted/20 px-3 py-6 text-xs text-muted-foreground">
    <Database className="h-3.5 w-3.5 shrink-0" /> {children}
  </div>
);

// Sección que se lee de otro módulo (su API, con los permisos de quien consulta): si no hay datos se muestra por qué
// (sin permiso, configuración pendiente en el módulo dueño o fuente que no respondió). Nunca se rellena.
const ESTADO_SECCION = {
  restringido: { icon: Lock, titulo: 'Restringido', tone: 'border-amber-200 bg-amber-50/70 text-amber-900' },
  configuracion_pendiente: { icon: Settings2, titulo: 'Configuración pendiente', tone: 'border-violet-200 bg-violet-50/70 text-violet-900' },
  no_disponible: { icon: AlertTriangle, titulo: 'No disponible por ahora', tone: 'border-red-200 bg-red-50/70 text-red-900' },
};
export const EstadoSeccion = ({ seccion, children }) => {
  if (!seccion) return null;
  if (seccion.estado === 'ok') return children(seccion);
  const e = ESTADO_SECCION[seccion.estado] || ESTADO_SECCION.no_disponible;
  return (
    <div className={cn('flex items-start gap-2.5 rounded-xl border p-3 text-xs leading-relaxed', e.tone)} data-estado={seccion.estado}>
      <e.icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="font-semibold">{e.titulo}</p>
        {seccion.detalle && <p className="mt-0.5 opacity-90">{seccion.detalle}</p>}
      </div>
    </div>
  );
};

// Tabla compacta de solo lectura. columnas: [{ id, etiqueta, num?, title?, render? }]; las celdas vacías se muestran «—».
export const Tabla = ({ columnas, filas, clave, vacio = 'Sin registros.', dataTabla, filaAttrs, minWidth }) => (
  !filas.length ? <AvisoSinDatos>{vacio}</AvisoSinDatos> : (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-[12px]" style={minWidth ? { minWidth } : undefined} data-tabla={dataTabla}>
        <thead>
          <tr className="border-b bg-muted/40 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {columnas.map((c) => <th key={c.id} title={c.title} className={cn('px-3 py-2', c.num ? 'text-right' : 'text-left')}>{c.etiqueta}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y">
          {filas.map((f, i) => (
            <tr key={clave ? clave(f) : i} className="hover:bg-muted/30" {...(filaAttrs ? filaAttrs(f) : {})}>
              {columnas.map((c) => (
                <td key={c.id} className={cn('px-3 py-2', c.num ? 'text-right tabular-nums' : '')}>
                  {c.render ? c.render(f) : (f[c.id] == null || f[c.id] === '' ? '—' : String(f[c.id]))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
);

// Consulta de una vista económica: sin permiso de economía (conocido por el resumen) no se pide —el servidor respondería
// 403— y la vista se informa restringida igual.
const SIN_ECONOMIA = Object.freeze({ loading: false, data: null, error: Object.freeze({ status: 403 }), reload: () => {} });
export function useConsultaEconomica(path, economia) {
  const consulta = useApiQuery(economia === false ? null : path);
  return economia === false ? SIN_ECONOMIA : consulta;
}

// Consulta de una pestaña con sus estados reales: cargando, error (403 → restringido) y datos.
export const VistaConsulta = ({ consulta, restringido, cargando, children }) => {
  if (consulta.loading && !consulta.data) return <LoadingState label={cargando} />;
  if (consulta.error) {
    if (consulta.error.status === 403) return <RestrictedState description={restringido} />;
    if (consulta.error.status === 409 && consulta.error.code === 'CONFIGURACION_PENDIENTE') return <ConfigPendiente description="Falta completar una configuración del laboratorio para mostrar esta información. Cuando esté lista, aparecerá aquí." />;
    return <ErrorState description={describeError(consulta.error)} onRetry={consulta.reload} />;
  }
  if (!consulta.data) return null;
  // D-9: toda vista de Inteligencia avisa si sus cifras dejan fuera lo que la persona cuenta a ciegas.
  if (!consulta.data.partial_total) return children(consulta.data);
  return <><div className="px-4 pt-4 sm:px-6"><AvisoTotalParcial parcial /></div>{children(consulta.data)}</>;
};

// ── Panel de detalle (solo lectura) ─────────────────────────────────────────────────────────
const celda = (v, tipo) => {
  if (v == null || v === '') return '—';
  if (tipo === 'dinero') return money(v);
  if (tipo === 'pct') return pct(v);
  if (tipo === 'numero') return num(v);
  if (tipo === 'instante') return instante(v);
  if (tipo === 'fecha') return fechaCorta(v);
  return String(v);
};
export const DrilldownPanel = ({ kpi, open, onClose, periodo, filtros, onNavigateModule }) => {
  const { can } = useSession();
  const consultar = open && kpi && kpi.hechos && !kpi.filasLocales;
  const params = new URLSearchParams({ kpi: kpi?.id ?? '' });
  if (periodo) params.set('periodo', periodo);
  for (const [k, v] of Object.entries(filtros || {})) if (v) params.set(k, v);
  const hechos = useApiQuery(consultar ? `/inteligencia/hechos?${params}` : null, { keepPrevious: false });
  if (!kpi) return null;
  const origen = enlaceDeIndicador(kpi.id);
  const enlace = origen && onNavigateModule && puedeAbrir(origen.modulo, origen.pestana, can) ? origen : null;
  const local = kpi.filasLocales;
  const data = local ? { columnas: local.columnas, filas: local.filas, total: local.filas.length, truncado: false, modulo: local.modulo } : hechos.data;
  return (
    // H-52: cajón de Radix (components/ui/cajon.jsx): Escape lo cierra, el foco entra y vuelve al indicador, y cerrado se
    // desmonta (antes seguía montado, transparente, y su botón «Cerrar» recibía el foco).
    <Cajon open={open} onClose={onClose} etiqueta={`Detalle de ${kpi.label}`} tamano="amplio" testId="drilldown-panel">
        <div className="flex items-start justify-between gap-3 border-b p-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Detalle</p>
            <h3 className="mt-1 text-sm font-semibold text-foreground">{kpi.label}</h3>
          </div>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-muted-foreground" onClick={onClose}>Cerrar</Button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          <AvisoTotalParcial parcial={!local && data?.partial_total} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border bg-muted/40 p-3 sm:col-span-2">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Valor</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-foreground">{kpi.estado === 'ok' ? valorConUnidad(kpi.valor, kpi.unidad) : kpi.estado === 'sin_datos' ? 'Sin datos' : '—'}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Periodo</p>
              <p className="mt-1 text-foreground">{kpi.periodo || '—'}</p>
            </div>
          </div>
          {kpi.nota && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-800">
              <p className="font-medium">Nota</p>
              <p className="mt-0.5 leading-relaxed">{kpi.nota}</p>
            </div>
          )}
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Registros{data?.modulo ? ` de ${data.modulo}` : ''}
            </p>
            <div className="mt-2">
              {!kpi.hechos && !local ? (
                <AvisoSinDatos>Este indicador no tiene registros para consultar ({kpi.detalle_estado || 'sin detalle'}).</AvisoSinDatos>
              ) : hechos.loading && !data ? (
                <LoadingState label="Cargando registros…" />
              ) : hechos.error ? (
                hechos.error.status === 403 ? <RestrictedState description="Los registros de este indicador son información económica." />
                  : <ErrorState description={describeError(hechos.error)} onRetry={hechos.reload} />
              ) : !data?.filas?.length ? (
                <AvisoSinDatos>{data?.nota || 'Sin registros en el periodo.'}</AvisoSinDatos>
              ) : (
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[520px] text-left text-xs" data-hechos={kpi.id}>
                    <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                      <tr>{data.columnas.map((c) => <th key={c.id} className={cn('px-2.5 py-2 font-semibold', ['numero', 'dinero', 'pct'].includes(c.tipo) && 'text-right')}>{c.etiqueta}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y">
                      {data.filas.map((f, i) => (
                        <tr key={i} className="hover:bg-muted/30">
                          {data.columnas.map((c) => (
                            <td key={c.id} className={cn('px-2.5 py-1.5 align-top', ['numero', 'dinero', 'pct'].includes(c.tipo) && 'text-right tabular-nums', c.id === 'folio' && 'font-mono')}>
                              {celda(f[c.id], c.tipo)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {data?.filas?.length > 0 && (
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {data.truncado ? `Más de ${data.total} registros · se muestran los primeros ${data.total}` : `${data.total} registro(s)`}{data.nota ? ` · ${data.nota}` : ''}
                </p>
              )}
            </div>
          </div>
        </div>
        {enlace && (
          <PiePanel>
            <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5 text-xs" data-testid="drilldown-ver-en"
              onClick={() => { onClose?.(); onNavigateModule(enlace.modulo, enlace.pestana); }}>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Ver en {enlace.nombre}
            </Button>
          </PiePanel>
        )}
    </Cajon>
  );
};
