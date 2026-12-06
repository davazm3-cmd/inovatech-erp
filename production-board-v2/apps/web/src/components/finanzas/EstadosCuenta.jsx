import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollText, Search, RotateCcw, Calendar, AlertTriangle, CheckCircle2, Printer, ArrowDownToLine } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { useDireccion } from '@/lib/useRegistro';
import { money, ApiEstado, MovTipoBadge, MOV_TIPOS, EmptyState, useAlCambiarFinanzas } from './shared';
import { aCentavos, deCentavos } from './dinero';

import { fecha as fechaLab } from '@/lib/fechas';
const PERIODOS = [['mes', 'Mes en curso'], ['mes_anterior', 'Mes anterior'], ['90', 'Últimos 90 días'], ['todo', 'Desde el inicio'], ['libre', 'Personalizado']];
const fmt = (d) => d.toLocaleDateString('sv-SE');
function rango(periodo, hoy, libre) {
  if (!hoy) return { desde: null, hasta: null };
  const h = new Date(`${hoy}T12:00:00`);
  if (periodo === 'mes') return { desde: fmt(new Date(h.getFullYear(), h.getMonth(), 1, 12)), hasta: hoy };
  if (periodo === 'mes_anterior') return { desde: fmt(new Date(h.getFullYear(), h.getMonth() - 1, 1, 12)), hasta: fmt(new Date(h.getFullYear(), h.getMonth(), 0, 12)) };
  if (periodo === '90') return { desde: fmt(new Date(h.getTime() - 89 * 86400000)), hasta: hoy };
  if (periodo === 'libre') return { desde: libre.desde || null, hasta: libre.hasta || hoy };
  return { desde: null, hasta: hoy };
}
// Fecha AAAA-MM-DD real (el calendario la reconoce): lo que llega de la dirección no se acepta de otro modo.
export const fechaValida = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v;
// Periodo de la dirección → {desde, hasta} válidos, o vacío si alguno no es fecha o si el orden está invertido.
export function periodoDeDireccion({ desde, hasta } = {}) {
  const d = fechaValida(desde) ? desde : '';
  const h = fechaValida(hasta) ? hasta : '';
  if (d && h && d > h) return { desde: '', hasta: '' };
  return { desde: d, hasta: h };
}
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Documento imprimible (ventana aparte con el estado de cuenta ya autorizado por el servidor; sin datos adicionales).
function imprimir(e) {
  const w = window.open('', '_blank', 'width=900,height=1000');
  if (!w) { toast.error('El navegador bloqueó la ventana de impresión.'); return; }
  const filas = e.movimientos.map((m) => `<tr><td>${esc(fechaLab(m.fecha))}</td><td>${esc(MOV_TIPOS[m.tipo]?.label || m.tipo)}</td><td>${esc(m.folio)}</td><td>${esc(m.concepto)}</td>
    <td class="n">${esc(money(m.importe))}</td><td class="n">${esc(money(m.saldo))}</td></tr>`).join('');
  const apl = e.aplicaciones.map((a) => `<tr><td>${esc(fechaLab(a.fecha))}</td><td>${esc(a.pago_folio)}</td><td>${esc(a.cargo_folio)}</td><td class="n">${esc(money(a.importe))}</td></tr>`).join('');
  w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Estado de cuenta · ${esc(e.cliente.name)}</title>
<style>body{font:12px/1.4 system-ui,sans-serif;color:#111;margin:24px}h1{font-size:18px;margin:0}h2{font-size:13px;margin:18px 0 6px}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f4f4f5}
.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.res td{border:1px solid #ddd}.nota{color:#555;font-size:11px;margin-top:16px}</style></head><body>
<h1>Estado de cuenta</h1><p><strong>${esc(e.cliente.name)}</strong>${e.cliente.code ? ` · ${esc(e.cliente.code)}` : ''}${e.cliente.legal_name ? `<br>${esc(e.cliente.legal_name)}` : ''}</p>
<p>Periodo: ${esc(e.periodo.desde ? fechaLab(e.periodo.desde) : 'desde el inicio')} a ${esc(fechaLab(e.periodo.hasta))} · emitido ${esc(fechaLab(e.hoy))}</p>
<table class="res"><tr><th>Saldo inicial</th><th>Cargos</th><th>Notas de crédito</th><th>Pagos netos</th><th>Saldo final</th></tr>
<tr><td class="n">${esc(money(e.saldo_inicial))}</td><td class="n">${esc(money(e.cargosTotal))}</td><td class="n">${esc(money(e.notas_credito))}</td><td class="n">${esc(money(e.pagosNetos))}</td><td class="n"><strong>${esc(money(e.saldo_final))}</strong></td></tr></table>
<h2>Movimientos</h2><table><tr><th>Fecha</th><th>Tipo</th><th>Folio</th><th>Concepto</th><th class="n">Importe</th><th class="n">Saldo</th></tr>${filas || '<tr><td colspan="6">Sin movimientos en el periodo.</td></tr>'}</table>
<h2>Aplicaciones de pagos del periodo</h2><table><tr><th>Fecha</th><th>Pago</th><th>Cargo</th><th class="n">Importe</th></tr>${apl || '<tr><td colspan="4">Sin aplicaciones en el periodo.</td></tr>'}</table>
<p>A hoy: saldo por cobrar ${esc(money(e.a_hoy.saldo_por_cobrar))} · vencido ${esc(money(e.a_hoy.vencido))}${Number(e.a_hoy.por_decidir) > 0 ? ` · orden cancelada · por decidir ${esc(money(e.a_hoy.por_decidir))} (aparte)` : ''} · anticipos sin aplicar ${esc(money(e.a_hoy.anticipos))}.</p>
<p class="nota">Documento informativo interno. No es un comprobante fiscal (CFDI).</p></body></html>`);
  w.document.close();
  w.focus();
  w.print();
}

const SummaryCell = ({ label, value, tone, strong }) => (
  <div className="px-3 py-2.5">
    <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
    <p className={cn('mt-0.5 font-mono text-[13px] tabular-nums', strong ? 'font-bold text-foreground' : tone || 'text-foreground/90')}>{value}</p>
  </div>
);

// Estado de cuenta por cliente y periodo: saldo inicial, movimientos con signo y saldo corrido, saldo final (el
// servidor comprueba saldo final = inicial + Σ movimientos), aplicaciones de pagos y situación a hoy. Imprimible.
// `foco.customerId` llega de la navegación (Cuentas por cobrar, el estado de cuenta de Dentistas y, desde AUD-75, la ficha del
// doctor con la clínica elegida) y deja ese cliente seleccionado.
const EstadosCuenta = ({ foco }) => {
  const cuentas = useApiQuery('/finanzas/cuentas');
  // Cliente y periodo viven en la dirección (`cliente` = id interno, `desde` y `hasta`): recargar o abrir un enlace copiado los conserva.
  const { parametros, escribir: escribirDir } = useDireccion();
  // `escribir` cambia con cada dirección: se lee por referencia para que los efectos solo corran cuando cambian cliente o periodo.
  const escribirRef = useRef(escribirDir);
  escribirRef.current = escribirDir;
  const escribir = (c) => escribirRef.current(c);
  const [selected, setSelected] = useState('');
  const [inicial] = useState(() => periodoDeDireccion(parametros));
  const [periodo, setPeriodo] = useState(() => (inicial.desde || inicial.hasta ? 'libre' : 'todo'));
  const [libre, setLibre] = useState({ desde: inicial.desde, hasta: inicial.hasta });
  const [search, setSearch] = useState('');
  useAlCambiarFinanzas(cuentas.reload);
  const lista = useMemo(() => cuentas.data?.items || [], [cuentas.data]);
  useEffect(() => { if (foco?.customerId) setSelected(foco.customerId); }, [foco]);
  // El cliente de la dirección solo vale si está en la lista que la sesión puede ver; si no, se ignora y se quita.
  const clienteUrl = parametros.cliente;
  useEffect(() => {
    if (!cuentas.data) return;
    const enLista = clienteUrl && lista.some((x) => x.customer_id === clienteUrl);
    if (clienteUrl && !enLista) escribir({ cliente: null });
    if (!selected && lista.length) setSelected(enLista ? clienteUrl : lista[0].customer_id);
  }, [cuentas.data, lista, selected, clienteUrl]);
  const hoy = cuentas.data?.hoy;
  const { desde, hasta } = rango(periodo, hoy, libre);
  const clienteEnLista = lista.some((x) => x.customer_id === selected);
  const desdeUrl = periodo === 'todo' ? null : desde;
  const hastaUrl = periodo === 'todo' ? null : hasta;
  useEffect(() => {
    if (!hoy || !selected) return;
    escribir({ cliente: clienteEnLista ? selected : null, desde: desdeUrl, hasta: hastaUrl });
  }, [hoy, selected, clienteEnLista, desdeUrl, hastaUrl]);
  const qs = new URLSearchParams();
  if (desde) qs.set('desde', desde);
  if (hasta) qs.set('hasta', hasta);
  const estado = useApiQuery(selected && hoy ? `/finanzas/estados-cuenta/${selected}?${qs}` : null, { keepPrevious: false });
  useAlCambiarFinanzas(estado.reload);
  // AUD-75: el cliente que llega de la navegación puede no tener cargos ni pagos (la lista solo trae cuentas con movimientos): el
  // selector lo muestra con los datos de su estado de cuenta, que el servidor ya autorizó, y lo conserva mientras la pestaña siga
  // abierta (al cambiar el periodo o elegir otro cliente).
  const [fueraDeLista, setFueraDeLista] = useState(null);
  const clienteEstado = estado.data?.cliente;
  useEffect(() => {
    if (clienteEstado && !lista.some((x) => x.customer_id === clienteEstado.customer_id)) {
      setFueraDeLista({ customer_id: clienteEstado.customer_id, code: clienteEstado.code, name: clienteEstado.name });
    }
  }, [clienteEstado, lista]);
  const opciones = fueraDeLista && !lista.some((x) => x.customer_id === fueraDeLista.customer_id) ? [...lista, fueraDeLista] : lista;
  const qTexto = search.trim().toLowerCase();
  const clear = () => { setSearch(''); setPeriodo('todo'); setLibre({ desde: '', hasta: '' }); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <span className="text-[11px] text-muted-foreground">Cliente:</span>
        <Select value={selected} onValueChange={setSelected}>
          <SelectTrigger className="h-8 w-[280px] text-xs" aria-label="Cliente del estado de cuenta"><SelectValue placeholder={cuentas.loading ? 'Cargando clientes…' : 'Selecciona el cliente'} /></SelectTrigger>
          <SelectContent>{opciones.map((c) => <SelectItem key={c.customer_id} value={c.customer_id}>{c.code ? `${c.code} · ` : ''}{c.name}</SelectItem>)}</SelectContent>
        </Select>
        <span className="text-[11px] text-muted-foreground">Periodo:</span>
        <Select value={periodo} onValueChange={setPeriodo}>
          <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Periodo"><SelectValue /></SelectTrigger>
          <SelectContent>{PERIODOS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
        </Select>
        {periodo === 'libre' && (
          <>
            <Input type="date" value={libre.desde} max={hoy} onChange={(e) => setLibre((p) => ({ ...p, desde: e.target.value }))} className="h-8 w-[140px] text-xs" aria-label="Desde" />
            <Input type="date" value={libre.hasta} max={hoy} onChange={(e) => setLibre((p) => ({ ...p, hasta: e.target.value }))} className="h-8 w-[140px] text-xs" aria-label="Hasta" />
          </>
        )}
        <div className="relative min-w-[160px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filtrar movimientos por folio o concepto…" className="h-8 pl-8 text-xs" aria-label="Filtrar movimientos" />
        </div>
        {(search || periodo !== 'todo') && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>}
        <Button variant="outline" size="sm" className="h-8 gap-1.5 bg-card" disabled={!estado.data} onClick={() => {
          const e = estado.data;
          imprimir({ ...e, cargosTotal: deCentavos((aCentavos(e.cargos) ?? 0) + (aCentavos(e.notas_cargo) ?? 0)), pagosNetos: deCentavos((aCentavos(e.pagos) ?? 0) + (aCentavos(e.reversos) ?? 0)) });
        }}>
          <Printer className="h-3.5 w-3.5" /> Imprimir
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-4 py-4 sm:px-6">
        {cuentas.data && lista.length === 0 && !selected ? (
          <EmptyState icon={ScrollText} title="Sin cuentas con movimientos" description="Los estados de cuenta aparecen cuando un cliente tiene cargos o pagos." />
        ) : !selected ? null : (
          <ApiEstado query={estado} loadingLabel="Generando estado de cuenta…" restrictedTitle="Montos restringidos">
            {(e) => {
              const movs = qTexto ? e.movimientos.filter((m) => `${m.folio} ${m.concepto}`.toLowerCase().includes(qTexto)) : e.movimientos;
              const cargosTotal = deCentavos((aCentavos(e.cargos) ?? 0) + (aCentavos(e.notas_cargo) ?? 0));
              const pagosNetos = deCentavos((aCentavos(e.pagos) ?? 0) + (aCentavos(e.reversos) ?? 0));
              const vencido = Number(e.a_hoy.vencido) > 0;
              return (
                <div className="overflow-hidden rounded-xl border bg-card" data-testid="fin-estado-cuenta">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <ScrollText className="h-4 w-4 text-primary" />
                      <div>
                        <p className="text-[13px] font-semibold text-foreground">{e.cliente.name}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">{e.cliente.code || e.cliente.customer_id}{e.cliente.credit_days != null ? ` · crédito ${e.cliente.credit_days} días` : ''}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Calendar className="h-3.5 w-3.5" />
                      Periodo: <span className="font-medium text-foreground">{e.periodo.desde ? fechaLab(e.periodo.desde) : 'inicio'} → {fechaLab(e.periodo.hasta)}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 divide-x border-b sm:grid-cols-5">
                    <SummaryCell label="Saldo inicial" value={money(e.saldo_inicial)} />
                    <SummaryCell label="Cargos y notas de cargo" value={money(cargosTotal)} tone="text-blue-600" />
                    <SummaryCell label="Notas de crédito" value={money(e.notas_credito)} tone="text-violet-600" />
                    <SummaryCell label="Pagos netos" value={money(pagosNetos)} tone="text-emerald-700" />
                    <SummaryCell label="Saldo final" value={money(e.saldo_final)} strong />
                  </div>
                  <div className="divide-y">
                    <div className="flex items-center gap-2 bg-muted/20 px-4 py-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      <span className="w-20">Fecha</span><span className="w-32">Tipo</span><span className="w-24">Folio</span><span className="min-w-0 flex-1">Concepto</span>
                      <span className="w-28 text-right">Importe</span><span className="w-28 text-right">Saldo</span>
                    </div>
                    {movs.length === 0 && <p className="px-4 py-3 text-[11px] text-muted-foreground">{qTexto ? 'Ningún movimiento coincide con el filtro.' : 'Sin movimientos en el periodo.'}</p>}
                    {movs.map((m) => (
                      <div key={`${m.tipo}-${m.ref_id}`} className="flex items-center gap-2 px-4 py-2.5" data-testid={`fin-mov-${m.folio}`}>
                        <span className="w-20 font-mono text-[11px] text-muted-foreground">{fechaLab(m.fecha)}</span>
                        <span className="w-32"><MovTipoBadge tipo={m.tipo} /></span>
                        <span className="w-24 font-mono text-[11px]">{m.folio}</span>
                        <span className="min-w-0 flex-1 truncate text-[12px] text-foreground" title={m.concepto}>{m.concepto}</span>
                        <span className={cn('w-28 text-right font-mono text-[12px] tabular-nums', Number(m.importe) < 0 ? 'text-emerald-700' : 'text-blue-600')}>{money(m.importe)}</span>
                        <span className="w-28 text-right font-mono text-[12px] tabular-nums text-foreground">{money(m.saldo)}</span>
                      </div>
                    ))}
                  </div>
                  {e.aplicaciones.length > 0 && (
                    <div className="border-t px-4 py-3">
                      <p className="text-[11px] font-semibold">Aplicaciones de pagos del periodo</p>
                      <div className="mt-1.5 grid gap-1 sm:grid-cols-2">
                        {e.aplicaciones.map((a, i) => (
                          <p key={i} className="font-mono text-[11px] text-muted-foreground">{fechaLab(a.fecha)} · {a.pago_folio} → {a.cargo_folio} · <span className={Number(a.importe) < 0 ? 'text-orange-700' : 'text-foreground'}>{money(a.importe)}</span></p>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className={cn('flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5', vencido ? 'bg-orange-50/60' : 'bg-muted/20')}>
                    <span className={cn('flex items-center gap-1.5 text-[11px] font-medium', vencido ? 'text-orange-700' : 'text-muted-foreground')}>
                      {vencido ? <AlertTriangle className="h-3.5 w-3.5" /> : <ArrowDownToLine className="h-3.5 w-3.5" />}
                      A hoy ({fechaLab(e.hoy)}): por cobrar {money(e.a_hoy.saldo_por_cobrar)} · vencido {money(e.a_hoy.vencido)}{Number(e.a_hoy.por_decidir) > 0 ? ` · orden cancelada · por decidir ${money(e.a_hoy.por_decidir)} (aparte)` : ''} · anticipos sin aplicar {money(e.a_hoy.anticipos)}
                    </span>
                    <span className={cn('flex items-center gap-1 text-[11px]', e.cuadra ? 'text-emerald-700' : 'text-orange-700')}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> {e.cuadra ? 'El estado de cuenta cuadra' : 'El estado de cuenta no cuadra: revisar'}
                    </span>
                  </div>
                </div>
              );
            }}
          </ApiEstado>
        )}
        <p className="mt-4 text-center text-[11px] text-muted-foreground">
          Documento interno; no es un comprobante fiscal.
        </p>
      </div>
    </div>
  );
};

export default EstadosCuenta;
