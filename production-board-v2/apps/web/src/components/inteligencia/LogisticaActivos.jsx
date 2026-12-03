import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { KpiGrid, Section, VistaConsulta, AvisoSinDatos, EstadoSeccion, Tabla, SevBadge, pct, fechaCorta, instante, periodoTexto } from './shared.jsx';

// Logística / Activos. Entregas y fecha compromiso (Órdenes/Producción, fase 1) y, desde la fase 2: despachos, acuses,
// bultos en ruta, devoluciones y ventana de entrega con los hechos de Logística; estado, fallas, mantenimiento y
// bloqueos con la API de Equipos (su estado derivado y sus alertas, sin recalcularlos en BI).
const ESTADO_RUTA = { borrador: 'Borrador', publicada: 'Publicada', en_ruta: 'En ruta', cerrada: 'Cerrada' };
const ESTADO_EQUIPO = {
  disponible: { label: 'Disponible', tone: 'text-emerald-700' },
  mantenimiento: { label: 'En mantenimiento', tone: 'text-sky-700' },
  fallando: { label: 'Con falla', tone: 'text-red-700' },
  bloqueado: { label: 'Bloqueado', tone: 'text-red-700' },
  retirado: { label: 'Retirado', tone: 'text-muted-foreground' },
};
const NIVEL = { alta: 'critica', media: 'advertencia', baja: 'info' };
const ORIGEN = { calendario: 'Calendario', uso: 'Uso', falla: 'Falla', bloqueo: 'Bloqueo' };

// AUD-65: cada enlace se muestra solo si la sesión puede abrir su destino (Logística o Equipos y la pestaña).
const IrA = ({ onNavigateModule, modulo, clave, children }) => {
  const { can } = useSession();
  if (!onNavigateModule || !puedeAbrir(modulo, clave, can)) return null;
  return (
    <button type="button" onClick={() => onNavigateModule(modulo, clave)}
      className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline">
      {children} <ArrowRight className="h-3 w-3" />
    </button>
  );
};

const LogisticaActivos = ({ periodo, onDrilldown, resumen, onNavigateModule }) => {
  const consulta = useApiQuery(`/inteligencia/logistica?periodo=${periodo}`);
  return (
    <VistaConsulta consulta={consulta}>
      {(data) => (
        <div className="flex flex-col gap-6 px-4 py-5 sm:px-6">
          <Section title="Logística" description={`Entregas, despachos, acuses, ventana y devoluciones · ${periodoTexto(data.periodo)} · ${data.periodo.comparador.etiqueta}`}>
            <KpiGrid kpis={data.kpis} onDrilldown={onDrilldown} fuentes={data.fuentes} columns={4} />
          </Section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Section title="Rutas del periodo" description="Despachos (acuses) por ruta: bultos cargados, entregados y devueltos"
              action={<IrA onNavigateModule={onNavigateModule} modulo="logistica" clave="despacho">Ver despacho</IrA>}>
              <Tabla dataTabla="rutas" clave={(x) => x.code} filas={data.rutas} vacio="Sin rutas en el periodo."
                filaAttrs={(x) => ({ 'data-ruta': x.code })}
                columnas={[
                  { id: 'code', etiqueta: 'Ruta', render: (x) => <><p className="whitespace-nowrap font-mono text-[11px]">{x.code}</p><p className="text-[10px] text-muted-foreground">{fechaCorta(x.fecha)} · {x.mensajero || '—'}</p></> },
                  { id: 'estado', etiqueta: 'Estado', render: (x) => ESTADO_RUTA[x.estado] || x.estado },
                  { id: 'despachos', etiqueta: 'Despachos', num: true },
                  { id: 'bultos', etiqueta: 'Bultos', num: true },
                  { id: 'entregados', etiqueta: 'Entregados', num: true },
                  { id: 'devueltos', etiqueta: 'Devueltos', num: true },
                  { id: 'incidencias', etiqueta: 'Incid.', num: true },
                ]} />
            </Section>

            <Section title="Bultos en tránsito" description="Bultos «en ruta» ahora: envío, ruta, mensajero y ventana acordada"
              action={<IrA onNavigateModule={onNavigateModule} modulo="logistica" clave="flujo">Ver seguimiento</IrA>}>
              <Tabla dataTabla="bultos-en-ruta" clave={(x) => x.bulto} filas={data.bultos_en_ruta} vacio="Ningún bulto en ruta en este momento."
                filaAttrs={(x) => ({ 'data-bulto': x.bulto })}
                columnas={[
                  { id: 'bulto', etiqueta: 'Bulto', render: (x) => <><p className="font-mono text-[11px]">{x.bulto}</p><p className="text-[10px] text-muted-foreground">{x.envio} · {x.destino}</p></> },
                  { id: 'ruta', etiqueta: 'Ruta', render: (x) => <><p className="font-mono text-[11px]">{x.ruta || '—'}</p><p className="text-[10px] text-muted-foreground">{x.mensajero || '—'}</p></> },
                  { id: 'cargado_at', etiqueta: 'Cargado', render: (x) => instante(x.cargado_at) },
                  { id: 'ventana', etiqueta: 'Ventana', render: (x) => (x.ventana_fecha ? `${fechaCorta(x.ventana_fecha)} · ${x.ventana_horario || ''}` : 'Sin ventana') },
                ]} />
            </Section>
          </div>

          <Section title="Entregas a tiempo por sede" description="UP entregadas en o antes de la fecha compromiso de su orden · entregado ≠ pagado">
            {!data.por_sede.length ? <AvisoSinDatos>Sin UP entregadas en el periodo.</AvisoSinDatos> : (
              <div className="overflow-hidden rounded-xl border bg-card">
                <div className="grid grid-cols-12 gap-2 border-b bg-muted/40 px-3 py-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  <span className="col-span-5">Sede</span>
                  <span className="col-span-3 text-right">UP entregadas</span>
                  <span className="col-span-4 text-right">A tiempo</span>
                </div>
                <div className="divide-y">
                  {data.por_sede.map((s) => (
                    <div key={s.id} className="grid grid-cols-12 items-center gap-2 px-3 py-2.5 text-[12px]" data-sede={s.id}>
                      <span className="col-span-5 font-medium text-foreground">{s.etiqueta}</span>
                      <span className="col-span-3 text-right tabular-nums text-muted-foreground">{s.n}</span>
                      <div className="col-span-4 flex items-center justify-end gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-primary/70" style={{ width: `${Number(s.a_tiempo_pct ?? 0)}%` }} />
                        </div>
                        <span className="w-12 text-right tabular-nums text-muted-foreground">{pct(s.a_tiempo_pct)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {resumen && <p className="text-[10px] text-muted-foreground">La meta de entregas a tiempo vigente se configura en Producción (Cuello de botella y saturación).</p>}
          </Section>

          <Section title="Activos (Equipos)" description="Estado derivado, fallas, mantenimiento y bloqueos según Equipos · al corte"
            action={<IrA onNavigateModule={onNavigateModule} modulo="equipos" clave="atender">Ver en Equipos › Por atender</IrA>}>
            <KpiGrid kpis={data.equipos.kpis} onDrilldown={onDrilldown} fuentes={data.fuentes} columns={4} />
          </Section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Section title="Equipos por estado" description="Estado que calcula Equipos: retirado > bloqueado > con falla > en mantenimiento > disponible">
              <EstadoSeccion seccion={data.equipos.lista}>
                {(l) => (
                  <Tabla dataTabla="equipos" clave={(x) => x.codigo} filas={l.items} vacio="Sin equipos registrados."
                    filaAttrs={(x) => ({ 'data-equipo': x.codigo, 'data-estado-equipo': x.estado })}
                    columnas={[
                      { id: 'nombre', etiqueta: 'Equipo', render: (x) => <><p className="font-medium">{x.nombre}</p><p className="font-mono text-[10px] text-muted-foreground">{x.codigo} · {x.tipo}</p></> },
                      { id: 'estado', etiqueta: 'Estado', render: (x) => <span className={cn('font-medium', ESTADO_EQUIPO[x.estado]?.tone)}>{ESTADO_EQUIPO[x.estado]?.label || x.estado}</span> },
                      { id: 'estacion', etiqueta: 'Estación', render: (x) => x.estacion || '—' },
                      { id: 'proximo_mantenimiento', etiqueta: 'Próx. mantenimiento', render: (x) => fechaCorta(x.proximo_mantenimiento) },
                    ]} />
                )}
              </EstadoSeccion>
            </Section>

            <div className="flex flex-col gap-6">
              <Section title="Alertas de Equipos" description="Calendario, uso, fallas abiertas y bloqueos (calculadas por Equipos)">
                <EstadoSeccion seccion={data.equipos.alertas}>
                  {(a) => (
                    <Tabla dataTabla="alertas-equipos" clave={(x) => `${x.equipo}-${x.origen}-${x.tipo}-${x.fecha}`} filas={a.items} vacio="Sin alertas de equipos."
                      columnas={[
                        { id: 'equipo', etiqueta: 'Equipo', render: (x) => <span className="whitespace-nowrap font-mono text-[11px]">{x.equipo}</span> },
                        { id: 'nivel', etiqueta: 'Nivel', render: (x) => <SevBadge severidad={NIVEL[x.nivel] || 'info'}>{x.nivel}</SevBadge> },
                        { id: 'origen', etiqueta: 'Origen', render: (x) => ORIGEN[x.origen] || x.origen },
                        { id: 'texto', etiqueta: 'Detalle', render: (x) => <span className="text-[11px] text-muted-foreground">{x.texto}</span> },
                      ]} />
                  )}
                </EstadoSeccion>
              </Section>

              <Section title="Bloqueos vigentes" description="Según el ajuste de su estación, impiden que entren piezas (un supervisor puede forzar el paso) o solo avisan; muestran las UP en la estación afectada"
                action={<IrA onNavigateModule={onNavigateModule} modulo="equipos" clave="bloqueos">Ver bloqueos</IrA>}>
                <EstadoSeccion seccion={data.equipos.bloqueos}>
                  {(b) => (
                    <Tabla dataTabla="bloqueos" clave={(x) => x.codigo} filas={b.items} vacio="Sin bloqueos vigentes."
                      columnas={[
                        { id: 'codigo', etiqueta: 'Bloqueo', render: (x) => <><p className="whitespace-nowrap font-mono text-[11px]">{x.codigo}</p><p className="text-[10px] text-muted-foreground">{x.equipo} · {x.estacion}</p></> },
                        { id: 'desde', etiqueta: 'Desde', render: (x) => instante(x.desde) },
                        { id: 'motivo', etiqueta: 'Motivo', render: (x) => <span className="text-[11px] text-muted-foreground">{x.motivo}</span> },
                        { id: 'unidades_afectadas', etiqueta: 'UP en la estación', num: true },
                      ]} />
                  )}
                </EstadoSeccion>
              </Section>
            </div>
          </div>
        </div>
      )}
    </VistaConsulta>
  );
};

export default LogisticaActivos;
