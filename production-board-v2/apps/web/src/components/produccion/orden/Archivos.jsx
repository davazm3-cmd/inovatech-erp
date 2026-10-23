import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileCheck2, FileText, Loader2, Upload, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { fmtFechaHora } from '@/lib/calidad';
import { LoadingState, ErrorState, EmptyState } from '../StateViews';
import { longitudTexto } from '../../../../../../shared/captura-textos.mjs';

const VISIBILIDAD = { operacional: 'Operacional', interna: 'Interna', comercial: 'Comercial (con economía)' };
const tamano = (b) => (Number(b) >= 1048576 ? `${(Number(b) / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(Number(b) / 1024))} KB`);

// Archivos de la orden (escaneos, fotos, documentos). Se guardan en la base con su huella; los tipos y tamaños
// permitidos los fija la política de archivos del laboratorio. Retirar exige motivo y conserva el registro.
const Archivos = ({ ordenId, economia, onChanged, cerrada = false }) => {
  const { enviarComando, subirArchivo } = useCommand();
  const { can } = useSession();
  const puedeSubir = !cerrada && can('ordenes.gestionar', 'produccion.operar', 'calidad.inspeccionar');
  const puedeRetirar = !cerrada && can('ordenes.gestionar');
  const archivos = useApiQuery(`/archivos?entidad=orden&id=${ordenId}&incluir_retirados=1`);
  const input = useRef(null);
  const [visibilidad, setVisibilidad] = useState('operacional');
  const [subiendo, setSubiendo] = useState(false);
  const [retirar, setRetirar] = useState(null);
  const [motivo, setMotivo] = useState('');
  const elegir = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSubiendo(true);
    try {
      await subirArchivo({ entidad: 'orden', id: ordenId, file, visibilidad });
      toast.success('Archivo adjuntado', { description: file.name });
      archivos.reload();
      onChanged?.();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setSubiendo(false);
    }
  };
  if (archivos.loading && !archivos.data) return <LoadingState label="Cargando archivos…" />;
  if (archivos.error) return <ErrorState description={describeError(archivos.error)} onRetry={archivos.reload} />;
  const items = archivos.data?.items || [];
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
      {puedeSubir && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-3">
          <input ref={input} type="file" className="hidden" onChange={elegir} accept=".png,.jpg,.jpeg,.webp,.pdf,.stl,.ply,.dcm" />
          <Select value={visibilidad} onValueChange={setVisibilidad}>
            <SelectTrigger className="h-8 w-[220px] text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(VISIBILIDAD).filter(([k]) => k !== 'comercial' || economia).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button size="sm" className="h-8 gap-1.5" disabled={subiendo} onClick={() => input.current?.click()}>
            {subiendo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Adjuntar archivo
          </Button>
          <span className="text-[11px] text-muted-foreground">PNG, JPG, WEBP, PDF, STL, PLY, DCM · límites según la política del laboratorio</span>
        </div>
      )}
      {items.length === 0 ? (
        <EmptyState icon={FileCheck2} title="Sin archivos" description="Adjunta escaneos, fotografías o documentos de la orden." />
      ) : (
        <ul className="mt-3 divide-y rounded-lg border bg-card">
          {items.map((f) => (
            <li key={f.id} className={`flex items-center gap-3 px-3 py-2.5 text-xs ${f.withdrawn_at ? 'opacity-60' : ''}`}>
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                {f.withdrawn_at ? (
                  <p className="truncate font-medium line-through">{f.file_name}</p>
                ) : (
                  <a href={`/api/v1/archivos/${f.id}/contenido`} target="_blank" rel="noreferrer" className="truncate font-medium text-primary hover:underline">{f.file_name}</a>
                )}
                <p className="text-[10px] text-muted-foreground">
                  {VISIBILIDAD[f.visibility]} · {tamano(f.byte_size)} · {f.uploaded_by} · {fmtFechaHora(f.uploaded_at)}
                  {f.withdrawn_at && ` · retirado ${fmtFechaHora(f.withdrawn_at)}: ${f.withdraw_reason}`}
                </p>
              </div>
              {puedeRetirar && !f.withdrawn_at && (
                <Button variant="ghost" size="sm" className="h-7 px-2 text-muted-foreground" onClick={() => { setRetirar(f); setMotivo(''); }} aria-label={`Retirar ${f.file_name}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!retirar} onOpenChange={(o) => !o && setRetirar(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Retirar {retirar?.file_name}</DialogTitle>
            <DialogDescription>El archivo deja de estar disponible, pero el registro (quién, cuándo y por qué) se conserva.</DialogDescription>
          </DialogHeader>
          <Input value={motivo} aria-invalid={longitudTexto(motivo)>500} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo" />
          <small className={longitudTexto(motivo)>500?'text-red-700':'text-muted-foreground'}>{longitudTexto(motivo)} / 500 caracteres{longitudTexto(motivo)>500?' · Acorte el motivo para guardar.':''}</small>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRetirar(null)}>Cancelar</Button>
            <Button variant="destructive" disabled={!motivo.trim() || longitudTexto(motivo)>500} onClick={async () => {
              if (!motivo.trim() || longitudTexto(motivo)>500) return;
              try {
                await enviarComando(`/archivos/${retirar.id}/retiro`, { reason: motivo.trim() });
                toast.success('Archivo retirado');
                setRetirar(null);
                archivos.reload();
                onChanged?.();
              } catch (e) {
                toast.error(describeError(e));
              }
            }}>Retirar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Archivos;
