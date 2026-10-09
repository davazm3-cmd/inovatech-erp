import { ExternalLink, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CHART, ChartTip, LEYENDA } from '@/components/flow/shared';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { KpiGrid, Section, VistaConsulta, EstadoSeccion, AvisoSinDatos, money, pct, periodoTexto, useConsultaEconomica } from './shared.jsx';

const AXIS = { fontSize: 11, fill: CHART.muted }; // H-109: ejes a 11 px
const mesCorto = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('es-MX', { month: 'short', year: '2-digit' }).replace('.', '');
const tonoAging = (id, ultimo) => (id === 'corriente' ? 'bg-emerald-500' : id === ultimo ? 'bg-red-500' : 'bg-amber-500');

// Cartera y liquidez. Cargado (cargo a la cuenta) y cobrado (pago recibido) son hechos distintos; el saldo es al corte.
// Cuentas por pagar: el resumen de Finanzas · Compras y CxP (facturas de proveedor contra las compras de Inventarios).
const Dato = ({ etiqueta, valor, detalle }) => (
  <div className="rounded-lg border bg-card p-3">
    <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{etiqueta}</p>
    <p className="mt-1 text-base font-semibold tabular-nums text-foreground">{valor}</p>
    {detalle && <p className="mt-0.5 text-[10px] text-muted-foreground">{detalle}</p>}
  </div>
);

const Finanzas = ({ periodo, onDrilldown, onNavigateModule, economia }) => {
  const { can } = useSession();
  // AUD-65: «Abrir Finanzas · Compras y CxP», solo a quien puede abrir esa pestaña (finanzas.leer).
  const irCompras = onNavigateModule && puedeAbrir('finanzas', 'compras', can);
  const consulta = useConsultaEconomica(`/inteligencia/finanzas?periodo=${periodo}`, economia);
  return (
    <div className="flex flex-col gap-6 px-4 py-5 sm:px-6">
      <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-[11px] leading-relaxed text-sky-800">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>
          <span className="font-semibold">No mezclar:</span> cargado (cargo a la cuenta al aprobar la orden) y cobrado (pago recibido) son hechos distintos.
          El saldo por cobrar se evalúa al corte; el cobrado acumula el periodo. Información económica: solo con permiso de economía.
        </p>
      </div>
      <VistaConsulta consulta={consulta} restringido="Las finanzas son información económica: requieren permiso de economía de órdenes o de lectura de finanzas.">
        {(data) => {
          // AUD-59: {tramos, por_decidir}; lo «por decidir» (cancelada antes de producción con saldo) va aparte de los rangos.
          const aging = data.aging?.tramos || [];
          const porDecidir = data.aging?.por_decidir ?? null;
          const maxAging = Math.max(...aging.map((b) => Number(b.monto)), 1);
          const ultimo = aging.at(-1)?.id;
          const mensual = data.mensual.map((m) => ({ mes: `${mesCorto(m.mes)}${m.en_curso ? '*' : ''}`, cargado: Number(m.cargado), cobrado: Number(m.cobrado) }));
          return (
            <div className="flex flex-col gap-6">
              <Section title="Finanzas" description={`Cartera y liquidez · ${periodoTexto(data.periodo)} · ${data.periodo.comparador.etiqueta}`}>
                <KpiGrid kpis={data.kpis} onDrilldown={onDrilldown} fuentes={data.fuentes} columns={4} />
              </Section>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <Section title="Antigüedad de saldos" description="Distribución del saldo al corte · rangos configurados en Inteligencia">
                  {data.aging_estado !== 'ok' ? (
                    <AvisoSinDatos>Configura los rangos de antigüedad (inteligencia.alertas) para agrupar la cartera.</AvisoSinDatos>
                  ) : (
                    <div className="space-y-2 rounded-xl border bg-card p-4">
                      {aging.map((b) => (
                        <div key={b.id} data-aging={b.id}>
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="font-medium text-foreground">{b.etiqueta}</span>
                            <span className="tabular-nums text-muted-foreground">{money(b.monto)} · {pct(b.pct)} · {b.cargos} cargo(s)</span>
                          </div>
                          <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                            <div className={`h-full rounded-full ${tonoAging(b.id, ultimo)}`} style={{ width: `${(Number(b.monto) / maxAging) * 100}%` }} />
                          </div>
                        </div>
                      ))}
                      {porDecidir?.cargos > 0 && (
                        <div className="border-t pt-2 text-[12px]" data-aging="por_decidir">
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-amber-800">{porDecidir.etiqueta}</span>
                            <span className="tabular-nums text-muted-foreground">{money(porDecidir.monto)} · {pct(porDecidir.pct)} · {porDecidir.cargos} cargo(s)</span>
                          </div>
                          {/* AUD-68: también fuera del saldo vencido; AUD-69: cobranza decide en Finanzas › Antigüedad de saldos (antes «Aging por vencimiento», H-110); AUD-71 y AUD-81: venta desde la decisión «se cobra», hasta su reversión. */}
                          <p className="mt-0.5 text-[10px] text-muted-foreground">
                            Canceladas antes de producción con saldo: cobranza aún decide (en Finanzas › Antigüedad de saldos). Aparte de los rangos, fuera de ventas, del saldo
                            vencido y del DSO; con «se cobra», su saldo vuelve a los rangos y lo decidido cuenta como venta desde ese día, y si se revierte, vuelve aquí
                            {porDecidir.items.length ? ` · ${porDecidir.items.map((x) => `${x.orden} (${x.cliente})`).join(', ')}${porDecidir.truncado ? '…' : ''}` : ''}.
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </Section>

                <Section title="Cargado vs. cobrado" description="Mensual (MXN) · cargado = cargos menos notas de crédito del mes, cada una en su fecha y sin órdenes canceladas antes de producción, más lo que cobranza decidió cobrar de ellas en el mes (menos lo revertido) · * mes en curso, parcial · hechos separados">
                  <div className="rounded-xl border bg-card p-4">
                    <div className="h-48">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={mensual} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} barGap={2}>
                          <CartesianGrid stroke={CHART.grid} vertical={false} />
                          <XAxis dataKey="mes" tick={AXIS} tickLine={false} axisLine={false} />
                          <YAxis tick={AXIS} tickLine={false} axisLine={false} width={64} tickFormatter={(v) => `$${(v / 1000).toLocaleString('es-MX', { maximumFractionDigits: 0 })}k`} />
                          <Tooltip content={<ChartTip formatter={(v) => money(v)} />} cursor={{ fill: 'hsl(214 24% 93% / 0.5)' }} />
                          <Legend iconType="circle" {...LEYENDA} />
                          <Bar dataKey="cargado" name="Cargado" fill={CHART.s1} radius={[4, 4, 0, 0]} />
                          <Bar dataKey="cobrado" name="Cobrado" fill={CHART.s3} radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </Section>
              </div>
              <Section title="Cuentas por pagar" description={`Facturas de proveedor contra las compras de Inventarios · al ${data.hoy}`}
                action={irCompras && (
                  <Button variant="outline" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={() => onNavigateModule('finanzas', 'compras')}>
                    Abrir Finanzas · Compras y CxP <ExternalLink className="h-3 w-3" />
                  </Button>
                )}>
                <EstadoSeccion seccion={data.cxp}>
                  {(cxp) => (
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-seccion="cxp">
                      <Dato etiqueta="Saldo por pagar" valor={money(cxp.saldo)} detalle={`${cxp.facturas_abiertas} factura(s) abiertas`} />
                      <Dato etiqueta="Vencido" valor={money(cxp.vencido)} detalle={`${cxp.facturas_vencidas} factura(s) vencidas`} />
                      <Dato etiqueta="Anticipos a proveedores" valor={money(cxp.anticipos)} detalle="Pagos sin aplicar" />
                      {/* AUD-40: sin cuentas por pagar ni «Pagos y costos», lo que sale de los precios de compra llega nulo. */}
                      <Dato etiqueta="Comprometido en OC" valor={cxp.comprometido === null ? 'Restringido' : money(cxp.comprometido)} detalle={`${cxp.oc_abiertas} OC enviadas o parciales`} />
                      <Dato etiqueta="Recibido sin factura" valor={cxp.recibido_sin_factura === null ? 'Restringido' : money(cxp.recibido_sin_factura)} detalle={`${cxp.recepciones_sin_factura} recepción(es)`} />
                      <Dato etiqueta="Por conciliar" valor={cxp.por_conciliar === null ? 'Restringido' : cxp.por_conciliar} detalle={cxp.por_conciliar === null ? 'Requiere cuentas por pagar o «Pagos y costos»' : 'Facturas sin recepción amparada o con importe distinto (informativo)'} />
                      <Dato etiqueta="Solicitudes sin OC" valor={cxp.solicitudes_sin_oc} />
                    </div>
                  )}
                </EstadoSeccion>
              </Section>
            </div>
          );
        }}
      </VistaConsulta>
    </div>
  );
};

export default Finanzas;
