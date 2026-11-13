import { Route } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { longitudTexto } from '../../../../../shared/captura-textos.mjs';

// Ruta de cada trabajo al incorporar (bloque D, opción c; decisión de David del 2026-10-05; SPEC-02 §9.4). Por omisión va la
// ruta propuesta del catálogo. Si el laboratorio declaró rutas alternas para el producto, quien revisa puede elegir una, con
// motivo. El servidor vuelve a validar que sea una alterna vigente; sin alternas, la ruta solo se muestra.

export const pendientes = (works) => (works || []).filter((w) => !w.incorporated);
export const tieneAlternas = (works) => pendientes(works).some((w) => w.alternates?.length);
const ajustada = (w, e) => Boolean(e?.route_id) && e.route_id !== w.catalog?.route_id;

// Cada trabajo ajustado lleva motivo, y si hay ajustes todos los trabajos pendientes tienen ruta.
export function ajustesValidos(works, eleccion) {
  const ps = pendientes(works);
  if (!ps.some((w) => ajustada(w, eleccion[w.work_id]))) return true;
  return ps.every((w) => (ajustada(w, eleccion[w.work_id])
    ? Boolean(eleccion[w.work_id].reason?.trim()) && longitudTexto(eleccion[w.work_id].reason)<=500
    : w.catalog?.route_id));
}

// Cuerpo `rutas` de la API. Lleva todos los trabajos pendientes con su ruta, porque la incorporación interpreta la lista como
// el conjunto a incorporar; el motivo va solo en los ajustados. Sin ajustes no se envía nada y cada trabajo usa la propuesta.
export function rutasParaEnviar(works, eleccion) {
  const ps = pendientes(works);
  if (!ps.some((w) => ajustada(w, eleccion[w.work_id]))) return undefined;
  return ps.map((w) => {
    const e = eleccion[w.work_id];
    return ajustada(w, e) ? { work_id: w.work_id, route_id: e.route_id, reason: e.reason.trim() } : { work_id: w.work_id, route_id: w.catalog.route_id };
  });
}

// Captura (decisión de David, 2026-11-12, hallazgo 10): solo se envían los trabajos con ruta cambiada, con su motivo; los demás
// siguen con la ruta automática (PRO-57) o la propuesta del catálogo.
export function rutasAjustadas(works, eleccion) {
  const enviar = rutasParaEnviar(works, eleccion);
  return enviar?.filter((r) => r.reason);
}

export function RutasTrabajos({ works, eleccion, onChange, disabled = false }) {
  const ps = pendientes(works);
  if (!ps.length) return null;
  return (
    <div className="grid min-w-0 gap-2 rounded-lg border px-3 py-2 text-xs" data-testid="rutas-trabajos">
      <p className="flex items-center gap-1.5 font-medium"><Route className="h-3.5 w-3.5 text-primary" /> Ruta de cada trabajo</p>
      <p className="text-[11px] text-muted-foreground">
        Por omisión, la ruta propuesta del catálogo. Solo se cambia a una ruta alterna que el laboratorio declaró para el producto
        (Producción → Rutas de producción → Ruteo del catálogo), y el cambio exige motivo.
      </p>
      {ps.map((w) => {
        const e = eleccion[w.work_id] ?? {};
        const actual = e.route_id ?? w.catalog?.route_id ?? '';
        const cambio = ajustada(w, e);
        return (
          <div key={w.work_id} className="grid min-w-0 gap-1.5 border-t pt-2" data-testid="ruta-trabajo" data-trabajo={w.position}>
            <span className="break-words text-[11px] font-medium">Trabajo {w.position} · {w.display_name}</span>
            {w.alternates?.length && w.catalog ? (
              <Select disabled={disabled} value={actual} onValueChange={(v) => onChange(w.work_id, { route_id: v, reason: e.reason ?? '' })}>
                <SelectTrigger className="h-8 w-full min-w-0 text-[11px] [&>span]:truncate" aria-label={`Ruta del trabajo ${w.position}`}><SelectValue placeholder="Elige la ruta" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={w.catalog.route_id}>{w.catalog.code} · {w.catalog.name} (propuesta del catálogo)</SelectItem>
                  {w.alternates.map((a) => (
                    <SelectItem key={a.alternate_id} value={a.route_id}>
                      {a.code} · {a.name} · alterna{a.line_code !== w.catalog.line_code ? ` (línea ${a.line_label})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span className="text-[11px] text-muted-foreground">{w.catalog ? `${w.catalog.code} · ${w.catalog.name}` : 'Sin ruta asignada'}</span>
            )}
            {cambio && <div>
              <Input disabled={disabled} value={e.reason ?? ''} aria-invalid={longitudTexto(e.reason)>500} onChange={(ev) => onChange(w.work_id, { route_id: actual, reason: ev.target.value })}
                placeholder="Motivo del ajuste (obligatorio)" className="h-8 text-xs" aria-label={`Motivo del ajuste del trabajo ${w.position}`} />
              <small className={longitudTexto(e.reason)>500?'text-red-700':'text-muted-foreground'}>{longitudTexto(e.reason)} / 500 caracteres{longitudTexto(e.reason)>500?' · Acorte el motivo para guardar.':''}</small>
            </div>}
          </div>
        );
      })}
    </div>
  );
}
