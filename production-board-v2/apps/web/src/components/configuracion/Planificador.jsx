import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { CalendarClock, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { fecha as fechaLab } from '@/lib/fechas';
import { Aviso, Campo, CompactTable, Consulta, fechaHora, mensajeError } from './shared';

// Planificador de tareas periódicas (AUD-100, David, 2026-10-08; migración 076). Corre DENTRO de la API, sin cron ni servicios
// externos: lo mismo que «Evaluar y avisar» de cada módulo. Apagado de fábrica y con una frecuencia sin valor de fábrica: la pone
// el laboratorio. Cada guardado es una revisión con motivo (configuracion.gestionar); cada ejecución queda registrada y aquí se
// ven las últimas.
// AUD-122 (2026-10-08; 078): también «Órdenes sin avance» y el pronóstico semanal; cada tarea con su interruptor, apagado de fábrica
// (se guarda con el mismo motivo). AUD-121: corre a nombre de «Sistema (planificador)» y cada ejecución dice quién lo encendió; ya
// no se detiene si esa persona se desactiva.
const ESTADOS_PLANIFICADOR = {
  apagado: ['Apagado', 'border-slate-200 bg-slate-50 text-slate-600', 'No corre: los avisos salen solo con «Evaluar y avisar» en cada módulo.'],
  sin_frecuencia: ['Encendido sin frecuencia', 'border-amber-200 bg-amber-50 text-amber-800', 'No corre hasta que se indique cada cuántos minutos.'],
  sin_tareas: ['Encendido sin tareas', 'border-amber-200 bg-amber-50 text-amber-800', 'No corre hasta que se encienda al menos una tarea.'],
  sin_usuario_sistema: ['Detenido', 'border-amber-200 bg-amber-50 text-amber-800', 'Falta la cuenta «Sistema (planificador)»: se crea al actualizar el sistema.'],
  encendido: ['Encendido', 'border-emerald-200 bg-emerald-50 text-emerald-700', 'Corre una vez por ventana de la frecuencia.'],
};
const RESULTADO = {
  completa: ['Completa', 'text-emerald-700'], con_omisiones: ['Con omisiones', 'text-amber-700'], con_errores: ['Con errores', 'text-red-700'],
};
const ESTADO_TAREA = { ok: 'ok', omitida: 'omitida', error: 'error' };
// Motivo de una omisión en palabras de quien usa la pantalla; el código técnico queda en el título (al pasar el puntero).
const MOTIVO_OMISION = {
  CONFIGURACION_PENDIENTE: 'falta su configuración en este módulo',
};
// Resumen de una tarea registrada: cuántos evaluó y cuántos avisos nuevos, si registró el pronóstico, o por qué se omitió (sin
// importes: son conteos).
function resumenTarea(t, etiquetas) {
  const nombre = etiquetas[t.tarea] ?? t.tarea;
  if (t.estado !== 'ok') return `${nombre}: ${ESTADO_TAREA[t.estado] ?? t.estado}${t.codigo ? ` (${MOTIVO_OMISION[t.codigo] ?? t.codigo})` : ''}`;
  const r = t.resultado ?? {};
  if (r.registrado) {
    return r.registrado === 'si' ? `${nombre}: registrado para la semana del ${fechaLab(r.semana_inicio)}` : `${nombre}: la semana del ${fechaLab(r.semana_inicio)} ya tenía pronóstico`;
  }
  const evaluados = r.evaluados ?? r.evaluadas ?? '0';
  const avisos = r.notificados ?? r.notificadas ?? r.nuevas ?? '0';
  return `${nombre}: ${evaluados} evaluado(s), ${avisos} aviso(s) nuevo(s)`;
}
const formularioDe = (d) => ({
  encendido: d.encendido, frecuencia: d.frecuencia_minutos == null ? '' : String(d.frecuencia_minutos), motivo: '',
  tareas: Object.fromEntries(d.tareas.map((t) => [t.id, Boolean(t.encendida)])),
});

export function PlanificadorView() {
  const { session } = useSession();
  const query = useApiQuery('/configuracion/planificador');
  const { enviarComando } = useCommand();
  const [form, setForm] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const d = query.data;
  useEffect(() => {
    if (d) setForm(formularioDe(d));
  }, [d]);

  const frecuenciaValida = (f, min, max) => f === '' || (/^\d+$/.test(f) && Number(f) >= min && Number(f) <= max);
  const guardar = async () => {
    setOcupado(true);
    try {
      const r = await enviarComando('/configuracion/planificador', {
        expected_revision: d.revision, encendido: form.encendido, frecuencia_minutos: form.frecuencia === '' ? null : Number(form.frecuencia),
        tareas: form.tareas, reason: form.motivo.trim(),
      });
      toast.success('Planificador guardado', { description: ESTADOS_PLANIFICADOR[r.estado]?.[0] ?? r.estado });
    } catch (e) {
      toast.error('No se guardó el planificador', { description: e.status === 409 ? `${mensajeError(e)}. Se recargó el ajuste vigente.` : mensajeError(e) });
    } finally {
      setOcupado(false);
      query.reload();
    }
  };

  return (
    <Consulta query={query} label="Cargando el planificador…" restricted="Consultar el planificador requiere leer la configuración.">
      {(data) => {
        const f = form ?? formularioDe(data);
        const [etiqueta, clase, explicacion] = ESTADOS_PLANIFICADOR[data.estado] ?? [data.estado, '', ''];
        const etiquetas = Object.fromEntries(data.tareas.map((t) => [t.id, t.etiqueta]));
        const valida = frecuenciaValida(f.frecuencia, data.frecuencia.min, data.frecuencia.max);
        const cambio = f.encendido !== data.encendido || f.frecuencia !== (data.frecuencia_minutos == null ? '' : String(data.frecuencia_minutos))
          || data.tareas.some((t) => Boolean(f.tareas[t.id]) !== Boolean(t.encendida));
        const puedeGuardar = data.puede_gestionar && cambio && valida && f.motivo.trim().length > 0 && !ocupado;
        const ninguna = !data.tareas.some((t) => f.tareas[t.id]);
        return (
          <div className="grid gap-3 pb-3 pt-2" data-testid="planificador">
            <AvisoDatosLaboratorio testId="aviso-datos-planificador"
              mientras="el planificador no corre: cada aviso sale solo con «Evaluar y avisar» en su módulo y el pronóstico semanal se registra a mano.">
              Qué tareas corren y cada cuántos minutos lo decide el laboratorio: todas vienen apagadas.
            </AvisoDatosLaboratorio>
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <CalendarClock className="h-4 w-4 text-primary" aria-hidden="true" />
              <span className="font-medium">Estado:</span>
              <span data-testid="planificador-estado" data-estado={data.estado}
                className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${clase}`}>{etiqueta}</span>
              <span className="text-muted-foreground">{explicacion}</span>
            </div>
            <p className="text-xs text-muted-foreground" data-testid="planificador-corre-como">
              Corre dentro del propio sistema, sin servicios externos, a nombre de «{data.corre_como}»: una cuenta sin inicio de sesión ni roles que
              no aparece en Usuarios. Los avisos y su auditoría son los mismos de «Evaluar y avisar» (la bitácora dice además quién encendió el
              planificador); un aviso del mismo día no se repite.
              {data.actualizado_por && ` Última revisión (${data.revision}): ${data.actualizado_por}, ${fechaHora(data.actualizado_at, session?.laboratory_timezone)}.`}
            </p>
            <div className="grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-[auto_minmax(0,12rem)_minmax(0,1fr)] sm:items-end">
              <label className="flex min-h-[2.25rem] items-center gap-2 text-[12px] font-medium">
                <Switch checked={f.encendido} disabled={!data.puede_gestionar || ocupado} aria-label="Planificador encendido"
                  data-testid="planificador-encendido" onCheckedChange={(v) => setForm({ ...f, encendido: v })} />
                Encendido
              </label>
              <Campo label="Frecuencia (minutos)" htmlFor="planificador-frecuencia"
                hint={`Sin valor de fábrica. De ${data.frecuencia.min} a ${data.frecuencia.max} (una semana).`}
                error={valida ? null : `Un número entero de ${data.frecuencia.min} a ${data.frecuencia.max}.`}>
                <Input id="planificador-frecuencia" inputMode="numeric" value={f.frecuencia} disabled={!data.puede_gestionar || ocupado}
                  placeholder="Sin frecuencia" className="h-9 sm:h-8" data-testid="planificador-frecuencia"
                  onChange={(e) => setForm({ ...f, frecuencia: e.target.value.trim() })} />
              </Campo>
              <Campo label="Motivo del cambio" htmlFor="planificador-motivo">
                <Input id="planificador-motivo" value={f.motivo} maxLength={500} disabled={!data.puede_gestionar || ocupado}
                  className="h-9 sm:h-8" data-testid="planificador-motivo" onChange={(e) => setForm({ ...f, motivo: e.target.value })} />
              </Campo>
              <fieldset className="sm:col-span-3" data-testid="planificador-tareas">
                <legend className="pb-1 text-[12px] font-medium">Tareas (cada una con su interruptor, apagada de fábrica)</legend>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {data.tareas.map((t) => (
                    <label key={t.id} className="flex min-h-[2.25rem] items-center gap-2 text-[12px]">
                      <Switch checked={Boolean(f.tareas[t.id])} disabled={!data.puede_gestionar || ocupado} aria-label={`Tarea ${t.etiqueta}`}
                        data-testid={`planificador-tarea-${t.id}`} data-encendida={Boolean(t.encendida)}
                        onCheckedChange={(v) => setForm({ ...f, tareas: { ...f.tareas, [t.id]: v } })} />
                      {t.etiqueta}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="sm:col-span-3">
                <Button size="sm" className="h-9 gap-1.5 sm:h-8" disabled={!puedeGuardar} onClick={guardar} data-testid="planificador-guardar">
                  {ocupado && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Guardar
                </Button>
                {!data.puede_gestionar && <span className="ml-2 text-xs text-muted-foreground">Solo lectura: cambiarlo requiere gestionar la configuración.</span>}
              </div>
            </div>
            {f.encendido && f.frecuencia === '' && data.puede_gestionar && (
              <Aviso tono="ambar">Encendido sin frecuencia no corre: indica cada cuántos minutos.</Aviso>
            )}
            {f.encendido && ninguna && data.puede_gestionar && (
              <Aviso tono="ambar">Encendido sin ninguna tarea encendida no corre: enciende las que deban revisarse.</Aviso>
            )}
            <div>
              <p className="pb-1 text-[12px] font-medium">Últimas ejecuciones</p>
              <CompactTable
                rowKey={(r) => r.id}
                rows={data.ejecuciones}
                emptyText="Sin ejecuciones registradas."
                columns={[
                  { key: 'inicio', label: 'Inicio', render: (r) => <span className="whitespace-nowrap">{fechaHora(r.inicio, session?.laboratory_timezone)}</span> },
                  { key: 'estado', label: 'Resultado', render: (r) => (
                    <span data-testid="planificador-ejecucion" data-estado={r.estado} className={`font-medium ${RESULTADO[r.estado]?.[1] ?? ''}`}>
                      {RESULTADO[r.estado]?.[0] ?? r.estado}
                    </span>
                  ) },
                  { key: 'tareas', label: 'Tareas', render: (r) => (
                    <ul className="space-y-0.5">{r.tareas.map((t) => <li key={t.tarea} title={t.codigo || undefined}>{resumenTarea(t, etiquetas)}</li>)}</ul>
                  ) },
                  { key: 'frecuencia', label: 'Frecuencia', render: (r) => `${r.frecuencia_minutos} min · rev. ${r.revision}` },
                  { key: 'actor', label: 'A nombre de', render: (r) => <span data-testid="planificador-actor">{r.actor}</span> },
                  { key: 'encendido_por', label: 'Lo encendió', render: (r) => <span data-testid="planificador-encendido-por">{r.encendido_por}</span> },
                ]}
              />
            </div>
          </div>
        );
      }}
    </Consulta>
  );
}
