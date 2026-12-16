import { useEffect, useMemo, useState } from 'react';
import {
  X, LayoutDashboard, ClipboardList, Wallet, ShieldCheck, Search, RotateCcw, Clock, AlertTriangle, PackageCheck, Lock, Info,
  ArrowRight, Eye, EyeOff, CheckCircle2, Pencil,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Cajon } from '@/components/ui/cajon';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { PORTAL_ORDEN_ESTADO, PORTAL_ORDEN_ESTADO_ORDER, CATEGORIA_TRABAJO, categoriaTrabajo, QUIEN_CREA_ORDENES, QUIEN_APRUEBA, VIS_OPCIONES } from './catalogos';
import { Badge, DotBadge, ClinicaEstadoBadge, ClinicaIcon, money, EmptyState, QueryState } from './shared';
import { PortalConfigDialog } from './Dialogos';

import { fecha as fechaLab, fechaHora as fechaHoraLab } from '@/lib/fechas';
// Vistas de la vista previa del portal (SPEC-DENTISTAS RD-30, D-D5): Inicio une «Dashboard» y «Alertas»; Órdenes une «Por
// doctor», «Por paciente», «Tipos de trabajo» e «Historial»; «Permisos» pasó al botón «Qué ve la clínica».
const TABS = [
  { id: 'inicio', label: 'Inicio', icon: LayoutDashboard },
  { id: 'ordenes', label: 'Órdenes', icon: ClipboardList },
  { id: 'cuenta', label: 'Estado de cuenta', icon: Wallet },
];
// AUD-106 (David, 2026-10-08; R-188): «Devuelta» y «Aceptada» son estados propios de la clínica, separados de «Por aceptar»; siguen activas.
const ACTIVAS = ['en_revision', 'devuelta', 'aceptada', 'en_produccion', 'terminada'];
// «En el laboratorio» son las órdenes que la clínica ve en curso (ve.ordenes); «Historial», también las entregadas y canceladas (ve.historial).
const EN_LABORATORIO = ACTIVAS;

// Vista previa INTERNA del portal de la clínica: muestra lo que vería la clínica según su configuración
// (customer_portal_settings). No hay acceso externo ni cuentas de clínica: la abre personal del laboratorio con
// dentistas.leer, y la economía exige además permiso interno de economía. Lo no habilitado no sale del servidor.
const PortalClinica = ({ clienteId, onClose, perms, onNavigateModule, onChanged }) => {
  const q = useApiQuery(`/dentistas/clientes/${clienteId}/portal`, { keepPrevious: 'misma-ruta' });
  const [tab, setTab] = useState('inicio');
  const [filtroInicial, setFiltroInicial] = useState(null);
  const [editar, setEditar] = useState(false);
  const p = q.data;
  const ir = (id, filtro = null) => { setFiltroInicial(filtro ? { ...filtro, nonce: Date.now() } : null); setTab(id); };

  const bloqueo = (id) => {
    if (!p) return null;
    if (id === 'cuenta') return !p.ve.estado_cuenta ? 'clinica' : !p.cuenta_visible ? 'interno' : null;
    if (id === 'ordenes') return p.ve.ordenes || p.ve.historial ? null : 'clinica';
    return null;
  };

  return (
    // H-52: pantalla completa con Escape, foco dentro y regreso al cerrar (components/ui/cajon.jsx).
    <Cajon onClose={onClose} etiqueta="Vista previa del portal de la clínica" variante="completa">
      <div className="flex shrink-0 items-start justify-between gap-3 border-b bg-card px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-start gap-3">
          <ClinicaIcon size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-muted-foreground">{p?.cliente.codigo}</span>
              {p && <ClinicaEstadoBadge estado={p.cliente.estado} />}
              <Badge tone="amber"><Eye className="h-3 w-3" /> Vista previa</Badge>
            </div>
            <h2 className="mt-1 truncate text-base font-bold tracking-tight">{p?.cliente.nombre || 'Clínica'}</h2>
            <p className="truncate text-xs text-muted-foreground">Así vería la clínica su portal. Por ahora solo lo ve el laboratorio.</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {p && <QueVeClinica d={p} perms={perms} onEditar={() => setEditar(true)} />}
          <Button variant="ghost" size="sm" className="h-8 w-8 shrink-0 p-0" onClick={onClose} aria-label="Cerrar portal"><X className="h-4 w-4" /></Button>
        </div>
      </div>

      <QueryState query={q} loadingLabel="Cargando portal de clínica…" restrictedTitle="Acceso restringido"
        restrictedDescription="Tu perfil no puede ver el portal de la clínica.">
        {(d) => (
          <>
            <div className="no-scrollbar flex shrink-0 items-center gap-0.5 overflow-x-auto border-b bg-card px-3 sm:px-5" role="tablist" aria-label="Vistas del portal">
              {TABS.map((t) => {
                const active = t.id === tab;
                const Icon = t.icon;
                return (
                  <button key={t.id} type="button" role="tab" aria-selected={active} onClick={() => ir(t.id)} data-testid={`portal-tab-${t.id}`}
                    className={cn('relative flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-medium transition-colors', active ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}>
                    <Icon className="h-4 w-4" /> {t.label}
                    {bloqueo(t.id) && <Lock className="h-3 w-3 text-muted-foreground" aria-label="No visible" />}
                    {active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-t-full bg-primary" />}
                  </button>
                );
              })}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {bloqueo(tab) ? <NoPermisoView motivo={bloqueo(tab)} /> : (
                <>
                  {tab === 'inicio' && <InicioTab d={d} onIr={ir} />}
                  {tab === 'ordenes' && <OrdenesTab d={d} filtroInicial={filtroInicial} />}
                  {tab === 'cuenta' && <EstadoCuentaTab d={d} perms={perms} onNavigateModule={onNavigateModule} />}
                </>
              )}
            </div>
            <PortalConfigDialog open={editar} clienteId={clienteId} onClose={() => setEditar(false)} onSaved={() => { q.reload(); onChanged?.(); }} />
          </>
        )}
      </QueryState>
    </Cajon>
  );
};

// Inicio (RD-30): cifras, órdenes por estado, alertas, correcciones, tipos de trabajo y el resumen de la cuenta, cada bloque solo
// si la clínica lo tiene habilitado.
const NIVEL = { critica: { icon: AlertTriangle, tone: 'red' }, advertencia: { icon: AlertTriangle, tone: 'amber' }, info: { icon: Clock, tone: 'blue' }, ok: { icon: CheckCircle2, tone: 'emerald' } };
const InicioTab = ({ d, onIr }) => {
  // Los conteos los da el servidor sobre todas las órdenes; la lista puede venir recortada.
  const porEstado = d.conteos.por_estado;
  const correcciones = d.ordenes.filter((o) => o.requiere_correccion);
  const activas = ACTIVAS.reduce((n, k) => n + (porEstado[k] ?? 0), 0);
  const vencido = d.cuenta && Number(d.cuenta.vencido) > 0;
  // AUD-73 (David, 2026-10-08): el saldo de una orden cancelada que el laboratorio aún revisa (por decidir) va dentro del saldo
  // como «en revisión», nunca como vencido. AUD-89: «incluye $Y de saldo en revisión», para no confundirlo con el estado de orden.
  const enRevision = enRevisionTexto(d.cuenta);
  const kpis = [
    { label: 'Órdenes activas', value: d.ve.ordenes ? activas : '—', icon: Clock, tone: 'blue' },
    { label: 'Requieren corrección', value: d.ve.ordenes ? d.conteos.correcciones : '—', icon: AlertTriangle, tone: d.conteos.correcciones ? 'amber' : 'slate', sub: 'Observaciones del laboratorio' },
    { label: 'Trabajos entregados', value: d.ve.historial ? porEstado.entregada ?? 0 : '—', icon: PackageCheck, tone: 'emerald' },
    { label: 'Saldo con el laboratorio', value: d.cuenta ? money(d.cuenta.saldo) : 'No visible', icon: Wallet, tone: vencido ? 'orange' : 'blue', testId: 'portal-kpi-saldo',
      sub: d.cuenta ? `Cargos autorizados por pagar${enRevision ? ` · ${enRevision}` : ''}` : !d.ve.estado_cuenta ? 'La clínica no tiene habilitado el estado de cuenta' : 'Tu sesión no puede ver importes' },
  ];
  const destinoAlerta = { correccion: ['ordenes'], lista: ['ordenes'], revision: ['ordenes'], entregada: ['ordenes', { segmento: 'historial' }], vencido: ['cuenta'], saldo: ['cuenta'] };
  // Sin «Tipos de trabajo» habilitado el servidor no los envía (`tipos: null`).
  const tipos = d.tipos ?? [];
  const total = tipos.reduce((acc, t) => acc + t.trabajos, 0) || 1;
  return (
    <div className="space-y-5 px-4 py-4 sm:px-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="rounded-xl border bg-card p-4" data-testid={k.testId}>
              <div className="flex items-center justify-between"><span className="text-xs text-muted-foreground">{k.label}</span><Icon className={cn('h-4 w-4', toneText(k.tone))} /></div>
              <p className={cn('mt-2 font-mono text-lg font-bold tabular-nums', toneText(k.tone))}>{k.value}</p>
              {k.sub && <p className="mt-1 text-xs text-muted-foreground">{k.sub}</p>}
            </div>
          );
        })}
      </div>

      <section>
        <h3 className="text-sm font-semibold">Órdenes por estado</h3>
        <div className="mt-3 grid gap-2 sm:grid-cols-4">
          {PORTAL_ORDEN_ESTADO_ORDER.map((k) => {
            const meta = PORTAL_ORDEN_ESTADO[k];
            const historial = !EN_LABORATORIO.includes(k);
            const visible = historial ? d.ve.historial : d.ve.ordenes;
            return (
              <button key={k} type="button" data-testid={`portal-estado-${k}`} disabled={!visible} onClick={() => onIr('ordenes', { segmento: historial ? 'historial' : 'laboratorio', estado: k })}
                className="rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/40 disabled:cursor-default disabled:opacity-60">
                <DotBadge tone={meta.tone}>{meta.label}</DotBadge>
                <p className="mt-2 font-mono text-lg font-bold tabular-nums">{visible ? porEstado[k] ?? 0 : '—'}</p>
              </button>
            );
          })}
        </div>
      </section>

      {d.ve.alertas && (
        <section data-testid="portal-alertas">
          <h3 className="text-sm font-semibold">Avisos para la clínica</h3>
          {d.alertas.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">Sin correcciones pendientes, trabajos listos o entregados recientes ni saldo pendiente.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {d.alertas.map((a, i) => {
                const n = NIVEL[a.nivel] ?? NIVEL.info;
                const Icon = n.icon;
                const destino = destinoAlerta[a.tipo];
                return (
                  <button key={`${a.tipo}-${a.order_id ?? i}`} type="button" onClick={() => destino && onIr(...destino)} data-testid={`portal-alerta-${a.tipo}`}
                    className="flex w-full items-start gap-3 rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/40">
                    <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', toneText(n.tone))} />
                    {/* AUD-73: el saldo pendiente dice cuánto está en revisión (orden cancelada por decidir), que no es vencido. */}
                    <div className="min-w-0 flex-1"><p className="text-[12px] font-medium text-foreground">{a.titulo}</p>
                      <p className="text-xs text-muted-foreground">{a.detalle}{a.importe ? ` · ${money(a.importe)}` : ''}{a.saldo_en_revision ? ` (${enRevisionTexto(a)})` : ''}</p></div>
                    {destino && <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {d.ve.ordenes && (
        <section>
          <h3 className="text-sm font-semibold">Correcciones solicitadas por el laboratorio</h3>
          {correcciones.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">Sin órdenes con observaciones pendientes.</p>
          ) : (
            <div className="mt-3 divide-y rounded-lg border">
              {correcciones.map((o) => (
                <div key={o.order_id} className="flex items-center justify-between px-3 py-2.5">
                  <div className="min-w-0"><p className="truncate text-[12px] font-medium text-foreground">{o.folio}{o.paciente ? ` · ${o.paciente}` : ''}</p><p className="text-xs text-muted-foreground">{o.dentist_name} · {o.trabajo}</p></div>
                  <DotBadge tone="amber">Requiere corrección</DotBadge>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {d.ve.tipos_trabajo && (
        <section>
          <h3 className="text-sm font-semibold">Tipos de trabajo</h3>
          {/* AUD-39: el servidor deja fuera las órdenes canceladas (sus trabajos y su importe). */}
          <p className="mt-1 text-xs text-muted-foreground" data-testid="portal-tipos-nota">Trabajos de sus órdenes por categoría, sin las canceladas.</p>
          {tipos.length === 0 ? <p className="mt-2 text-xs text-muted-foreground">Sin trabajos registrados.</p> : (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {tipos.map((t) => {
                const meta = categoriaTrabajo(t.categoria);
                const pct = Math.round((t.trabajos / total) * 100);
                return (
                  <button key={t.categoria} type="button" onClick={() => onIr('ordenes', { segmento: 'historial', tipo: t.categoria })}
                    className="rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/40">
                    <div className="flex items-center justify-between"><Badge tone={meta.tone}>{meta.label}</Badge>
                      <span className="font-mono text-[12px] font-semibold tabular-nums">{t.trabajos} trabajos · {t.ordenes} órdenes{t.monto !== undefined ? ` · ${money(t.monto)}` : ''}</span></div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {d.cuenta && (
        <section data-testid="portal-cuenta-resumen">
          <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Su cuenta</h3>
            <button type="button" onClick={() => onIr('cuenta')} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">Ver estado de cuenta <ArrowRight className="h-3 w-3" /></button></div>
          {/* AUD-56: la cuenta de la clínica, no el ingreso del laboratorio. Cargos emitidos en el mes y notas de crédito del mes, cada
              uno con su importe y por separado (nunca un neto que pueda salir negativo), y el saldo. */}
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <CuentaCard label="Cargos del mes" value={money(d.cuenta.cargos_mes)} tone="slate" sub="Cargos que el laboratorio le emitió este mes" testId="portal-cargos-mes" />
            <CuentaCard label="Notas de crédito del mes" value={money(d.cuenta.notas_credito_mes)} tone="emerald" testId="portal-notas-mes" />
            <CuentaCard label="Saldo pendiente con el laboratorio" value={money(d.cuenta.saldo)} tone={vencido ? 'orange' : 'blue'} testId="portal-saldo"
              sub={enRevisionTexto(d.cuenta, 'Incluye')} />
            <CuentaCard label="Límite de crédito" value={d.cuenta.limite_credito ? money(d.cuenta.limite_credito) : 'Sin límite registrado'} tone="slate" />
          </div>
        </section>
      )}
    </div>
  );
};

// Órdenes (RD-30): una sola lista con «En el laboratorio | Historial» y filtros por doctor, tipo de trabajo, estado y búsqueda.
const OrdenesTab = ({ d, filtroInicial }) => {
  const segmentoInicial = filtroInicial?.segmento ?? (d.ve.ordenes ? 'laboratorio' : 'historial');
  const [segmento, setSegmento] = useState(segmentoInicial);
  const [doctor, setDoctor] = useState('all');
  const [tipo, setTipo] = useState(filtroInicial?.tipo ?? 'all');
  const [estado, setEstado] = useState(filtroInicial?.estado ?? 'all');
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!filtroInicial) return;
    setSegmento(filtroInicial.segmento ?? segmentoInicial);
    setTipo(filtroInicial.tipo ?? 'all');
    setEstado(filtroInicial.estado ?? 'all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtroInicial?.nonce]);
  const delSegmento = useMemo(() => d.ordenes.filter((o) => (segmento === 'laboratorio' ? EN_LABORATORIO.includes(o.estado_externo) : true)), [d.ordenes, segmento]);
  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return delSegmento.filter((o) => (doctor === 'all' || o.dentist_id === doctor) && (estado === 'all' || o.estado_externo === estado)
      && (tipo === 'all' || o.categorias.includes(tipo)) && (!query || [o.folio, o.paciente, o.dentist_name].join(' ').toLowerCase().includes(query)));
  }, [delSegmento, doctor, estado, tipo, q]);
  const hasFilters = doctor !== 'all' || estado !== 'all' || tipo !== 'all' || q.trim() !== '';
  const clear = () => { setDoctor('all'); setEstado('all'); setTipo('all'); setQ(''); };
  // Doctores con vínculo activo, con órdenes listadas o con saldo: una orden cancelada no se lista (CA-002), pero su saldo
  // por decidir sigue en la cuenta y en el saldo de su doctor (AUD-89), aunque su vínculo ya no esté activo.
  const ids = [...new Set([...d.doctores.filter((x) => x.vinculo_activo).map((x) => x.id), ...d.ordenes.map((o) => o.dentist_id), ...Object.keys(d.saldos_por_doctor || {})])];
  const nombre = (id) => d.doctores.find((x) => x.id === id)?.nombre ?? d.ordenes.find((o) => o.dentist_id === id)?.dentist_name;
  const estados = PORTAL_ORDEN_ESTADO_ORDER.filter((k) => segmento === 'historial' || EN_LABORATORIO.includes(k));
  const segmentos = [
    { id: 'laboratorio', label: 'En el laboratorio', visible: d.ve.ordenes },
    { id: 'historial', label: 'Historial', visible: d.ve.historial },
  ].filter((x) => x.visible);
  return (
    <div className="px-4 py-4 sm:px-6">
      {segmentos.length > 1 && (
        <div role="group" aria-label="Órdenes" className="mb-3 inline-flex items-center gap-1 rounded-lg bg-muted/50 p-1">
          {segmentos.map((x) => (
            <button key={x.id} type="button" aria-pressed={segmento === x.id} data-testid={`portal-seg-${x.id}`}
              onClick={() => { setSegmento(x.id); if (x.id === 'laboratorio' && !EN_LABORATORIO.includes(estado)) setEstado('all'); }}
              className={cn('rounded-md px-3 py-1 text-[12px] font-medium', segmento === x.id ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
              {x.label}
            </button>
          ))}
        </div>
      )}
      {!d.pacientes_visibles && <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">Tu sesión no puede ver órdenes: los nombres de paciente no se muestran.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por folio, paciente o doctor…" className="h-8 pl-8 text-xs" aria-label="Buscar orden" />
        </div>
        <Select value={doctor} onValueChange={setDoctor}>
          <SelectTrigger className="h-8 w-[200px] text-xs" aria-label="Doctor"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Todos los doctores</SelectItem>{ids.map((id) => <SelectItem key={id} value={id}>{nombre(id)}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={tipo} onValueChange={setTipo}>
          <SelectTrigger className="h-8 w-[160px] text-xs" aria-label="Tipo de trabajo"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Todos los tipos</SelectItem>{Object.entries(CATEGORIA_TRABAJO).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger className="h-8 w-[160px] text-xs" aria-label="Estado"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Todos los estados</SelectItem>{estados.map((k) => <SelectItem key={k} value={k}>{PORTAL_ORDEN_ESTADO[k].label}</SelectItem>)}</SelectContent>
        </Select>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>}
      </div>
      {/* AUD-89 (David, 2026-10-08): con un doctor elegido, su saldo; si incluye saldo por decidir, lo dice (el servidor da su parte). */}
      {doctor !== 'all' && d.cuenta_visible && (
        <p className="mt-3 text-[12px] text-muted-foreground" data-testid={`portal-doctor-saldo-${doctor}`}>
          Saldo de {nombre(doctor)}: <span className="font-mono font-semibold text-foreground">{money(d.saldos_por_doctor?.[doctor] ?? '0.00')}</span>
          {Number(d.saldos_en_revision_por_doctor?.[doctor]) > 0 && (
            <span data-testid={`portal-doctor-revision-${doctor}`}> · {enRevisionTexto({ saldo_en_revision: d.saldos_en_revision_por_doctor[doctor] })}</span>
          )}
        </p>
      )}
      <p className="mt-3 text-xs text-muted-foreground" data-testid="portal-ordenes-conteo">Mostrando {filtered.length} de {delSegmento.length} órdenes</p>
      {d.ordenes_recortadas && <p className="mt-1 text-xs text-amber-900" data-testid="portal-ordenes-recorte">La lista trae {d.ordenes.length} de {d.conteos.total} órdenes: primero las que siguen en el laboratorio y luego las entregadas más recientes. Las anteriores están en Historial.</p>}
      <OrdenesTable d={d} ordenes={filtered} hasFilters={hasFilters} onClear={clear} />
    </div>
  );
};

const MOV = { cargo: 'Cargo', pago: 'Pago', reverso: 'Reverso', nota_credito: 'Nota de crédito' };
const EstadoCuentaTab = ({ d, perms, onNavigateModule }) => {
  const c = d.cuenta;
  const vencido = Number(c.vencido) > 0;
  // AUD-73: lo por decidir va dentro del saldo como «en revisión»; el vencido no lo cuenta. AUD-89: «saldo en revisión».
  const enRevision = enRevisionTexto(c);
  return (
    <div className="px-4 py-4 sm:px-6">
      <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-700">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>Lo que la clínica tiene pendiente de pagar al laboratorio por sus órdenes aprobadas. La clínica no registra pagos en el portal.
          {enRevision && <> <strong>Saldo en revisión</strong>: el de una orden cancelada que el laboratorio está revisando; no cuenta como vencido.</>}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <CuentaCard label="Saldo pendiente con el laboratorio" value={money(c.saldo)} tone={vencido ? 'orange' : 'blue'} testId="portal-cuenta-saldo"
          sub={enRevisionTexto(c, 'Incluye')} />
        <CuentaCard label="Vencido" value={money(c.vencido)} tone={vencido ? 'orange' : 'slate'} testId="portal-cuenta-vencido" />
        <CuentaCard label="Límite de crédito" value={c.limite_credito ? money(c.limite_credito) : 'Sin límite registrado'} tone="slate" />
      </div>
      {c.ultimo_pago && (
        <div className="mt-4 rounded-lg border bg-card p-3">
          <p className="text-xs text-muted-foreground">Último pago registrado</p>
          <p className="mt-1 font-mono text-[13px] font-semibold tabular-nums">{money(c.ultimo_pago.monto)} · {fechaLab(c.ultimo_pago.fecha)}</p>
          <p className="text-xs text-muted-foreground">{c.ultimo_pago.folio} · {c.ultimo_pago.metodo}</p>
        </div>
      )}
      <h3 className="mt-5 text-sm font-semibold">Movimientos</h3>
      {c.movimientos.length === 0 ? <EmptyState icon={Wallet} title="Sin movimientos" description="Esta clínica aún no tiene cargos ni pagos registrados." /> : (
        <div className="mt-3 overflow-hidden rounded-lg border">
          <table className="w-full text-left text-[12px]">
            <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Fecha</th><th className="px-3 py-2 font-medium">Concepto</th><th className="px-3 py-2 text-right font-medium">Monto</th></tr></thead>
            <tbody className="divide-y">
              {c.movimientos.map((m, i) => (
                <tr key={`${m.folio}-${m.tipo}-${i}`} className="bg-card">
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{fechaLab(m.fecha, { tabla: true })}</td>
                  <td className="px-3 py-2"><span className="text-foreground">{m.concepto}</span>
                    <span className={cn('ml-2 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs', m.tipo === 'cargo' ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700')}>{MOV[m.tipo] ?? m.tipo}</span></td>
                  <td className={cn('whitespace-nowrap px-3 py-2 text-right font-mono font-semibold tabular-nums', Number(m.monto) < 0 ? 'text-emerald-700' : 'text-foreground')}>{money(m.monto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {c.movimientos_recortados && <p className="mt-2 text-xs text-amber-900">Se muestran los {c.movimientos.length} movimientos más recientes.</p>}
      {perms.finanzas && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border bg-muted/20 px-3 py-2.5">
          <Lock className="h-3.5 w-3.5 text-muted-foreground" /><p className="text-xs text-muted-foreground">Solo lo ve el laboratorio: pagos y crédito se llevan en Finanzas.</p>
          <Button variant="outline" size="sm" className="ml-auto h-7 gap-1 text-xs" onClick={() => onNavigateModule?.('finanzas', 'estados', { customerId: d.cliente.id })}>Ver en Finanzas <ArrowRight className="h-3 w-3" /></Button>
        </div>
      )}
    </div>
  );
};

// «Qué ve la clínica» (RD-30): sustituye la pestaña «Permisos». Muestra lo que la clínica ve y no ve, quién crea y aprueba y su
// responsable financiero; con dentistas.gestionar, «Cambiar» abre la configuración del portal.
const QueVeClinica = ({ d, perms, onEditar }) => {
  const [abierto, setAbierto] = useState(false);
  const cfg = d.configuracion;
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" data-testid="portal-que-ve"><ShieldCheck className="h-3.5 w-3.5" /> Qué ve la clínica</Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Qué ve la clínica" data-testid="portal-que-ve-ventana" className="max-h-[80vh] w-[min(26rem,calc(100vw-2rem))] space-y-4 overflow-y-auto p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[14px] font-semibold">Qué ve la clínica</p>
          {perms.gestionar && (
            <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => { setAbierto(false); onEditar(); }} data-testid="portal-que-ve-cambiar">
              <Pencil className="h-3.5 w-3.5" /> Cambiar
            </Button>
          )}
        </div>
        {!cfg ? <p className="text-[12px] text-muted-foreground">Sin configurar: la clínica no vería nada hasta configurarlo.</p> : (
          <>
            <ul className="space-y-2">
              {VIS_OPCIONES.map((o) => {
                const on = cfg.visibilidad.includes(o.key);
                return (
                  <li key={o.key} className="flex items-center gap-2 text-[12px]">
                    {on ? <Eye className="h-3.5 w-3.5 text-emerald-700" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
                    <span className={on ? 'text-foreground' : 'text-muted-foreground line-through'}>{o.label}</span>
                  </li>
                );
              })}
            </ul>
            <dl className="space-y-2 border-t pt-3">
              <PermRow label="Quién crea órdenes" value={QUIEN_CREA_ORDENES[cfg.quien_crea]} />
              <PermRow label="Quién aprueba órdenes y cargos" value={QUIEN_APRUEBA[cfg.quien_aprueba]} />
              <PermRow label="Responsable financiero" value={cfg.responsable ? [cfg.responsable.nombre, cfg.responsable.email || cfg.responsable.telefono].filter(Boolean).join(' · ') : 'Sin asignar'} />
            </dl>
          </>
        )}
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="flex items-center gap-1.5 text-[12px] font-semibold text-amber-800"><Lock className="h-3.5 w-3.5" /> Nunca ve</p>
          <ul className="mt-1.5 space-y-1 text-xs text-amber-700">
            <li>• Órdenes de las que no es responsable.</li>
            <li>• Precios ni órdenes de otros dentistas, cuando un dentista trabaja para ella.</li>
            <li>• Importes, si no tiene habilitado el estado de cuenta.</li>
            <li>• Notas internas, costos, márgenes, compras, inventario, nómina ni pagos internos del laboratorio.</li>
          </ul>
        </div>
      </PopoverContent>
    </Popover>
  );
};

const TipoBadges = ({ categorias }) => {
  if (!categorias?.length) return <span className="text-xs text-muted-foreground">—</span>;
  const meta = categoriaTrabajo(categorias[0]);
  return <span className="inline-flex items-center gap-1"><Badge tone={meta.tone}>{meta.label}</Badge>{categorias.length > 1 && <span className="text-xs text-muted-foreground">+{categorias.length - 1}</span>}</span>;
};

const OrdenesTable = ({ d, ordenes, hasFilters, onClear }) => {
  if (ordenes.length === 0) {
    return (
      <div className="mt-3">
        <EmptyState icon={Search} title="Sin órdenes para mostrar" description={hasFilters ? 'Ajusta los filtros para ver órdenes.' : 'Esta clínica aún no tiene órdenes visibles con su configuración actual.'}
          action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={onClear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
      </div>
    );
  }
  const eco = d.cuenta_visible;
  return (
    <>
      <div className="mt-3 hidden overflow-hidden rounded-lg border sm:block">
        <table className="w-full text-left text-[12px]">
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-3 py-2 font-medium">Folio</th><th className="px-3 py-2 font-medium">Paciente</th><th className="px-3 py-2 font-medium">Doctor</th><th className="px-3 py-2 font-medium">Tipo</th>
              <th className="px-3 py-2 font-medium">Estado</th><th className="px-3 py-2 font-medium">Ingreso</th>{eco && <th className="px-3 py-2 text-right font-medium">Monto</th>}
              {eco && <th className="px-3 py-2 text-right font-medium">Saldo</th>}<th className="px-3 py-2 font-medium">Avance</th></tr>
          </thead>
          <tbody className="divide-y">
            {ordenes.map((o) => (
              <tr key={o.order_id} className="bg-card hover:bg-muted/30" data-testid={`portal-orden-${o.folio}`}>
                <td className="whitespace-nowrap px-3 py-2 font-mono text-foreground">{o.folio}</td>
                <td className="px-3 py-2 text-foreground">{o.paciente ?? <span className="text-muted-foreground">Oculto</span>}</td>
                <td className="px-3 py-2 text-muted-foreground">{o.dentist_name}</td>
                <td className="px-3 py-2"><TipoBadges categorias={o.categorias} /></td>
                <td className="px-3 py-2"><DotBadge tone={PORTAL_ORDEN_ESTADO[o.estado_externo]?.tone}>{PORTAL_ORDEN_ESTADO[o.estado_externo]?.label}</DotBadge></td>
                <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{fechaHoraLab(o.ingreso)}</td>
                {eco && <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">{money(o.monto)}</td>}
                {eco && <td className={cn('whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums', Number(o.saldo) > 0 ? 'text-amber-700' : 'text-emerald-700')}>{o.saldo === null ? '—' : money(o.saldo)}
                  {/* AUD-73: saldo de una orden cancelada que el laboratorio está revisando (por decidir): no es vencido. AUD-89: dice
                      «saldo en revisión» para no confundirlo con el estado de orden «Por aceptar», que no cambia. */}
                  {o.saldo_en_revision && <span className="block font-sans text-xs text-amber-700">saldo en revisión</span>}</td>}
                <td className="px-3 py-2"><Avance valor={o.avance} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 space-y-2 sm:hidden">
        {ordenes.map((o) => (
          <div key={o.order_id} className="rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between"><span className="font-mono text-xs text-foreground">{o.folio}</span>
              <DotBadge tone={PORTAL_ORDEN_ESTADO[o.estado_externo]?.tone}>{PORTAL_ORDEN_ESTADO[o.estado_externo]?.label}</DotBadge></div>
            <p className="mt-1.5 text-[13px] font-semibold text-foreground">{o.paciente ?? 'Paciente oculto'}</p>
            <p className="text-xs text-muted-foreground">{o.dentist_name}</p>
            <div className="mt-2 flex items-center justify-between border-t pt-2"><TipoBadges categorias={o.categorias} />
              {eco && <div className="text-right"><p className="font-mono text-[12px] font-semibold tabular-nums">{money(o.monto)}</p>
                <p className="font-mono text-xs tabular-nums">Saldo {o.saldo === null ? '—' : money(o.saldo)}{o.saldo_en_revision ? ' · saldo en revisión' : ''}</p></div>}</div>
            <div className="mt-2 border-t pt-2"><Avance valor={o.avance} /></div>
          </div>
        ))}
      </div>
    </>
  );
};

const NoPermisoView = ({ motivo }) => (
  <div className="px-4 py-4 sm:px-6">
    <EmptyState icon={Lock} title="Vista no disponible"
      description={motivo === 'interno' ? 'Tu sesión no puede ver importes.'
        : 'La clínica no tiene habilitada esta vista. Se cambia en «Qué ve la clínica».'} />
  </div>
);

// Avance del laboratorio derivado en el servidor de la posición de las unidades de producción en su ruta.
const Avance = ({ valor }) => (
  <div className="flex min-w-[90px] items-center gap-1.5" title={`Avance ${valor}%`}>
    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${valor}%` }} /></div>
    <span className="font-mono text-xs tabular-nums text-muted-foreground">{valor}%</span>
  </div>
);

const CuentaCard = ({ label, value, tone, sub, testId }) => (
  <div className="rounded-xl border bg-card p-4" data-testid={testId}>
    <p className="text-xs text-muted-foreground">{label}</p><p className={cn('mt-2 font-mono text-lg font-bold tabular-nums', toneText(tone))}>{value}</p>
    {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
  </div>
);
const PermRow = ({ label, value }) => (
  <div className="flex items-start justify-between gap-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="max-w-[60%] text-right text-[12px] text-foreground">{value || '—'}</dd></div>
);
// AUD-73: el texto de lo por decidir si la cuenta (o la alerta, o el saldo de un doctor) trae saldo en revisión; si no, null.
// AUD-89 (David, 2026-10-08): «incluye $Y de saldo en revisión» (antes «incluye $Y en revisión»), distinto del estado de orden.
const enRevisionTexto = (x, inicio = 'incluye') => (x && Number(x.saldo_en_revision) > 0 ? `${inicio} ${money(x.saldo_en_revision)} de saldo en revisión` : null);
const toneText = (t) => ({ blue: 'text-blue-600', teal: 'text-teal-700', amber: 'text-amber-700', red: 'text-red-700', orange: 'text-orange-700', emerald: 'text-emerald-700', slate: 'text-foreground', violet: 'text-violet-600' }[t] || 'text-foreground');

export default PortalClinica;
