import { useState } from 'react';
import { BarChart3, ChevronDown, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { todayLabel } from '@/components/layout/summaries/shared';
import { formatCurrency } from '@/lib/format';
import { money, useAlCambiarFinanzas } from './shared';

// Resumen de Finanzas (SPEC-FINANZAS RF-10): sustituye a la pestaña «Resumen y tendencia» y al panel lateral. Se abre desde el
// botón «Resumen» con las cifras del servidor (GET /finanzas/resumen, /finanzas/contadores, /finanzas/cxp/resumen; la nómina con
// nomina.leer y los activos a reponer con equipos.leer). Cada cifra lleva a su vista o subvista y solo aparece si la sesión puede
// abrirla (AUD-65). AUD-68: el vencido no cuenta lo por decidir; su parte vencida se dice aparte.
const dinero = (v) => (v === null || v === undefined ? '—' : formatCurrency(Number(v)));
const nombreMes = (ym) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('es-MX', { month: 'short', year: '2-digit' }).replace('.', '');

const Cifra = ({ valor, etiqueta, nota, onClick, alerta, testId }) => (
  <button type="button" onClick={onClick} data-testid={testId}
    className="rounded-xl border p-3 text-left hover:border-primary/50 hover:bg-primary/5">
    <span className={cn('block truncate font-mono text-lg font-semibold', alerta && 'text-red-700')}>{valor}</span>
    <span className="block text-xs text-muted-foreground">{etiqueta}</span>
    {nota && <span className="block text-[10px] text-muted-foreground">{nota}</span>}
  </button>
);
const Grupo = ({ titulo, children }) => (
  <section className="space-y-2">
    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</h3>
    <div className="grid grid-cols-2 gap-2" role="group" aria-label={titulo}>{children}</div>
  </section>
);

export default function ResumenFinanzas({ onElegir }) {
  const [abierto, setAbierto] = useState(false);
  const { can } = useSession();
  const puede = (pestana) => puedeAbrir('finanzas', pestana, can);
  const leer = can('finanzas.leer');
  const resumen = useApiQuery(abierto && leer ? '/finanzas/resumen' : null);
  const contadores = useApiQuery(abierto && leer ? '/finanzas/contadores' : null);
  const cxp = useApiQuery(abierto && puede('compras') ? '/finanzas/cxp/resumen' : null);
  const nomina = useApiQuery(abierto && can('nomina.leer') ? '/nomina/resumen' : null);
  const vida = useApiQuery(abierto && puede('activos') ? '/equipos/vida-util' : null);
  useAlCambiarFinanzas(resumen.reload);
  useAlCambiarFinanzas(contadores.reload);
  useAlCambiarFinanzas(cxp.reload);
  const r = resumen.data;
  const m = contadores.data;
  const p = cxp.data;
  const n = nomina.error ? null : nomina.data;
  const activos = (vida.data?.items || []).filter((x) => !x.retired);
  const reponer = vida.data && !vida.data.configuracion_pendiente ? activos.filter((x) => x.recommendation === 'reponer').length : null;
  const elegir = (key, subvista) => { onElegir?.(key, subvista); setAbierto(false); };
  const maxTend = Math.max(1, ...(r?.tendencia || []).map((t) => Math.max(Number(t.cargos), Math.abs(Number(t.pagos)))));
  const restringido = (v, f) => (v === null || v === undefined ? 'Restringido' : f(v));
  const falla = resumen.error || contadores.error;

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" data-testid="abrir-resumen-finanzas"
          className={cn('h-9 shrink-0 gap-1.5 bg-card text-[13px] font-semibold', abierto && 'border-primary/50 bg-primary/5 text-primary')}>
          <BarChart3 className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Resumen</span>
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', abierto && 'rotate-180')} aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Resumen de Finanzas" data-testid="finanzas-resumen"
        className="max-h-[80vh] w-[min(34rem,calc(100vw-2rem))] space-y-4 overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-[15px] font-semibold">Resumen de Finanzas</p>
            <p className="text-xs capitalize text-muted-foreground">{todayLabel()}</p>
          </div>
          <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar resumen"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        {leer && (!r || !m) ? (
          <p className="text-[13px] text-muted-foreground" role="status">
            {falla ? (falla.status === 403 ? 'Tu perfil no tiene permiso para ver saldos, cargos ni pagos.' : 'No se pudo cargar el resumen.') : 'Cargando resumen…'}
          </p>
        ) : (
          <>
            {leer && (
            <Grupo titulo="Por cobrar">
              {puede('cxc') && <Cifra valor={money(r.saldo_total)} etiqueta="Saldo por cobrar" nota={Number(r.anticipos_total) > 0 ? `Anticipos sin aplicar ${money(r.anticipos_total)}` : undefined} onClick={() => elegir('cxc')} />}
              {puede('cxc') && <Cifra valor={money(r.vencido_total)} etiqueta="Saldo vencido" alerta={Number(r.vencido_total) > 0} testId="fin-resumen-vencido"
                nota={`${r.pct_vencido != null ? `${r.pct_vencido}% del saldo · ` : ''}${r.cuentas_vencidas} cuenta(s)${r.vencido_por_decidir?.cargos > 0 ? ` · aparte, ${r.vencido_por_decidir.etiqueta.toLowerCase()}: ${money(r.vencido_por_decidir.monto)} vencido` : ''}`}
                onClick={() => elegir('cxc', 'antiguedad')} />}
              {puede('cxc') && <Cifra valor={r.cuentas_con_saldo} etiqueta="Cuentas con saldo" onClick={() => elegir('cxc')} />}
              {puede('cobranza') && <Cifra valor={m.casos_activos} etiqueta="Casos de cobranza" onClick={() => elegir('cxc', 'cobranza')} />}
              {puede('pagos') && <Cifra valor={money(r.pagos_mes)} etiqueta="Pagos del mes" nota={`${r.pagos_mes_n} pago(s) desde ${r.mes_desde}`} onClick={() => elegir('pagos')} />}
              {puede('pagos') && <Cifra valor={m.pagos_con_remanente} etiqueta="Pagos con remanente" onClick={() => elegir('pagos')} />}
              <div className="rounded-xl border border-dashed p-3" data-testid="fin-resumen-dias-cobro">
                <span className="block font-mono text-lg font-semibold text-muted-foreground">Pendiente</span>
                <span className="block text-xs text-muted-foreground">Días promedio de cobro</span>
                <span className="block text-[10px] text-muted-foreground">Aparecerá cuando el laboratorio defina cómo medirlo</span>
              </div>
            </Grupo>
            )}

            {puede('compras') && p && (
              <Grupo titulo="Por pagar a proveedores">
                <Cifra valor={money(p.saldo)} etiqueta="Saldo por pagar" nota={`${p.facturas_abiertas} factura(s) con saldo`} onClick={() => elegir('compras', 'facturas')} testId="cxp-saldo" />
                <Cifra valor={money(p.vencido)} etiqueta="Vencido" alerta={Number(p.vencido) > 0} nota={`${p.facturas_vencidas} factura(s) vencida(s)`} onClick={() => elegir('compras', 'antiguedad')} />
                {m.cxp && <Cifra valor={m.cxp.vencen_7_dias} etiqueta="Vencen en 7 días" onClick={() => elegir('compras', 'facturas')} />}
                <Cifra valor={restringido(p.comprometido, money)} etiqueta="Comprometido en órdenes de compra" nota={`${p.oc_abiertas} por recibir · ${p.solicitudes_sin_oc} solicitud(es) sin orden`} onClick={() => elegir('compras', 'compras')} testId="cxp-comprometido" />
                <Cifra valor={restringido(p.recibido_sin_factura, money)} etiqueta="Recibido sin factura" nota={`${p.recepciones_sin_factura} recepción(es)`} onClick={() => elegir('compras', 'compras')} />
                <Cifra valor={money(p.anticipos)} etiqueta="Anticipos a proveedores" nota="Pagos sin aplicar" onClick={() => elegir('compras', 'pagos')} />
                <Cifra valor={restringido(p.por_conciliar, (v) => v)} etiqueta="Por conciliar" nota="Con saldo, sin recepción o con diferencia" onClick={() => elegir('compras', 'facturas')} />
              </Grupo>
            )}

            {(puede('nomina') || puede('activos')) && (
              <Grupo titulo="Nómina y activos">
                {puede('nomina') && <Cifra valor={n ? (n.pagos_pendientes ?? '—') : '—'} etiqueta="Nómina por pagar"
                  nota={n?.periodo_en_curso ? `Periodo en curso ${dinero(n.periodo_en_curso.total)} · ${n.periodo_en_curso.empleados} empleado(s)` : undefined} onClick={() => elegir('nomina')} />}
                {puede('activos') && <Cifra valor={reponer ?? '—'} etiqueta="Activos a reponer" nota={vida.data?.configuracion_pendiente ? 'Vida útil sin configurar en Equipos' : undefined} onClick={() => elegir('activos')} />}
              </Grupo>
            )}

            {puede('cxc') && r.tendencia?.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Tendencia por mes</h3>
                <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-blue-500" /> Cargos</span>
                  <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Pagos netos</span>
                </div>
                <div className="flex h-36 items-end gap-3" data-testid="fin-tendencia">
                  {r.tendencia.map((t) => (
                    <div key={t.mes} className="flex flex-1 flex-col items-center gap-1">
                      <div className="flex h-24 w-full items-end justify-center gap-1">
                        <div className="w-3 rounded-t bg-blue-500/80" style={{ height: `${(Number(t.cargos) / maxTend) * 100}%` }} title={`Cargos: ${money(t.cargos)}`} />
                        <div className="w-3 rounded-t bg-emerald-500/80" style={{ height: `${(Math.max(0, Number(t.pagos)) / maxTend) * 100}%` }} title={`Pagos netos: ${money(t.pagos)}`} />
                      </div>
                      <span className="text-[10px] text-muted-foreground">{nombreMes(t.mes)}</span>
                      <span className="font-mono text-[10px] text-muted-foreground" title="Saldo al cierre del mes">{money(t.saldo_cierre)}</span>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">Cargos emitidos frente a pagos recibidos menos reversos, y saldo al cierre de cada mes.</p>
              </section>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
