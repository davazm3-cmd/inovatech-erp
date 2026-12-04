import { SEDES_ACTIVAS } from '@/lib/sedes';
import { useEffect, useState } from 'react';
import { ChevronDown, ListChecks, History, ScrollText, Compass } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { EVENTO_CAMBIO, relativo } from '@/components/configuracion/shared';
import { useVisibilidad } from '@/components/configuracion/visibilidad';
import { humano, modulo } from '@/components/configuracion/Auditoria';

// Panel de Configuración (barra lateral izquierda global), solo con datos del servidor. SPEC-CONFIGURACION: sin cifras ni
// «Centro de control» (RC-01); «Navegación rápida», sus grupos y los bloques de información son plegables y las categorías
// de cada grupo van en orden alfabético (RC-02); sin «Tu acceso», «Entorno» ni pie repetido (RC-03). Cada bloque aparece
// solo si la sesión puede consultarlo; mientras carga se muestra «…», nunca una cifra inventada.
const grupos = [
  { id: 'cuenta', label: 'Cuenta y laboratorio', keys: ['mi-cuenta', 'laboratorio', 'identidad'] },
  { id: 'acceso', label: 'Acceso y relaciones', keys: ['usuarios', 'cuentas-matriz'] },
  { id: 'catalogos', label: 'Catálogos y precios', keys: ['catalogos', 'precios'] },
  { id: 'operacion', label: 'Operación', keys: ['estaciones', 'nomina-destajo', 'calidad', 'inventarios', 'equipos', 'logistica'] },
  { id: 'gobierno', label: 'Gobierno', keys: ['finanzas', 'inteligencia', 'notificaciones', 'seguridad'] },
];
const oculto = (q) => !q.path || q.error?.status === 403;

function useConsulta(path) {
  const q = useApiQuery(path);
  return { ...q, path };
}

// Bloque plegable del panel (RC-02): botón con aria-expanded; el contenido se monta solo abierto.
function Plegable({ titulo, icono: Icono, abiertoInicial = true, nivel = 'bloque', testId, children }) {
  const [abierto, setAbierto] = useState(abiertoInicial);
  const grupo = nivel === 'grupo';
  return (
    <section data-testid={testId} data-abierto={abierto ? 'si' : 'no'} className={grupo ? '' : 'rounded-lg border bg-background'}>
      <button type="button" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)}
        className={cn('flex w-full items-center gap-2 text-left', grupo
          ? 'py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground hover:text-foreground'
          : 'px-3 py-2.5 text-xs font-semibold hover:bg-muted/30')}>
        {Icono && <Icono className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate">{titulo}</span>
        <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform', abierto && 'rotate-180')} aria-hidden="true" />
      </button>
      {abierto && <div className={grupo ? 'mt-1.5' : 'px-3 pb-3 text-[11px] text-muted-foreground'}>{children}</div>}
    </section>
  );
}

const ConfiguracionSummary = ({ activeKey, onNav }) => {
  const { can } = useSession();
  const click = (key) => onNav && onNav(key);
  const vis = useVisibilidad();
  const accesos = can('configuracion.leer', 'configuracion.usuarios');
  const invitaciones = useConsulta(accesos ? '/configuracion/invitaciones?estado=pendiente' : null);
  const auditoria = useConsulta(can('auditoria.leer') ? '/configuracion/auditoria?limit=5' : null);
  // Sedes apagadas (lib/sedes.js, David 2026-12-03): sin consulta ni línea mientras el interruptor siga en false.
  const sedes = useConsulta(SEDES_ACTIVAS && can('configuracion.leer') ? '/configuracion/sedes' : null);
  const consultas = [invitaciones, auditoria, sedes];

  // Los cambios confirmados en Configuración vuelven a consultar las revisiones y la auditoría.
  useEffect(() => {
    const recargar = () => { consultas.forEach((q) => q.path && q.reload()); vis.recargar(); };
    window.addEventListener(EVENTO_CAMBIO, recargar);
    return () => window.removeEventListener(EVENTO_CAMBIO, recargar);
  });

  const categoriaDe = (scope) => vis.categorias.find((c) => c.sections.some((s) => s.scope === scope))?.id;
  const ambitos = vis.ambitos;
  const pendientes = ambitos.filter((a) => !a.configurado);
  // Secciones versionadas cambiadas más recientemente (revisión vigente, quién y cuándo).
  const recientes = ambitos.filter((a) => a.updated_at).sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 4);
  // Categorías visibles de cada grupo, en orden alfabético (RC-02).
  const gruposVisibles = grupos
    .map((g) => ({ ...g, cats: vis.categorias.filter((c) => g.keys.includes(c.id)).sort((a, b) => a.label.localeCompare(b.label, 'es', { sensitivity: 'base' })) }))
    .filter((g) => g.cats.length);

  return (
    <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4" data-testid="panel-configuracion">
      {gruposVisibles.length > 0 && (
        <Plegable titulo="Navegación rápida" icono={Compass} testId="cfg-panel-navegacion">
          <ul className="space-y-3">
            {gruposVisibles.map((g) => (
              <li key={g.label}>
                <Plegable titulo={g.label} nivel="grupo" testId={`cfg-panel-grupo-${g.id}`}>
                  <div className="flex flex-wrap gap-1.5">
                    {g.cats.map((cat) => {
                      const active = activeKey === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => click(cat.id)}
                          className={cn(
                            'rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors',
                            active
                              ? 'border-primary/50 bg-primary/10 text-primary'
                              : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground',
                          )}
                        >
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>
                </Plegable>
              </li>
            ))}
          </ul>
        </Plegable>
      )}

      {(vis.ambitosListos || !oculto(invitaciones) || !oculto(sedes)) && (
        <Plegable titulo="Estado de la configuración" icono={ListChecks} abiertoInicial={false} testId="cfg-panel-estado">
          {vis.ambitosListos && (
            <p>{`${ambitos.length - pendientes.length} de ${ambitos.length} secciones configuradas.`}</p>
          )}
          {pendientes.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {pendientes.map((a) => (
                <button key={a.scope} type="button" onClick={() => categoriaDe(a.scope) && click(categoriaDe(a.scope))}
                  className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700 hover:border-amber-400">
                  {a.titulo} · pendiente
                </button>
              ))}
            </div>
          )}
          {!oculto(sedes) && sedes.data && (
            <button type="button" onClick={() => click('laboratorio')} className="mt-1.5 block text-left hover:text-foreground">
              {(() => { const n = sedes.data.items.filter((x) => x.active).length; return n === 1 ? '1 sede activa' : `${n} sedes activas`; })()}
            </button>
          )}
          {!oculto(invitaciones) && invitaciones.data && (
            <button type="button" onClick={() => click('usuarios')} className="mt-1.5 block text-left hover:text-foreground">
              {invitaciones.data.items.length === 1 ? '1 invitación pendiente de vincular' : `${invitaciones.data.items.length} invitaciones pendientes de vincular`}
            </button>
          )}
        </Plegable>
      )}

      {recientes.length > 0 && (
        <Plegable titulo="Secciones cambiadas recientemente" icono={History} abiertoInicial={false} testId="cfg-panel-recientes">
          <ul className="space-y-1.5" aria-label="Secciones cambiadas recientemente">
            {recientes.map((a) => (
              <li key={a.scope}>
                <button type="button" onClick={() => categoriaDe(a.scope) && click(categoriaDe(a.scope))} className="block w-full text-left hover:text-foreground">
                  <span className="font-medium text-foreground/90">{a.titulo}</span>
                  <span className="ml-1 font-mono text-[10px]">rev. {a.revision}</span>
                  <span className="block text-[10px]">{a.updated_by} · {relativo(a.updated_at)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Plegable>
      )}

      {!oculto(auditoria) && (
        <Plegable titulo="Últimos cambios" icono={ScrollText} abiertoInicial={false} testId="cfg-panel-auditoria">
          {auditoria.data ? (
            auditoria.data.items.length ? (
              <ul className="space-y-1.5" aria-label="Últimos cambios de la auditoría">
                {auditoria.data.items.map((e) => (
                  <li key={e.id}>
                    <button type="button" onClick={() => click('seguridad')} className="block w-full text-left hover:text-foreground">
                      <span className="font-medium text-foreground/90">{humano(e.action)}</span>
                      <span className="ml-1 text-[10px]">· {modulo(e.module)}</span>
                      <span className="block text-[10px]">{e.actor_name} · {relativo(e.occurred_at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p>Sin cambios registrados.</p>
          ) : <p>{auditoria.error ? 'No se pudo consultar la auditoría.' : 'Consultando…'}</p>}
        </Plegable>
      )}
    </div>
  );
};

export default ConfiguracionSummary;
