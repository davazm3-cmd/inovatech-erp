import { useEffect, useState } from 'react';
import { BarChart3, ChevronDown, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { describeError } from '@/lib/api';
import { useApiQuery } from '@/lib/useApi';
import { formatCurrency } from '@/lib/format';
import { todayLabel } from '@/components/layout/summaries/shared';
import { CURRENCY, LOCALE } from './constantes';

// Resumen de Logística (SPEC-LOGISTICA RL-10, D-L1 y D-L3): lo que antes ocupaba el panel lateral
// (layout/summaries/LogisticaSummary) se abre desde el botón «Resumen». Mismos datos (GET /logistica/resumen, que la página ya
// recarga al cambiar algo y cada minuto) más las dos cifras que se rescatan de «Flujo y Entregas»: tiempo promedio de tránsito y
// entregas en riesgo (GET /logistica/flujo, kpis), que se piden solo con la ventana abierta. Cada cifra lleva a su vista. El
// efectivo en custodia y los cobros pendientes los manda el servidor vacíos a quien no tiene permiso de caja, y no se muestran.
const Cifra = ({ valor, etiqueta, onClick, alerta, testId }) => (
  <button type="button" onClick={onClick} data-testid={testId}
    className="rounded-xl border p-3 text-left hover:border-primary/50 hover:bg-primary/5">
    <span className={cn('block font-mono text-xl font-semibold', alerta && 'text-red-700')}>{valor}</span>
    <span className="text-xs text-muted-foreground">{etiqueta}</span>
  </button>
);

export default function ResumenLogistica({ resumen, onElegir, verCaja }) {
  const [abierto, setAbierto] = useState(false);
  const flujo = useApiQuery(abierto ? '/logistica/flujo' : null);
  const recargarFlujo = flujo.reload;
  useEffect(() => { if (abierto) recargarFlujo?.(); }, [abierto, recargarFlujo]);
  const m = resumen.data;
  const k = flujo.data?.kpis;
  const elegir = (vista) => { onElegir?.(vista); setAbierto(false); };
  const v = (x) => (x ?? 0);
  // Sin tiempos de traslado configurados: «Sin configurar»; configurados pero sin entregas medidas todavía: «Sin datos».
  const minutos = (n) => (n >= 60 ? `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''}` : `${n} min`);
  const transito = !flujo.data ? '—' : !flujo.data.transito_configurado ? 'Sin configurar'
    : k?.transito_promedio_min != null ? minutos(k.transito_promedio_min) : 'Sin datos';
  const riesgo = !flujo.data ? '—' : flujo.data.riesgo_configurado ? v(k?.con_riesgo) : 'Sin configurar';
  const faltaConfigurar = flujo.data && (!flujo.data.transito_configurado || !flujo.data.riesgo_configurado);

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" data-testid="abrir-resumen-logistica"
          className={cn('h-9 shrink-0 gap-1.5 bg-card text-[13px] font-semibold', abierto && 'border-primary/50 bg-primary/5 text-primary')}>
          <BarChart3 className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Resumen</span>
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', abierto && 'rotate-180')} aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Resumen de logística" data-testid="resumen-logistica"
        className="max-h-[80vh] w-[min(28rem,calc(100vw-2rem))] space-y-4 overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-[15px] font-semibold">Resumen de logística</p>
            <p className="text-xs capitalize text-muted-foreground">{todayLabel()}</p>
          </div>
          <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar resumen"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!m ? (
          <p className="text-[13px] text-muted-foreground" role="status">
            {resumen.error ? (resumen.error.status === 403 ? 'Sin permiso para consultar el resumen de logística.' : `No se pudo cargar el resumen: ${describeError(resumen.error)}`) : 'Cargando resumen…'}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Cifras de logística">
              <Cifra valor={v(m.en_transito)} etiqueta="En camino" onClick={() => elegir('entregas')} />
              <Cifra valor={v(m.por_etapa?.consolidar)} etiqueta="Por armar envío" onClick={() => elegir('envios')} />
              <Cifra valor={v(m.empaque)} etiqueta="Empaque pendiente" onClick={() => elegir('envios')} />
              <Cifra valor={v(m.almacen)} etiqueta="Celdas ocupadas" onClick={() => elegir('almacen')} />
              <Cifra valor={v(m.despacho)} etiqueta="Por asignar a ruta" onClick={() => elegir('rutas')} />
              <Cifra valor={v(m.recolecciones_pendientes)} etiqueta="Recolecciones pendientes" onClick={() => elegir('recolecciones')} />
              <Cifra valor={v(m.acuses_abiertos)} etiqueta="Acuses abiertos" onClick={() => elegir('acuses')} />
              <Cifra valor={v(m.alertas)} etiqueta="Alertas críticas" alerta={m.alertas > 0} onClick={() => elegir('alertas')} />
              {verCaja && m.efectivo_en_custodia != null && (
                <Cifra valor={formatCurrency(Number(m.efectivo_en_custodia), { currency: CURRENCY, locale: LOCALE })} etiqueta="Efectivo en custodia"
                  onClick={() => elegir('caja')} />
              )}
              {verCaja && m.caja != null && (
                <Cifra valor={m.caja} etiqueta="Cobros por entregar o revisar" onClick={() => elegir('caja')} />
              )}
            </div>

            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Entregas">
              <Cifra valor={transito} etiqueta="Tiempo promedio de tránsito" onClick={() => elegir('entregas')} testId="resumen-transito" />
              <Cifra valor={riesgo} etiqueta="Entregas en riesgo" alerta={typeof riesgo === 'number' && riesgo > 0} onClick={() => elegir('entregas')}
                testId="resumen-riesgo" />
            </div>
            {flujo.error && <p className="text-[12px] text-muted-foreground" role="status">No se pudieron cargar las cifras de entregas: {describeError(flujo.error)}</p>}
            {faltaConfigurar && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[12.5px] text-amber-900" data-testid="resumen-datos-laboratorio">
                Faltan datos que da el laboratorio: {!flujo.data.transito_configurado && 'los tiempos de traslado por zona'}
                {!flujo.data.transito_configurado && !flujo.data.riesgo_configurado && ' y '}
                {!flujo.data.riesgo_configurado && 'con cuántas horas de anticipación avisar una entrega en riesgo'}. Se capturan en Configuración.
              </p>
            )}
            {m.por_vincular > 0 && (
              <button type="button" onClick={() => elegir('recolecciones')} className="w-full rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-[12.5px] text-amber-900">
                {m.por_vincular} recolección(es) recibida(s) sin orden vinculada.
              </button>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
