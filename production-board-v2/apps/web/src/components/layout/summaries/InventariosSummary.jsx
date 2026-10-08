import { Boxes, RefreshCw, CalendarClock, TrendingDown, ShieldAlert, Loader2, AlertTriangle, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { STOCK_STATES, fmtMoney, fmtMoneyCorto, fmtSigned, fmtDateTime } from '@/components/inventarios/meta';
import { useInvQuery, usePermisos, mensajeError } from '@/components/inventarios/useInventario';
import { MetricTile, SectionLabel, InfoCard } from './shared';

const DOT = {
  disponible: 'bg-emerald-500', reservado: 'bg-blue-500', cuarentena: 'bg-amber-500', caducado: 'bg-red-500', danado: 'bg-orange-500', bloqueado: 'bg-slate-500',
};

// Resumen de Inventarios (panel lateral): datos reales de GET /api/v1/inventario/resumen, que se vuelve a pedir cuando
// un comando del módulo cambia datos. Los valores en pesos solo aparecen con permiso de costos y método configurado;
// los equipos se leen del API de Equipos (si no existe o no hay permiso, se muestra «—»). AUD-65: las métricas que abren una
// pestaña con permiso propio (Valor, Compras, Equipos y mantenimiento) solo aparecen si la sesión puede abrirla.
const InventariosSummary = ({ activeKey, onNav }) => {
  const permisos = usePermisos();
  const { can } = useSession();
  const puede = (pestana) => puedeAbrir('inventarios', pestana, can);
  const query = useInvQuery(permisos.listo && permisos.leer ? '/inventario/resumen?dias=30' : null);
  const equipos = useApiQuery(permisos.listo && permisos.equipos ? '/equipos/resumen' : null);
  const click = (key) => onNav && onNav(key);
  const r = query.data;

  if (permisos.listo && !permisos.leer) {
    // AUD-21: con el permiso de costos (o de compras) y sin inventario.leer, el módulo muestra solo la pestaña Compras. AUD-76: también
    // con solo comprar o solo aprobar compras; la captura de precios solo se le menciona a quien tiene el permiso de costos.
    return (
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        <SectionLabel>Resumen de inventario</SectionLabel>
        {puede('compras') ? (
          <InfoCard icon={Lock} title="Solo Compras">
            <p>Tu perfil entra a Inventarios › Compras: {permisos.costos ? 'solicitudes, cotizaciones, órdenes de compra y captura de precios' : 'solicitudes, cotizaciones y órdenes de compra'}.
              {' '}Existencias, lotes y movimientos requieren consultar el inventario.</p>
            <Button variant="outline" size="sm" className="mt-2 h-7 text-[11px]" onClick={() => click('compras')}>Abrir Compras</Button>
          </InfoCard>
        ) : (
          <InfoCard icon={Lock} title="Sin acceso a Inventarios"><p>Tu perfil no tiene permiso para consultar el inventario.</p></InfoCard>
        )}
      </div>
    );
  }
  if (!r) {
    return (
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        <SectionLabel>Resumen de inventario</SectionLabel>
        {query.error ? (
          <InfoCard icon={AlertTriangle} title="No se pudo cargar el resumen">
            <p>{mensajeError(query.error)}</p>
            <Button variant="outline" size="sm" className="mt-2 h-7 text-[11px]" onClick={query.reload}>Reintentar</Button>
          </InfoCard>
        ) : (
          <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando datos del servidor…</p>
        )}
      </div>
    );
  }

  const conValor = !!r.costs.method;
  const estado = (s) => r.by_state.find((x) => x.state === s) ?? { posiciones: 0, valor: null };
  const valores = conValor ? r.by_state.filter((x) => Number(x.valor) > 0) : [];
  const maxValor = Math.max(1, ...valores.map((x) => Number(x.valor)));
  const eq = equipos.data;
  const equiposNoOp = eq ? (eq.en_mantenimiento ?? 0) + (eq.con_falla ?? 0) + (eq.bloqueados ?? 0) : '—';
  const a = r.alertas;

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4" data-testid="inv-resumen-lateral">
      <SectionLabel>Resumen de inventario</SectionLabel>

      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Métricas de inventario">
        {conValor && puede('valor') && <MetricTile value={fmtMoneyCorto(r.totals.valor_apto)} label="Valor apto" tone="emerald" active={activeKey === 'valor'} onClick={() => click('valor')} hint={`Valor apto: ${fmtMoney(r.totals.valor_apto)}`} />}
        {conValor && puede('valor') && <MetricTile value={fmtMoneyCorto(r.totals.valor_perdida)} label="Pérdida potencial" tone="amber" active={activeKey === 'valor'} onClick={() => click('valor')} hint={`Pérdida potencial: ${fmtMoney(r.totals.valor_perdida)}`} />}
        <MetricTile value={r.reorden.critico} label="Reorden crítico" tone="red" active={activeKey === 'reorden'} onClick={() => click('reorden')} />
        <MetricTile value={r.reorden.reorden} label="Por reordenar" tone="amber" active={activeKey === 'reorden'} onClick={() => click('reorden')} />
        <MetricTile value={r.por_caducar.configurado ? r.por_caducar.lotes : '—'} label={r.por_caducar.configurado ? `Por caducar (${r.por_caducar.ventana_dias} d)` : 'Por caducar (sin configurar)'}
          tone="orange" active={activeKey === 'caducar'} onClick={() => click('caducar')} />
        <MetricTile value={r.totals.vencidas} label="Vencidas con existencia" tone="red" active={activeKey === 'caducar'} onClick={() => click('caducar')} />
        <MetricTile value={estado('disponible').posiciones} label="Disponibles" tone="emerald" active={activeKey === 'existencias'} onClick={() => click('existencias')} />
        <MetricTile value={estado('reservado').posiciones} label="Reservados" tone="blue" active={activeKey === 'reservas'} onClick={() => click('reservas')} />
        <MetricTile value={estado('cuarentena').posiciones} label="Cuarentena" tone="amber" active={activeKey === 'existencias'} onClick={() => click('existencias')} />
        <MetricTile value={a.reservas_activas} label="Reservas activas" tone="blue" active={activeKey === 'reservas'} onClick={() => click('reservas')} />
        <MetricTile value={a.conteos_en_revision} label="Conteos por aprobar" tone="teal" active={activeKey === 'conteos'} onClick={() => click('conteos')} />
        {a.solicitudes_en_proceso !== null && puede('compras') && (
          <MetricTile value={a.solicitudes_en_proceso} label="Compras en proceso" tone="violet" active={activeKey === 'compras'} onClick={() => click('compras')} />
        )}
        {a.recalls_abiertos > 0 && <MetricTile value={a.recalls_abiertos} label="Recalls abiertos" tone="red" active={activeKey === 'recall'} onClick={() => click('recall')} />}
        {puede('equipos') && (
          <MetricTile value={equiposNoOp} label="Equipos no operativos" tone="orange" active={activeKey === 'equipos'} onClick={() => click('equipos')}
            hint={eq ? 'En mantenimiento, con falla o bloqueados (API de Equipos)' : 'Dato no disponible desde el módulo Equipos'} />
        )}
      </div>

      {conValor ? (
        <div>
          <SectionLabel>Valor por estado (pesos)</SectionLabel>
          <ul className="mt-2.5 space-y-1.5">
            {valores.map((x) => {
              const pct = Math.round((Number(x.valor) / maxValor) * 100);
              return (
                <li key={x.state} className="flex items-center gap-2 text-[11px]">
                  <span className="flex w-24 shrink-0 items-center gap-1.5 text-muted-foreground">
                    <span className={`h-2 w-2 rounded-full ${DOT[x.state] || 'bg-slate-400'}`} />{STOCK_STATES[x.state]?.label || x.state}
                  </span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary/60" style={{ width: `${pct}%` }} /></span>
                  <span className="w-24 shrink-0 text-right font-mono font-semibold">{fmtMoney(x.valor)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <InfoCard icon={Lock} title="Valor del inventario">
          <p>{r.costs.visible ? 'Método de costeo pendiente de configurar (inventario.costeo).' : 'Los valores en pesos requieren «Pagos y costos».'}</p>
        </InfoCard>
      )}

      <InfoCard icon={CalendarClock} title="Por caducar">
        <p>{r.por_caducar.configurado ? `${r.por_caducar.lotes} posición(es) vencen en ${r.por_caducar.ventana_dias} días; ${r.totals.vencidas} ya vencidas con existencia.` : 'Ventana de caducidad sin configurar (inventario.caducidad).'}</p>
      </InfoCard>

      <InfoCard icon={TrendingDown} title={`Merma (${r.periodo.dias} días)`}>
        <p className="font-mono">{r.merma.registros} registro(s){r.merma.valor ? ` · ${fmtMoney(r.merma.valor)}` : ''}</p>
      </InfoCard>

      <InfoCard icon={RefreshCw} title="Reorden">
        <p>{r.reorden.puntos} punto(s) activos{r.reorden.configurado ? '' : ' · criterios de «crítico» sin configurar'}{a.ordenes_por_recibir ? ` · ${a.ordenes_por_recibir} OC por recibir` : ''}.</p>
      </InfoCard>

      {(a.retenciones > 0 || a.recalls_abiertos > 0) && (
        <InfoCard icon={ShieldAlert} title="Retenciones">
          <p>{a.retenciones} retención(es) activa(s){a.recalls_abiertos ? ` · ${a.recalls_abiertos} recall(s) abierto(s)` : ''}.</p>
        </InfoCard>
      )}

      {r.recientes.length > 0 && (
        <div>
          <SectionLabel>Últimos movimientos</SectionLabel>
          <ul className="mt-2 space-y-1">
            {r.recientes.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="min-w-0 truncate text-muted-foreground"><Boxes className="mr-1 inline h-3 w-3" />{m.sku_code} · {m.lot_code}</span>
                <span className="shrink-0 font-mono">{fmtSigned(m.quantity)} {m.unit}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[10px] text-muted-foreground">Fecha del laboratorio {r.lab_date} · último {fmtDateTime(r.recientes[0].at)}</p>
        </div>
      )}
    </div>
  );
};

export default InventariosSummary;
