import { useMemo, useState } from 'react';
import {
  X, Building2, LayoutDashboard, Stethoscope, UserRound, Layers, Wallet, History, ShieldCheck, Bell, Search, RotateCcw, Clock, AlertTriangle, PackageCheck, Lock, Info,
  ArrowRight, Eye, EyeOff, CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Cajon } from '@/components/ui/cajon';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { PORTAL_ORDEN_ESTADO, PORTAL_ORDEN_ESTADO_ORDER, CATEGORIA_TRABAJO, categoriaTrabajo, QUIEN_CREA_ORDENES, QUIEN_APRUEBA, VIS_OPCIONES, ESPECIALIDADES } from './catalogos';
import { Badge, DotBadge, ClinicaEstadoBadge, ClinicaIcon, Field, money, EmptyState, QueryState } from './shared';
import { PortalConfigDialog } from './Dialogos';

const TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'doctores', label: 'Por doctor', icon: Stethoscope },
  { id: 'pacientes', label: 'Por paciente', icon: UserRound },
  { id: 'tipos', label: 'Tipos de trabajo', icon: Layers },
  { id: 'cuenta', label: 'Estado de cuenta', icon: Wallet },
  { id: 'historial', label: 'Historial', icon: History },
  { id: 'permisos', label: 'Permisos', icon: ShieldCheck },
  { id: 'alertas', label: 'Alertas', icon: Bell },
];
// AUD-106 (David, 2026-10-08; R-188): «Devuelta» y «Aceptada» son estados propios de la clínica, separados de «En revisión»; siguen activas.
const ACTIVAS = ['en_revision', 'devuelta', 'aceptada', 'en_produccion', 'terminada'];

// Vista previa INTERNA del portal de la clínica: muestra lo que vería la clínica según su configuración
// (customer_portal_settings). No hay acceso externo ni cuentas de clínica: la abre personal del laboratorio con
// dentistas.leer, y la economía exige además permiso interno de economía. Lo no habilitado no sale del servidor.
const PortalClinica = ({ clienteId, onClose, perms, onNavigateModule, onChanged }) => {
  const q = useApiQuery(`/dentistas/clientes/${clienteId}/portal`, { keepPrevious: false });
  const [tab, setTab] = useState('dashboard');
  const [editar, setEditar] = useState(false);
  const p = q.data;

  const bloqueo = (id) => {
    if (!p) return null;
    if (id === 'cuenta') return !p.ve.estado_cuenta ? 'clinica' : !p.cuenta_visible ? 'interno' : null;
    if (id === 'historial') return p.ve.historial ? null : 'clinica';
    if (id === 'tipos') return p.ve.tipos_trabajo ? null : 'clinica';
    if (id === 'alertas') return p.ve.alertas ? null : 'clinica';
    if (['doctores', 'pacientes'].includes(id)) return p.ve.ordenes || p.ve.historial ? null : 'clinica';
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
              <span className="font-mono text-[10px] text-muted-foreground">{p?.cliente.codigo}</span>
              <Badge tone="blue" className="gap-1"><Building2 className="h-3 w-3" /> Cuenta matriz</Badge>
              {p && <ClinicaEstadoBadge estado={p.cliente.estado} />}
              <Badge tone="amber"><Eye className="h-3 w-3" /> Vista previa interna</Badge>
            </div>
            <h2 className="mt-1 truncate text-base font-bold tracking-tight">{p?.cliente.nombre || 'Clínica'}</h2>
            <p className="truncate text-[11px] text-muted-foreground">Así vería la clínica su portal según sus permisos · sin acceso externo en esta entrega</p>
          </div>
        </div>
        <Button variant="ghost" size="sm" className="h-8 w-8 shrink-0 p-0" onClick={onClose} aria-label="Cerrar portal"><X className="h-4 w-4" /></Button>
      </div>

      <QueryState query={q} loadingLabel="Cargando portal de clínica…" restrictedTitle="Acceso restringido"
        restrictedDescription="Tu perfil no tiene permiso para ver el portal de la clínica.">
        {(d) => (
          <>
            <div className="no-scrollbar flex shrink-0 items-center gap-0.5 overflow-x-auto border-b bg-card px-3 sm:px-5" role="tablist">
              {TABS.map((t) => {
                const active = t.id === tab;
                const Icon = t.icon;
                return (
                  <button key={t.id} type="button" role="tab" aria-selected={active} onClick={() => setTab(t.id)}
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
                  {tab === 'dashboard' && <DashboardTab d={d} perms={perms} onTab={setTab} onNavigateModule={onNavigateModule} />}
                  {tab === 'doctores' && <PorDoctorTab d={d} />}
                  {tab === 'pacientes' && <PorPacienteTab d={d} />}
                  {tab === 'tipos' && <TiposTrabajoTab d={d} />}
                  {tab === 'cuenta' && <EstadoCuentaTab d={d} perms={perms} onNavigateModule={onNavigateModule} />}
                  {tab === 'historial' && <HistorialTab d={d} />}
                  {tab === 'permisos' && <PermisosTab d={d} perms={perms} onEditar={() => setEditar(true)} />}
                  {tab === 'alertas' && <AlertasTab d={d} onTab={setTab} />}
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

const DashboardTab = ({ d, perms, onTab, onNavigateModule }) => {
  const activas = d.ordenes.filter((o) => ACTIVAS.includes(o.estado_externo));
  const correcciones = d.ordenes.filter((o) => o.requiere_correccion);
  const entregadas = d.ordenes.filter((o) => o.estado_externo === 'entregada');
  const vencido = d.cuenta && Number(d.cuenta.vencido) > 0;
  // AUD-73 (David, 2026-10-08): el saldo de una orden cancelada que el laboratorio aún revisa (por decidir) va dentro del saldo
  // como «en revisión», nunca como vencido. AUD-89: «incluye $Y de saldo en revisión», para no confundirlo con el estado de orden.
  const enRevision = enRevisionTexto(d.cuenta);
  const kpis = [
    { label: 'Órdenes activas', value: d.ve.ordenes ? activas.length : '—', icon: Clock, tone: 'blue' },
    { label: 'Requieren corrección', value: d.ve.ordenes ? correcciones.length : '—', icon: AlertTriangle, tone: correcciones.length ? 'amber' : 'slate', sub: 'Observaciones del laboratorio' },
    { label: 'Trabajos entregados', value: d.ve.historial ? entregadas.length : '—', icon: PackageCheck, tone: 'emerald' },
    { label: 'Saldo con laboratorio', value: d.cuenta ? money(d.cuenta.saldo) : 'No visible', icon: Wallet, tone: vencido ? 'red' : 'blue', testId: 'portal-kpi-saldo',
      sub: d.cuenta ? `Cargos autorizados por pagar${enRevision ? ` · ${enRevision}` : ''}` : !d.ve.estado_cuenta ? 'La clínica no tiene habilitado el estado de cuenta' : 'Tu perfil no tiene permiso de economía' },
  ];
  return (
    <div className="px-4 py-4 sm:px-6">
      <div className="mb-4 flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-[11px] text-blue-700">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>La clínica vería únicamente las órdenes de las que es cliente responsable y, si lo tiene habilitado, su saldo. No vería costos internos, márgenes, pagos internos, conciliaciones, notas privadas ni identificadores del personal del laboratorio.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="rounded-xl border bg-card p-4" data-testid={k.testId}>
              <div className="flex items-center justify-between"><span className="text-[11px] text-muted-foreground">{k.label}</span><Icon className={cn('h-4 w-4', toneText(k.tone))} /></div>
              <p className={cn('mt-2 font-mono text-lg font-bold tabular-nums', toneText(k.tone))}>{k.value}</p>
              {k.sub && <p className="mt-1 text-[10px] text-muted-foreground">{k.sub}</p>}
            </div>
          );
        })}
      </div>

      <section className="mt-5">
        <h3 className="text-sm font-semibold">Órdenes por estado</h3>
        <div className="mt-3 grid gap-2 sm:grid-cols-4">
          {PORTAL_ORDEN_ESTADO_ORDER.map((k) => {
            const meta = PORTAL_ORDEN_ESTADO[k];
            const visible = k === 'entregada' ? d.ve.historial : d.ve.ordenes;
            return (
              <button key={k} type="button" data-testid={`portal-estado-${k}`} disabled={!visible} onClick={() => onTab(k === 'entregada' ? 'historial' : 'doctores')} className="rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/40 disabled:cursor-default disabled:opacity-60">
                <DotBadge tone={meta.tone}>{meta.label}</DotBadge>
                <p className="mt-2 font-mono text-lg font-bold tabular-nums">{visible ? d.ordenes.filter((o) => o.estado_externo === k).length : '—'}</p>
              </button>
            );
          })}
        </div>
      </section>

      <section className="mt-5">
        <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Correcciones solicitadas por el laboratorio</h3>
          {d.ve.alertas && <button type="button" onClick={() => onTab('alertas')} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">Ver alertas <ArrowRight className="h-3 w-3" /></button>}</div>
        {correcciones.length === 0 ? (
          <p className="mt-2 text-[11px] text-muted-foreground">Sin órdenes con observaciones pendientes.</p>
        ) : (
          <div className="mt-3 divide-y rounded-lg border">
            {correcciones.map((o) => (
              <div key={o.order_id} className="flex items-center justify-between px-3 py-2.5">
                <div className="min-w-0"><p className="truncate text-[12px] font-medium text-foreground">{o.folio}{o.paciente ? ` · ${o.paciente}` : ''}</p><p className="text-[11px] text-muted-foreground">{o.dentist_name} · {o.trabajo}</p></div>
                <DotBadge tone="amber">Requiere corrección</DotBadge>
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 flex items-start gap-1.5 text-[11px] text-muted-foreground"><Info className="mt-0.5 h-3 w-3 shrink-0" /> La aprobación de órdenes o cargos por la clínica no está definida por el negocio: el portal no ofrece «Aprobar» (pendiente de decisión).</p>
      </section>

      {d.cuenta && (
        <section className="mt-5" data-testid="portal-cuenta-resumen">
          <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Estado de cuenta (resumen)</h3>
            <button type="button" onClick={() => onTab('cuenta')} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">Ver detalle <ArrowRight className="h-3 w-3" /></button></div>
          {/* AUD-56: la cuenta de la clínica, no el ingreso del laboratorio. Cargos emitidos en el mes y notas de crédito del mes, cada
              uno con su importe y por separado (nunca un neto que pueda salir negativo), y el saldo. */}
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <CuentaCard label="Cargos del mes" value={money(d.cuenta.cargos_mes)} tone="slate" sub="Cargos que el laboratorio le emitió este mes" testId="portal-cargos-mes" />
            <CuentaCard label="Notas de crédito del mes" value={money(d.cuenta.notas_credito_mes)} tone="emerald" sub="Registradas este mes; se descuentan del saldo"
              testId="portal-notas-mes" />
            <CuentaCard label="Saldo pendiente con el laboratorio" value={money(d.cuenta.saldo)} tone={vencido ? 'red' : 'blue'} testId="portal-saldo"
              sub={enRevisionTexto(d.cuenta, 'Incluye')} />
            <CuentaCard label="Límite de crédito" value={d.cuenta.limite_credito ? money(d.cuenta.limite_credito) : 'Sin límite registrado'} tone="slate" />
          </div>
        </section>
      )}

      {perms.finanzas && (
        <section className="mt-5">
          <div className="flex items-center gap-2 rounded-lg border bg-muted/20 px-3 py-2.5">
            <Lock className="h-3.5 w-3.5 text-muted-foreground" />
            <p className="text-[11px] text-muted-foreground">Solo laboratorio: el detalle financiero completo (pagos, conciliaciones, crédito) se gestiona en Finanzas. La clínica no vería este enlace.</p>
            <Button variant="outline" size="sm" className="ml-auto h-7 gap-1 text-[11px]" onClick={() => onNavigateModule?.('finanzas')}>Ir a Finanzas <ArrowRight className="h-3 w-3" /></Button>
          </div>
        </section>
      )}
    </div>
  );
};

const PorDoctorTab = ({ d }) => {
  const [doctor, setDoctor] = useState('all');
  const [estado, setEstado] = useState('all');
  const filtered = useMemo(() => d.ordenes.filter((o) => (doctor === 'all' || o.dentist_id === doctor) && (estado === 'all' || o.estado_externo === estado)), [d.ordenes, doctor, estado]);
  const hasFilters = doctor !== 'all' || estado !== 'all';
  const clear = () => { setDoctor('all'); setEstado('all'); };
  // Doctores con vínculo activo, con órdenes listadas o con saldo: una orden cancelada no se lista (CA-002), pero su saldo
  // por decidir sigue en la cuenta y en la tarjeta de su doctor (AUD-89), aunque su vínculo ya no esté activo.
  const ids = [...new Set([...d.doctores.filter((x) => x.vinculo_activo).map((x) => x.id), ...d.ordenes.map((o) => o.dentist_id), ...Object.keys(d.saldos_por_doctor || {})])];
  const nombre = (id) => d.doctores.find((x) => x.id === id)?.nombre ?? d.ordenes.find((o) => o.dentist_id === id)?.dentist_name;
  return (
    <div className="px-4 py-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={doctor} onValueChange={setDoctor}>
          <SelectTrigger className="h-8 w-[220px] text-xs" aria-label="Doctor"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Todos los doctores</SelectItem>{ids.map((id) => <SelectItem key={id} value={id}>{nombre(id)}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Estado"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Todos los estados</SelectItem>{PORTAL_ORDEN_ESTADO_ORDER.map((k) => <SelectItem key={k} value={k}>{PORTAL_ORDEN_ESTADO[k].label}</SelectItem>)}</SelectContent>
        </Select>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Limpiar</Button>}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {ids.map((id) => {
          const docOrdenes = d.ordenes.filter((o) => o.dentist_id === id);
          const esp = d.doctores.find((x) => x.id === id)?.especialidad;
          return (
            <button key={id} type="button" onClick={() => setDoctor(id)} data-testid={`portal-doctor-${id}`} className={cn('rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40', doctor === id && 'border-primary')}>
              <div className="flex items-center justify-between gap-2"><p className="truncate text-[12px] font-semibold text-foreground">{nombre(id)}</p>{esp && <Badge tone="violet">{ESPECIALIDADES[esp]}</Badge>}</div>
              <dl className="mt-3 grid grid-cols-3 gap-2 border-t pt-3">
                <Field label="Órdenes" value={`${docOrdenes.length}`} />
                <Field label="Activas" value={`${docOrdenes.filter((o) => ACTIVAS.includes(o.estado_externo)).length}`} />
                <Field label="Saldo" value={d.cuenta_visible ? money(d.saldos_por_doctor?.[id] ?? '0.00') : 'No visible'} />
              </dl>
              {/* AUD-89 (David, 2026-10-08): el saldo del doctor que incluye saldo por decidir lo dice (el servidor da su parte). */}
              {d.cuenta_visible && Number(d.saldos_en_revision_por_doctor?.[id]) > 0 && (
                <p className="mt-2 text-[10px] text-muted-foreground" data-testid={`portal-doctor-revision-${id}`}>
                  {enRevisionTexto({ saldo_en_revision: d.saldos_en_revision_por_doctor[id] })}
                </p>
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-5"><h3 className="text-sm font-semibold">Órdenes {doctor === 'all' ? 'de la clínica' : `de ${nombre(doctor)}`}</h3><OrdenesTable d={d} ordenes={filtered} hasFilters={hasFilters} onClear={clear} /></div>
    </div>
  );
};

const PorPacienteTab = ({ d }) => {
  const [q, setQ] = useState('');
  const [tipo, setTipo] = useState('all');
  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return d.ordenes.filter((o) => (tipo === 'all' || o.categorias.includes(tipo)) && (!query || (o.paciente ?? '').toLowerCase().includes(query)));
  }, [d.ordenes, q, tipo]);
  const hasFilters = q.trim() !== '' || tipo !== 'all';
  const clear = () => { setQ(''); setTipo('all'); };
  return (
    <div className="px-4 py-4 sm:px-6">
      {!d.pacientes_visibles && <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-700">Tu perfil interno no tiene permiso de lectura de órdenes: los nombres de paciente no se muestran.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar paciente…" className="h-8 pl-8 text-xs" disabled={!d.pacientes_visibles} aria-label="Buscar paciente" />
        </div>
        <Select value={tipo} onValueChange={setTipo}>
          <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Tipo de trabajo"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Todos los tipos</SelectItem>{Object.entries(CATEGORIA_TRABAJO).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent>
        </Select>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Limpiar</Button>}
      </div>
      <div className="mt-4"><OrdenesTable d={d} ordenes={filtered} hasFilters={hasFilters} onClear={clear} /></div>
    </div>
  );
};

const TiposTrabajoTab = ({ d }) => {
  const total = d.tipos.reduce((acc, t) => acc + t.trabajos, 0) || 1;
  return (
    <div className="px-4 py-4 sm:px-6">
      <h3 className="text-sm font-semibold">Tipos de trabajo solicitados</h3>
      {/* AUD-39: el servidor deja fuera las órdenes canceladas (sus trabajos y su importe). */}
      <p className="mt-1 text-[11px] text-muted-foreground" data-testid="portal-tipos-nota">
        Trabajos de las órdenes de la clínica por categoría del catálogo (una orden puede tener varios trabajos). Sin las órdenes canceladas.
      </p>
      {d.tipos.length === 0 ? <p className="mt-4 text-[11px] text-muted-foreground">Sin trabajos registrados.</p> : (
        <div className="mt-4 space-y-3">
          {d.tipos.map((t) => {
            const meta = categoriaTrabajo(t.categoria);
            const pct = Math.round((t.trabajos / total) * 100);
            return (
              <div key={t.categoria} className="rounded-lg border bg-card p-3" title={`${meta.label}: ${t.trabajos} trabajos en ${t.ordenes} órdenes`}>
                <div className="flex items-center justify-between"><Badge tone={meta.tone}>{meta.label}</Badge>
                  <span className="font-mono text-[12px] font-semibold tabular-nums">{t.trabajos} trabajos · {t.ordenes} órdenes{t.monto !== undefined ? ` · ${money(t.monto)}` : ''}</span></div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
                <p className="mt-1 text-[10px] text-muted-foreground">{pct}% de los trabajos</p>
              </div>
            );
          })}
        </div>
      )}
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
      <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] text-amber-700">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p><strong>Saldo con laboratorio</strong> = cargos autorizados al aprobar sus órdenes, menos pagos aplicados y notas de crédito. No son las finanzas internas del laboratorio. La clínica no registra pagos en el portal.
          {enRevision && <> <strong>Saldo en revisión</strong>: saldo de una orden cancelada que el laboratorio está revisando; no cuenta como vencido.</>}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <CuentaCard label="Saldo pendiente con el laboratorio" value={money(c.saldo)} tone={vencido ? 'red' : 'blue'} testId="portal-cuenta-saldo"
          sub={enRevisionTexto(c, 'Incluye')} />
        <CuentaCard label="Vencido" value={money(c.vencido)} tone={vencido ? 'red' : 'slate'} testId="portal-cuenta-vencido" />
        <CuentaCard label="Límite de crédito" value={c.limite_credito ? money(c.limite_credito) : 'Sin límite registrado'} tone="slate" />
      </div>
      {c.ultimo_pago && (
        <div className="mt-4 rounded-lg border bg-card p-3">
          <p className="text-[11px] text-muted-foreground">Último pago registrado</p>
          <p className="mt-1 font-mono text-[13px] font-semibold tabular-nums">{money(c.ultimo_pago.monto)} · {c.ultimo_pago.fecha}</p>
          <p className="text-[11px] text-muted-foreground">{c.ultimo_pago.folio} · {c.ultimo_pago.metodo}</p>
        </div>
      )}
      <h3 className="mt-5 text-sm font-semibold">Movimientos</h3>
      {c.movimientos.length === 0 ? <EmptyState icon={Wallet} title="Sin movimientos" description="Esta clínica aún no tiene cargos ni pagos registrados." /> : (
        <div className="mt-3 overflow-hidden rounded-lg border">
          <table className="w-full text-left text-[12px]">
            <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Fecha</th><th className="px-3 py-2 font-medium">Concepto</th><th className="px-3 py-2 text-right font-medium">Monto</th></tr></thead>
            <tbody className="divide-y">
              {c.movimientos.map((m, i) => (
                <tr key={`${m.folio}-${m.tipo}-${i}`} className="bg-card">
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{m.fecha}</td>
                  <td className="px-3 py-2"><span className="text-foreground">{m.concepto}</span>
                    <span className={cn('ml-2 rounded-full border px-1.5 py-0.5 text-[10px]', m.tipo === 'cargo' ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700')}>{MOV[m.tipo] ?? m.tipo}</span></td>
                  <td className={cn('whitespace-nowrap px-3 py-2 text-right font-mono font-semibold tabular-nums', Number(m.monto) < 0 ? 'text-emerald-700' : 'text-foreground')}>{money(m.monto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {perms.finanzas && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border bg-muted/20 px-3 py-2.5">
          <Lock className="h-3.5 w-3.5 text-muted-foreground" /><p className="text-[11px] text-muted-foreground">Solo laboratorio: pagos, conciliaciones y crédito se gestionan en Finanzas.</p>
          <Button variant="outline" size="sm" className="ml-auto h-7 gap-1 text-[11px]" onClick={() => onNavigateModule?.('finanzas')}>Ir a Finanzas <ArrowRight className="h-3 w-3" /></Button>
        </div>
      )}
    </div>
  );
};

const HistorialTab = ({ d }) => {
  const [estado, setEstado] = useState('all');
  const [tipo, setTipo] = useState('all');
  const [q, setQ] = useState('');
  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return d.ordenes.filter((o) => (estado === 'all' || o.estado_externo === estado) && (tipo === 'all' || o.categorias.includes(tipo))
      && (!query || [o.folio, o.paciente, o.dentist_name].join(' ').toLowerCase().includes(query)));
  }, [d.ordenes, estado, tipo, q]);
  const hasFilters = estado !== 'all' || tipo !== 'all' || q.trim() !== '';
  const clear = () => { setEstado('all'); setTipo('all'); setQ(''); };
  return (
    <div className="px-4 py-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[160px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por folio, paciente o doctor…" className="h-8 pl-8 text-xs" aria-label="Buscar en el historial" />
        </div>
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger className="h-8 w-[160px] text-xs" aria-label="Estado"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Todos los estados</SelectItem>{PORTAL_ORDEN_ESTADO_ORDER.map((k) => <SelectItem key={k} value={k}>{PORTAL_ORDEN_ESTADO[k].label}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={tipo} onValueChange={setTipo}>
          <SelectTrigger className="h-8 w-[160px] text-xs" aria-label="Tipo de trabajo"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Todos los tipos</SelectItem>{Object.entries(CATEGORIA_TRABAJO).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent>
        </Select>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Limpiar</Button>}
      </div>
      <div className="mt-4"><OrdenesTable d={d} ordenes={filtered} hasFilters={hasFilters} onClear={clear} /></div>
    </div>
  );
};

const PermisosTab = ({ d, perms, onEditar }) => {
  const cfg = d.configuracion;
  return (
    <div className="px-4 py-4 sm:px-6">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Permisos de la clínica matriz</h3>
        {perms.gestionar && <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={onEditar}><ShieldCheck className="h-3.5 w-3.5" /> Editar permisos</Button>}
      </div>
      {!cfg ? <EmptyState icon={ShieldCheck} title="Sin configuración de permisos" description="La clínica no tiene configuración de portal: no vería nada hasta configurarla." /> : (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <section className="rounded-lg border bg-card p-4">
            <h4 className="text-[12px] font-semibold">Creación y aprobación</h4>
            <dl className="mt-3 space-y-2.5">
              <PermRow label="¿Quién crea órdenes?" value={QUIEN_CREA_ORDENES[cfg.quien_crea]} />
              <PermRow label="¿Quién aprueba órdenes/cargos?" value={QUIEN_APRUEBA[cfg.quien_aprueba]} />
              <PermRow label="Límite de crédito" value={d.cuenta ? (d.cuenta.limite_credito ? money(d.cuenta.limite_credito) : 'Sin límite registrado') : 'No visible'} />
            </dl>
            <p className="mt-3 text-[10px] text-muted-foreground">Registro de configuración; sin portal externo no tiene efecto operativo (decisión pendiente).</p>
          </section>
          <section className="rounded-lg border bg-card p-4">
            <h4 className="text-[12px] font-semibold">Visualización de la clínica</h4>
            <ul className="mt-3 space-y-2">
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
          </section>
          <section className="rounded-lg border bg-card p-4 lg:col-span-2">
            <h4 className="text-[12px] font-semibold">Responsable financiero de la clínica</h4>
            {cfg.responsable ? (
              <dl className="mt-3 grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
                <Field label="Nombre" value={cfg.responsable.nombre} /><Field label="Rol" value={cfg.responsable.rol} />
                <Field label="Correo" value={cfg.responsable.email} /><Field label="Teléfono" value={cfg.responsable.telefono} />
              </dl>
            ) : <p className="mt-2 text-[11px] text-muted-foreground">Sin responsable financiero asignado.</p>}
          </section>
        </div>
      )}
      <section className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4">
        <div className="flex items-center gap-1.5"><Lock className="h-3.5 w-3.5 text-amber-700" /><h4 className="text-[12px] font-semibold text-amber-800">Reglas de privacidad (aplicadas por el servidor)</h4></div>
        <ul className="mt-2 space-y-1 text-[11px] text-amber-700">
          <li>• La clínica solo ve órdenes de las que es cliente responsable.</li>
          <li>• Un dentista que actúa para la clínica no ve precios ni órdenes de otros dentistas (ACC-03).</li>
          <li>• Sin «Estado de cuenta» habilitado no se envía ningún importe; tampoco a personal interno sin permiso de economía.</li>
          <li>• La clínica no ve notas internas, costos, márgenes, compras, inventario, nómina, pagos ni conciliaciones internas del laboratorio.</li>
        </ul>
      </section>
    </div>
  );
};

const NIVEL = { critica: { icon: AlertTriangle, tone: 'red' }, advertencia: { icon: AlertTriangle, tone: 'amber' }, info: { icon: Clock, tone: 'blue' }, ok: { icon: CheckCircle2, tone: 'emerald' } };
const AlertasTab = ({ d, onTab }) => {
  if (d.alertas.length === 0) return <div className="px-4 py-4 sm:px-6"><EmptyState icon={Bell} title="Sin alertas" description="No hay correcciones pendientes, trabajos listos o entregados recientes ni saldo pendiente." /></div>;
  const destino = { correccion: 'doctores', lista: 'doctores', entregada: 'historial', revision: 'doctores', vencido: 'cuenta', saldo: 'cuenta' };
  return (
    <div className="px-4 py-4 sm:px-6">
      <h3 className="text-sm font-semibold">Alertas operativas</h3>
      <p className="mt-1 text-[11px] text-muted-foreground">Derivadas del estado real de las órdenes y, si aplica, del saldo. Avisos por correo o WhatsApp: no disponibles en este entorno.</p>
      <div className="mt-3 space-y-2">
        {d.alertas.map((a, i) => {
          const n = NIVEL[a.nivel] ?? NIVEL.info;
          const Icon = n.icon;
          const tab = destino[a.tipo];
          return (
            <button key={`${a.tipo}-${a.order_id ?? i}`} type="button" onClick={() => tab && onTab(tab)} data-testid={`portal-alerta-${a.tipo}`}
              className="flex w-full items-start gap-3 rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/40">
              <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', toneText(n.tone))} />
              {/* AUD-73: el saldo pendiente dice cuánto está en revisión (orden cancelada por decidir), que no es vencido. */}
              <div className="min-w-0 flex-1"><p className="text-[12px] font-medium text-foreground">{a.titulo}</p>
                <p className="text-[11px] text-muted-foreground">{a.detalle}{a.importe ? ` · ${money(a.importe)}` : ''}{a.saldo_en_revision ? ` (${enRevisionTexto(a)})` : ''}</p></div>
              {tab && <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            </button>
          );
        })}
      </div>
    </div>
  );
};

const TipoBadges = ({ categorias }) => {
  if (!categorias?.length) return <span className="text-[11px] text-muted-foreground">—</span>;
  const meta = categoriaTrabajo(categorias[0]);
  return <span className="inline-flex items-center gap-1"><Badge tone={meta.tone}>{meta.label}</Badge>{categorias.length > 1 && <span className="text-[10px] text-muted-foreground">+{categorias.length - 1}</span>}</span>;
};

const OrdenesTable = ({ d, ordenes, hasFilters, onClear }) => {
  if (ordenes.length === 0) {
    return (
      <div className="mt-3">
        <EmptyState icon={Search} title="Sin órdenes para mostrar" description={hasFilters ? 'Ajusta los filtros para ver órdenes.' : 'Esta clínica aún no tiene órdenes visibles con su configuración actual.'}
          action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={onClear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros</Button> : null} />
      </div>
    );
  }
  const eco = d.cuenta_visible;
  return (
    <>
      <div className="mt-3 hidden overflow-hidden rounded-lg border sm:block">
        <table className="w-full text-left text-[12px]">
          <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-3 py-2 font-medium">Folio</th><th className="px-3 py-2 font-medium">Paciente</th><th className="px-3 py-2 font-medium">Doctor</th><th className="px-3 py-2 font-medium">Tipo</th>
              <th className="px-3 py-2 font-medium">Estado</th><th className="px-3 py-2 font-medium">Ingreso</th>{eco && <th className="px-3 py-2 text-right font-medium">Monto</th>}
              {eco && <th className="px-3 py-2 text-right font-medium">Saldo</th>}<th className="px-3 py-2 font-medium">Avance LAB</th></tr>
          </thead>
          <tbody className="divide-y">
            {ordenes.map((o) => (
              <tr key={o.order_id} className="bg-card hover:bg-muted/30" data-testid={`portal-orden-${o.folio}`}>
                <td className="whitespace-nowrap px-3 py-2 font-mono text-foreground">{o.folio}</td>
                <td className="px-3 py-2 text-foreground">{o.paciente ?? <span className="text-muted-foreground">Oculto</span>}</td>
                <td className="px-3 py-2 text-muted-foreground">{o.dentist_name}</td>
                <td className="px-3 py-2"><TipoBadges categorias={o.categorias} /></td>
                <td className="px-3 py-2"><DotBadge tone={PORTAL_ORDEN_ESTADO[o.estado_externo]?.tone}>{PORTAL_ORDEN_ESTADO[o.estado_externo]?.label}</DotBadge></td>
                <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{o.ingreso}</td>
                {eco && <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">{money(o.monto)}</td>}
                {eco && <td className={cn('whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums', Number(o.saldo) > 0 ? 'text-amber-700' : 'text-emerald-700')}>{o.saldo === null ? '—' : money(o.saldo)}
                  {/* AUD-73: saldo de una orden cancelada que el laboratorio está revisando (por decidir): no es vencido. AUD-89: dice
                      «saldo en revisión» para no confundirlo con el estado de orden «En revisión», que no cambia. */}
                  {o.saldo_en_revision && <span className="block font-sans text-[10px] text-amber-700">saldo en revisión</span>}</td>}
                <td className="px-3 py-2"><Avance valor={o.avance} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 space-y-2 sm:hidden">
        {ordenes.map((o) => (
          <div key={o.order_id} className="rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between"><span className="font-mono text-[11px] text-foreground">{o.folio}</span>
              <DotBadge tone={PORTAL_ORDEN_ESTADO[o.estado_externo]?.tone}>{PORTAL_ORDEN_ESTADO[o.estado_externo]?.label}</DotBadge></div>
            <p className="mt-1.5 text-[13px] font-semibold text-foreground">{o.paciente ?? 'Paciente oculto'}</p>
            <p className="text-[11px] text-muted-foreground">{o.dentist_name}</p>
            <div className="mt-2 flex items-center justify-between border-t pt-2"><TipoBadges categorias={o.categorias} />
              {eco && <div className="text-right"><p className="font-mono text-[12px] font-semibold tabular-nums">{money(o.monto)}</p>
                <p className="font-mono text-[10px] tabular-nums">Saldo {o.saldo === null ? '—' : money(o.saldo)}{o.saldo_en_revision ? ' · saldo en revisión' : ''}</p></div>}</div>
            <div className="mt-2 border-t pt-2"><Avance valor={o.avance} /></div>
          </div>
        ))}
      </div>
    </>
  );
};

const NoPermisoView = ({ motivo }) => (
  <div className="px-4 py-4 sm:px-6">
    <EmptyState icon={Lock} title="Sin permiso para esta vista"
      description={motivo === 'interno' ? 'Tu perfil interno no tiene permiso de economía (ordenes.economia o finanzas.leer): el servidor no envía importes.'
        : 'La clínica no tiene habilitada esta visualización. El laboratorio puede ajustar los permisos en la pestaña «Permisos».'} />
  </div>
);

// Avance del laboratorio derivado en el servidor de la posición de las unidades de producción en su ruta.
const Avance = ({ valor }) => (
  <div className="flex min-w-[90px] items-center gap-1.5" title={`Avance ${valor}% (posición de sus unidades en la ruta de producción)`}>
    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${valor}%` }} /></div>
    <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{valor}%</span>
  </div>
);

const CuentaCard = ({ label, value, tone, sub, testId }) => (
  <div className="rounded-xl border bg-card p-4" data-testid={testId}>
    <p className="text-[11px] text-muted-foreground">{label}</p><p className={cn('mt-2 font-mono text-lg font-bold tabular-nums', toneText(tone))}>{value}</p>
    {sub && <p className="mt-1 text-[10px] text-muted-foreground">{sub}</p>}
  </div>
);
const PermRow = ({ label, value }) => (
  <div className="flex items-start justify-between gap-3"><dt className="text-[11px] text-muted-foreground">{label}</dt><dd className="max-w-[60%] text-right text-[12px] text-foreground">{value || '—'}</dd></div>
);
// AUD-73: el texto de lo por decidir si la cuenta (o la alerta, o el saldo de un doctor) trae saldo en revisión; si no, null.
// AUD-89 (David, 2026-10-08): «incluye $Y de saldo en revisión» (antes «incluye $Y en revisión»), distinto del estado de orden.
const enRevisionTexto = (x, inicio = 'incluye') => (x && Number(x.saldo_en_revision) > 0 ? `${inicio} ${money(x.saldo_en_revision)} de saldo en revisión` : null);
const toneText = (t) => ({ blue: 'text-blue-600', teal: 'text-teal-700', amber: 'text-amber-700', red: 'text-red-700', emerald: 'text-emerald-700', slate: 'text-foreground', violet: 'text-violet-600' }[t] || 'text-foreground');

export default PortalClinica;
