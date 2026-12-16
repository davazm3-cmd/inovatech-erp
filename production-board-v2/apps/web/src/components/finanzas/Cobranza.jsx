import { useEffect, useMemo, useState } from 'react';
import { PhoneCall, Search, RotateCcw, CalendarClock, ArrowRight, CheckCircle2, Lock, FolderPlus, Pencil, History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetFooter } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import {
  money, ApiEstado, AvisoLectura, PrioridadBadge, EstadoCobranzaBadge, EstadoPromesaBadge, VencimientoSemaforo, EmptyState, Badge,
  PRIORIDAD, ESTADO_COBRANZA, RESULTADO_GESTION, useAlCambiarFinanzas,
} from './shared';
import { esMonto } from './dinero';
import { useComando } from './useComando';

import { fecha as fechaLab } from '@/lib/fechas';
// Otra persona movió el caso con el diálogo abierto: la lista ya se volvió a leer (revisión vigente) y se confirma otra vez.
const CasoCambio = () => (
  <p className="rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-800" role="status" data-testid="fin-cobranza-cambio">Otra persona cambió este caso; ya se actualizó. Revisa y confirma de nuevo.</p>
);

// Alta o cambio del caso de cobranza de un cliente (prioridad y responsable).
function CasoSheet({ item, onClose, responsables, onCambio }) {
  const open = Boolean(item);
  const [prioridad, setPrioridad] = useState('media');
  const [responsable, setResponsable] = useState('');
  const [cambio, setCambio] = useState(false);
  const { run, busy } = useComando();
  useEffect(() => { setCambio(false); }, [item?.customer_id]);
  // Al abrir, y cuando el caso cambió en el servidor, el formulario parte de lo vigente.
  useEffect(() => { if (item) { setPrioridad(item.priority || 'media'); setResponsable(item.responsible_id || ''); } }, [item?.customer_id, item?.case_revision]); // eslint-disable-line react-hooks/exhaustive-deps
  // Quien ya no puede ser responsable no está en la lista: el servidor lo rechazaría.
  const elegible = (responsables.data?.items || []).some((u) => u.id === responsable);
  const guardar = async () => {
    const res = await run('/finanzas/cobranza/casos', { customer_id: item.customer_id, priority: prioridad, responsible_id: responsable, expected_revision: item.case_revision || '0' }, {
      exito: (r) => (r.created ? `Caso ${r.folio} abierto` : `Caso ${r.folio} actualizado`),
      onError: (e) => { if (e.code === 'REVISION_CAMBIO') { setCambio(true); onCambio(); } },
    });
    if (res.ok) onClose();
  };
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-base">{item?.case_id ? `Caso ${item.case_folio}` : 'Abrir caso de cobranza'}</SheetTitle>
          <SheetDescription className="text-xs">{item?.name} · saldo {money(item?.saldo)}</SheetDescription>
        </SheetHeader>
        <div className="grid min-w-0 grid-cols-1 gap-3 px-4 py-4">
          <div className="grid gap-1.5">
            <Label className="text-xs">Prioridad</Label>
            <Select value={prioridad} onValueChange={setPrioridad}>
              <SelectTrigger className="h-9 text-xs" aria-label="Prioridad del caso"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(PRIORIDAD).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs">Responsable</Label>
            <Select value={responsable} onValueChange={setResponsable}>
              <SelectTrigger className="h-9 text-xs" aria-label="Responsable del caso"><SelectValue placeholder="Selecciona a la persona responsable" /></SelectTrigger>
              <SelectContent>{(responsables.data?.items || []).map((u) => <SelectItem key={u.id} value={u.id}>{u.display_name}</SelectItem>)}</SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">Solo usuarios activos con permiso de cobranza.</p>
            {responsable && responsables.data && !elegible && <p className="text-xs text-amber-700">{item?.responsible_name || 'La persona asignada'} ya no puede llevar cobranza: elige a otra persona.</p>}
          </div>
          {responsables.error && <AvisoLectura query={responsables}>No se pudo leer la lista de responsables.</AvisoLectura>}
          {cambio && <CasoCambio />}
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button className="gap-1.5" onClick={guardar} disabled={!elegible || busy}><CheckCircle2 className="h-4 w-4" /> {item?.case_id ? 'Guardar caso' : 'Abrir caso'}</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

// Registrar una gestión (solo alta): tipo del catálogo técnico, resultado, compromiso y próxima acción.
function GestionSheet({ item, onClose, tipos, hoy, onCambio }) {
  const open = Boolean(item);
  const [tipo, setTipo] = useState('');
  const [resultado, setResultado] = useState('pendiente');
  const [promesaFecha, setPromesaFecha] = useState('');
  const [promesaImporte, setPromesaImporte] = useState('');
  const [accion, setAccion] = useState('');
  const [accionFecha, setAccionFecha] = useState('');
  const [nota, setNota] = useState('');
  const [cambio, setCambio] = useState(false);
  const { run, busy } = useComando();
  useEffect(() => {
    setCambio(false);
    setTipo(''); setResultado('pendiente'); setPromesaFecha(''); setPromesaImporte(''); setAccion(''); setAccionFecha(''); setNota('');
  }, [item?.customer_id]);
  const esPromesa = resultado === 'promesa';
  const accionIncompleta = Boolean(accion.trim()) !== Boolean(accionFecha);
  const valido = tipo && nota.trim() && !accionIncompleta && (!esPromesa || (promesaFecha && esMonto(promesaImporte)))
    && (!promesaFecha || promesaFecha >= hoy) && (!accionFecha || accionFecha >= hoy);
  const guardar = async () => {
    const body = { expected_revision: item.case_revision, kind: tipo, outcome: resultado, note: nota.trim(),
      ...(esPromesa ? { promise_date: promesaFecha, promise_amount: promesaImporte.trim() } : {}),
      ...(accion.trim() ? { next_action: accion.trim(), next_action_date: accionFecha } : {}) };
    const res = await run(`/finanzas/cobranza/casos/${item.case_id}/gestiones`, body, {
      exito: `Seguimiento de ${item.case_folio} registrado`,
      onError: (e) => { if (e.code === 'REVISION_CAMBIO') { setCambio(true); onCambio(); } },
    });
    if (res.ok) onClose();
  };
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-base">Registrar seguimiento</SheetTitle>
          <SheetDescription className="text-xs">{item?.case_folio} · {item?.name}</SheetDescription>
        </SheetHeader>
        <div className="grid min-w-0 grid-cols-1 gap-3 px-4 py-4">
          <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">Registra una gestión que ya ocurrió. Este entorno no envía correos, WhatsApp ni realiza llamadas.</p>
          <div className="grid gap-1.5">
            <Label className="text-xs">Tipo de gestión</Label>
            <Select value={tipo} onValueChange={setTipo}>
              <SelectTrigger className="h-9 text-xs" aria-label="Tipo de gestión"><SelectValue placeholder="Selecciona el tipo (catálogo del laboratorio)" /></SelectTrigger>
              <SelectContent>{(tipos.data?.items || []).map((t) => <SelectItem key={t.code} value={t.code}>{t.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs">Resultado</Label>
            <Select value={resultado} onValueChange={setResultado}>
              <SelectTrigger className="h-9 text-xs" aria-label="Resultado de la gestión"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(RESULTADO_GESTION).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">«Pagado» no se captura: la cuenta queda pagada cuando sus cargos llegan a saldo cero.</p>
          </div>
          {esPromesa && (
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label className="text-xs" htmlFor="ges-promesa-fecha">Fecha del compromiso</Label>
                <Input id="ges-promesa-fecha" value={promesaFecha} onChange={(e) => setPromesaFecha(e.target.value)} type="date" min={hoy} className="h-9 text-xs" />
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs" htmlFor="ges-promesa-importe">Importe comprometido</Label>
                <Input id="ges-promesa-importe" value={promesaImporte} onChange={(e) => setPromesaImporte(e.target.value)} placeholder="0.00" inputMode="decimal" className="h-9 text-xs" />
              </div>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="ges-accion">Siguiente acción</Label>
            <Input id="ges-accion" value={accion} onChange={(e) => setAccion(e.target.value)} maxLength={300} placeholder="Llamada, correo, visita…" className="h-9 text-xs" />
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="ges-accion-fecha">Fecha de la siguiente acción</Label>
            <Input id="ges-accion-fecha" value={accionFecha} onChange={(e) => setAccionFecha(e.target.value)} type="date" min={hoy} className="h-9 text-xs" />
            {accionIncompleta && <p className="text-xs text-amber-700">La siguiente acción requiere descripción y fecha.</p>}
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="ges-nota">Nota del contacto</Label>
            <Textarea id="ges-nota" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={2000} placeholder="Resumen de la gestión (obligatorio)" className="min-h-[60px] text-xs" />
          </div>
          {tipos.error && <AvisoLectura query={tipos}>No se pudieron leer los tipos de gestión.</AvisoLectura>}
          {cambio && <CasoCambio />}
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button className="gap-1.5" onClick={guardar} disabled={!valido || busy}><CheckCircle2 className="h-4 w-4" /> Guardar seguimiento</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function HistorialSheet({ item, onClose }) {
  const hist = useApiQuery(item?.case_id ? `/finanzas/cobranza/casos/${item.case_id}/gestiones` : null, { keepPrevious: false });
  return (
    <Sheet open={Boolean(item)} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-base">Historial {item?.case_folio}</SheetTitle>
          <SheetDescription className="text-xs">{item?.name} · gestiones registradas (no se editan ni se borran)</SheetDescription>
        </SheetHeader>
        <div className="px-4 py-4">
          <ApiEstado query={hist} loadingLabel="Cargando gestiones…">
            {(d) => (d.items.length === 0 ? <p className="text-xs text-muted-foreground">Sin gestiones registradas.</p> : (
              <ol className="space-y-2.5">
                {d.items.map((g) => (
                  <li key={g.id} className="rounded-lg border p-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono">{fechaLab(g.contact_on)}</span><Badge>{g.kind_label || g.kind}</Badge>
                      <Badge tone={RESULTADO_GESTION[g.outcome]?.tone}>{RESULTADO_GESTION[g.outcome]?.label || g.outcome}</Badge>
                      <span className="ms-auto text-muted-foreground">{g.created_by}</span>
                    </div>
                    <p className="mt-1 text-foreground">{g.note}</p>
                    {g.promise_date && <p className="mt-1 text-sky-700">Compromiso: {money(g.promise_amount)} al {fechaLab(g.promise_date)}</p>}
                    {g.next_action && <p className="mt-0.5 text-muted-foreground">Siguiente acción: {g.next_action} · {fechaLab(g.next_action_date)}</p>}
                  </li>
                ))}
                {d.truncated && <li className="text-xs text-muted-foreground">Se muestran las {d.items.length} gestiones más recientes.</li>}
              </ol>
            ))}
          </ApiEstado>
        </div>
      </SheetContent>
    </Sheet>
  );
}

// Cobranza: cuentas con saldo o con caso abierto; el saldo, los días vencidos, el estado del compromiso y el estado de
// cobranza se derivan en el servidor de los cargos y pagos (nada se copia ni se marca a mano).
const Cobranza = ({ puede }) => {
  const [search, setSearch] = useState('');
  const [fPrioridad, setFPrioridad] = useState('all');
  const [fEstado, setFEstado] = useState('all');
  const [caso, setCaso] = useState(null);
  const [gestion, setGestion] = useState(null);
  const [historial, setHistorial] = useState(null);
  const lista = useApiQuery('/finanzas/cobranza');
  const tipos = useApiQuery('/catalogos-tecnicos/tipos_gestion_cobranza');
  const responsables = useApiQuery(puede?.cobranza ? '/finanzas/cobranza/responsables' : null);
  useAlCambiarFinanzas(lista.reload);
  const hoy = lista.data?.hoy;
  // El diálogo abierto sigue a la fila vigente de la lista: tras un cambio ajeno, el reintento lleva la revisión nueva.
  const vigente = (x) => (x ? (lista.data?.items || []).find((c) => c.customer_id === x.customer_id) ?? x : null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (lista.data?.items || []).filter((c) => {
      if (fPrioridad === 'sin-caso' ? c.case_id : fPrioridad !== 'all' && c.priority !== fPrioridad) return false;
      if (fEstado !== 'all' && c.estado !== fEstado) return false;
      if (q) return [c.name, c.code, c.case_folio, c.responsible_name].join(' ').toLowerCase().includes(q);
      return true;
    });
  }, [lista.data, search, fPrioridad, fEstado]);
  const hasFilters = search.trim() !== '' || fPrioridad !== 'all' || fEstado !== 'all';
  const clear = () => { setSearch(''); setFPrioridad('all'); setFEstado('all'); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar caso, cliente o responsable…" className="h-8 pl-8 text-xs" aria-label="Buscar en cobranza" />
        </div>
        <span className="text-xs text-muted-foreground">Prioridad:</span>
        <Select value={fPrioridad} onValueChange={setFPrioridad}>
          <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Prioridad"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toda prioridad</SelectItem>
            {Object.entries(PRIORIDAD).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
            <SelectItem value="sin-caso">Sin caso abierto</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">Estado:</span>
        <Select value={fEstado} onValueChange={setFEstado}>
          <SelectTrigger className="h-8 w-[180px] text-xs" aria-label="Estado de cobranza"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todo estado</SelectItem>
            {Object.entries(ESTADO_COBRANZA).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>}
      </div>
      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Lock className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-xs text-muted-foreground">
          Casos por cliente con responsable, prioridad, compromiso de pago y siguiente acción. El compromiso se marca cumplido o incumplido según los pagos recibidos; «incobrable» es solo una marca de gestión sin efecto contable.
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4 sm:px-6">
        <ApiEstado query={lista} loadingLabel="Cargando cobranza…" restrictedTitle="Gestión restringida">
          {() => (filtered.length === 0 ? (
            <EmptyState icon={PhoneCall} title={hasFilters ? 'Ninguna cuenta coincide con los filtros' : 'Sin cuentas por cobrar'} description="Aquí aparecen los clientes con saldo y los casos abiertos."
              action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {filtered.map((c) => {
                const accionVencida = c.proxima_accion_fecha && hoy && c.proxima_accion_fecha <= hoy;
                return (
                  <div key={c.customer_id} className="flex flex-col rounded-xl border bg-card p-4" data-testid={`fin-cobranza-${c.code || c.customer_id}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-muted-foreground">{c.case_folio || 'Sin caso'}</span>
                          {c.priority && <PrioridadBadge prioridad={c.priority} />}
                        </div>
                        <p className="mt-1 truncate text-[13px] font-semibold text-foreground">{c.name}</p>
                        <p className="text-xs text-muted-foreground">{c.code}{c.customer_status ? ` · ${c.customer_status}` : ''} · {c.cargos_abiertos} cargo(s) abierto(s)</p>
                      </div>
                      <EstadoCobranzaBadge estado={c.estado} />
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5">
                      <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">Responsable</dt><dd className="text-[12px] text-foreground">{c.responsible_name || '—'}</dd></div>
                      {/* AUD-68: el vencido no cuenta lo por decidir (orden cancelada antes de producción con saldo), que va aparte. */}
                      <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">Saldo</dt><dd className="font-mono text-[12px] font-semibold tabular-nums text-foreground">{money(c.saldo)}{Number(c.vencido) > 0 && <span className="ms-1 text-xs text-orange-700">vencido {money(c.vencido)}</span>}{Number(c.por_decidir) > 0 && <span className="ms-1 text-xs text-amber-700">por decidir {money(c.por_decidir)}</span>}</dd></div>
                      <div>
                        <dt className="text-xs uppercase tracking-wide text-muted-foreground">Compromiso de pago</dt>
                        <dd className={cn('text-[12px]', c.promesa_fecha ? 'text-sky-700' : 'text-muted-foreground')}>
                          {c.promesa_fecha ? <>{money(c.promesa_importe)} al {fechaLab(c.promesa_fecha)} <span className="mt-0.5 block"><EstadoPromesaBadge estado={c.promesa_estado} /></span></> : 'Sin compromiso'}
                        </dd>
                      </div>
                      <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">Vencimiento</dt><dd><VencimientoSemaforo dias={c.max_dias_vencido} /></dd></div>
                    </dl>
                    <div className={cn('mt-3 rounded-lg border px-3 py-2', accionVencida ? 'border-orange-200 bg-orange-50/60' : 'bg-muted/30')}>
                      <p className="text-xs uppercase tracking-wide text-muted-foreground">Siguiente acción{accionVencida ? ' · para hoy o vencida' : ''}</p>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[12px] text-foreground"><CalendarClock className="h-3.5 w-3.5 text-primary" /> {c.proxima_accion || 'Sin acción programada'}</span>
                        <span className={cn('shrink-0 font-mono text-xs', accionVencida ? 'text-orange-700' : 'text-muted-foreground')}>{c.proxima_accion_fecha ? fechaLab(c.proxima_accion_fecha, { tabla: true }) : ''}</span>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        Último contacto: {c.ultimo_contacto ? `${fechaLab(c.ultimo_contacto)} · ${c.ultima_gestion_tipo_label || c.ultima_gestion_tipo}` : 'sin gestiones'}{c.gestiones ? ` · ${c.gestiones} gestión(es)` : ''}
                      </span>
                      <div className="flex gap-1.5">
                        {c.case_id && <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => setHistorial(c)}><History className="h-3.5 w-3.5" /> Historial</Button>}
                        {puede?.cobranza && !c.case_id && <Button variant="outline" size="sm" className="h-7 gap-1.5 bg-card" onClick={() => setCaso(c)}><FolderPlus className="h-3.5 w-3.5" /> Abrir caso</Button>}
                        {puede?.cobranza && c.case_id && <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => setCaso(c)}><Pencil className="h-3.5 w-3.5" /> Caso</Button>}
                        {puede?.cobranza && c.case_id && <Button variant="outline" size="sm" className="h-7 gap-1.5 bg-card" onClick={() => setGestion(c)}><ArrowRight className="h-3.5 w-3.5" /> Registrar seguimiento</Button>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </ApiEstado>
        <p className="mt-4 text-center text-xs text-muted-foreground">Mostrando {filtered.length} de {lista.data?.items?.length ?? filtered.length} cuenta(s)</p>
      </div>

      <CasoSheet item={vigente(caso)} onClose={() => setCaso(null)} responsables={responsables} onCambio={lista.reload} />
      <GestionSheet item={vigente(gestion)} onClose={() => setGestion(null)} tipos={tipos} hoy={hoy} onCambio={lista.reload} />
      <HistorialSheet item={historial} onClose={() => setHistorial(null)} />
    </div>
  );
};

export default Cobranza;
