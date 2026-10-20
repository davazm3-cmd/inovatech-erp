import { FileText, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { describeError } from '@/lib/api';
import { formatDate } from '@/lib/format';

// Pestaña «Borradores» de Órdenes de trabajo (David, 2026-10-19). R-163/DEC-CAP-79: el borrador es privado de quien lo
// capturó y aún no tiene folio, así que se identifica por paciente, dentista y fecha, y solo lista los de la persona de la
// sesión. Abrirlo lleva a la Captura de orden con el contexto con el que esa persona puede editarlo.
export default function BorradoresLista({ consulta }) {
  const items = consulta.data?.items || [];
  if (consulta.error) {
    return (
      <div className="flex min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center" data-testid="borradores-error">
        <p className="text-sm font-semibold">No se pudieron cargar sus borradores</p>
        <p className="mt-1 text-xs text-muted-foreground">{describeError(consulta.error)}</p>
        <Button variant="outline" size="sm" className="mt-4 gap-1.5" onClick={consulta.reload}>
          <RotateCcw className="h-3.5 w-3.5" /> Reintentar
        </Button>
      </div>
    );
  }
  if (consulta.loading && !consulta.data) {
    return <p className="px-4 py-10 text-center text-xs text-muted-foreground" role="status">Cargando borradores…</p>;
  }
  if (!items.length) {
    return (
      <div className="flex min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center" data-testid="borradores-vacio">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border bg-background text-muted-foreground">
          <FileText className="h-5 w-5" />
        </div>
        <p className="mt-4 text-sm font-semibold">No tiene borradores</p>
        <p className="mt-1 text-xs text-muted-foreground">Los borradores que guarde en la Captura de orden aparecen aquí hasta que los envíe. Solo usted los ve.</p>
      </div>
    );
  }
  return (
    <div data-testid="borradores-lista">
      <p className="border-b px-4 py-2 text-[11px] text-muted-foreground">Solo usted ve sus borradores. Reciben folio cuando los envía.</p>
      <ul className="divide-y">
        {items.map((b) => (
          <li key={b.order_id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-xs" data-testid="borrador-fila">
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{b.patient_reference || 'Paciente sin escribir'}</p>
              <p className="truncate text-muted-foreground">
                {b.dentist_name || 'Sin dentista'} · {b.customer_name} · Creado el {formatDate(b.created_at, { locale: 'es-MX', month: 'short' })}
                {b.published && ' · Presupuesto publicado'}
              </p>
            </div>
            {b.context_id ? (
              <Button asChild size="sm" variant="outline" className="h-8 text-xs">
                <a href={`/ordenes?context=${encodeURIComponent(b.context_id)}&orden=${encodeURIComponent(b.order_id)}`}>Abrir borrador</a>
              </Button>
            ) : (
              <span className="text-muted-foreground">Sin un contexto de captura activo para abrirlo</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
