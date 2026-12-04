import { SEDES_ACTIVAS } from '@/lib/sedes';
import { ExternalLink, Ban, Factory, BadgeDollarSign } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { KpiGrid, Section, VistaConsulta, AvisoSinDatos, money, periodoTexto, useConsultaEconomica } from './shared.jsx';

// Ingreso cargado por sede y por línea. Es el cálculo único de ingreso (AUD-25), el mismo de Dentistas y de Finanzas: cargos del
// periodo menos notas de crédito del periodo, cada una en su fecha. Un renglón puede quedar negativo: su barra no se dibuja. Las
// canceladas antes de producción no cuentan en ningún periodo (R-194); las canceladas en producción cuentan por lo que no se acredite
// (AUD-37); lo que cobranza decide cobrar de una cancelada cuenta desde el día de la decisión (AUD-71, AUD-81, AUD-83). El margen por
// orden vive en Finanzas › Rentabilidad (SPEC-INTELIGENCIA RB-15).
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
        No cuentan en el ingreso ni en ninguna cifra de ningún periodo; aparecen aquí en el periodo en que se cancelaron.
      </p>
    </div>
    {enProduccion && (
      <div className="flex items-start gap-2 rounded-xl border bg-card px-3 py-2.5 text-[11px] text-muted-foreground" data-seccion="canceladas-produccion">
        <Factory className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>
          <span className="font-semibold text-foreground">Canceladas en producción en el periodo: {enProduccion.ordenes} orden(es) · {money(enProduccion.neto)} neto.</span>{' '}
          Cuentan como venta por lo que no se acredite: su cargo ({money(enProduccion.importe)}) en el periodo en que se emitió y cada nota de crédito
          ({money(enProduccion.notas_credito)} a la fecha) en el suyo.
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
          Es venta desde el día de la decisión y ya está en el ingreso cargado de ese periodo, aparte de las ventas normales; si se revierte, se resta desde la fecha de
          la reversión. Los periodos anteriores no cambian.
        </p>
      </div>
    )}
  </div>
);

const Rentabilidad = ({ periodo, onDrilldown, onNavigateModule, economia }) => {
  const { can } = useSession();
  // AUD-65: «Abrir Finanzas · Rentabilidad», solo a quien puede abrir esa pestaña (finanzas.leer); la economía de órdenes sola no basta.
  const irRentabilidad = onNavigateModule && puedeAbrir('finanzas', 'rentabilidad', can);
  const consulta = useConsultaEconomica(`/inteligencia/rentabilidad?periodo=${periodo}`, economia);
  return (
    <div className="flex flex-col gap-6 px-4 py-5 sm:px-6">
      <VistaConsulta consulta={consulta} restringido="Tu sesión no puede ver importes.">
        {(data) => (
          <div className="flex flex-col gap-6">
            <Section title="Rentabilidad" description={`Ingreso y margen · ${periodoTexto(data.periodo)} · ${data.periodo.comparador.etiqueta}`}>
              <KpiGrid kpis={data.kpis} onDrilldown={onDrilldown} fuentes={data.fuentes} columns={4} />
              {data.canceladas && <Canceladas canceladas={data.canceladas} enProduccion={data.canceladas_en_produccion} seCobra={data.canceladas_se_cobra} />}
              {irRentabilidad && (
                <div>
                  <Button variant="outline" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={() => onNavigateModule('finanzas', 'rentabilidad')}>
                    Ver margen por orden en Finanzas <ExternalLink className="h-3 w-3" />
                  </Button>
                </div>
              )}
            </Section>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {SEDES_ACTIVAS && (
                <Section title="Ingreso cargado por sede" description="Sede asignada a la orden al aprobarla · cargos menos notas de crédito del periodo; lo decidido «se cobra» de una cancelada va en su propio renglón">
                  {data.por_sede.length ? <Barras filas={data.por_sede} /> : <AvisoSinDatos>Sin cargos emitidos en el periodo.</AvisoSinDatos>}
                </Section>
              )}
              <Section title="Ingreso cargado por línea" description="Cada cargo y sus notas de crédito se reparten entre sus trabajos según el importe de lista al aprobar; lo decidido «se cobra» de una cancelada va en su propio renglón">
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
