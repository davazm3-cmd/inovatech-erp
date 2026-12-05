import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';

// Página completa de un registro (David, 2026-12-05), extraída de las fichas de Inventarios y Equipos:
// «← lista», encabezado (código, insignias, nombre, subtítulo y acciones), avisos opcionales, pestañas y cuerpo con desplazamiento.
// Pestañas subrayadas = secciones del registro; las pastillas quedan para filtros o subvistas (ERP-GUIA-MODULOS).
// `pestanas`: [{ id, label, contador? }]. `relleno`: el cuerpo pone el margen interno; quien ya lo pone en cada sección pasa false.
export function FichaRegistro({
  volver, icono, codigo, insignias, titulo, subtitulo, acciones, avisos,
  pestanas = [], pestana, onPestana, etiquetaPestanas = 'Secciones del registro', idBase = 'ficha', testIdPestana,
  relleno = true, testId, children,
}) {
  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col" data-testid={testId}>
      <div className="shrink-0 border-b bg-card px-4 pt-3 sm:px-5">
        {volver && (
          <Button variant="ghost" size="sm" className="h-9 gap-1.5 px-2 text-xs" onClick={volver.onClick} data-testid={volver.testId}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> {volver.etiqueta}
          </Button>
        )}
        <div className="mt-2 flex flex-wrap items-start gap-3">
          {icono}
          <div className="min-w-0 flex-1">
            {(codigo || insignias) && (
              <div className="flex flex-wrap items-center gap-2">
                {codigo && <span className="font-mono text-xs text-muted-foreground">{codigo}</span>}
                {insignias}
              </div>
            )}
            <h2 className="mt-1 text-base font-bold leading-snug tracking-tight text-foreground">{titulo}</h2>
            {subtitulo && <div className="text-[11px] text-muted-foreground">{subtitulo}</div>}
          </div>
          {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
        </div>
        {pestanas.length > 0 ? (
          <div role="tablist" aria-label={etiquetaPestanas} className="mt-3 flex gap-1 overflow-x-auto">
            {pestanas.map((p) => (
              <button key={p.id} type="button" role="tab" id={`${idBase}-tab-${p.id}`} aria-selected={pestana === p.id}
                aria-controls={`${idBase}-panel`} onClick={() => onPestana?.(p.id)} data-testid={testIdPestana?.(p.id)}
                className={cn('inline-flex h-9 shrink-0 items-center gap-1.5 border-b-2 px-3 text-xs font-medium transition-colors',
                  pestana === p.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
                {p.label}
                {p.contador != null && <span className="rounded-full bg-muted px-1.5 font-mono text-[10px] text-muted-foreground">{p.contador}</span>}
              </button>
            ))}
          </div>
        ) : <div className="h-3" />}
      </div>
      {avisos}
      <div role={pestanas.length ? 'tabpanel' : undefined} id={`${idBase}-panel`} aria-labelledby={pestanas.length ? `${idBase}-tab-${pestana}` : undefined}
        className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto', relleno && 'px-4 py-4 sm:px-5')}>
        {children}
      </div>
    </div>
  );
}
