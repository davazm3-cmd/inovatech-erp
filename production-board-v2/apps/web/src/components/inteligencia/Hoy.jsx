import { useEffect, useState } from 'react';
import { ArrowRight, ClipboardList, Settings2, AlertTriangle, Target, X } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { AvisoTotalParcial } from '@/components/inventarios/ui';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import {
  KpiGrid, Section, SevBadge, money, num, fechaCorta, instante, valorConUnidad, periodoTexto,
  VistaConsulta, AvisoSinDatos, LoadingState, ErrorState, RestrictedState,
} from './shared.jsx';
import { describeError } from '@/lib/api';
import { etiquetaDiasAtraso } from '@/components/ordenes/plazos';

const etiquetaColumna = (c, data) => (data?.atraso_habiles && c.etiquetaHabiles ? c.etiquetaHabiles : c.etiqueta);

const TIPO_CLIENTE = { clinic: 'Clínica', independent_dentist: 'Dentista independiente', laboratorio: 'Laboratorio' };
const ESTADO_CLIENTE = { activo: 'Activo', prospecto: 'Prospecto', suspendido: 'Suspendido', inactivo: 'Baja' };

// Columnas de cada hoja de alerta. `detalle` arma la ficha de una fila (sin datos del paciente).
const HOJAS = {
  cartera_vencida: {
    titulo: 'Cartera vencida',
    descripcion: 'Cargos con saldo vencido según días desde el vencimiento. La cobranza se gestiona en Finanzas.',
    // AUD-65: «Ir a Finanzas» abre el Resumen (la entrada de Finanzas para quien la consulta) y solo a quien puede abrirlo: con la
    // economía de órdenes y «Pagos y costos», sin finanzas.leer, caería en Nómina productiva y no en la cobranza.
    modulo: 'finanzas', moduloKey: 'resumen', moduloLabel: 'Finanzas', rangos: 'Antigüedad de mora',
    columnas: [
      { id: 'cliente', etiqueta: 'Cliente', render: (r) => <><p className="font-medium">{r.cliente}</p><p className="text-xs text-muted-foreground">{TIPO_CLIENTE[r.tipo_cliente]}</p></> },
      { id: 'folio', etiqueta: 'Cargo', render: (r) => <span className="font-mono text-xs">{r.folio}</span> },
      { id: 'orden', etiqueta: 'Orden', render: (r) => <span className="font-mono text-xs">{r.orden || '—'}</span> },
      { id: 'saldo', etiqueta: 'Saldo', num: true, render: (r) => money(r.saldo) },
      { id: 'dias', etiqueta: 'Días', num: true, render: (r) => r.dias },
      { id: 'vence', etiqueta: 'Vence', render: (r) => fechaCorta(r.vence) },
    ],
  },
  clientes_inactivos: {
    titulo: 'Clientes sin órdenes recientes',
    descripcion: 'Clientes con historial cuya última orden cae en el rango elegido. Inactivo no implica mal cliente; no incluye clientes nuevos del mes.',
    modulo: 'dentistas', moduloLabel: 'Dentistas', rangos: 'Días desde la última orden',
    columnas: [
      { id: 'cliente', etiqueta: 'Cliente', render: (r) => <><p className="font-medium">{r.cliente}</p><p className="text-xs text-muted-foreground">{TIPO_CLIENTE[r.tipo_cliente]}</p></> },
      { id: 'ultima_orden', etiqueta: 'Última orden', render: (r) => <><span className="font-mono text-xs">{r.ultima_orden}</span><p className="text-xs text-muted-foreground">{instante(r.ultima_orden_at)}</p></> },
      { id: 'dias', etiqueta: 'Días', num: true, render: (r) => r.dias },
      { id: 'ordenes_total', etiqueta: 'Órdenes (total)', num: true, render: (r) => r.ordenes_total },
      // Histórico = cargos del cliente menos sus notas de crédito, sin órdenes canceladas antes de producción (cálculo único de ingreso, AUD-25, AUD-37).
      { id: 'historico', etiqueta: 'Histórico (neto)', num: true, render: (r) => (r.historico == null ? '—' : money(r.historico)) },
      { id: 'estado', etiqueta: 'Estado', render: (r) => ESTADO_CLIENTE[r.estado] || '—' },
    ],
  },
  clientes_nuevos: {
    titulo: 'Clientes nuevos este mes',
    descripcion: 'Clientes cuya primera orden es de este mes. Que un cliente sea nuevo no significa que esté inactivo; el seguimiento lo define el área comercial.',
    modulo: 'dentistas', moduloLabel: 'Dentistas',
    columnas: [
      { id: 'cliente', etiqueta: 'Cliente', render: (r) => <><p className="font-medium">{r.cliente}</p><p className="text-xs text-muted-foreground">{TIPO_CLIENTE[r.tipo_cliente]}</p></> },
      { id: 'alta', etiqueta: 'Alta', render: (r) => instante(r.alta) },
      { id: 'primera_orden', etiqueta: '1.ª orden', render: (r) => <><span className="font-mono text-xs">{r.primera_orden}</span><p className="text-xs text-muted-foreground">{instante(r.primera_orden_at)}</p></> },
      { id: 'tipo_trabajo', etiqueta: 'Tipo de trabajo', render: (r) => r.tipo_trabajo || '—' },
      { id: 'importe_primera', etiqueta: 'Importe 1.ª', num: true, render: (r) => (r.importe_primera == null ? '—' : money(r.importe_primera)) },
    ],
  },
  ordenes_vencidas: {
    titulo: 'Órdenes con fecha compromiso vencida',
    descripcion: 'Órdenes aprobadas sin entregar cuya fecha compromiso ya pasó. Se gestionan en Órdenes y Producción.',
    modulo: 'ordenes', moduloLabel: 'Órdenes',
    columnas: [
      { id: 'folio', etiqueta: 'Orden', render: (r) => <span className="font-mono text-xs">{r.folio}</span> },
      { id: 'cliente', etiqueta: 'Cliente', render: (r) => r.cliente || '—' },
      { id: 'prioridad', etiqueta: 'Prioridad', render: (r) => r.prioridad },
      { id: 'compromiso', etiqueta: 'Compromiso', render: (r) => fechaCorta(r.compromiso) },
      { id: 'dias_atraso', etiqueta: etiquetaDiasAtraso(false), etiquetaHabiles: etiquetaDiasAtraso(true), num: true, render: (r) => r.dias_atraso },
      { id: 'up_pendientes', etiqueta: 'Trabajos pendientes', num: true, render: (r) => r.up_pendientes },
      { id: 'estaciones', etiqueta: 'Estaciones', render: (r) => r.estaciones || '—' },
    ],
  },
  ordenes_por_vencer: {
    titulo: 'Órdenes por vencer',
    descripcion: 'Órdenes aprobadas sin entregar cuya fecha compromiso es hoy o cae dentro de los días configurados en Inteligencia. Se gestionan en Órdenes y Producción.',
    modulo: 'ordenes', moduloLabel: 'Órdenes',
    columnas: [
      { id: 'folio', etiqueta: 'Orden', render: (r) => <span className="font-mono text-xs">{r.folio}</span> },
      { id: 'cliente', etiqueta: 'Cliente', render: (r) => r.cliente || '—' },
      { id: 'prioridad', etiqueta: 'Prioridad', render: (r) => r.prioridad },
      { id: 'compromiso', etiqueta: 'Compromiso', render: (r) => fechaCorta(r.compromiso) },
      { id: 'dias_restantes', etiqueta: 'Días restantes', num: true, render: (r) => r.dias_restantes },
      { id: 'up_pendientes', etiqueta: 'Trabajos pendientes', num: true, render: (r) => r.up_pendientes },
      { id: 'estaciones', etiqueta: 'Estaciones', render: (r) => r.estaciones || '—' },
    ],
  },
  ordenes_revision_vieja: {
    titulo: 'Pedidos en revisión sin aceptar',
    descripcion: 'Pedidos enviados que siguen en revisión con más días que el límite definido en Configuración. Se aceptan o rechazan en Órdenes.',
    modulo: 'ordenes', moduloLabel: 'Órdenes',
    columnas: [
      { id: 'folio', etiqueta: 'Orden', render: (r) => <span className="font-mono text-xs">{r.folio}</span> },
      { id: 'cliente', etiqueta: 'Cliente', render: (r) => r.cliente || '—' },
      { id: 'prioridad', etiqueta: 'Prioridad', render: (r) => r.prioridad },
      { id: 'enviada', etiqueta: 'Enviada', render: (r) => instante(r.enviada) },
      { id: 'dias_en_revision', etiqueta: 'Días en revisión', num: true, render: (r) => r.dias_en_revision },
    ],
  },
  materiales_faltantes: {
    titulo: 'Materiales faltantes',
    descripcion: 'Reservas de material sin existencia para surtir de órdenes no entregadas. Se resuelven en Inventarios.',
    modulo: 'inventarios', moduloKey: 'reservas', moduloLabel: 'Inventarios',
    columnas: [
      { id: 'folio', etiqueta: 'Orden', render: (r) => <span className="font-mono text-xs">{r.folio}</span> },
      { id: 'sku', etiqueta: 'SKU', render: (r) => <><p className="font-medium">{r.material}</p><p className="font-mono text-xs text-muted-foreground">{r.sku}</p></> },
      { id: 'pendiente', etiqueta: 'Pendiente', num: true, render: (r) => `${num(r.pendiente)} ${r.unidad}` },
      { id: 'almacen', etiqueta: 'Almacén', render: (r) => r.almacen },
    ],
  },
  // Fase 2: alertas que calculan Equipos e Inventarios (BI las lee de su API y las clasifica por su origen).
  equipos_falla: {
    titulo: 'Equipos con falla abierta o bloqueados',
    descripcion: 'Fallas e incidencias abiertas y bloqueos vigentes según Equipos. Un bloqueo puede detener la entrada de piezas o solo avisar; se gestiona en Equipos.',
    modulo: 'equipos', moduloKey: 'atender', moduloLabel: 'Equipos',
    columnas: [
      { id: 'equipo', etiqueta: 'Equipo', render: (r) => <><p className="font-medium">{r.nombre}</p><p className="font-mono text-xs text-muted-foreground">{r.equipo}</p></> },
      { id: 'tipo_alerta', etiqueta: 'Tipo', render: (r) => ({ falla: 'Falla', incidencia: 'Incidencia', bloqueo: 'Bloqueo' }[r.tipo_alerta] || r.tipo_alerta) },
      { id: 'nivel', etiqueta: 'Nivel', render: (r) => <SevBadge severidad={{ alta: 'critica', media: 'advertencia', baja: 'info' }[r.nivel] || 'info'}>{r.nivel}</SevBadge> },
      { id: 'fecha', etiqueta: 'Desde', render: (r) => fechaCorta(r.fecha) },
      { id: 'texto', etiqueta: 'Detalle', render: (r) => <span className="text-xs text-muted-foreground">{r.texto}</span> },
    ],
  },
  mantenimiento_vencido: {
    titulo: 'Mantenimiento de equipos vencido',
    descripcion: 'Planes vencidos por calendario o por uso al 100 % de su límite, según Equipos. Se programan y cierran en Equipos.',
    modulo: 'equipos', moduloKey: 'mantenimiento', moduloLabel: 'Equipos',
    columnas: [
      { id: 'equipo', etiqueta: 'Equipo', render: (r) => <><p className="font-medium">{r.nombre}</p><p className="font-mono text-xs text-muted-foreground">{r.equipo}</p></> },
      { id: 'origen', etiqueta: 'Origen', render: (r) => (r.origen === 'uso' ? `Uso${r.uso_pct ? ` · ${num(r.uso_pct)}%` : ''}` : 'Calendario') },
      { id: 'fecha', etiqueta: 'Fecha', render: (r) => fechaCorta(r.fecha) },
      { id: 'texto', etiqueta: 'Detalle', render: (r) => <span className="text-xs text-muted-foreground">{r.texto}</span> },
    ],
  },
  skus_reorden: {
    titulo: 'SKU bajo punto de reorden',
    descripcion: 'Puntos de reorden críticos o en reorden según Inventarios. Las solicitudes y compras se gestionan en Inventarios.',
    modulo: 'inventarios', moduloKey: 'reorden', moduloLabel: 'Inventarios',
    columnas: [
      { id: 'material', etiqueta: 'Material', render: (r) => <><p className="font-medium">{r.material}</p><p className="font-mono text-xs text-muted-foreground">{r.sku} · {r.almacen}</p></> },
      { id: 'estado', etiqueta: 'Estado', render: (r) => <span className={r.estado === 'critico' ? (Number(r.libre) > 0 ? 'font-medium text-orange-700' : 'font-medium text-red-700') : 'text-amber-700'}>{r.estado === 'critico' ? 'Crítico' : 'En reorden'}</span> },
      { id: 'libre', etiqueta: 'Libre', num: true, render: (r) => `${num(r.libre)} ${r.unidad}` },
      { id: 'minimo', etiqueta: 'Mínimo', num: true, render: (r) => num(r.minimo) },
      { id: 'pedido', etiqueta: 'En pedido', num: true, render: (r) => num(r.pedido) },
      { id: 'sugerido', etiqueta: 'Sugerido', num: true, render: (r) => num(r.sugerido) },
    ],
  },
  material_por_faltar: {
    titulo: 'Material por faltar para órdenes sin aprobar',
    descripcion: 'Artículos que no alcanzan para las órdenes enviadas.',
    modulo: 'inventarios', moduloKey: 'reorden', moduloLabel: 'Inventarios',
    columnas: [
      { id: 'material', etiqueta: 'Material', render: (r) => <><p className="font-medium">{r.material}</p><p className="font-mono text-xs text-muted-foreground">{r.sku} · {r.almacen}</p></> },
      { id: 'necesidad', etiqueta: 'Necesidad', num: true, render: (r) => `${num(r.necesidad)} ${r.unidad}` },
      { id: 'disponible', etiqueta: 'Disponible', num: true, render: (r) => num(r.disponible) },
      { id: 'falta', etiqueta: 'Falta', num: true, render: (r) => <span className="font-medium text-red-700">{num(r.falta)}</span> },
      { id: 'folios', etiqueta: 'Órdenes', render: (r) => <span className="text-xs text-muted-foreground">{r.folios.join(', ')}</span> },
    ],
  },
};

const AlertaSheet = ({ alerta, open, onOpenChange, onNavigateModule }) => {
  const { can } = useSession();
  const [rango, setRango] = useState(alerta?.rango ?? null);
  const [detalle, setDetalle] = useState(null);
  useEffect(() => { if (open) { setRango(alerta?.rango ?? null); setDetalle(null); } }, [open, alerta]);
  const hoja = alerta ? HOJAS[alerta.tipo] : null;
  const path = open && hoja ? `/inteligencia/alertas/${alerta.tipo}${rango ? `?rango=${encodeURIComponent(rango)}` : ''}` : null;
  const q = useApiQuery(path, { keepPrevious: true });
  if (!hoja) return null;
  const data = q.data;
  const items = data?.items ?? [];
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" tamano="amplio" className="flex flex-col gap-0 p-0">
        <SheetHeader className="border-b px-5 py-4 text-left">
          <SheetTitle className="text-base font-semibold">{hoja.titulo}</SheetTitle>
          <SheetDescription className="text-[12px] leading-relaxed">{hoja.descripcion}</SheetDescription>
        </SheetHeader>
        {data?.partial_total && <div className="border-b px-5 py-2"><AvisoTotalParcial parcial /></div>}

        {data?.rangos && (
          <div className="border-b bg-muted/40 px-5 py-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{hoja.rangos}</p>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={hoja.rangos}>
              {data.rangos.map((r) => {
                const active = r.id === data.rango;
                return (
                  <button key={r.id} type="button" role="tab" aria-selected={active} onClick={() => { setRango(r.id); setDetalle(null); }}
                    className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                      active ? 'border-primary bg-primary text-primary-foreground shadow-sm' : 'border-border bg-card text-foreground hover:bg-accent')}>
                    {r.etiqueta}
                    <span className={cn('tabular-nums rounded-full px-1.5 py-px text-xs font-semibold', active ? 'bg-white/20 text-primary-foreground' : 'bg-muted text-muted-foreground')}>{r.conteo}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2.5 text-[12px] text-foreground">
              <span className="font-semibold tabular-nums">{data.registros ?? items.length}</span> registro(s) en {data.rangos.find((r) => r.id === data.rango)?.etiqueta}
              {data.total != null && <> · <span className="font-semibold tabular-nums">{money(data.total)}</span></>}
            </p>
          </div>
        )}

        {q.loading && !data ? <LoadingState label="Leyendo registros…" />
          : q.error ? (q.error.status === 403 ? <RestrictedState description={hoja.modulo === 'finanzas' ? 'Este detalle es información económica.' : `Tu sesión no puede ver este detalle de ${hoja.moduloLabel}.`} />
            : <ErrorState description={describeError(q.error)} onRetry={q.reload} />)
            : detalle ? (
              <div className="flex flex-1 flex-col overflow-y-auto">
                <div className="flex items-center justify-between border-b px-5 py-3">
                  <button type="button" onClick={() => setDetalle(null)} className="text-[12px] font-medium text-primary hover:underline">← Volver al listado</button>
                  <button type="button" onClick={() => setDetalle(null)} className="rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label="Cerrar detalle"><X className="h-4 w-4" /></button>
                </div>
                <div className="space-y-4 px-5 py-4">
                  <div className="grid grid-cols-2 gap-3 rounded-xl border bg-muted/30 p-3 text-[12px]">
                    {hoja.columnas.map((c) => (
                      <div key={c.id}>
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{etiquetaColumna(c, data)}</p>
                        <div className="mt-0.5 font-medium">{c.render(detalle)}</div>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-primary">Gestión en {hoja.moduloLabel}</p>
                    <p className="mt-1 text-[12px] leading-relaxed text-foreground">Aquí solo se consulta: la acción se registra en {hoja.moduloLabel}.</p>
                    {/* AUD-54 y AUD-65: «Ir a …» solo si la sesión puede abrir ese módulo y su pestaña (p. ej. Inventarios › Reservas). */}
                    {onNavigateModule && puedeAbrir(hoja.modulo, hoja.moduloKey, can) && (
                      <button type="button" onClick={() => { onOpenChange(false); onNavigateModule(hoja.modulo, hoja.moduloKey); }}
                        className="mt-3 inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-[12px] font-medium text-primary-foreground shadow-sm">
                        Ir a {hoja.moduloLabel} <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto">
                {!items.length ? (
                  <div className="flex flex-col items-center justify-center gap-1 px-6 py-16 text-center">
                    <p className="text-[13px] font-medium text-foreground">Sin registros</p>
                    <p className="text-xs text-muted-foreground">No hay registros para este criterio.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    {data.truncado && <p className="border-b px-5 py-2 text-xs text-muted-foreground">Se muestran {items.length} de {data.registros} registros.</p>}
                    <table className="w-full min-w-[560px] border-collapse text-left" data-alerta={alerta.tipo}>
                      <thead className="sticky top-0 z-10 bg-card">
                        <tr className="border-b text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          {hoja.columnas.map((c) => <th key={c.id} className={cn('px-3 py-2.5 font-semibold', c.num && 'text-right')}>{etiquetaColumna(c, data)}</th>)}
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {items.map((r, i) => (
                          <tr key={i} className="cursor-pointer hover:bg-muted/30" onClick={() => setDetalle(r)}>
                            {hoja.columnas.map((c) => <td key={c.id} className={cn('px-3 py-2.5 text-[12px]', c.num && 'text-right tabular-nums')}>{c.render(r)}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

        <div className="border-t bg-muted/30 px-5 py-3">
          <p className="text-xs leading-relaxed text-muted-foreground">{data?.nota || 'Registros en línea de los módulos fuente · sin datos del paciente.'}</p>
        </div>
      </SheetContent>
    </Sheet>
  );
};

const Hoy = ({ onDrilldown, onNavigateModule }) => {
  const consulta = useApiQuery('/inteligencia/hoy');
  const [alerta, setAlerta] = useState(null);
  return (
    <VistaConsulta consulta={consulta}>
      {(data) => (
        <div className="flex flex-col gap-6 px-4 py-5 sm:px-6">
          <Section title="Hoy" description={`Instantánea del día en la zona horaria del laboratorio · corte ${instante(data.corte)}`}>
            <AvisoTotalParcial parcial={data.partial_total} />
            <KpiGrid kpis={data.kpis} onDrilldown={onDrilldown} fuentes={data.fuentes} columns={3} />
          </Section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Section title="Necesita atención" description="Lo que requiere acción hoy: órdenes vencidas o por vencer, pedidos sin aceptar, material, cartera y equipos" className="lg:col-span-2">
              {!data.alertas.configurada ? (
                <AvisoSinDatos>Las reglas de alerta no están configuradas (Configuración → Inteligencia de negocios). No se muestran alertas supuestas.</AvisoSinDatos>
              ) : (
                <div className="divide-y rounded-xl border bg-card">
                  {data.alertas.items.map((a) => (
                    <button key={a.id} type="button" onClick={() => setAlerta(a)} data-alerta-id={a.id}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 p-3 text-left transition-colors hover:bg-muted/40">
                      <div className="flex min-w-0 items-center gap-3">
                        <SevBadge severidad={a.severidad} />
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-foreground">{a.titulo}{a.monto ? ` · ${money(a.monto)}` : ''}</p>
                          <p className="text-xs text-muted-foreground">{a.modulo} · {a.detalle}</p>
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary">{a.accion} <ArrowRight className="h-3 w-3" /></span>
                    </button>
                  ))}
                  {!data.alertas.items.length && <p className="p-3 text-[12px] text-muted-foreground">Ninguna regla de alerta se cumple en este momento.</p>}
                  {(data.alertas.sin_configurar ?? []).map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-3 p-3 text-left opacity-80" data-alerta-sin-configurar={p.id}>
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700"><Settings2 className="h-3 w-3" /> Sin configurar</span>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-foreground">{p.titulo}</p>
                          <p className="text-xs text-muted-foreground">Regla sin configurar en Inteligencia (Configuración → Inteligencia de negocios); no se evalúa con valores supuestos.</p>
                        </div>
                      </div>
                    </div>
                  ))}
                  {(data.alertas.no_disponibles ?? []).map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-3 p-3 text-left opacity-80" data-alerta-no-disponible={p.id}>
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700"><AlertTriangle className="h-3 w-3" />
                          {p.estado === 'restringido' ? 'Tu sesión no puede verlo' : p.estado === 'configuracion_pendiente' ? 'Configuración pendiente' : 'Sin lectura'}</span>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-foreground">{p.titulo}</p>
                          <p className="text-xs text-muted-foreground">{p.estado === 'restringido' ? 'Tu perfil no puede leer el módulo que calcula esta alerta.' : p.detalle || 'El módulo fuente no respondió.'}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Section>

            <Section title="Agenda del día" description="Pendientes con fecha de hoy">
              <div className="divide-y rounded-xl border bg-card">
                {data.agenda.map((e) => (
                  <div key={e.id} className="flex items-start gap-3 p-3" data-agenda={e.id}>
                    <ClipboardList className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] text-foreground">{e.titulo}</p>
                      <p className="text-xs text-muted-foreground">{e.modulo}</p>
                    </div>
                    <span className={cn('font-mono text-sm font-semibold tabular-nums', e.conteo ? 'text-foreground' : 'text-muted-foreground')}>{e.conteo}</span>
                  </div>
                ))}
              </div>
            </Section>
          </div>

          <Section title="Para tomar en cuenta" description={`Indicadores fuera de su meta · ${periodoTexto(data.observaciones_periodo)}`}>
            {!data.observaciones.configuradas ? (
              <AvisoSinDatos>Sin metas definidas: ponlas en Metas y estrategias para ver aquí los indicadores fuera de meta.</AvisoSinDatos>
            ) : !data.observaciones.items.length ? (
              <AvisoSinDatos>{data.observaciones.evaluadas
                ? `Los ${data.observaciones.evaluadas} indicador(es) con meta y datos en el periodo la cumplen.`
                : 'Ningún indicador con meta tiene datos en el periodo: no se puede decir si la cumplen.'}</AvisoSinDatos>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {data.observaciones.items.map((o) => (
                  <div key={o.id} className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-800">
                    <p className="inline-flex items-center gap-1 text-xs font-medium uppercase tracking-wide opacity-70"><Target className="h-3 w-3" /> Fuera de meta</p>
                    <p className="mt-1 text-[13px] font-semibold leading-tight">{o.label}: {valorConUnidad(o.valor, o.unidad)}</p>
                    <p className="mt-1 text-xs leading-relaxed opacity-80">Meta {valorConUnidad(o.meta, o.unidad)} ({o.bueno === 'down' ? 'máximo' : 'mínimo'}) · {o.periodo}</p>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <AlertaSheet alerta={alerta} open={Boolean(alerta)} onOpenChange={(o) => !o && setAlerta(null)} onNavigateModule={onNavigateModule} />
        </div>
      )}
    </VistaConsulta>
  );
};

export default Hoy;
