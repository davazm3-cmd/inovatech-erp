import { useCallback, useEffect } from 'react';
import { Wallet, Hourglass, Coins, ShoppingCart } from 'lucide-react';
import { formatCurrency } from '@/lib/format';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { useApiQuery } from '@/lib/useApi';
import { MetricTile, SectionLabel, InfoCard } from './shared';

// Resumen financiero del panel lateral con datos del servidor (GET /finanzas/contadores): cuentas con saldo, pagos con
// remanente, casos de cobranza, cuentas vencidas, saldo por cobrar y por pagar y antigüedad. La nómina la provee el
// módulo de Destajo (GET /nomina/resumen, con nomina.leer); si ese endpoint no existe se indica «sin datos». Los activos a
// reponer son la recomendación de Equipos (GET /equipos/vida-util, con equipos.leer). Cada métrica abre su pestaña y solo aparece
// si la sesión puede abrirla (AUD-65): «Activos a reponer» exige además finanzas.leer, como la pestaña Activos y reposición.
const dinero = (v) => (v === null || v === undefined ? '—' : formatCurrency(Number(v)));

const FinanzasSummary = ({ activeKey, onNav }) => {
  const { can } = useSession();
  const puede = (pestana) => puedeAbrir('finanzas', pestana, can);
  const contadores = useApiQuery(can('finanzas.leer') ? '/finanzas/contadores' : null);
  const nomina = useApiQuery(can('nomina.leer') ? '/nomina/resumen' : null);
  const vida = useApiQuery(puede('activos') ? '/equipos/vida-util' : null);
  const { reload: recargarContadores } = contadores;
  const { reload: recargarNomina } = nomina;
  const recargar = useCallback(() => { recargarContadores(); recargarNomina(); }, [recargarContadores, recargarNomina]);
  useEffect(() => {
    window.addEventListener('finanzas:cambio', recargar);
    return () => window.removeEventListener('finanzas:cambio', recargar);
  }, [recargar]);

  const m = contadores.data;
  const n = nomina.error ? null : nomina.data;
  const click = (key) => onNav && onNav(key);
  const val = (x) => (m ? x : '—');
  const activos = (vida.data?.items || []).filter((x) => !x.retired);
  const reponer = vida.data && !vida.data.configuracion_pendiente ? activos.filter((x) => x.recommendation === 'reponer').length : null;
  const evaluar = activos.filter((x) => x.recommendation === 'evaluar').length;

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4" data-testid="fin-summary">
      <SectionLabel>Resumen financiero</SectionLabel>

      {contadores.error && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
          {contadores.error.status === 403 ? 'Sin permiso para ver la economía del laboratorio.' : 'No se pudieron cargar los indicadores.'}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Métricas financieras">
        {puede('cxc') && <MetricTile value={val(m?.cuentas_con_saldo)} label="Cuentas por cobrar" tone="blue" active={activeKey === 'cxc'} onClick={() => click('cxc')} />}
        {puede('pagos') && <MetricTile value={val(m?.pagos_con_remanente)} label="Pagos con remanente" tone="amber" active={activeKey === 'pagos'} onClick={() => click('pagos')} />}
        {puede('cobranza') && <MetricTile value={val(m?.casos_activos)} label="Casos de cobranza" tone="orange" active={activeKey === 'cobranza'} onClick={() => click('cobranza')} />}
        {puede('aging') && <MetricTile value={val(m?.cuentas_vencidas)} label="Cuentas vencidas" tone="red" active={activeKey === 'aging'} onClick={() => click('aging')} />}
        {puede('compras') && <MetricTile value={val(m?.cxp?.facturas_vencidas)} label="Facturas de proveedor vencidas" tone="red" active={activeKey === 'compras'} onClick={() => click('compras')} hint="Cuentas por pagar vencidas a la fecha del laboratorio" />}
        {puede('activos') && (
          <MetricTile value={reponer ?? '—'} label="Activos a reponer" tone="teal" active={activeKey === 'activos'} onClick={() => click('activos')}
            hint={vida.data?.configuracion_pendiente ? 'Vida útil sin configurar en Equipos' : `Recomendación de Equipos · ${evaluar} por evaluar`} />
        )}
        {puede('nomina') && (
          <MetricTile value={n ? n.pagos_pendientes ?? '—' : '—'} label="Nómina por pagar" tone="violet" active={activeKey === 'nomina'} onClick={() => click('nomina')} hint="Pagos de nómina pendientes (módulo de Destajo)" />
        )}
      </div>

      {can('nomina.leer') && (
        <InfoCard icon={Coins} title="Nómina productiva (periodo)">
          {n?.periodo_en_curso ? (
            <>
              <p className="font-mono text-sm font-semibold text-foreground">{dinero(n.periodo_en_curso.total)}</p>
              <p className="mt-1 text-muted-foreground">{n.periodo_en_curso.empleados} empleado(s) · se aprueba y paga desde Nómina, no en Producción.</p>
            </>
          ) : (
            <p className="text-muted-foreground">{nomina.loading ? 'Cargando…' : n ? 'Sin periodo en curso.' : 'Sin datos de nómina en este entorno.'}</p>
          )}
        </InfoCard>
      )}

      {/* Saldos, aging y DSO: solo con finanzas.leer (DEC-5: «Pagos y costos» abre Finanzas con la nómina y la valuación). */}
      {can('finanzas.leer') && (<>
        <InfoCard icon={Wallet} title="Saldo por cobrar">
          <p className="font-mono text-sm font-semibold text-foreground">{dinero(m?.saldo_total)}</p>
          <p className="mt-1 text-red-600">Vencido: {dinero(m?.vencido_total)}</p>
          {/* AUD-68: lo por decidir (orden cancelada antes de producción con saldo) no es vencido: su parte vencida va aparte. */}
          {m?.vencido_por_decidir?.cargos > 0 && (
            <p className="mt-0.5 text-amber-800">Aparte, {m.vencido_por_decidir.etiqueta.toLowerCase()}: {dinero(m.vencido_por_decidir.monto)} vencido</p>
          )}
          {m && Number(m.anticipos_total) > 0 && <p className="mt-0.5 text-muted-foreground">Anticipos sin aplicar: {dinero(m.anticipos_total)}</p>}
        </InfoCard>

        <InfoCard icon={ShoppingCart} title="Saldo por pagar a proveedores">
          <p className="font-mono text-sm font-semibold text-foreground">{dinero(m?.cxp?.saldo)}</p>
          <p className="mt-1 text-red-600">Vencido: {dinero(m?.cxp?.vencido)}</p>
          {m?.cxp && <p className="mt-0.5 text-muted-foreground">{m.cxp.vencen_7_dias} vence(n) en 7 días · {m.cxp.recepciones_sin_factura} recepción(es) sin factura</p>}
        </InfoCard>

        <div>
          <SectionLabel>Aging por vencimiento</SectionLabel>
          {m?.aging ? (
            <ul className="mt-2.5 space-y-1.5">
              {m.aging.map((b) => (
                <li key={b.indice} className="flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground">{b.etiqueta}</span>
                  <span className="font-mono"><span className="font-semibold">{b.clientes}</span> <span className="text-muted-foreground">· {dinero(b.monto)}</span></span>
                </li>
              ))}
              {/* AUD-59: la orden cancelada antes de producción con saldo va aparte de los tramos. */}
              {m.aging_por_decidir?.cargos > 0 && (
                <li className="flex items-center justify-between border-t pt-1.5 text-[11px]">
                  <span className="text-amber-800">{m.aging_por_decidir.etiqueta}</span>
                  <span className="font-mono"><span className="font-semibold">{m.aging_por_decidir.clientes}</span> <span className="text-muted-foreground">· {dinero(m.aging_por_decidir.monto)}</span></span>
                </li>
              )}
            </ul>
          ) : (
            <p className="mt-2 text-[11px] text-muted-foreground">{m ? 'Tramos sin configurar (finanzas.aging).' : '—'}</p>
          )}
        </div>

        <InfoCard icon={Hourglass} title="DSO">
          <p>Pendiente: la fórmula de días de cobranza no está definida por el negocio; no se calcula.</p>
        </InfoCard>
      </>)}

      <p className="pt-1 text-[10px] text-muted-foreground/60">Datos del servidor{m?.hoy ? ` · ${m.hoy}` : ''}</p>
    </div>
  );
};

export default FinanzasSummary;
