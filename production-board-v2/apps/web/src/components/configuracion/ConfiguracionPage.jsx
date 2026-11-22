import ColoresCapturaView from './ColoresCapturaView';
import ConectoresMayoresView from './ConectoresMayoresView';
import PoliticasCaptura from './PoliticasCaptura';
import UrgenciaClientes from './UrgenciaClientes';
import ImportarClientes from './ImportarClientes';
import ImportarDentistas from './ImportarDentistas';
import ExocadConfiguracion from './ExocadConfiguracion';
import ExocadPruebasView from './ExocadPruebasView';
import RemovibleConceptosConfig from './RemovibleConceptosConfig';
import ConceptosCapturaConfig from './ConceptosCapturaConfig';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Lock,
  ShieldCheck,
  Search,
  RotateCcw,
  X,
  Settings2,
  Clock3,
  Info,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { PRODUCT } from '@/lib/product';
import { useSession } from '@/lib/session';
import { registrarGuardaSalida } from '@/lib/guardaSalida';
import ManualPaymentGrants from './ManualPaymentGrants';
import MiCuenta from './MiCuenta';
import { CATEGORIAS } from './estructura';
import { useVisibilidad } from './visibilidad';
import { Aviso, ConfigSection, Confirmar, SaveBar } from './shared';
import { AmbitoSection, BorradoresContext, RegistradosContext } from './Ambitos';
import { UsuariosView, RolesView } from './Usuarios';
import { SedesView, PersonalView } from './Laboratorio';
import { CatalogoView } from './Catalogos';
import { ListasPreciosView } from './Precios';
import { ChecklistView } from './Checklist';
import { EventosNotifView } from './Avisos';
import { AuditoriaView } from './Auditoria';
import { EstacionesView, LineasView } from './Estaciones';
import { TiemposView } from './Tiempos';
import { AlmacenesView } from './Almacenes';
import { PlanificadorView } from './Planificador';
import { olvidarTextoEscrito, useCambiosSinGuardar } from '@/lib/recargaSegura';

const ICONS = {
  UserRound: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/></svg>,
  Building2: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg>,
  Palette: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>,
  Users: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>,
  Network: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/></svg>,
  BookOpen: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/></svg>,
  Tags: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/></svg>,
  Workflow: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect width="8" height="8" x="3" y="3" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect width="8" height="8" x="13" y="13" rx="2"/></svg>,
  ShieldCheck: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>,
  Warehouse: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l14-7a2 2 0 0 1 2.74.83l2.07 4.14A2 2 0 0 1 22 8.35Z"/><path d="M6 18h12"/><path d="M6 14h12"/><path d="M6 10h12"/></svg>,
  Wrench: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>,
  Truck: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>,
  Coins: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/></svg>,
  BarChart3: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg>,
  Bell: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/></svg>,
  ShieldAlert: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>,
};

const VISTAS = {
  'exocad':ExocadConfiguracion,
  'exocad-pruebas':ExocadPruebasView,
  'captura-colores':ColoresCapturaView,
  'captura-conectores-mayores':ConectoresMayoresView,
  'captura-politicas':PoliticasCaptura,
  'captura-urgencia':UrgenciaClientes,
  'importar-clientes':ImportarClientes,
  'importar-dentistas':ImportarDentistas,
  'removible-clinico':RemovibleConceptosConfig,
  'conceptos-captura':ConceptosCapturaConfig,
  usuarios: UsuariosView,
  roles: RolesView,
  sedes: SedesView,
  personal: PersonalView,
  'listas-precios': ListasPreciosView,
  checklist: ChecklistView,
  'eventos-notif': EventosNotifView,
  auditoria: AuditoriaView,
  estaciones: EstacionesView,
  lineas: LineasView,
  tiempos: TiemposView,
  almacenes: AlmacenesView,
  planificador: PlanificadorView,
};

function Seccion({ section, onNavigateModule }) {
  switch (section.kind) {
    case 'ambito':
      return <AmbitoSection section={section} onNavigateModule={onNavigateModule} />;
    case 'vista': {
      if (section.view === 'mi-cuenta') return <MiCuenta embedded />;
      const Vista = VISTAS[section.view];
      return <ConfigSection section={section}><Vista onNavigateModule={onNavigateModule} /></ConfigSection>;
    }
    case 'catalogo':
      return <ConfigSection section={section}><CatalogoView clave={section.catalogKey} /></ConfigSection>;
    case 'pendiente':
      return (
        <ConfigSection section={section} meta={<span className="hidden rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 sm:inline">No disponible</span>}>
          <Aviso tono="ambar" icon={Clock3} className="mt-3">
            {section.modulo
              ? `Sin configuración en el servidor todavía: la definirá el módulo ${section.modulo}. Estos ajustes del prototipo no se pueden guardar en esta versión.`
              : 'Estas acciones no están disponibles.'}
          </Aviso>
          <ul className="my-2 space-y-1">
            {section.items.map((t) => (
              <li key={t} className="flex items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2 text-[12px] text-muted-foreground">
                <span>{t}</span><span className="text-[10px]">pendiente</span>
              </li>
            ))}
          </ul>
          {section.nota && <p className="pb-2 text-[11px] leading-relaxed text-muted-foreground">{section.nota}</p>}
        </ConfigSection>
      );
    default:
      return null;
  }
}

const ConfiguracionPage = ({ volver, onNavigateModule, quickNav }) => {
  const { can } = useSession();
  const [activeId, setActiveId] = useState('mi-cuenta');
  const [search, setSearch] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  // Categorías y secciones que la sesión puede consultar (visibilidad.js); el servidor reautoriza cada lectura y cambio.
  const vis = useVisibilidad();
  const categorias = vis.categorias;
  const gestionaTodo = can('configuracion.gestionar');
  const modifica = gestionaTodo || vis.editable;
  // Ámbitos registrados (ver RegistradosContext en Ambitos.jsx); con configuracion.leer la lista los incluye todos.
  const leeTodo = can('configuracion.leer');
  const registrados = useMemo(() => (leeTodo ? {
    cargando: !vis.ambitosListos && !vis.fallo,
    scopes: vis.ambitosListos ? new Set(vis.ambitos.map((a) => a.scope)) : null,
  } : null), [leeTodo, vis.ambitosListos, vis.ambitos, vis.fallo]);

  // Borradores de secciones versionadas de la categoría visible (ver Ambitos.jsx).
  const registro = useRef(new Map());
  const [sucios, setSucios] = useState(() => new Set());
  const [guardando, setGuardando] = useState(false);
  const borradores = useMemo(() => ({
    registrar: (scope, apiSeccion) => { registro.current.set(scope, apiSeccion); return () => { if (registro.current.get(scope) === apiSeccion) registro.current.delete(scope); }; },
    marcar: (scope, dirty) => setSucios((prev) => {
      if (prev.has(scope) === dirty) return prev;
      const n = new Set(prev);
      if (dirty) n.add(scope); else n.delete(scope);
      return n;
    }),
  }), []);

  useCambiosSinGuardar('configuracion', sucios.size > 0);
  // Cerrar o recargar la pestaña con borradores pide confirmación, como en Captura (David, 2026-11-19).
  useEffect(() => {
    if (!sucios.size) return undefined;
    const prevenir = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', prevenir);
    return () => window.removeEventListener('beforeunload', prevenir);
  }, [sucios.size]);

  // Cambios sin guardar: confirmar antes de salir de la categoría o del módulo (el prototipo los perdía en silencio).
  const [salida, setSalida] = useState(null);
  const navegar = useCallback((accion) => {
    if (sucios.size) setSalida(() => accion);
    else accion();
  }, [sucios]);
  const descartarTodo = () => { for (const scope of sucios) registro.current.get(scope)?.descartar(); };
  // Toda salida a otro módulo (barra, indicadores de arriba, atajos, «← Órdenes» y los enlaces de las secciones) pasa por
  // irA en el tablero, que consulta esta guarda: aquí no se vuelve a envolver, o al confirmar se preguntaría dos veces.
  useEffect(() => registrarGuardaSalida(navegar), [navegar]);

  useEffect(() => {
    if (quickNav && quickNav.module === 'configuracion' && quickNav.key) {
      // Una categoría que el perfil no ve cae en «Mi cuenta» (la vista se resuelve contra las categorías visibles).
      const key = CATEGORIAS.some((c) => c.id === quickNav.key) ? quickNav.key : CATEGORIAS[0].id;
      navegar(() => setActiveId(key));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);

  const categoria = useMemo(() => categorias.find((c) => c.id === activeId) || categorias[0], [categorias, activeId]);
  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio.
  const regreso = volver?.(categoria.id);

  const guardarTodo = async (motivo) => {
    const secciones = [...sucios].map((scope) => registro.current.get(scope)).filter(Boolean);
    // Primero se validan todas: con un valor por corregir no se guarda ninguna (un motivo, un cambio completo).
    const invalidas = secciones.filter((s) => !s.validar());
    if (invalidas.length) {
      toast.error('No se guardaron los cambios', { position: 'top-center', description: `Corrige los valores marcados en: ${invalidas.map((s) => s.titulo).join(', ')}.` });
      return;
    }
    setGuardando(true);
    const resultados = [];
    for (const seccion of secciones) resultados.push([seccion.titulo, await seccion.guardar(motivo)]);
    setGuardando(false);
    const ok = resultados.filter(([, r]) => r.ok);
    const fallos = resultados.filter(([, r]) => !r.ok);
    // Arriba al centro: abajo a la derecha el aviso taparía «Guardar cambios» (y al pasar el puntero sobre él no se cierra).
    if (ok.length) toast.success('Configuración guardada', { position: 'top-center', description: ok.map(([t, r]) => `${t} · revisión ${r.revision}`).join(' · ') });
    if (fallos.length) toast.error('Algunos cambios no se guardaron', { position: 'top-center', description: fallos.map(([t, r]) => `${t}: ${r.mensaje}`).join(' · ') });
  };

  // Buscador: categorías por etiqueta, descripción o título de sus secciones.
  const filteredCategorias = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return categorias;
    return categorias.filter((c) =>
      [c.label, c.description, ...c.sections.map((s) => s.title ?? '')].join(' ').toLowerCase().includes(q),
    );
  }, [search, categorias]);
  const hasResults = filteredCategorias.length > 0;

  // Elemento (no componente interno): así el buscador no se vuelve a montar ni pierde el foco al escribir.
  const sidebarNav = (
    <div className="flex h-full flex-col">
      <div className="shrink-0 border-b px-3 py-3">
        <div className="flex items-center gap-2">
          <Settings2 className="h-4 w-4 text-primary" />
          <p className="text-[13px] font-bold tracking-tight">Configuración</p>
        </div>
        <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
          Parámetros, reglas y catálogos del sistema
        </p>
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar configuración…"
            className="h-8 pl-8 text-xs"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              aria-label="Limpiar búsqueda"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-2" aria-label="Categorías de configuración">
        {vis.fallo && (
          <Aviso tono="rojo" className="mb-2">
            No se pudo determinar todo lo que puedes consultar.{' '}
            <button type="button" className="font-medium underline" onClick={vis.recargar}>Reintentar</button>
          </Aviso>
        )}
        {hasResults ? (
          <ul className="space-y-0.5">
            {filteredCategorias.map((c) => {
              const active = c.id === activeId;
              const Icon = ICONS[c.icon];
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => navegar(() => { setActiveId(c.id); setMobileNavOpen(false); })}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors',
                      active
                        ? 'bg-primary/10 font-semibold text-primary'
                        : 'text-foreground/80 hover:bg-muted hover:text-foreground',
                    )}
                  >
                    {Icon && <Icon className="h-4 w-4 shrink-0" />}
                    <span className="min-w-0 truncate">{c.label}</span>
                  </button>
                </li>
              );
            })}
            {!vis.listo && (
              <li className="flex items-center gap-2 px-2.5 py-2 text-[11px] text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando las secciones de tu perfil…
              </li>
            )}
          </ul>
        ) : (
          <div className="px-3 py-8 text-center">
            <Search className="mx-auto h-5 w-5 text-muted-foreground" />
            <p className="mt-2 text-[11px] text-muted-foreground">
              Ninguna configuración coincide con «{search}».
            </p>
            <Button variant="ghost" size="sm" className="mt-3 h-7 gap-1.5 text-[11px]" onClick={() => setSearch('')}>
              <RotateCcw className="h-3 w-3" /> Limpiar
            </Button>
          </div>
        )}
      </nav>

      <div className="shrink-0 border-t px-3 py-2.5">
        <p className="text-[10px] text-muted-foreground">{PRODUCT.name}</p>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Configuración · LAB INOVATECH</title>
        <meta
          name="description"
          content="Centro de control de LAB INOVATECH: parámetros, reglas, catálogos, permisos y preferencias que preparan y gobiernan el funcionamiento de todos los módulos del laboratorio dental."
        />
      </Helmet>

      {/* Encabezado del módulo */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          {regreso && (
            <>
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-muted-foreground" onClick={regreso.ir} data-testid="modulo-volver">
                <ArrowLeft className="h-4 w-4" /> {regreso.etiqueta}
              </Button>
              <div className="hidden h-5 w-px bg-border sm:block" />
            </>
          )}
          <div>
            <h1 className="text-base font-bold tracking-tight">Configuración</h1>
            <p className="text-[11px] text-muted-foreground">
              Cambios guardados en el servidor, versionados y auditados
            </p>
          </div>
        </div>

        {/* Permiso real de la sesión (solo presentación: el servidor autoriza cada cambio). */}
        <span className={cn(
          'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-medium',
          modifica ? 'border-primary/30 bg-primary/5 text-primary' : 'border-amber-200 bg-amber-50 text-amber-700',
        )}>
          {modifica ? <ShieldCheck className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
          {gestionaTodo ? 'Puedes modificar la configuración' : modifica ? 'Puedes modificar lo de tu área' : 'Solo lectura'}
        </span>
      </div>

      <RegistradosContext.Provider value={registrados}>
      <BorradoresContext.Provider value={borradores}>
        {/* Cuerpo: sidebar interno + contenido */}
        <div className="flex min-h-0 flex-1">
          {/* Sidebar interno de configuración (escritorio) */}
          <aside className="hidden w-64 shrink-0 border-r bg-card md:block">
            {sidebarNav}
          </aside>

          {/* Sidebar interno (móvil) */}
          {mobileNavOpen && (
            <div className="fixed inset-0 z-50 md:hidden">
              <div className="absolute inset-0 bg-black/50" onClick={() => setMobileNavOpen(false)} />
              <div className="absolute left-0 top-0 h-full w-72 bg-card shadow-lg">
                {sidebarNav}
              </div>
            </div>
          )}

          {/* Contenido principal */}
          <div className="flex min-w-0 flex-1 flex-col">
            {/* Botón para abrir sidebar en móvil */}
            <div className="flex shrink-0 items-center justify-between border-b bg-card px-4 py-2 md:hidden">
              <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setMobileNavOpen(true)}>
                <Settings2 className="h-3.5 w-3.5" /> Categorías
              </Button>
              <p className="truncate text-[12px] font-semibold text-foreground">{categoria.label}</p>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
              {/* Cabecera de categoría */}
              <div className="mb-4 max-w-3xl">
                <h2 className="text-[15px] font-bold tracking-tight text-foreground">{categoria.label}</h2>
                <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{categoria.description}</p>
              </div>

              {/* Secciones */}
              <div className="max-w-3xl space-y-3" key={categoria.id}>
                {activeId === 'usuarios' && <ManualPaymentGrants />}
                {categoria.sections.map((section) => (
                  <Seccion key={section.id} section={section} onNavigateModule={onNavigateModule} />
                ))}
              </div>

              <p className="mt-5 max-w-3xl text-[10px] text-muted-foreground">
                {PRODUCT.name}. Cada cambio se valida y autoriza en el servidor, crea una versión o una revisión nueva y queda en la auditoría.
              </p>
            </div>

            <SaveBar dirtyCount={sucios.size} saving={guardando} onSave={guardarTodo} onDiscard={descartarTodo} />
          </div>
        </div>
      </BorradoresContext.Provider>
      </RegistradosContext.Provider>

      {!modifica && (
        <div className="flex shrink-0 items-center gap-1.5 border-t bg-amber-50/60 px-4 py-2 text-[11px] text-amber-700 sm:px-6">
          <Lock className="h-3 w-3" /> Solo lectura: tu perfil puede consultar la configuración, pero no modificarla. Mi cuenta sigue disponible.
        </div>
      )}
      {modifica && !gestionaTodo && (
        <div className="flex shrink-0 items-center gap-1.5 border-t bg-slate-50 px-4 py-2 text-[11px] text-slate-600 sm:px-6">
          <Info className="h-3 w-3" /> Ves las secciones que tu perfil puede consultar; las que no puedes modificar se muestran con candado.
        </div>
      )}

      <Confirmar
        abierto={Boolean(salida)}
        titulo="Cambios sin guardar"
        descripcion={<p>Tienes cambios sin guardar en {sucios.size} {sucios.size === 1 ? 'sección' : 'secciones'}. Si sales ahora se descartarán.</p>}
        accion="Descartar y salir"
        destructiva
        onConfirmar={() => { const accion = salida; descartarTodo(); olvidarTextoEscrito(); setSalida(null); accion(); }}
        onCancelar={() => setSalida(null)}
      />
    </div>
  );
};

export default ConfiguracionPage;
