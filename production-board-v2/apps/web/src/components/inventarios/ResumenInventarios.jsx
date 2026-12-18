import { useEffect, useState } from 'react';
import { BarChart3, ChevronDown, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { todayLabel } from '@/components/layout/summaries/shared';
import { fmtMoney, fmtMoneyCorto } from './meta';
import { mensajeError, usePermisos } from './useInventario';
import { AvisoTotalParcial } from './ui';

// Resumen de Inventarios (SPEC-INVENTARIOS RI-10): lo que antes era el panel lateral y la pestaña «Resumen» se abre desde el
// botón «Resumen». Mismos datos (GET /inventario/resumen, que la página pide y recarga) más los equipos no operativos
// (GET /equipos/resumen, solo con permiso y con la ventana abierta). Cada cifra lleva a su vista y solo aparece si la sesión
// puede abrirla; los valores en pesos solo con método de valuación y permiso de costos.
const Cifra = ({ valor, etiqueta, onClick, alerta, testId }) => (
  <button type="button" onClick={onClick} data-testid={testId}
    className="rounded-xl border p-3 text-left hover:border-primary/50 hover:bg-primary/5">
    <span className={cn('block font-mono text-xl font-semibold', alerta && (alerta === 'rojo' ? 'text-red-700' : 'text-orange-700'))}>{valor}</span>
    <span className="text-xs text-muted-foreground">{etiqueta}</span>
  </button>
);

export default function ResumenInventarios({ resumen, onElegir, onAbierto }) {
  const [abierto, setAbierto] = useState(false);
  const permisos = usePermisos();
  const { can } = useSession();
  const puede = (pestana) => puedeAbrir('inventarios', pestana, can);
  const equipos = useApiQuery(abierto && permisos.listo && permisos.equipos ? '/equipos/resumen' : null);
  const r = resumen.data;
  // Tapa el aviso de la vista de atrás solo con el panel abierto y sus cifras cargadas (ahí sale el suyo); al desmontarse lo destapa.
  const tapa = abierto && !!r;
  useEffect(() => { onAbierto?.(tapa); return () => onAbierto?.(false); }, [tapa, onAbierto]);
  const elegir = (key, subvista) => { onElegir?.(key, subvista); setAbierto(false); };
  const estado = (s) => r?.by_state?.find((x) => x.state === s)?.posiciones ?? 0;
  const conValor = !!r?.costs?.method;
  const a = r?.alertas ?? {};
  const eq = equipos.data;
  const equiposNoOp = eq ? (eq.en_mantenimiento ?? 0) + (eq.con_falla ?? 0) + (eq.bloqueados ?? 0) : '—';

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" data-testid="abrir-resumen-inventarios"
          className={cn('h-9 shrink-0 gap-1.5 bg-card text-[13px] font-semibold', abierto && 'border-primary/50 bg-primary/5 text-primary')}>
          <BarChart3 className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Resumen</span>
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', abierto && 'rotate-180')} aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Resumen de inventarios" data-testid="resumen-inventarios"
        className="max-h-[80vh] w-[min(28rem,calc(100vw-2rem))] space-y-4 overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-[15px] font-semibold">Resumen de inventarios</p>
            <p className="text-xs capitalize text-muted-foreground">{todayLabel()}</p>
          </div>
          <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar resumen"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!r ? (
          <p className="text-[13px] text-muted-foreground" role="status">
            {resumen.error ? `No se pudo cargar el resumen: ${mensajeError(resumen.error)}` : 'Cargando resumen…'}
          </p>
        ) : (
          <>
            <AvisoTotalParcial parcial={r.partial_total} />
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Cifras de inventarios">
              {conValor && puede('valor') && <Cifra valor={fmtMoneyCorto(r.totals.valor_apto)} etiqueta="Valor apto" onClick={() => elegir('valor')} />}
              {conValor && puede('valor') && <Cifra valor={fmtMoneyCorto(r.totals.valor_perdida)} etiqueta="Pérdida potencial" onClick={() => elegir('valor')} />}
              {puede('reorden') && <Cifra valor={r.reorden.critico} etiqueta="Reorden crítico" alerta={r.reorden.critico > 0} onClick={() => elegir('reorden')} />}
              {puede('reorden') && <Cifra valor={r.reorden.reorden} etiqueta="Por reordenar" onClick={() => elegir('reorden')} />}
              <Cifra valor={estado('disponible')} etiqueta="Disponibles" onClick={() => elegir('existencias')} />
              <Cifra valor={estado('reservado')} etiqueta="Reservados" onClick={() => elegir('reservas')} />
              <Cifra valor={estado('cuarentena')} etiqueta="Cuarentena" onClick={() => elegir('existencias')} />
              <Cifra valor={a.reservas_faltantes ?? 0} etiqueta="Reservas faltantes" alerta={a.reservas_faltantes > 0} onClick={() => elegir('reservas')} />
              <Cifra valor={a.conteos_en_revision ?? 0} etiqueta="Conteos por aprobar" onClick={() => elegir('conteos')} />
              {a.solicitudes_en_proceso != null && puede('compras') && (
                <Cifra valor={a.solicitudes_en_proceso} etiqueta="Compras en proceso" onClick={() => elegir('compras')} />
              )}
              {a.ordenes_por_recibir != null && puede('compras') && (
                <Cifra valor={a.ordenes_por_recibir} etiqueta="Órdenes de compra por recibir" onClick={() => elegir('compras', 'ordenes')} />
              )}
              <Cifra valor={a.unidades_abiertas ?? 0} etiqueta="Unidades abiertas" onClick={() => elegir('unidades')} />
              {a.recalls_abiertos > 0 && <Cifra valor={a.recalls_abiertos} etiqueta="Retiros de lote abiertos" alerta="rojo" onClick={() => elegir('recall')} />}
              {puede('equipos') && <Cifra valor={equiposNoOp} etiqueta="Equipos no operativos" onClick={() => elegir('equipos')} />}
              <Cifra valor={r.merma.registros} etiqueta={`Merma (${r.periodo?.dias ?? 30} días)${r.merma.valor ? ` · ${fmtMoney(r.merma.valor)}` : ''}`} onClick={() => elegir('merma')} />
            </div>
            {!conValor && r.costs?.visible && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[12.5px] text-amber-900" data-testid="resumen-sin-metodo">
                El valor en pesos aparece cuando se configure la valuación del inventario.
              </p>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
