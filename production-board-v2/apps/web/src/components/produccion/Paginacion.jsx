import {Button} from '@/components/ui/button';
export default function Paginacion({pagina}) {
  return <div className="flex shrink-0 items-center justify-between gap-2 border-t px-4 py-2 text-xs" aria-label="Paginación">
    <span>{pagina.data?.total ?? 0} registros · Página {pagina.index + 1}</span>
    <div className="flex gap-2">
      <Button size="sm" variant="outline" onClick={pagina.previous} disabled={pagina.loading || pagina.index === 0}>Anterior</Button>
      <Button size="sm" variant="outline" onClick={pagina.next} disabled={pagina.loading || !pagina.data?.next_cursor}>Siguiente</Button>
    </div>
  </div>;
}
