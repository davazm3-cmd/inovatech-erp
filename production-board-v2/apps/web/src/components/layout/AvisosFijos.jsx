import { useEffect } from 'react';
import { Pin } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { useContextosCaptura } from '@/lib/contextosCaptura';

// Avisos fijos (276, David, 2026-12-18): se quedan arriba a la derecha hasta que quien los recibe los marca leídos o los deja sin
// leer; sin leer, el recuadro se quita y el aviso sigue no leído en la campana. Hoy: «Se solicita aprobación por parte de
// Coordinación». El servidor decide qué avisos son fijos y a quién van.
export default function AvisosFijos() {
  const { data, reload } = useApiQuery('/avisos/fijos');
  const { enviarComando } = useCommand();
  const captura = useContextosCaptura();
  useEffect(() => { const t = setInterval(reload, 30000); return () => clearInterval(t); }, [reload]);
  const avisos = data?.items ?? [];
  if (!avisos.length) return null;
  const enviar = async (ruta, body) => {
    try { await enviarComando(ruta, body); reload(); } catch (e) { toast.error(describeError(e)); }
  };
  return (
    <div className="pointer-events-none fixed right-4 top-16 z-50 flex w-[min(92vw,22rem)] flex-col gap-2" data-testid="avisos-fijos">
      {avisos.map((n) => {
        const contexto = n.entity === 'orden' && n.customer_id ? captura.contextoRevision(n.customer_id) : null;
        return (
          <section key={n.id} role="alert" aria-label={n.title} data-testid="aviso-fijo"
            className="pointer-events-auto rounded-lg border border-amber-300 bg-amber-50 p-3 shadow-lg">
            <div className="flex items-start gap-2">
              <Pin className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-amber-900">{n.title}</p>
                {n.body && <p className="mt-1 whitespace-pre-line break-words text-sm text-amber-900">{n.body}</p>}
                {contexto && (
                  <a className="mt-1 inline-block text-sm font-medium text-sky-800 underline" data-testid="aviso-fijo-orden"
                    href={`/ordenes/${encodeURIComponent(n.entity_id)}?context=${encodeURIComponent(contexto)}`}>Abrir su revisión</a>
                )}
              </div>
            </div>
            <div className="mt-2 flex justify-end gap-2">
              <Button size="sm" variant="outline" data-testid="aviso-fijo-sin-leer" onClick={() => enviar('/avisos/fijos/sin-leer', { id: n.id })}>Dejar sin leer</Button>
              <Button size="sm" data-testid="aviso-fijo-leido" onClick={() => enviar('/avisos/lectura', { ids: [n.id], leido: true })}>Marcar leído</Button>
            </div>
          </section>
        );
      })}
    </div>
  );
}
