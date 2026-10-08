import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { KpiGrid, Section, VistaConsulta, AvisoSinDatos, EstadoSeccion, Tabla, money, num, fechaCorta, instante, periodoTexto } from './shared.jsx';

// Inventario / Compras. Existencias, lotes y caducidad (lecturas propias de BI desde la fase 1) y, desde la fase 2, lo
// que calcula Inventarios con su API y sus permisos: valuación (solo con inventario.costos), estado de reorden,
// órdenes de compra abiertas (permiso de compras o costos), proveedores y consumo del periodo. BI no recalcula nada de
// eso: si el módulo dueño no lo entrega, la sección dice por qué. AUD-34 (David, 2026-10-07): el total de cada OC sigue
// exigiendo el permiso de costos (`costos_visibles`); quien aprueba compras lo ve en Compras, no aquí.
const ESTADO_INV = { disponible: 'Disponible', reservado: 'Reservado', cuarentena: 'Cuarentena', caducado: 'Caducado', danado: 'Dañado', bloqueado: 'Bloqueado' };
const APTOS = ['disponible', 'reservado', 'cuarentena'];
const ESTADO_OC = { borrador: 'Borrador', enviada: 'Enviada', parcial: 'Recibida en parte' };
const ESTADO_REORDEN = { critico: 'Crítico', reorden: 'En reorden' };

// AUD-54 y AUD-65: cada enlace se muestra solo si la sesión puede abrir su pestaña: Valor exige consultar el inventario y sus
// costos; Compras, el permiso de compras, de aprobar compras o de costos; Reorden y Proveedores, consultar el inventario.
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

const InventarioCompras = ({ periodo, onDrilldown, onNavigateModule }) => {
  const consulta = useApiQuery(`/inteligencia/inventario?periodo=${periodo}`);
  return (
    <VistaConsulta consulta={consulta}>
      {(data) => {
        const max = Math.max(...data.por_almacen.map((a) => a.lotes), 1);
        return (
          <div className="flex flex-col gap-6 px-4 py-5 sm:px-6">
            <Section title="Inventario / Compras"
              description={`Existencias, valuación, reorden y compras · al corte ${instante(data.corte)} · rotación y consumo: ${periodoTexto(data.periodo)}`}>
              <KpiGrid kpis={data.kpis} onDrilldown={onDrilldown} fuentes={data.fuentes} columns={4} />
            </Section>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Section title="Valor del inventario" description="Valuación de Inventarios con su método de costeo · solo con «Pagos y costos»"
                action={<IrA onNavigateModule={onNavigateModule} modulo="inventarios" clave="valor">Ver en Inventarios</IrA>}>
                <EstadoSeccion seccion={data.valor}>
                  {(v) => (
                    <div className="space-y-3" data-seccion="valor">
                      <p className="text-[11px] text-muted-foreground">
                        Método <span className="font-medium text-foreground">{v.metodo}</span> · apto <span className="font-mono text-foreground">{money(v.totales.apto)}</span> ·
                        pérdida <span className="font-mono text-foreground">{money(v.totales.perdida)}</span> · {v.totales.posiciones_sin_costo} posición(es) sin costo
                      </p>
                      <Tabla dataTabla="valor-estado" clave={(x) => x.state} filas={v.por_estado}
                        columnas={[
                          { id: 'state', etiqueta: 'Estado', render: (x) => <span className={cn(APTOS.includes(x.state) ? 'text-foreground' : 'text-red-700')}>{ESTADO_INV[x.state] || x.state}{APTOS.includes(x.state) ? '' : ' · pérdida'}</span> },
                          { id: 'posiciones', etiqueta: 'Posiciones', num: true },
                          { id: 'valor', etiqueta: 'Valor', num: true, render: (x) => money(x.valor) },
                        ]} />
                      <Tabla dataTabla="valor-almacen" clave={(x) => x.codigo} filas={v.por_almacen} vacio="Sin almacenes con valor."
                        columnas={[
                          { id: 'almacen', etiqueta: 'Almacén' },
                          { id: 'skus', etiqueta: 'SKUs', num: true },
                          { id: 'valor', etiqueta: 'Valor', num: true, render: (x) => money(x.valor) },
                        ]} />
                    </div>
                  )}
                </EstadoSeccion>
              </Section>

              <Section title="Reorden" description="Puntos de reorden que Inventarios marca como críticos o en reorden (existencia libre + pedido frente al mínimo)"
                action={<IrA onNavigateModule={onNavigateModule} modulo="inventarios" clave="reorden">Ver reorden</IrA>}>
                <EstadoSeccion seccion={data.reorden}>
                  {(r) => (!r.configurado ? <AvisoSinDatos>Inventarios no tiene configurada su política de reorden.</AvisoSinDatos> : (
                    <div className="space-y-2" data-seccion="reorden">
                      <p className="text-[11px] text-muted-foreground">
                        {r.conteos.critico} crítico(s) · {r.conteos.reorden} en reorden · {r.conteos.ok} en orden · {r.skus_sin_punto} SKU sin punto de reorden
                      </p>
                      <Tabla dataTabla="reorden" clave={(x) => `${x.sku}-${x.almacen}`} filas={r.items} vacio="Ningún punto de reorden en alerta."
                        columnas={[
                          { id: 'material', etiqueta: 'Material', render: (x) => <><p className="font-medium">{x.material}</p><p className="font-mono text-[10px] text-muted-foreground">{x.sku} · {x.almacen}</p></> },
                          { id: 'estado', etiqueta: 'Estado', render: (x) => <span className={x.estado === 'critico' ? 'font-medium text-red-700' : 'text-amber-700'}>{ESTADO_REORDEN[x.estado] || x.estado}</span> },
                          { id: 'libre', etiqueta: 'Libre', num: true, render: (x) => `${num(x.libre)} ${x.unidad}` },
                          { id: 'minimo', etiqueta: 'Mínimo', num: true, render: (x) => num(x.minimo) },
                          { id: 'pedido', etiqueta: 'En pedido', num: true, render: (x) => num(x.pedido) },
                          { id: 'sugerido', etiqueta: 'Sugerido', num: true, render: (x) => num(x.sugerido) },
                        ]} />
                    </div>
                  ))}
                </EstadoSeccion>
              </Section>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Section title="Órdenes de compra abiertas"
                description={`Borrador, enviadas o recibidas en parte · requieren permiso de compras o «Pagos y costos»${data.costos_visibles ? '' : ' · el total solo con «Pagos y costos»'}`}
                action={<IrA onNavigateModule={onNavigateModule} modulo="inventarios" clave="compras">Ver compras</IrA>}>
                <EstadoSeccion seccion={data.compras}>
                  {(cp) => (
                    <Tabla dataTabla="compras" clave={(x) => x.folio} filas={cp.items} vacio="Sin órdenes de compra abiertas."
                      filaAttrs={(x) => ({ 'data-oc': x.folio })}
                      columnas={[
                        { id: 'folio', etiqueta: 'OC', render: (x) => <span className="whitespace-nowrap font-mono text-[11px]">{x.folio}</span> },
                        { id: 'proveedor', etiqueta: 'Proveedor' },
                        { id: 'estado', etiqueta: 'Estado', render: (x) => ESTADO_OC[x.estado] || x.estado },
                        { id: 'fecha_esperada', etiqueta: 'Esperada', render: (x) => <span className={x.vencida ? 'font-medium text-red-700' : ''}>{fechaCorta(x.fecha_esperada)}{x.vencida ? ' · vencida' : ''}</span> },
                        { id: 'lineas', etiqueta: 'Líneas recibidas', num: true, render: (x) => `${x.lineas_recibidas}/${x.lineas}` },
                        { id: 'total', etiqueta: 'Total', num: true, render: (x) => (!data.costos_visibles ? 'Restringido' : x.total == null ? '—' : money(x.total)) },
                      ]} />
                  )}
                </EstadoSeccion>
              </Section>

              <Section title="Proveedores" description="Catálogo de Inventarios: calificación, tiempo de entrega declarado y órdenes abiertas (sin evaluación de desempeño)"
                action={<IrA onNavigateModule={onNavigateModule} modulo="inventarios" clave="proveedores">Ver proveedores</IrA>}>
                <EstadoSeccion seccion={data.proveedores}>
                  {(pv) => (
                    <Tabla dataTabla="proveedores" clave={(x) => x.codigo} filas={pv.items} vacio="Sin proveedores registrados."
                      columnas={[
                        { id: 'nombre', etiqueta: 'Proveedor', render: (x) => <><p className="font-medium">{x.nombre}{x.activo ? '' : ' (inactivo)'}</p><p className="font-mono text-[10px] text-muted-foreground">{x.codigo}</p></> },
                        { id: 'calificacion', etiqueta: 'Calif.', render: (x) => x.calificacion || '—' },
                        { id: 'entrega_dias', etiqueta: 'Entrega (días)', num: true, render: (x) => (x.entrega_dias == null ? '—' : x.entrega_dias) },
                        { id: 'skus', etiqueta: 'SKUs', num: true },
                        { id: 'oc_abiertas', etiqueta: 'OC abiertas', num: true },
                      ]} />
                  )}
                </EstadoSeccion>
              </Section>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Section title="Consumo por artículo" description={`Reporte de Inventarios · consumo neto (consumo − devoluciones) · ${periodoTexto(data.periodo)}`}>
                <EstadoSeccion seccion={data.consumo}>
                  {(cs) => (
                    <Tabla dataTabla="consumo" clave={(x) => x.sku} filas={cs.items} vacio="Sin consumo registrado en el periodo."
                      columnas={[
                        { id: 'material', etiqueta: 'Material', render: (x) => <><p className="font-medium">{x.material}</p><p className="font-mono text-[10px] text-muted-foreground">{x.sku}</p></> },
                        { id: 'cantidad', etiqueta: 'Consumo neto', num: true, render: (x) => `${num(x.cantidad)} ${x.unidad}` },
                        { id: 'ordenes', etiqueta: 'Órdenes', num: true },
                        { id: 'valor', etiqueta: 'Costo', num: true, render: (x) => (cs.costos_visibles ? money(x.valor) : 'Restringido') },
                      ]} />
                  )}
                </EstadoSeccion>
              </Section>

              <Section title="Existencias por almacén" description="SKUs y lotes con saldo físico mayor que cero">
                {!data.por_almacen.length ? <AvisoSinDatos>Sin almacenes registrados.</AvisoSinDatos> : (
                  <div className="space-y-3 rounded-xl border bg-card p-4">
                    {data.por_almacen.map((a) => (
                      <div key={a.code} data-almacen={a.code}>
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="font-medium text-foreground">{a.almacen}{a.active ? '' : ' (inactivo)'}</span>
                          <span className="tabular-nums text-muted-foreground">{a.skus} SKUs · {a.lotes} lotes con existencia</span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-primary/70" style={{ width: `${(a.lotes / max) * 100}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Section>
            </div>
          </div>
        );
      }}
    </VistaConsulta>
  );
};

export default InventarioCompras;
