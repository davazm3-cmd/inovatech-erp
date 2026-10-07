import { ExternalLink, Info, Ban } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { KpiGrid, Section, VistaConsulta, EstadoSeccion, Tabla, AvisoSinDatos, money, pct, periodoTexto, useConsultaEconomica } from './shared.jsx';

// Ingreso cargado por dimensión (real) y costo directo/margen con el cálculo de Finanzas · Rentabilidad: solo órdenes
// con costos completos (material con costo y mano de obra de destajo); lo demás se informa como cobertura, nunca se supone.
// Ingreso cargado NETO: el cálculo único de ingreso (AUD-25), el mismo de Dentistas y de Finanzas › Rentabilidad: cargos del
// periodo menos notas de crédito del periodo, cada una en su fecha. Un renglón puede quedar negativo (nota de un cargo de
// otro periodo): su barra no se dibuja. Las órdenes canceladas no cuentan en ningún periodo (R-194): se muestran aparte.
const Barras = ({ filas }) => {
  const max = Math.max(...filas.map((f) => Number(f.ingreso)), 1);
  return (
    <div className="space-y-3 rounded-xl border bg-card p-4">
      {filas.map((f) => (
        <div key={f.id} data-dimension={f.id}>
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-medium text-foreground">{f.etiqueta}</span>
            <span className="tabular-nums text-foreground">{money(f.ingreso)}</span>
          </div>
          <div className="mt-1 flex h-3 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary/70" style={{ width: `${(Math.max(0, Number(f.ingreso)) / max) * 100}%` }} />
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
            <span>Ingreso cargado{f.cargos != null ? ` · ${f.cargos} cargo(s)` : ''}{f.notas_credito ? ` · ${f.notas_credito} nota(s) de crédito` : ''}</span>
            <span>Neto de notas de crédito</span>
          </div>
        </div>
      ))}
    </div>
  );
};

// Órdenes canceladas en el periodo (fecha de su cancelación): cuántas y el importe de su cargo, fuera del ingreso (AUD-25).
const Canceladas = ({ canceladas }) => (
  <div className="flex items-start gap-2 rounded-xl border bg-card px-3 py-2.5 text-[11px] text-muted-foreground" data-seccion="canceladas">
    <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0" />
    <p>
      <span className="font-semibold text-foreground">Canceladas en el periodo: {canceladas.ordenes} orden(es) · {money(canceladas.importe)}.</span>{' '}
      Una orden cancelada no cuenta en el ingreso, la rentabilidad ni los indicadores de ningún periodo, ni su cargo ni sus notas de crédito;
      aparece aquí en el periodo de su cancelación.
    </p>
  </div>
);

const COLUMNAS_MARGEN = [
  { id: 'folio', etiqueta: 'Orden' }, { id: 'cliente', etiqueta: 'Cliente' },
  { id: 'ingreso', etiqueta: 'Ingreso', num: true, render: (f) => money(f.ingreso) },
  { id: 'material', etiqueta: 'Material', num: true, render: (f) => money(f.material) },
  { id: 'mano_obra', etiqueta: 'Mano de obra', num: true, render: (f) => money(f.mano_obra) },
  { id: 'margen', etiqueta: 'Margen', num: true, render: (f) => money(f.margen) },
  { id: 'margen_pct', etiqueta: 'Margen %', num: true, render: (f) => pct(f.margen_pct) },
];

const Rentabilidad = ({ periodo, onDrilldown, onNavigateModule, economia }) => {
  const consulta = useConsultaEconomica(`/inteligencia/rentabilidad?periodo=${periodo}`, economia);
  return (
    <div className="flex flex-col gap-6 px-4 py-5 sm:px-6">
      <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-800">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>
          <span className="font-semibold">Aclaración:</span> el margen de contribución (ingreso cargado − costo directo) <span className="font-semibold">no es utilidad neta</span>.
          No incluye gastos indirectos, impuestos ni costos fijos. No se mezcla cargado con cobrado. Información económica: solo con permiso de economía.
        </p>
      </div>
      <VistaConsulta consulta={consulta} restringido="La rentabilidad es información económica: requiere permiso de economía de órdenes o de lectura de finanzas.">
        {(data) => (
          <div className="flex flex-col gap-6">
            <Section title="Rentabilidad" description={`Margen de contribución · ${periodoTexto(data.periodo)} · ${data.periodo.comparador.etiqueta}`}>
              <KpiGrid kpis={data.kpis} onDrilldown={onDrilldown} fuentes={data.fuentes} columns={4} />
              {data.canceladas && <Canceladas canceladas={data.canceladas} />}
            </Section>
            <Section title="Costo directo y margen por orden" description="Cálculo de Finanzas · Rentabilidad sobre las órdenes del periodo con costos completos (material valorado y destajo)"
              action={onNavigateModule && (
                <Button variant="outline" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={() => onNavigateModule('finanzas', 'rentabilidad')}>
                  Abrir Finanzas · Rentabilidad <ExternalLink className="h-3 w-3" />
                </Button>
              )}>
              <EstadoSeccion seccion={data.costos}>
                {(costos) => (
                  <div className="flex flex-col gap-3" data-seccion="costos-margen">
                    <p className="text-[11px] text-muted-foreground">
                      {costos.totales.con_margen} de {costos.totales.ordenes} orden(es) con costos completos · ingreso {money(costos.totales.ingreso_con_margen)} ·
                      material {money(costos.totales.material_con_margen)} · mano de obra {money(costos.totales.mano_obra_con_margen)} · margen {money(costos.totales.margen)} ({pct(costos.totales.margen_pct)}).
                      {costos.totales.sin_consumos ? ` ${costos.totales.sin_consumos} sin consumos registrados.` : ''}
                      {costos.totales.mano_obra_pendiente ? ` ${costos.totales.mano_obra_pendiente} con destajo pendiente.` : ''}
                    </p>
                    <Tabla columnas={COLUMNAS_MARGEN} filas={costos.menor_margen} clave={(f) => f.order_id} dataTabla="menor-margen"
                      vacio="Ninguna orden del periodo tiene todavía costos completos." minWidth={640} />
                  </div>
                )}
              </EstadoSeccion>
            </Section>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Section title="Ingreso cargado por sede" description="Sede asignada a la orden al aprobarla · cargos del periodo menos notas de crédito del periodo, cada una en su fecha y sin canceladas, como el ingreso cargado">
                {data.por_sede.length ? <Barras filas={data.por_sede} /> : <AvisoSinDatos>Sin cargos emitidos en el periodo.</AvisoSinDatos>}
              </Section>
              <Section title="Ingreso cargado por línea" description="Cada cargo y sus notas de crédito se reparten entre sus trabajos según el importe de lista congelado al aprobar">
                {data.por_linea.length ? <Barras filas={data.por_linea} /> : <AvisoSinDatos>Sin cargos emitidos en el periodo.</AvisoSinDatos>}
              </Section>
            </div>
          </div>
        )}
      </VistaConsulta>
    </div>
  );
};

export default Rentabilidad;
