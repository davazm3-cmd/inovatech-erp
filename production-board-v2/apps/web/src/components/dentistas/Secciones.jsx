import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { StickyNote, Lock, FileText, Download, Eye, Upload, CheckCircle2, Trash2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useApiQuery } from '@/lib/useApi';
import { describeError, download } from '@/lib/api';
import { cn } from '@/lib/utils';
import { fechaHora, Badge, Plegable } from './shared';
import { useEnvio, NotaDialog, SubirArchivoDialog, RetirarArchivoDialog, ConfirmarDialog } from './Dialogos';

const SEVERIDAD = { info: { label: 'Informativa', tone: 'blue', dot: 'bg-blue-500' }, advertencia: { label: 'Advertencia', tone: 'amber', dot: 'bg-amber-500' },
  critica: { label: 'Crítica', tone: 'red', dot: 'bg-red-500' } };
export const severidadMeta = (s) => SEVERIDAD[s] || SEVERIDAD.info;

// Resolver una alerta (una sola vez; queda quién y cuándo).
export function useResolverAlerta(onDone) {
  const envio = useEnvio();
  const [alerta, setAlerta] = useState(null);
  const dialog = (
    <ConfirmarDialog open={Boolean(alerta)} onClose={() => setAlerta(null)} title="Resolver alerta" confirmar="Marcar como resuelta" busy={envio.busy} error={envio.error}
      description={alerta ? `«${alerta.texto.slice(0, 160)}» quedará resuelta a tu nombre, con la hora. No se puede reabrir.` : ''}
      onConfirm={async () => {
        const r = await envio.enviar(`/dentistas/notas/${alerta.id}/resolucion`, {});
        if (r) { toast.success('Alerta resuelta'); setAlerta(null); onDone?.(r); }
      }} />
  );
  return { resolver: (a) => { envio.setError(null); setAlerta(a); }, dialog };
}

// Notas internas y alertas de una clínica o doctor (lectura con dentistas.leer; alta y resolución con dentistas.notas).
export function SeccionNotas({ entidad, entidadId, nombre, perms, opciones, version = 0, onChanged, plano = false }) {
  const q = useApiQuery(`/dentistas/notas?entidad=${entidad}&entidad_id=${entidadId}&limit=100`);
  const [nueva, setNueva] = useState(false);
  const { resolver, dialog } = useResolverAlerta(() => { q.reload(); onChanged?.(); });
  useEffect(() => { if (version) q.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = q.data?.items ?? [];
  const abiertas = items.filter((n) => n.tipo === 'alerta' && !n.resuelta).length;
  const total = q.data?.filtrados ?? items.length;
  const resumen = !q.data ? null : items.length === 0 ? 'Sin notas'
    : `${total} ${total === 1 ? 'nota' : 'notas'}${abiertas ? ` · ${abiertas} ${abiertas === 1 ? 'alerta abierta' : 'alertas abiertas'}` : ''}`;
  return (
    <Plegable titulo="Notas internas" icono={StickyNote} resumen={resumen} plano={plano} testId="ficha-seccion-notas"
      acciones={perms.notas && <button type="button" onClick={() => setNueva(true)} className="text-xs text-primary hover:underline">Agregar nota</button>}>
      <p className="flex items-center gap-1 text-xs text-muted-foreground"><Lock className="h-3 w-3" /> Solo las ve el laboratorio.</p>
      {q.error && !q.data ? (
        <p className="mt-2 text-xs text-red-700">{describeError(q.error)}</p>
      ) : !q.data ? (
        <p className="mt-2 text-xs text-muted-foreground">Cargando notas…</p>
      ) : items.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">Sin notas internas.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {items.map((n) => {
            const sev = n.tipo === 'alerta' ? severidadMeta(n.severidad) : null;
            return (
              <li key={n.id} className={cn('rounded-lg border px-3 py-2', sev && !n.resuelta ? 'border-amber-200 bg-amber-50/60' : 'bg-muted/20')}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {sev && (
                      <div className="mb-1 flex items-center gap-1.5">
                        <Badge tone={n.resuelta ? 'slate' : sev.tone}><AlertTriangle className="h-2.5 w-2.5" /> Alerta {sev.label.toLowerCase()}</Badge>
                        {n.resuelta && <Badge tone="emerald"><CheckCircle2 className="h-2.5 w-2.5" /> Resuelta</Badge>}
                      </div>
                    )}
                    <p className="whitespace-pre-line text-[12px] text-foreground">{n.texto}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{n.autor} · {fechaHora(n.creada, perms.zona)}{n.resuelta ? ` · resuelta por ${n.resuelta_por} el ${fechaHora(n.resuelta, perms.zona)}` : ''}</p>
                  </div>
                  {sev && !n.resuelta && perms.notas && (
                    <Button variant="ghost" size="sm" className="h-7 shrink-0 gap-1 px-2 text-xs text-primary" onClick={() => resolver(n)}>
                      <CheckCircle2 className="h-3 w-3" /> Resolver
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {total > items.length && <p className="mt-2 text-xs text-amber-900">Se muestran las {items.length} más recientes de {total}; las demás están en Notas internas.</p>}
      <NotaDialog open={nueva} onClose={() => setNueva(false)} entidadFija={{ entidad, id: entidadId, nombre }} opciones={opciones}
        onSaved={() => { q.reload(); onChanged?.(); }} />
      {dialog}
    </Plegable>
  );
}

const VISIBLES_EN_LINEA = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const tamano = (b) => { const n = Number(b); return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MiB` : n >= 1024 ? `${Math.round(n / 1024)} KiB` : `${n} B`; };

export async function abrirArchivo(a, ver = false) {
  try {
    if (ver && VISIBLES_EN_LINEA.has(a.media_type)) window.open(`/api/v1/archivos/${a.id}/contenido?ver=1`, '_blank', 'noopener');
    else await download(`/archivos/${a.id}/contenido`, a.nombre);
  } catch (e) {
    toast.error(describeError(e));
  }
}

export const AccionesArchivo = ({ archivo, puedeRetirar, onRetirar }) => (
  <div className="flex shrink-0 items-center gap-1">
    {VISIBLES_EN_LINEA.has(archivo.media_type) && !archivo.retirado && (
      <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs text-primary" onClick={() => abrirArchivo(archivo, true)}><Eye className="h-3 w-3" /> Ver</Button>
    )}
    {!archivo.retirado && (
      <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs text-primary" onClick={() => abrirArchivo(archivo)}><Download className="h-3 w-3" /> Descargar</Button>
    )}
    {puedeRetirar && !archivo.retirado && (
      <Button variant="ghost" size="sm" className="h-7 px-1.5 text-xs text-red-700" onClick={() => onRetirar(archivo)} aria-label={`Retirar ${archivo.nombre}`}><Trash2 className="h-3 w-3" /></Button>
    )}
  </div>
);

// Archivos de una clínica o doctor. Subir y retirar exigen dentistas.gestionar; los comerciales, permiso de economía.
export function SeccionArchivos({ entidad, entidadId, nombre, perms, opciones, onChanged, plano = false }) {
  const q = useApiQuery(`/dentistas/archivos?entidad=${entidad}&entidad_id=${entidadId}&limit=100`);
  const [subir, setSubir] = useState(false);
  const [retirar, setRetirar] = useState(null);
  const items = q.data?.items ?? [];
  const total = q.data?.filtrados ?? items.length;
  const resumen = !q.data ? null : items.length === 0 ? 'Sin archivos' : `${total} ${total === 1 ? 'archivo' : 'archivos'}`;
  return (
    <Plegable titulo="Archivos" icono={FileText} resumen={resumen} plano={plano} testId="ficha-seccion-archivos"
      acciones={perms.gestionar && (
        <button type="button" onClick={() => setSubir(true)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><Upload className="h-3 w-3" /> Subir archivo</button>
      )}>
      {q.error && !q.data ? (
        <p className="text-xs text-red-700">{describeError(q.error)}</p>
      ) : !q.data ? (
        <p className="text-xs text-muted-foreground">Cargando archivos…</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-muted-foreground">Sin archivos.</p>
      ) : (
        <div className="divide-y rounded-lg border">
          {items.map((f) => (
            <div key={f.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate font-mono text-xs text-foreground">{f.nombre}</p>
                <p className="text-xs text-muted-foreground">{f.categoria_label || 'Sin clasificar'} · {fechaHora(f.subido, perms.zona)} · {tamano(f.byte_size)} · {f.visibilidad}</p>
              </div>
              <AccionesArchivo archivo={f} puedeRetirar={perms.gestionar} onRetirar={setRetirar} />
            </div>
          ))}
        </div>
      )}
      {total > items.length && <p className="mt-2 text-xs text-amber-900">Se muestran los {items.length} más recientes de {total}; los demás están en Archivos.</p>}
      <SubirArchivoDialog open={subir} onClose={() => setSubir(false)} entidadFija={{ entidad, id: entidadId, nombre }} opciones={opciones} economia={perms.economia}
        onSaved={() => { q.reload(); onChanged?.(); }} />
      <RetirarArchivoDialog archivo={retirar} onClose={() => setRetirar(null)} onSaved={() => { q.reload(); onChanged?.(); }} />
    </Plegable>
  );
}

export { tamano };
