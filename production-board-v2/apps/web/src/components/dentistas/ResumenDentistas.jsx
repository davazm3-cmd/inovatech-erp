import { useEffect, useState } from 'react';
import { BarChart3, ChevronDown, X, Building2, Stethoscope, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { todayLabel } from '@/components/layout/summaries/shared';
import { ClinicaEstadoBadge, SegmentoBadge, money } from './shared';
import { severidadMeta } from './Secciones';
import { EVENTO_CAMBIO } from './catalogos';

// Resumen de Dentistas (SPEC-DENTISTAS RD-10): sustituye la pestaña «Resumen» y el panel lateral. Se abre desde el botón
// «Resumen» con las cifras del servidor (GET /dentistas/resumen, que la página ya lee). Cada cifra lleva a su vista. Los importes
// solo llegan con permiso económico; lo por decidir va aparte del vencido (AUD-73). «Ver estados de cuenta en Finanzas» solo si la
// sesión puede abrir Finanzas › Estados de cuenta (AUD-65).
const Cifra = ({ valor, etiqueta, nota, onClick, alerta, testId }) => (
  <button type="button" onClick={onClick} data-testid={testId}
    className="rounded-xl border p-3 text-left hover:border-primary/50 hover:bg-primary/5">
    <span className={cn('block truncate font-mono text-lg font-semibold', alerta && 'text-red-700')}>{valor}</span>
    <span className="block text-xs text-muted-foreground">{etiqueta}</span>
    {nota && <span className="block text-[10px] text-muted-foreground">{nota}</span>}
  </button>
);
const Grupo = ({ titulo, children }) => (
  <section className="space-y-2">
    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</h3>
    <div className="grid grid-cols-2 gap-2" role="group" aria-label={titulo}>{children}</div>
  </section>
);

export default function ResumenDentistas({ query, perms, onElegir, onOpenClinica, onOpenDoctor, onNavigateModule }) {
  const [abierto, setAbierto] = useState(false);
  const reload = query.reload;
  // Al abrir se vuelve a leer: el resumen refleja los cambios hechos en las vistas.
  useEffect(() => { if (abierto) reload?.(); }, [abierto, reload]);
  useEffect(() => {
    const on = () => reload?.();
    window.addEventListener(EVENTO_CAMBIO, on);
    return () => window.removeEventListener(EVENTO_CAMBIO, on);
  }, [reload]);
  const m = query.data;
  const elegir = (vista, sub) => { setAbierto(false); onElegir?.(vista, sub); };
  const ficha = (abrir, id) => { setAbierto(false); abrir?.(id); };
  const eco = m?.economia;
  const riesgo = m ? [...m.riesgo.doctores.map((d) => ({ ...d, clase: 'doctor' })), ...m.riesgo.clientes.map((c) => ({ ...c, clase: 'cliente' }))] : [];

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" data-testid="abrir-resumen-dentistas"
          className={cn('h-9 shrink-0 gap-1.5 bg-card text-[13px] font-semibold', abierto && 'border-primary/50 bg-primary/5 text-primary')}>
          <BarChart3 className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Resumen</span>
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', abierto && 'rotate-180')} aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Resumen de Dentistas" data-testid="resumen-dentistas"
        className="max-h-[80vh] w-[min(34rem,calc(100vw-2rem))] space-y-4 overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-[15px] font-semibold">Resumen de Dentistas</p>
            <p className="text-xs capitalize text-muted-foreground">{todayLabel()}</p>
          </div>
          <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar resumen"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!m ? (
          <p className="text-[13px] text-muted-foreground" role="status">
            {query.error ? (query.error.status === 403 ? 'Tu perfil no puede ver el resumen de Dentistas.' : 'No se pudo cargar el resumen.') : 'Cargando resumen…'}
          </p>
        ) : (
          <>
            <Grupo titulo="Clínicas">
              <Cifra valor={m.clinicas.total} etiqueta="Clínicas registradas" nota={`${m.clinicas.por_estado.activo.n} activas`} onClick={() => elegir('clinicas')} testId="dent-resumen-clinicas" />
              <Cifra valor={m.clinicas.por_estado.prospecto.n} etiqueta="Prospectos" onClick={() => elegir('clinicas')} />
              <Cifra valor={m.clinicas.por_estado.suspendido.n} etiqueta="Suspendidas" alerta={m.clinicas.por_estado.suspendido.n > 0} onClick={() => elegir('clinicas')} />
              {m.laboratorios > 0 && <Cifra valor={m.laboratorios} etiqueta="Laboratorios" nota="Cliente sin portal" onClick={() => elegir('clinicas')} />}
            </Grupo>

            <Grupo titulo="Doctores y órdenes">
              <Cifra valor={m.doctores.total} etiqueta="Doctores registrados" nota={`${m.doctores.en_clinicas_activas} en clínicas activas · ${m.doctores.independientes} independientes`}
                onClick={() => elegir('doctores')} testId="dent-resumen-doctores" />
              <Cifra valor={m.doctores.en_riesgo} etiqueta="Doctores en riesgo" alerta={m.doctores.en_riesgo > 0} onClick={() => elegir('doctores')} />
              <Cifra valor={m.ordenes.activas} etiqueta="Órdenes activas" nota={`${m.ordenes.activas_clinicas} de clínicas · ${m.ordenes.activas_independientes} de independientes`}
                onClick={() => elegir('historial')} />
              <Cifra valor={m.conteos.alertas_abiertas} etiqueta="Alertas abiertas" alerta={m.conteos.alertas_abiertas > 0} onClick={() => elegir('notas')} testId="dent-resumen-alertas" />
            </Grupo>

            {eco?.visible && (
              <section className="space-y-2" data-testid="dent-resumen-dinero">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Dinero</h3>
                <div className="grid grid-cols-2 gap-2">
                  {/* AUD-25: cargos y notas de crédito del año, cada uno en su fecha. AUD-37: las canceladas del año se nombran aparte: las de
                      antes de producción quedan fuera del facturado y las de en producción dentro, por su neto. */}
                  <div className="rounded-xl border p-3" data-testid="dent-resumen-facturado">
                    <span className="block truncate font-mono text-lg font-semibold">{money(eco.facturado_anio)}</span>
                    <span className="block text-xs text-muted-foreground">Facturado en el año</span>
                    <span className="block text-[10px] text-muted-foreground">Cargos menos notas de crédito, cada uno en su fecha</span>
                    <span className="block text-[10px] text-muted-foreground">Fuera: {eco.canceladas_anio.ordenes} cancelada(s) antes de producción, {money(eco.canceladas_anio.importe)}</span>
                    <span className="block text-[10px] text-muted-foreground">Dentro: {eco.canceladas_en_produccion_anio.ordenes} cancelada(s) en producción, {money(eco.canceladas_en_produccion_anio.neto)} neto</span>
                  </div>
                  <div className="rounded-xl border p-3">
                    <span className={cn('block truncate font-mono text-lg font-semibold', Number(eco.vencido) > 0 && 'text-orange-700')}>{money(eco.saldo)}</span>
                    <span className="block text-xs text-muted-foreground">Saldo por cobrar</span>
                    <span className="block text-[10px] text-muted-foreground">Vencido {money(eco.vencido)}</span>
                    {/* AUD-73: lo por decidir no es vencido; su parte vencida va aparte, como en Finanzas. */}
                    {eco.vencido_por_decidir?.cargos > 0 && (
                      <span className="block text-[10px] text-amber-800" data-testid="dentistas-summary-por-decidir">
                        Aparte, {eco.vencido_por_decidir.etiqueta.toLowerCase()}: {money(eco.vencido_por_decidir.monto)} vencido
                      </span>
                    )}
                  </div>
                </div>
                {perms.finanzas && (
                  <button type="button" onClick={() => { setAbierto(false); onNavigateModule?.('finanzas', 'estados'); }} data-testid="dent-resumen-ir-finanzas"
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline">
                    Ver estados de cuenta en Finanzas <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </section>
            )}

            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">En riesgo o con alertas abiertas</h3>
              {riesgo.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">Sin doctores en riesgo ni alertas abiertas.</p>
              ) : (
                <div className="divide-y rounded-xl border">
                  {riesgo.map((e) => (
                    <button key={`${e.clase}-${e.id}`} type="button" onClick={() => ficha(e.clase === 'doctor' ? onOpenDoctor : onOpenClinica, e.id)}
                      className="block w-full px-3 py-2.5 text-left hover:bg-muted/30">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-[13px] font-medium">
                          {e.clase === 'doctor' ? <Stethoscope className="mr-1 inline h-3.5 w-3.5 text-violet-600" /> : <Building2 className="mr-1 inline h-3.5 w-3.5 text-sky-700" />}
                          {e.nombre}
                        </p>
                        {e.clase === 'doctor' ? <SegmentoBadge segmento={e.segmento} /> : <ClinicaEstadoBadge estado={e.estado} />}
                      </div>
                      <ul className="mt-1 space-y-0.5">
                        {e.alertas.map((a) => (
                          <li key={a.id} className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                            <span className={cn('mt-1 h-1.5 w-1.5 shrink-0 rounded-full', severidadMeta(a.severidad).dot)} /><span>{a.texto}</span>
                          </li>
                        ))}
                        {e.alertas.length === 0 && <li className="text-[11px] text-muted-foreground">Clasificado «en riesgo», sin alertas abiertas.</li>}
                      </ul>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
