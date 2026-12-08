import { useState } from 'react';
import { BarChart3, ChevronDown, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { describeError } from '@/lib/api';
import { todayLabel } from '@/components/layout/summaries/shared';
import { useEquipos } from './datos';
import { EQUIPO_STATUS } from './meta';

import { fecha as fechaLab } from '@/lib/fechas';
// Rediseño de Equipos (maqueta aprobada por David, 2026-12-03): el resumen que antes ocupaba el panel lateral
// (layout/summaries/EquiposSummary) se abre desde el botón «Resumen». Mismos datos (GET /equipos/resumen); cada cifra lleva a
// la vista que la explica. Los estados llevan los mismos nombres que en el resto del módulo (meta.js).
const ESTADOS = [
  { key: 'disponibles', label: EQUIPO_STATUS.disponible.label, cls: 'bg-emerald-50 text-emerald-800', vista: 'equipos' },
  { key: 'en_mantenimiento', label: EQUIPO_STATUS.mantenimiento.label, cls: 'bg-blue-50 text-blue-800', vista: 'mantenimiento' },
  { key: 'con_falla', label: EQUIPO_STATUS.fallando.label, cls: 'bg-orange-50 text-orange-800', vista: 'atender' },
  { key: 'bloqueados', label: EQUIPO_STATUS.bloqueado.label, cls: 'bg-red-50 text-red-800', vista: 'bloqueos' },
  { key: 'retirados', label: EQUIPO_STATUS.retirado.label, cls: 'bg-muted text-muted-foreground', vista: 'equipos' },
];

export default function ResumenEquipos({ onElegir }) {
  const [abierto, setAbierto] = useState(false);
  const { resumen } = useEquipos();
  const m = resumen.data;
  const elegir = (vista) => { onElegir?.(vista); setAbierto(false); };
  const proximo = m?.proximo_mantenimiento;

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" data-testid="abrir-resumen-equipos"
          className={cn('h-9 shrink-0 gap-1.5 bg-card text-[13px] font-semibold', abierto && 'border-primary/50 bg-primary/5 text-primary')}>
          <BarChart3 className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Resumen</span>
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', abierto && 'rotate-180')} aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Resumen de equipos" className="w-[min(26rem,calc(100vw-2rem))] space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-[15px] font-semibold">Resumen de equipos</p>
            <p className="text-xs capitalize text-muted-foreground">{todayLabel()}</p>
          </div>
          <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar resumen"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!m ? (
          <p className="text-[13px] text-muted-foreground" role="status">
            {resumen.error ? (resumen.error.status === 403 ? 'Sin permiso para consultar el resumen de equipos.' : `No se pudo cargar el resumen: ${describeError(resumen.error)}`) : 'Cargando resumen…'}
          </p>
        ) : (
          <>
            <ul className="space-y-1" aria-label="Equipos por estado">
              {ESTADOS.map((e) => (
                <li key={e.key}>
                  <button type="button" onClick={() => elegir(e.vista)}
                    className="flex h-10 w-full items-center gap-2 rounded-lg px-2 text-left text-[13.5px] hover:bg-muted">
                    <span className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', e.cls)}>{e.label}</span>
                    <span className="ms-auto font-mono font-semibold">{m[e.key] ?? 0}</span>
                  </button>
                </li>
              ))}
            </ul>

            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => elegir('atender')} className="rounded-xl border p-3 text-left hover:border-primary/50 hover:bg-primary/5">
                <span className={cn('block font-mono text-xl font-semibold', m.mttos_vencidos > 0 && 'text-orange-700')}>{m.mttos_vencidos}</span>
                <span className="text-xs text-muted-foreground">Mantenimientos vencidos</span>
              </button>
              <button type="button" onClick={() => elegir('atender')} className="rounded-xl border p-3 text-left hover:border-primary/50 hover:bg-primary/5">
                <span className="block font-mono text-xl font-semibold">{m.configuracion_pendiente ? '—' : m.mttos_proximos}</span>
                <span className="text-xs text-muted-foreground">Mantenimientos próximos</span>
              </button>
            </div>

            <div className="space-y-1 rounded-xl border bg-muted/30 p-3 text-[13px]">
              <p><span className="text-muted-foreground">Disponibles hoy:</span>{' '}
                <span className="font-semibold">{m.disponibilidad?.disponibles} de {m.disponibilidad?.operativos}</span> en servicio</p>
              <p><span className="text-muted-foreground">Próximo mantenimiento:</span>{' '}
                {proximo ? <span className={cn('font-semibold', proximo.vencido && 'text-orange-700')}>{proximo.name} · {fechaLab(proximo.next_due_on)}{proximo.vencido && ' · vencido'}</span>
                  : 'sin servicios programados'}</p>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
