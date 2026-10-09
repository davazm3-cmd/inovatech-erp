import { useMemo, useState } from 'react';
import { Search, RotateCcw, Cog, ArrowRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { EQUIPO_STATUS, EQUIPO_STATUS_ORDER } from './meta';
import { useEquipos } from './datos';
import { EquipoFormSheet } from './dialogos';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import {
  EmptyState,
  StatusBadge,
  TipoBadge,
  EquipoIcon,
  Field,
} from './shared';

const Catalogo = ({ onSelect }) => {
  const { lista, tipos, sedes, puedeGestionar } = useEquipos();
  const [search, setSearch] = useState('');
  const [tipo, setTipo] = useState('all');
  const [status, setStatus] = useState('all');
  const [sede, setSede] = useState('all');
  const [alta, setAlta] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lista.filter((e) => {
      if (tipo !== 'all' && e.type_code !== tipo) return false;
      if (status !== 'all' && e.status !== status) return false;
      if (sede !== 'all' && e.site_id !== sede) return false;
      if (q) return [e.code, e.name, e.brand, e.model, e.serial_number].join(' ').toLowerCase().includes(q);
      return true;
    });
  }, [lista, search, tipo, status, sede]);

  const hasFilters = search.trim() !== '' || tipo !== 'all' || status !== 'all' || sede !== 'all';
  const clear = () => { setSearch(''); setTipo('all'); setStatus('all'); setSede('all'); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Filtros */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por código, marca, modelo o serie…"
            className="h-8 pl-8 text-xs"
          />
        </div>
        <Select value={tipo} onValueChange={setTipo}>
          <SelectTrigger className="h-8 w-[160px] text-xs" aria-label="Filtrar por tipo"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los tipos</SelectItem>
            {tipos.map((t) => <SelectItem key={t.code} value={t.code}>{t.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Filtrar por estado"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {EQUIPO_STATUS_ORDER.map((s) => <SelectItem key={s} value={s}>{EQUIPO_STATUS[s].label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={sede} onValueChange={setSede}>
          <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Filtrar por sede"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las sedes</SelectItem>
            {sedes.map((s) => <SelectItem key={s.id} value={s.id}>{s.display_name}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Limpiar
          </Button>
        )}
        {puedeGestionar && (
          <Button size="sm" className="h-8 gap-1.5" onClick={() => setAlta(true)}>
            <Plus className="h-3.5 w-3.5" /> Nuevo equipo
          </Button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Cog className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          {filtered.length} de {lista.length} equipos · selecciona uno para ver su ficha técnica, estado y mantenimiento.
        </p>
      </div>

      {lista.length === 0 ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* H-48 (AUD-19): el catálogo vacío de una instalación nueva dice que los equipos los da el laboratorio. */}
          <AvisoDatosLaboratorio className="mx-4 mt-4 sm:mx-6" testId="aviso-datos-equipos"
            mientras="no hay mantenimientos, bloqueos ni alertas de equipos que evaluar.">
            Los equipos del laboratorio (código, tipo, sede, responsable y fechas de compra o instalación) los da el laboratorio.
          </AvisoDatosLaboratorio>
          <EmptyState
            icon={Cog}
            title="Aún no hay equipos registrados"
            description={puedeGestionar ? 'Registra el primer equipo con «Nuevo equipo».' : 'Cuando se registren equipos aparecerán aquí.'}
          />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Cog}
          title="Ningún equipo coincide con los filtros"
          description="Ajusta la búsqueda o limpia los filtros para ver el catálogo completo de máquinas."
          action={<Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros</Button>}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((e) => (
              <button
                key={e.id}
                onClick={() => onSelect(e.id)}
                className="group flex flex-col rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40"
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
                    <p className="text-[11px] text-muted-foreground">{[e.brand, e.model].filter(Boolean).join(' · ') || 'Sin marca/modelo'}</p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground/40 transition-colors group-hover:text-primary" />
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <StatusBadge status={e.status} />
                  <span className="text-[11px] text-muted-foreground">{e.site_name ?? 'Sin sede'}</span>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t pt-3">
                  <Field label="Estación" value={e.station_label ?? '—'} />
                  <Field label="Próx. servicio" value={e.status === 'retirado' ? '—' : e.next_due_on ?? 'Sin plan'} />
                </dl>
              </button>
            ))}
          </div>
        </div>
      )}
      <EquipoFormSheet open={alta} onOpenChange={setAlta} equipo={null} onSaved={(r) => onSelect(r.equipment_id)} />
    </div>
  );
};

export default Catalogo;
