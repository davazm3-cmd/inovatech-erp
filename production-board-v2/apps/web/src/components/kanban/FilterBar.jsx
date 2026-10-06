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
  onlyUrgent,
  onOnlyUrgentChange,
  onlyToday,
  onOnlyTodayChange,
  onClearAdvanced,
  dense = false,
  children,
}) => {
  const advancedCount =
    (doctor !== 'all' ? 1 : 0) +
    (clinica !== 'all' ? 1 : 0) +
    (onlyUrgent ? 1 : 0) +
    (onlyToday ? 1 : 0);

  return (
    <div className={cn('shrink-0 border-b bg-background px-4 sm:px-6', dense ? 'py-1.5' : 'py-3.5')}>
      <div className={cn('flex flex-wrap items-center', dense ? 'gap-2' : 'gap-2.5')}>
        <div className={cn('flex items-center rounded-lg border bg-card', dense ? 'p-0.5' : 'p-1')}>
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onCategoryChange(tab.id)}
              className={cn(
                'rounded-md px-3 text-xs font-medium transition-colors',
                dense ? 'py-1' : 'py-1.5',
                category === tab.id
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className={cn('relative w-full', dense ? 'sm:w-56' : 'sm:w-72')}>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar orden, paciente o dentista…"
            className={cn('bg-card pl-9', dense ? 'h-8 text-xs' : 'h-9')}
          />
        </div>

        <Select value={priority} onValueChange={onPriorityChange}>
          <SelectTrigger className={cn('w-full bg-card', dense ? 'h-8 text-xs sm:w-36' : 'sm:w-40')}>
            <SelectValue placeholder="Prioridad" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toda prioridad</SelectItem>
            {PRIORITY_ORDER.map((p) => (
              <SelectItem key={p} value={p}>
                <span className="flex items-center gap-2">
                  <span className={cn('h-2 w-2 rounded-full', PRIORITIES[p].dot)} />
                  {PRIORITIES[p].label}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className={cn('gap-2 bg-card', dense ? 'h-8 text-xs' : 'h-9')}>
              <SlidersHorizontal className="h-4 w-4" />
              Filtros
              {advancedCount > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                  {advancedCount}
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80">
            <div className="space-y-4">
              <div>
                <p className="text-sm font-semibold">Filtros avanzados</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Refina el tablero por dentista, clínica o fecha de ingreso.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="doctor-filter" className="text-xs">
                  Dentista responsable
                </Label>
                <Select value={doctor} onValueChange={onDoctorChange}>
                  <SelectTrigger id="doctor-filter" className="bg-card">
                    <SelectValue placeholder="Todos los dentistas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos los dentistas</SelectItem>
                    {doctors.map((d) => (
                      <SelectItem key={typeof d === 'string' ? d : d.id} value={typeof d === 'string' ? d : d.id}>
                        {typeof d === 'string' ? d : d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {onClinicaChange && clinicas.length > 0 && (
                <div className="space-y-2">
                  <Label htmlFor="clinica-filter" className="text-xs">
                    Clínica / origen
                  </Label>
                  <Select value={clinica} onValueChange={onClinicaChange}>
                    <SelectTrigger id="clinica-filter" className="bg-card">
                      <SelectValue placeholder="Todas las clínicas" />
                    </SelectTrigger>
                    <SelectContent>
                      {clinicas.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <div>
                  <p className="text-xs font-medium">Solo prioridad alta</p>
                  <p className="text-[11px] text-muted-foreground">
                    Órdenes con prioridad alta
                  </p>
                </div>
                <Switch checked={onlyUrgent} onCheckedChange={onOnlyUrgentChange} />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <div>
                  <p className="text-xs font-medium">Ingresadas hoy</p>
                  <p className="text-[11px] text-muted-foreground">
                    Órdenes recibidas en el día
                  </p>
                </div>
                <Switch checked={onlyToday} onCheckedChange={onOnlyTodayChange} />
              </div>

              <Button
                variant="ghost"
                size="sm"
                className="w-full text-muted-foreground"
                onClick={onClearAdvanced}
              >
                Limpiar filtros avanzados
              </Button>
            </div>
          </PopoverContent>
        </Popover>

        {children && <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </div>
  );
};

export default FilterBar;
