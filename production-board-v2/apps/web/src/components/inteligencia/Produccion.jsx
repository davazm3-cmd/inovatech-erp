import { useApiQuery } from '@/lib/useApi';
import { KpiGrid, Section, VistaConsulta, num, periodoTexto } from './shared.jsx';
import { EntregasYCiclo } from './Operacional.jsx';

// Producción del periodo: cifras del periodo, entregas por día, tiempo de ciclo y el embudo «Por dónde van los trabajos».
const Produccion = ({ periodo, onDrilldown, model }) => {
  const consulta = useApiQuery(`/inteligencia/produccion?periodo=${periodo}`);
  return (
    <VistaConsulta consulta={consulta}>
      {(data) => {
        const max = Math.max(...data.embudo.map((f) => Number(f.valor)), 1);
        return (
          <div className="flex flex-col gap-6 px-4 py-5 sm:px-6">
            <Section title="Producción" description={`Recibido · producido · liberado · entregado · ${periodoTexto(data.periodo)} · ${data.periodo.comparador.etiqueta}`}>
              <KpiGrid kpis={data.kpis} onDrilldown={onDrilldown} fuentes={data.fuentes} columns={4} />
            </Section>

            <EntregasYCiclo model={model} />

            <Section title="Por dónde van los trabajos" description="Cada etapa es una cifra distinta del periodo; no se suman ni se mezclan">
              <div className="space-y-2 rounded-xl border bg-card p-4">
                {data.embudo.map((f) => (
                  <div key={f.etapa}>
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-medium text-foreground">{f.etapa}</span>
                      <span className="tabular-nums text-muted-foreground">{num(f.valor)} trabajos <span className="text-muted-foreground">· {f.concepto}</span></span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary/70" style={{ width: `${(Number(f.valor) / max) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          </div>
        );
      }}
    </VistaConsulta>
  );
};

export default Produccion;
