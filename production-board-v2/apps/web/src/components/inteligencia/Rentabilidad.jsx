import { ExternalLink, Info, Ban, Factory, Receipt, BadgeDollarSign } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { KpiGrid, Section, VistaConsulta, EstadoSeccion, Tabla, AvisoSinDatos, money, pct, periodoTexto, useConsultaEconomica } from './shared.jsx';

// Ingreso cargado por dimensión (real) y costo directo/margen con el cálculo de Finanzas · Rentabilidad: solo órdenes
// con costos completos (material con costo y mano de obra de destajo); lo demás se informa como cobertura, nunca se supone.
// Ingreso cargado NETO: el cálculo único de ingreso (AUD-25), el mismo de Dentistas y de Finanzas › Rentabilidad: cargos del
// periodo menos notas de crédito del periodo, cada una en su fecha. Un renglón puede quedar negativo (nota de un cargo de
// otro periodo): su barra no se dibuja. Las órdenes canceladas antes de producción no cuentan en ningún periodo (R-194); las
// canceladas en producción cuentan por lo que no se acredite (AUD-37). Las dos se muestran aparte, y el costo de las
// canceladas que salen de ventas, junto al costo directo (AUD-38). AUD-71: lo que cobranza decide cobrar de una cancelada antes de
// producción cuenta desde el día de la decisión (y la reversión lo resta en la suya, AUD-81): en sede y línea es su propio renglón
// (sin cargos ni notas: `decisiones`, que cuenta todos sus movimientos) y aparte, junto a las canceladas. AUD-83: el renglón también
// lleva las notas de crédito (−) y los pagos revertidos (+) posteriores a la decisión vigente, y lo dice.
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
            {f.id === 'cancelada_se_cobra'
              ? <span>Lo decidido por cobranza en el periodo{f.decisiones != null ? ` · ${f.decisiones} movimiento(s)` : ''}, menos lo revertido y lo acreditado después de la decisión, más los pagos revertidos después</span>
              : <span>Ingreso cargado{f.cargos != null ? ` · ${f.cargos} cargo(s)` : ''}{f.notas_credito ? ` · ${f.notas_credito} nota(s) de crédito` : ''}</span>}
            <span>{f.id === 'cancelada_se_cobra' ? 'Aparte de las ventas normales' : 'Neto de notas de crédito'}</span>
          </div>
        </div>
      ))}
    </div>
  );
};

// Órdenes canceladas en el periodo (fecha de su cancelación), aparte: antes de producción, cuántas y el importe de su cargo,
// fuera del ingreso (AUD-25, R-194); en producción, cuántas y su neto, dentro del ingreso (AUD-37). AUD-71 y AUD-81: lo que
// cobranza decidió cobrar en el periodo de canceladas antes de producción, menos lo revertido en él, dentro del ingreso y aparte de
// las ventas normales (fecha de cada decisión y de cada reversión). AUD-83: con las notas de crédito y los reversos de pago
// posteriores a la decisión, cada uno en su fecha.
const Canceladas = ({ canceladas, enProduccion, seCobra }) => (
  <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
    <div className="flex items-start gap-2 rounded-xl border bg-card px-3 py-2.5 text-[11px] text-muted-foreground" data-seccion="canceladas">
      <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <p>
        <span className="font-semibold text-foreground">Canceladas antes de producción en el periodo: {canceladas.ordenes} orden(es) · {money(canceladas.importe)}.</span>{' '}
        Una orden cancelada antes de producción no cuenta en el ingreso, la rentabilidad ni los indicadores de ningún periodo, ni su cargo ni sus notas de crédito;
        aparece aquí en el periodo de su cancelación.
      </p>
    </div>
    {enProduccion && (
      <div className="flex items-start gap-2 rounded-xl border bg-card px-3 py-2.5 text-[11px] text-muted-foreground" data-seccion="canceladas-produccion">
        <Factory className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>
          <span className="font-semibold text-foreground">Canceladas en producción en el periodo: {enProduccion.ordenes} orden(es) · {money(enProduccion.neto)} neto.</span>{' '}
          Cuentan como venta por lo que Finanzas no acredite: su cargo ({money(enProduccion.importe)}) en el periodo de su emisión y cada nota de crédito
          ({money(enProduccion.notas_credito)} a la fecha) en el suyo; aparecen aquí en el periodo de su cancelación.
        </p>
      </div>
    )}
    {seCobra && (seCobra.movimientos ?? seCobra.decisiones + seCobra.reversiones) > 0 && (
      <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50/50 px-3 py-2.5 text-[11px] text-muted-foreground" data-seccion="canceladas-se-cobra">
        <BadgeDollarSign className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700" />
        <p>
          <span className="font-semibold text-foreground">{seCobra.etiqueta} en el periodo: {money(seCobra.importe)} · {seCobra.decisiones} decisión(es)
            {seCobra.reversiones ? ` · ${seCobra.reversiones} reversión(es)` : ''}{seCobra.notas_credito ? ` · ${seCobra.notas_credito} nota(s) de crédito posteriores` : ''}
            {seCobra.reversos_pago ? ` · ${seCobra.reversos_pago} reverso(s) de pago posteriores` : ''}.</span>{' '}
          Lo que cobranza decidió cobrar de órdenes canceladas antes de producción es venta desde el día de la decisión y ya está en el ingreso cargado de ese periodo,
          aparte de las ventas normales; una decisión revertida lo resta desde la fecha de la reversión. Con la decisión vigente, una nota de crédito posterior resta en
          su fecha y un pago revertido después suma en la suya. Los periodos anteriores no cambian.
        </p>
      </div>
    )}
  </div>
);

// Costo de órdenes canceladas (AUD-38): material y destajo de las canceladas que no cuentan como venta, aparte del costo directo
// y del margen; cada costo en la fecha en que se conoce, y lo conocido hasta la cancelación, en la de la cancelación (AUD-57,
// AUD-70: el destajo, cuando la nómina lo calcula). Avisa lo que aún no suma (material en custodia o sin costo, destajo sin cálculo),
// como Finanzas › Rentabilidad: sin el aviso, un destajo sin calcular se leería como $0.
const CostoCanceladas = ({ c }) => (
  <div className="flex items-start gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground" data-seccion="costo-canceladas">
    <Receipt className="mt-0.5 h-3.5 w-3.5 shrink-0" />
    <p>
      <span className="font-semibold text-foreground">Costo de órdenes canceladas en el periodo: {money(c.total)} · {c.ordenes} orden(es)</span>{' '}
      (material {money(c.material)} · destajo {money(c.mano_obra)}). Es el costo conocido en el periodo de las canceladas que no cuentan como venta (antes de producción
      o sin cargo): lo conocido hasta la cancelación cuenta en el periodo de la cancelación y lo de después (el destajo, cuando la nómina lo calcula), en el suyo. No entra
      al costo directo ni al margen. La cancelada en producción con cargo lleva con su orden el costo que se conocía al cancelarse.
      {c.canceladas_antes_del_periodo?.ordenes ? ` Incluye ${money(c.canceladas_antes_del_periodo.total)} de ${c.canceladas_antes_del_periodo.ordenes} orden(es) canceladas en periodos anteriores.` : ''}
      {c.ordenes_con_material_en_custodia ? ` ${c.ordenes_con_material_en_custodia} cancelada(s) en el periodo con material entregado aún sin resolver: lo que se resuelva contará en el periodo en que se registre.` : ''}
      {c.movimientos_sin_costo ? ` ${c.movimientos_sin_costo} movimiento(s) de material sin costo conocido: no suman.` : ''}
      {c.participaciones_pendientes ? ` ${c.participaciones_pendientes} participación(es) de destajo sin cálculo de nómina: no suman.` : ''}
    </p>
  </div>
);

// AUD-70: costo posterior de órdenes canceladas en producción: lo que se registra o se conoce de una cancelada en producción después
// de su cancelación (lo entregado que se pierde, el destajo calculado después), en el periodo en que se conoce; su orden conserva el
// costo que se conocía al cancelarse y ningún periodo ya informado cambia. No entra al costo directo ni al margen.
const CostoPosterior = ({ c }) => (
  <div className="flex items-start gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground" data-seccion="costo-posterior-canceladas">
    <Factory className="mt-0.5 h-3.5 w-3.5 shrink-0" />
    <p>
      <span className="font-semibold text-foreground">Costo posterior de órdenes canceladas en producción: {money(c.total)} · {c.ordenes} orden(es)</span>{' '}
      (material {money(c.material)} · destajo {money(c.mano_obra)}). Es lo que se registró o se conoció en el periodo de órdenes canceladas en producción después de su
      cancelación: cuenta aquí, en la fecha en que se conoce. Cada orden conserva el costo que se conocía al cancelarse, así que ningún periodo ya informado cambia. No entra al
      costo directo ni al margen.
      {c.ordenes_con_material_en_custodia ? ` ${c.ordenes_con_material_en_custodia} cancelada(s) en producción en el periodo con material entregado aún sin resolver: lo que se resuelva contará en el periodo en que se registre.` : ''}
      {c.movimientos_sin_costo ? ` ${c.movimientos_sin_costo} movimiento(s) de material sin costo conocido: no suman.` : ''}
      {c.participaciones_pendientes ? ` ${c.participaciones_pendientes} participación(es) de destajo sin cálculo de nómina: no suman.` : ''}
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
  const { can } = useSession();
  // AUD-65: «Abrir Finanzas · Rentabilidad», solo a quien puede abrir esa pestaña (finanzas.leer); la economía de órdenes sola no basta.
  const irRentabilidad = onNavigateModule && puedeAbrir('finanzas', 'rentabilidad', can);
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
              {data.canceladas && <Canceladas canceladas={data.canceladas} enProduccion={data.canceladas_en_produccion} seCobra={data.canceladas_se_cobra} />}
            </Section>
            <Section title="Costo directo y margen por orden" description="Cálculo de Finanzas · Rentabilidad sobre las órdenes del periodo con costos completos (material valorado y destajo)"
              action={irRentabilidad && (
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
                    {costos.costo_canceladas?.visible && <CostoCanceladas c={costos.costo_canceladas} />}
                    {costos.costo_posterior_canceladas?.visible && <CostoPosterior c={costos.costo_posterior_canceladas} />}
                  </div>
                )}
              </EstadoSeccion>
            </Section>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Section title="Ingreso cargado por sede" description="Sede asignada a la orden al aprobarla · cargos del periodo menos notas de crédito del periodo, cada una en su fecha y sin canceladas antes de producción, como el ingreso cargado; lo decidido «se cobra» de una cancelada, en su propio renglón">
                {data.por_sede.length ? <Barras filas={data.por_sede} /> : <AvisoSinDatos>Sin cargos emitidos en el periodo.</AvisoSinDatos>}
              </Section>
              <Section title="Ingreso cargado por línea" description="Cada cargo y sus notas de crédito se reparten entre sus trabajos según el importe de lista congelado al aprobar; lo decidido «se cobra» de una cancelada, en su propio renglón">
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
