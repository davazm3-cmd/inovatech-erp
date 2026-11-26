import { useState } from 'react';
import { salirConGuarda } from '@/lib/guardaSalida';
import { Route as RouteIcon, Workflow, GitBranch, Gauge, ClipboardList, MapPin, Package, FlaskConical } from 'lucide-react';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import RutasLista from './rutas/RutasLista';
import EditorRuta from './rutas/EditorRuta';
import VersionesRuta from './rutas/VersionesRuta';
import EstacionesLineas from './rutas/EstacionesLineas';
import RuteoCatalogo from './rutas/RuteoCatalogo';
import RecetasCatalogo from './rutas/RecetasCatalogo';
import SupervisionRutas from './rutas/SupervisionRutas';
import DetallePartida from './rutas/DetallePartida';
import { estadoConsulta, usePermisosRutas } from './rutas/comun';

// Rutas de producción, estaciones y líneas. Todo se lee y se escribe con el API (/api/v1/produccion/{rutas,estaciones,
// lineas,ruteo}); la autorización es del servidor (produccion.leer para leer, produccion.configurar para editar). Los
// «estados simulados» y el perfil de demostración del prototipo se retiraron: los estados de carga, error, vacío y sin
// permiso son los reales de cada consulta.
//  - `canInspect` (perfil simulado de Producción) ya no controla nada aquí; se conserva en la firma por compatibilidad.
//  - `model` (modelo de flujo de Producción) alimenta la Supervisión; `onOpenInventarios` abre Inventarios.
const SUB_TABS = [
  { id: 'rutas', label: 'Rutas', icon: RouteIcon },
  { id: 'editor', label: 'Editor de rutas', icon: Workflow },
  { id: 'versiones', label: 'Versiones', icon: GitBranch },
  { id: 'estaciones', label: 'Estaciones y líneas', icon: MapPin },
  { id: 'ruteo', label: 'Ruteo del catálogo', icon: Package },
  { id: 'recetas', label: 'Recetas', icon: FlaskConical },
  { id: 'supervision', label: 'Supervisión de trabajo en proceso', icon: Gauge },
  { id: 'detalle', label: 'Detalle de partida', icon: ClipboardList },
];

const RutasProduccion = ({ canInspect, onOpenInventarios, model }) => {
  const { puedeEditar } = usePermisosRutas();
  const [sub, setSub] = useState('rutas');
  const [editId, setEditId] = useState(null); // ruta abierta en el editor desde el listado
  const [nuevaId, setNuevaId] = useState(null); // ruta creada desde «Editor de rutas»
  const [versionId, setVersionId] = useState(null); // ruta seleccionada en Versiones
  const rutas = useApiQuery('/produccion/rutas');

  // Todo lo que cierra el editor pasa por la guarda de la regla única (lib/guardaSalida.js): con cambios sin guardar pregunta.
  const irA = (id) => salirConGuarda(() => { setSub(id); setEditId(null); setNuevaId(null); });
  const abrirEditor = (routeId) => { setSub('rutas'); setEditId(routeId); };
  const abrirVersiones = (routeId) => salirConGuarda(() => { setVersionId(routeId); setSub('versiones'); setEditId(null); });

  const necesitaRutas = ['rutas', 'editor', 'versiones'].includes(sub);
  const estado = necesitaRutas
    ? estadoConsulta(rutas, { cargando: 'Cargando rutas de producción…', restringido: 'Tu perfil no tiene permiso para ver ni editar rutas de producción. Solicita el acceso al responsable del laboratorio.' })
    : null;
  const data = rutas.data;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Sub-navegación interna de Rutas */}
      <div className="no-scrollbar flex shrink-0 items-center gap-0.5 overflow-x-auto border-b bg-card px-3 sm:px-5" role="tablist" aria-label="Rutas de producción">
        {SUB_TABS.map((t) => {
          const active = t.id === sub;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={active}
              onClick={() => irA(t.id)}
              className={cn(
                'relative flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[12px] font-medium transition-colors',
                active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <t.icon className="h-3.5 w-3.5" strokeWidth={1.9} />
              {t.label}
              {active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-t-full bg-primary" />}
            </button>
          );
        })}
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        {estado || (
          <>
            {sub === 'rutas' && (editId
              ? <EditorRuta key={editId} routeId={editId} lines={data.lines} puedeEditar={puedeEditar} onBack={() => salirConGuarda(() => setEditId(null))}
                  onCreated={setEditId} onVersiones={abrirVersiones} onChanged={rutas.reload} />
              : <RutasLista data={data} reload={rutas.reload} puedeEditar={puedeEditar} onEdit={(r) => setEditId(r.id)} onNueva={() => irA('editor')} />)}
            {sub === 'editor' && (puedeEditar || nuevaId
              ? <EditorRuta key={nuevaId ?? 'nueva'} routeId={nuevaId} lines={data.lines} puedeEditar={puedeEditar}
                  onBack={() => irA('rutas')} onCreated={setNuevaId} onVersiones={abrirVersiones} onChanged={rutas.reload} />
              : (
                <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
                  <p className="text-sm font-semibold">Crear rutas requiere el permiso «produccion.configurar»</p>
                  <p className="mt-1 max-w-sm text-xs text-muted-foreground">Puedes consultar cada ruta desde el listado («Ver ruta») y sus versiones en «Versiones».</p>
                </div>
              ))}
            {sub === 'versiones' && (
              <VersionesRuta routes={data.routes} routeId={versionId} onSelect={setVersionId} onEditar={abrirEditor} onChanged={rutas.reload} />
            )}
          </>
        )}
        {sub === 'estaciones' && <EstacionesLineas onChanged={rutas.reload} />}
        {sub === 'ruteo' && <RuteoCatalogo onChanged={rutas.reload} />}
        {sub === 'recetas' && <RecetasCatalogo />}
        {sub === 'supervision' && <SupervisionRutas model={model} />}
        {sub === 'detalle' && <DetallePartida onOpenInventarios={onOpenInventarios} />}
      </div>
    </div>
  );
};

export default RutasProduccion;
