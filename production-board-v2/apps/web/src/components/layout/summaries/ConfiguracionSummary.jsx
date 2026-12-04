import { SEDES_ACTIVAS } from '@/lib/sedes';
import { useEffect } from 'react';
import { Settings2, ShieldCheck, ListChecks, Lock, History, ScrollText } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PRODUCT } from '@/lib/product';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { MetricTile, SectionLabel, InfoCard } from './shared';
import { EVENTO_CAMBIO, relativo } from '@/components/configuracion/shared';
import { useVisibilidad } from '@/components/configuracion/visibilidad';
import { humano, modulo } from '@/components/configuracion/Auditoria';

// Resumen contextual de Configuración (barra lateral izquierda global), solo con datos del servidor: usuarios y roles,
// sedes, secciones versionadas (con su revisión y quién la cambió) y los últimos cambios de la auditoría. Cada bloque
// aparece solo si la sesión puede consultarlo; mientras carga se muestra «…» y ante un error «—», nunca una cifra
// inventada. Las categorías son las que el perfil ve (visibilidad.js) y cada ficha navega a la suya.
const grupos = [
  { label: 'Cuenta y laboratorio', keys: ['mi-cuenta', 'laboratorio', 'identidad'] },
  { label: 'Acceso y relaciones', keys: ['usuarios', 'cuentas-matriz'] },
  { label: 'Catálogos y precios', keys: ['catalogos', 'precios'] },
  { label: 'Operación', keys: ['estaciones', 'nomina-destajo', 'calidad', 'inventarios', 'equipos', 'logistica'] },
  { label: 'Gobierno', keys: ['finanzas', 'inteligencia', 'notificaciones', 'seguridad'] },
];
const oculto = (q) => !q.path || q.error?.status === 403;
const valor = (q, f) => (q.data ? f(q.data) : q.error ? '—' : '…');

function useConsulta(path) {
  const q = useApiQuery(path);
  return { ...q, path };
}

const ConfiguracionSummary = ({ activeKey, onNav }) => {
  const { can } = useSession();
  const click = (key) => onNav && onNav(key);
  const vis = useVisibilidad();
  const accesos = can('configuracion.leer', 'configuracion.usuarios');
  const leer = can('configuracion.leer');
  const usuarios = useConsulta(accesos ? '/configuracion/usuarios?limit=1' : null);
  const roles = useConsulta(accesos ? '/configuracion/roles' : null);
  const sedes = useConsulta(SEDES_ACTIVAS && leer ? '/configuracion/sedes' : null);
  const invitaciones = useConsulta(accesos ? '/configuracion/invitaciones?estado=pendiente' : null);
  const auditoria = useConsulta(can('auditoria.leer') ? '/configuracion/auditoria?limit=5' : null);
  const consultas = [usuarios, roles, sedes, invitaciones, auditoria];

  // Los cambios confirmados en Configuración vuelven a consultar las cifras, las revisiones y la auditoría.
  useEffect(() => {
    const recargar = () => { consultas.forEach((q) => q.path && q.reload()); vis.recargar(); };
    window.addEventListener(EVENTO_CAMBIO, recargar);
    return () => window.removeEventListener(EVENTO_CAMBIO, recargar);
  });

  const visibles = new Set(vis.categorias.map((c) => c.id));
  const categoriaDe = (scope) => vis.categorias.find((c) => c.sections.some((s) => s.scope === scope))?.id;
  const activas = sedes.data?.items.filter((s) => s.active).length;
  const ambitos = vis.ambitos;
  const pendientes = ambitos.filter((a) => !a.configurado);
  const editables = ambitos.filter((a) => a.puede_editar).length;
  // Secciones versionadas cambiadas más recientemente (revisión vigente, quién y cuándo).
  const recientes = ambitos.filter((a) => a.updated_at).sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 4);
  const gestiona = can('configuracion.gestionar');
  const administraAccesos = can('configuracion.usuarios');

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
      <SectionLabel>Centro de control</SectionLabel>

      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Métricas de configuración">
        <MetricTile value={vis.listo ? vis.categorias.length : '…'} label={vis.categorias.length === 1 ? 'Categoría visible' : 'Categorías visibles'} tone="blue"
          active={activeKey === 'mi-cuenta'} onClick={() => click('mi-cuenta')} hint="Categorías que tu perfil puede consultar" />
        {!oculto(usuarios) && (
          <MetricTile value={valor(usuarios, (d) => d.resumen.activos)} label="Usuarios activos" tone="violet" active={activeKey === 'usuarios'} onClick={() => click('usuarios')}
            hint={usuarios.data ? `${usuarios.data.resumen.total} usuarios · ${usuarios.data.resumen.suspendidos} suspendidos` : 'Abrir usuarios'} />
        )}
        {!oculto(roles) && (
          <MetricTile value={valor(roles, (d) => d.items.length)} label="Roles" tone="teal" active={activeKey === 'usuarios'} onClick={() => click('usuarios')} hint="Abrir roles y permisos" />
        )}
        {!oculto(sedes) && (
          <MetricTile value={valor(sedes, () => activas)} label={activas === 1 ? 'Sede activa' : 'Sedes activas'} tone="slate" active={activeKey === 'laboratorio'} onClick={() => click('laboratorio')}
            hint="Abrir sedes del laboratorio" />
        )}
        {!gestiona && editables > 0 && (
          <MetricTile value={editables} label={editables === 1 ? 'Sección que puedes editar' : 'Secciones que puedes editar'} tone="amber"
            onClick={() => { const a = ambitos.find((x) => x.puede_editar); if (a && categoriaDe(a.scope)) click(categoriaDe(a.scope)); }}
            hint="Secciones versionadas que tu perfil puede modificar" />
        )}
      </div>

      <div>
        <SectionLabel>Navegación rápida</SectionLabel>
        <ul className="mt-2.5 space-y-3">
          {grupos.map((g) => {
            const keys = g.keys.filter((k) => visibles.has(k));
            if (!keys.length) return null;
            return (
              <li key={g.label}>
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{g.label}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {keys.map((k) => {
                    const cat = vis.categorias.find((c) => c.id === k);
                    const active = activeKey === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => click(k)}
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
              </li>
            );
          })}
        </ul>
      </div>

      {(vis.ambitosListos || !oculto(invitaciones)) && (
        <InfoCard icon={ListChecks} title="Estado de la configuración">
          {vis.ambitosListos && (
            <p>{`${ambitos.length - pendientes.length} de ${ambitos.length} secciones versionadas configuradas.`}</p>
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
          {!oculto(invitaciones) && invitaciones.data && (
            <button type="button" onClick={() => click('usuarios')} className="mt-1.5 block text-left hover:text-foreground">
              {invitaciones.data.items.length === 1 ? '1 invitación pendiente de vincular' : `${invitaciones.data.items.length} invitaciones pendientes de vincular`}
            </button>
          )}
        </InfoCard>
      )}

      {recientes.length > 0 && (
        <InfoCard icon={History} title="Secciones cambiadas recientemente">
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
        </InfoCard>
      )}

      {!oculto(auditoria) && (
        <InfoCard icon={ScrollText} title="Últimos cambios (auditoría)">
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
        </InfoCard>
      )}

      <InfoCard icon={gestiona || vis.editable ? ShieldCheck : Lock} title="Tu acceso">
        <p>
          {gestiona
            ? 'Puedes modificar parámetros, catálogos y reglas.'
            : vis.editable
              ? 'Puedes modificar lo de tu área; el resto lo consultas en solo lectura.'
              : 'Solo lectura: puedes consultar la configuración, pero no modificarla.'}
          {administraAccesos ? ' También administras los accesos (usuarios y roles).' : ''}
        </p>
      </InfoCard>

      <InfoCard icon={Settings2} title="Entorno">
        <p className="font-mono text-[11px]">{PRODUCT.name}</p>
      </InfoCard>

      <p className="pt-1 text-[10px] text-muted-foreground">Datos del servidor · {PRODUCT.name}</p>
    </div>
  );
};

export default ConfiguracionSummary;
