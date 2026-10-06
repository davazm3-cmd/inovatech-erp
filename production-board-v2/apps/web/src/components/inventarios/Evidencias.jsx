import { useRef, useState } from 'react';
import { Paperclip, Upload, Loader2, Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { download } from '@/lib/api';
import { mensajeError } from './useInventario';
import { fmtDateTime } from './meta';

// Evidencias (foto o PDF) de un registro del inventario: se suben al servidor (/api/v1/archivos, contenido validado por
// firma y límites de configuración) y se descargan re-autorizadas. Sin servicios externos.
export default function Evidencias({ entidad, id, puedeSubir }) {
  const { subirArchivo } = useCommand();
  const query = useApiQuery(id ? `/archivos?entidad=${entidad}&id=${id}` : null);
  const input = useRef(null);
  const [subiendo, setSubiendo] = useState(false);
  const subir = async (file) => {
    if (!file) return;
    setSubiendo(true);
    try {
      await subirArchivo({ entidad, id, file, visibilidad: 'interna' });
      toast.success(`Evidencia «${file.name}» adjuntada`);
      query.reload();
    } catch (error) {
      toast.error(mensajeError(error));
    } finally {
      setSubiendo(false);
      if (input.current) input.current.value = '';
    }
  };
  const items = query.data?.items ?? [];
  return (
    <div className="rounded-lg border bg-muted/20 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-foreground"><Paperclip className="h-3.5 w-3.5" /> Evidencias ({items.length})</span>
        {puedeSubir && (
          <>
            <input ref={input} type="file" accept=".png,.jpg,.jpeg,.webp,.pdf" className="hidden" onChange={(e) => subir(e.target.files?.[0])} data-testid={`inv-evidencia-${entidad}`} />
            <Button variant="outline" size="sm" className="h-6 gap-1 px-2 text-[10px]" disabled={subiendo} onClick={() => input.current?.click()}>
              {subiendo ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} Adjuntar
            </Button>
          </>
        )}
      </div>
      {query.error?.status === 403 && <p className="mt-1 text-[10px] text-muted-foreground">Sin permiso para ver evidencias.</p>}
      {items.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {items.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 text-[10px]">
              <span className="min-w-0 truncate">{a.file_name} · {a.uploaded_by} · {fmtDateTime(a.uploaded_at)}</span>
              <button className="text-primary hover:underline" onClick={() => download(`/archivos/${a.id}/contenido`, a.file_name).catch((e) => toast.error(mensajeError(e)))}>
                <Download className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
