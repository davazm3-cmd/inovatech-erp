import { useRef, useState } from 'react';
import { Paperclip, Download, Upload, Trash2, Loader2, AlertCircle, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { download, describeError } from '@/lib/api';
import { fechaHora } from './formato';

// Evidencia (archivos) de una participación. Subir o retirar un archivo crea una versión nueva de la participación
// en el servidor; una participación liquidada ya no cambia su evidencia. Descarga re-autorizada por el servidor.
export default function EvidenciaDialog({ open, onOpenChange, participacion, puedeEditar, onChanged }) {
  const path = open && participacion ? `/archivos?entidad=participacion_destajo&id=${participacion.id}` : null;
  const { data, loading, error, reload } = useApiQuery(path);
  const [subiendo, setSubiendo] = useState(false);
  const [retiro, setRetiro] = useState(null);
  const [motivo, setMotivo] = useState('');
  const input = useRef(null);
  const { run, busy, subirArchivo } = useCommand();
  const editable = puedeEditar && !participacion?.liquidada;

  const subir = async (file) => {
    if (!file) return;
    setSubiendo(true);
    try {
      await subirArchivo({ entidad: 'participacion_destajo', id: participacion.id, file, visibilidad: 'interna', categoria: 'evidencia' });
      toast.success('Evidencia adjuntada', { description: file.name });
      reload();
      onChanged?.();
    } catch (e) {
      toast.error(describeError(e), { description: e.code });
    } finally {
      setSubiendo(false);
      if (input.current) input.current.value = '';
    }
  };
  const retirar = async () => {
    if (!motivo.trim()) return;
    const r = await run(`/archivos/${retiro.id}/retiro`, { reason: motivo.trim() }, { success: 'Archivo retirado de la evidencia' });
    if (r) { setRetiro(null); setMotivo(''); reload(); onChanged?.(); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base"><Paperclip className="h-4 w-4 text-primary" /> Evidencia de la participación</DialogTitle>
          <DialogDescription className="text-xs">
            {participacion?.participation_code} · {participacion?.estacion?.label} · {participacion?.nodo?.label}
          </DialogDescription>
        </DialogHeader>

        {loading && !data && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando archivos…</p>}
        {error && <p className="flex items-center gap-1.5 text-xs text-red-600"><AlertCircle className="h-3.5 w-3.5" /> {describeError(error)}</p>}
        {data && (
          <ul className="divide-y rounded-lg border">
            {data.items.length === 0 && <li className="px-3 py-4 text-center text-[11px] text-muted-foreground">Sin archivos adjuntos.</li>}
            {data.items.map((a) => (
              <li key={a.id} className="flex items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{a.file_name}</p>
                  <p className="text-[10px] text-muted-foreground">{fechaHora(a.uploaded_at)} · {a.uploaded_by} · {Math.ceil(Number(a.byte_size) / 1024)} KiB</p>
                </div>
                <Button variant="ghost" size="sm" className="h-7 gap-1 text-[11px]" aria-label={`Descargar ${a.file_name}`}
                  onClick={() => download(`/archivos/${a.id}/contenido`, a.file_name).catch((e) => toast.error(describeError(e)))}>
                  <Download className="h-3.5 w-3.5" />
                </Button>
                {editable && (
                  <Button variant="ghost" size="sm" className="h-7 text-[11px] text-red-600" aria-label={`Retirar ${a.file_name}`} onClick={() => { setRetiro(a); setMotivo(''); }}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {retiro && (
          <div className="grid gap-2 rounded-lg border border-red-200 bg-red-50/40 p-3">
            <p className="text-xs">Retirar <span className="font-medium">{retiro.file_name}</span> (irreversible; el contenido se conserva para auditoría).</p>
            <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo del retiro" className="h-8 text-xs" maxLength={500} aria-label="Motivo del retiro" />
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setRetiro(null)}>Cancelar</Button>
              <Button size="sm" variant="destructive" className="h-7 text-xs" disabled={!motivo.trim() || busy} onClick={retirar}>Retirar</Button>
            </div>
          </div>
        )}

        {editable ? (
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] text-muted-foreground">PNG, JPG, WEBP o PDF (límites de Configuración → Archivos).</p>
            <input ref={input} type="file" className="hidden" accept=".png,.jpg,.jpeg,.webp,.pdf" onChange={(e) => subir(e.target.files?.[0])} aria-label="Archivo de evidencia" />
            <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={subiendo} onClick={() => input.current?.click()}>
              {subiendo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Adjuntar evidencia
            </Button>
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Lock className="h-3 w-3" />
            {participacion?.liquidada ? `Liquidada en ${participacion.liquidada.code}: su evidencia ya no cambia.` : 'Solo lectura: no tienes permiso para registrar destajo.'}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
