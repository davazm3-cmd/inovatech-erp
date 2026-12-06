import { SEDES_ACTIVAS } from '@/lib/sedes';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useDireccion } from '@/lib/useRegistro';
import { Search, RotateCcw, Cog, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { EQUIPO_STATUS, EQUIPO_STATUS_ORDER } from './meta';
import { useEquipos } from './datos';
import { EquipoFormSheet } from './dialogos';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { EmptyState, StatusBadge, TipoBadge, EquipoIcon } from './shared';
import { fecha as fechaLab } from '@/lib/fechas';

// Filtro con nombre visible: «Tipo: Todos». Los filtros con una sola opción no se muestran.
const FiltroNombrado = ({ nombre, value, onChange, todos, children }) => (
  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
    <span>{nombre}</span>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-9 w-[160px] text-xs" aria-label={`Filtrar por ${nombre.toLowerCase()}`}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{todos}</SelectItem>
        {children}
      </SelectContent>
    </Select>
  </label>
);

const Catalogo = ({ onOpenFicha }) => {
  const { lista, tipos, sedes, puedeGestionar } = useEquipos();
  const { parametros, escribir } = useDireccion();
  const escribirRef = useRef(escribir);
  escribirRef.current = escribir;
  const [search, setSearchLocal] = useState(parametros.q ?? '');
  const setSearch = useCallback((v) => { setSearchLocal(v); escribirRef.current({ q: v.trim() || null }); }, []);
  const [tipo, setTipo] = useState('all');
  const [status, setStatus] = useState('all');
  const [sede, setSede] = useState('all');
  const [alta, setAlta] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const coinciden = lista.filter((e) => {
      if (tipo !== 'all' && e.type_code !== tipo) return false;
      if (status !== 'all' && e.status !== status) return false;
      if (sede !== 'all' && e.site_id !== sede) return false;
      if (q) return [e.code, e.name, e.brand, e.model, e.serial_number].join(' ').toLowerCase().includes(q);
      return true;
    });
    // Los equipos dados de baja van al final (el orden previo se conserva dentro de cada grupo).
    return [...coinciden.filter((e) => e.status !== 'retirado'), ...coinciden.filter((e) => e.status === 'retirado')];
  }, [lista, search, tipo, status, sede]);

  const hasFilters = search.trim() !== '' || tipo !== 'all' || status !== 'all' || sede !== 'all';
  const clear = () => { setSearch(''); setTipo('all'); setStatus('all'); setSede('all'); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por código, nombre, marca o serie…"
            aria-label="Buscar equipos"
            className="h-9 pl-8 text-xs"
          />
        </div>
        <FiltroNombrado nombre="Tipo" value={tipo} onChange={setTipo} todos="Todos">
          {tipos.map((t) => <SelectItem key={t.code} value={t.code}>{t.label}</SelectItem>)}
        </FiltroNombrado>
        <FiltroNombrado nombre="Estado" value={status} onChange={setStatus} todos="Todos">
          {EQUIPO_STATUS_ORDER.map((s) => <SelectItem key={s} value={s}>{EQUIPO_STATUS[s].label}</SelectItem>)}
        </FiltroNombrado>
        {SEDES_ACTIVAS && sedes.length > 1 && (
          <FiltroNombrado nombre="Sede" value={sede} onChange={setSede} todos="Todas">
            {sedes.map((s) => <SelectItem key={s.id} value={s.id}>{s.display_name}</SelectItem>)}
          </FiltroNombrado>
        )}
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-9 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Quitar filtros
          </Button>
        )}
        {puedeGestionar && (
          <Button size="sm" className="ml-auto h-9 gap-1.5" onClick={() => setAlta(true)}>
            <Plus className="h-3.5 w-3.5" /> Nuevo equipo
          </Button>
        )}
      </div>

      {lista.length === 0 ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* H-48 (AUD-19): el catálogo vacío de una instalación nueva dice que los equipos los da el laboratorio. */}
          <AvisoDatosLaboratorio className="mx-4 mt-4 sm:mx-6" testId="aviso-datos-equipos"
            mientras="no hay mantenimientos, bloqueos ni alertas de equipos que evaluar.">
            Los equipos del laboratorio (código, tipo, {SEDES_ACTIVAS ? 'sede, ' : ''}responsable y fechas de compra o instalación) los da el laboratorio.
          </AvisoDatosLaboratorio>
          <EmptyState
            icon={Cog}
            title="Aún no hay equipos registrados"
            description={puedeGestionar ? 'Registra el primer equipo con «Nuevo equipo».' : 'Cuando se registren equipos aparecerán aquí.'}
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          <p className="mb-3 text-[11px] text-muted-foreground">Mostrando {filtered.length} de {lista.length}</p>
          {filtered.length === 0 ? (
            <EmptyState
              icon={Cog}
              title="Ningún equipo coincide"
              description="Cambia la búsqueda o quita los filtros."
              action={<Button variant="outline" size="sm" className="mt-4 h-9 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button>}
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => onOpenFicha(e.id)}
                  className={cn('flex flex-col rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40', e.status === 'retirado' && 'opacity-60')}
                  aria-label={`Abrir ficha de ${e.code}`}
                >
                  <div className="flex items-start gap-3">
                    <EquipoIcon tipo={e.type_code} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-muted-foreground">{e.code}</span>
                        <TipoBadge tipo={e.type_code} />
                      </div>
                      <p className="mt-1 line-clamp-1 text-[13px] font-semibold text-foreground">{e.name}</p>
                      <p className="text-[11px] text-muted-foreground">{[e.brand, e.model].filter(Boolean).join(' · ') || 'Sin marca ni modelo'}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <StatusBadge status={e.status} />
                    <span className="text-[11px] text-muted-foreground">
                      {e.status === 'retirado' ? 'Dado de baja' : `Próximo servicio: ${e.next_due_on ? fechaLab(e.next_due_on) : 'sin plan'}`}
                    </span>
                  </div>
                  {e.station_label && <p className="mt-2 text-[11px] text-muted-foreground">Estación: {e.station_label}</p>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <EquipoFormSheet open={alta} onOpenChange={setAlta} equipo={null} onSaved={(r) => onOpenFicha(r.equipment_id)} />
    </div>
  );
};

export default Catalogo;
