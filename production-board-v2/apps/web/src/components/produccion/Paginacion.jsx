import {Button} from '@/components/ui/button';
import ActualizadoHace from '@/components/layout/ActualizadoHace';

// `pagina` es la de useConsultaLista. Si el corte trae `calculado_en` (listas de LIS-30: Tablero de producción y Consumo UP),
// dice cuándo se tomó la foto que se ve.
export default function Paginacion({pagina}) {
  return <div className="flex shrink-0 items-center justify-between gap-2 border-t px-4 py-2 text-xs" aria-label="Paginación">
    <span className="flex flex-wrap items-center gap-x-2">
      <span>{pagina.data?.total ?? 0} registros · Página {pagina.index + 1}</span>
      <ActualizadoHace iso={pagina.cut?.calculado_en} segundos className="text-muted-foreground" />
    </span>
    <div className="flex gap-2">
      <Button size="sm" variant="outline" onClick={pagina.previous} disabled={pagina.loading || pagina.index === 0}>Anterior</Button>
      <Button size="sm" variant="outline" onClick={pagina.next} disabled={pagina.loading || !pagina.data?.next_cursor}>Siguiente</Button>
    </div>
  </div>;
}
