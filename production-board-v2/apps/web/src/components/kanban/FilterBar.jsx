import { Search, SlidersHorizontal } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { PRIORITIES, PRIORITY_ORDER, CATEGORY_TABS } from '@/lib/orderConfig';
import { cn } from '@/lib/utils';

// Filtros del Tablero de flujo (SPEC-PRODUCCION RP-11): búsqueda, Tipo, Prioridad y, en `children`, el compromiso en segmentos
// y la línea «Mostrando N de M». «Más filtros» lleva los que ya existían: dentista, clínica e ingresadas hoy.
const Etiquetado = ({ etiqueta, children }) => (
  <div className="flex items-center gap-1.5">
    <span className="text-[12px] font-medium text-muted-foreground">{etiqueta}</span>
    {children}
  </div>
);

const FilterBar = ({
  search,
  onSearchChange,
  priority,
  onPriorityChange,
  category,
  onCategoryChange,
  doctor,
  onDoctorChange,
  doctors,
  clinica = 'all',
  onClinicaChange,
  clinicas = [],
  onlyToday,
  onOnlyTodayChange,
  onClearAdvanced,
  children,
}) => {
  const advancedCount = (doctor !== 'all' ? 1 : 0) + (clinica !== 'all' ? 1 : 0) + (onlyToday ? 1 : 0);

  return (
    <div className="shrink-0 border-b bg-background px-4 py-2 sm:px-6">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => onSearchChange(e.target.value)} placeholder="Buscar UP, orden, paciente o dentista…"
            aria-label="Buscar en el tablero" className="h-9 bg-card pl-9 text-[13px]" />
        </div>

        <Etiquetado etiqueta="Tipo:">
          <Select value={category} onValueChange={onCategoryChange}>
            <SelectTrigger className="h-9 w-36 bg-card text-[13px]" aria-label="Tipo"><SelectValue /></SelectTrigger>
            <SelectContent>
              {CATEGORY_TABS.map((t) => <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </Etiquetado>

        <Etiquetado etiqueta="Prioridad:">
          <Select value={priority} onValueChange={onPriorityChange}>
            <SelectTrigger className="h-9 w-28 bg-card text-[13px]" aria-label="Prioridad"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Toda</SelectItem>
              {PRIORITY_ORDER.map((p) => (
                <SelectItem key={p} value={p}>
                  <span className="flex items-center gap-2"><span className={cn('h-2 w-2 rounded-full', PRIORITIES[p].dot)} />{PRIORITIES[p].label}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Etiquetado>

        {children}

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className="h-9 gap-2 bg-card text-[13px]">
              <SlidersHorizontal className="h-4 w-4" />
              Más filtros
              {advancedCount > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">{advancedCount}</span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80">
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="doctor-filter" className="text-xs">Dentista responsable</Label>
                <Select value={doctor} onValueChange={onDoctorChange}>
                  <SelectTrigger id="doctor-filter" className="bg-card"><SelectValue placeholder="Todos los dentistas" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos los dentistas</SelectItem>
                    {doctors.map((d) => (
                      <SelectItem key={typeof d === 'string' ? d : d.id} value={typeof d === 'string' ? d : d.id}>{typeof d === 'string' ? d : d.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {onClinicaChange && clinicas.length > 0 && (
                <div className="space-y-2">
                  <Label htmlFor="clinica-filter" className="text-xs">Clínica / origen</Label>
                  <Select value={clinica} onValueChange={onClinicaChange}>
                    <SelectTrigger id="clinica-filter" className="bg-card"><SelectValue placeholder="Todas las clínicas" /></SelectTrigger>
                    <SelectContent>
                      {clinicas.map((c) => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <p className="text-xs font-medium">Ingresadas hoy</p>
                <Switch checked={onlyToday} onCheckedChange={onOnlyTodayChange} aria-label="Ingresadas hoy" />
              </div>
              <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={onClearAdvanced}>Limpiar estos filtros</Button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
};

export default FilterBar;
