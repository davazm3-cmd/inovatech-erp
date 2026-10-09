import { useMemo, useState } from 'react';
import {
  Warehouse,
  ScanLine,
  Package,
  Lock,
  CheckCircle2,
  ArrowRight,
  Info,
  Link2,
  Plus,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { DotBadge, VistaApi, ReglasAviso, FormDialog, Campo, useLogistica, useAccion } from './shared';

const CELDA_TONE = {
  libre: 'border-slate-200 bg-slate-50 text-slate-600',
  ocupada: 'border-blue-200 bg-blue-50 text-blue-700',
  bloqueada: 'border-red-200 bg-red-50 text-red-700',
};
const estadoCelda = (c) => (c.blocked ? 'bloqueada' : c.packages.length ? 'ocupada' : 'libre');

// Almacén de salida: celdas de producto terminado (sububicaciones de salida). Ubicar un bulto NO mueve existencias de
// Inventarios. Una celda bloqueada o llena no recibe bultos; al cargar a ruta, la celda se libera sola.
const AlmacenSalida = () => {
  const { permisos } = useLogistica();
  const query = useApiQuery('/logistica/almacen');
  const { ejecutar, busy } = useAccion(query.reload);
  const [selBulto, setSelBulto] = useState('');
  const [selCelda, setSelCelda] = useState('');
  const [celdaDialog, setCeldaDialog] = useState(null);
  const [nueva, setNueva] = useState(null);
  const [motivo, setMotivo] = useState('');
  const operar = Boolean(permisos.operar);
  const configurar = Boolean(permisos.configurar);

  const d = query.data;
  const libres = useMemo(() => (d?.celdas ?? []).filter((c) => !c.blocked && c.packages.length < c.capacity), [d]);
  const bultoSel = d?.pendientes.find((b) => b.id === selBulto) ?? d?.pendientes[0] ?? null;

  const ubicar = async () => {
    const r = await ejecutar(`/logistica/bultos/${bultoSel.id}/ubicacion`, { expected_revision: bultoSel.revision, cell_id: selCelda },
      { success: (x) => `${bultoSel.code} → celda ${x.cell_code}` });
    if (r) { setSelCelda(''); setSelBulto(''); }
  };

  return (
    <VistaApi query={query} label="Cargando almacén de salida…" restrictedTitle="Almacén de salida restringido">
      {(data) => (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-3 border-b bg-card px-4 py-2.5 sm:px-5">
            <div className="flex items-center gap-2">
              <Warehouse className="h-4 w-4 text-primary" />
              <span className="text-[12px] font-semibold">Almacén de salida · producto terminado</span>
            </div>
            <DotBadge tone="blue">{data.conteo.ocupadas} ocupadas</DotBadge>
            <DotBadge tone="slate">{data.conteo.libres} libres</DotBadge>
            <DotBadge tone="red">{data.conteo.bloqueadas} bloqueadas</DotBadge>
            {configurar && (
              <Button variant="outline" size="sm" className="ml-auto h-7 gap-1 bg-card text-[11px]" onClick={() => setNueva({ code: '', capacity: '1' })}>
                <Plus className="h-3 w-3" /> Nueva celda
              </Button>
            )}
          </div>

          <div className="flex shrink-0 items-start gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/70" />
            <p className="text-[11px] text-muted-foreground">
              Las celdas son <span className="font-medium">sububicaciones de salida</span> de producto terminado, no un inventario separado: ubicar un bulto
              <span className="font-medium"> no modifica saldos de Inventarios</span>. Cada bulto queda enlazado a sus órdenes y unidades de producción.
            </p>
          </div>

          <ReglasAviso reglas={['Escaneo bulto → celda', 'No ubicar en celdas bloqueadas ni llenas', 'Bulto enlazado a orden/UP']} />

          <div className="flex shrink-0 flex-wrap items-end gap-3 border-b bg-muted/20 px-4 py-3 sm:px-5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground"><ScanLine className="h-4 w-4 text-primary" /> Bulto sellado → celda</div>
            <div className="grid gap-1.5">
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Bulto pendiente de ubicar</span>
              <Select value={bultoSel?.id ?? ''} onValueChange={setSelBulto} disabled={!data.pendientes.length}>
                <SelectTrigger aria-label="Bulto pendiente de ubicar" className="h-8 w-[280px] text-xs" data-testid="almacen-bulto"><SelectValue placeholder="Sin bultos pendientes" /></SelectTrigger>
                <SelectContent>
                  {data.pendientes.map((b) => <SelectItem key={b.id} value={b.id}>{b.code} · {b.destino} · {(b.folios ?? []).join(', ')}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <ArrowRight className="mb-2 h-4 w-4 text-muted-foreground" />
            <div className="grid gap-1.5">
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Celda libre</span>
              <Select value={selCelda} onValueChange={setSelCelda}>
                <SelectTrigger aria-label="Celda libre" className="h-8 w-[160px] text-xs" data-testid="almacen-celda"><SelectValue placeholder="Selecciona celda" /></SelectTrigger>
                <SelectContent>{libres.map((c) => <SelectItem key={c.id} value={c.id}>Celda {c.code}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Button size="sm" className="h-8 gap-1.5" onClick={ubicar} disabled={!bultoSel || !selCelda || !operar || busy} data-testid="almacen-ubicar"
              title={operar ? undefined : 'Requiere logistica.operar'}>
              <CheckCircle2 className="h-3.5 w-3.5" /> Ubicar
            </Button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
              {data.celdas.map((c) => {
                const estado = estadoCelda(c);
                return (
                  <button
                    key={c.id}
                    type="button"
                    data-testid={`celda-${c.code}`}
                    onClick={() => configurar && (!c.packages.length || c.blocked) && (setCeldaDialog(c), setMotivo(''))}
                    className={cn('flex aspect-square flex-col items-center justify-center rounded-lg border p-2 text-center', CELDA_TONE[estado], configurar && 'hover:ring-1 hover:ring-primary/40')}
                    title={c.blocked ? `Bloqueada: ${c.block_reason}` : c.packages.length ? c.packages.map((p) => `${p.package_code} · ${(p.folios ?? []).join(', ')}`).join('\n') : `Celda ${c.code} libre`}
                  >
                    <span className="font-mono text-[13px] font-bold">{c.code}</span>
                    {estado === 'ocupada' ? (
                      <>
                        <Package className="mt-1 h-4 w-4" strokeWidth={1.7} />
                        {c.packages.map((p) => (
                          <span key={p.package_id} className="mt-0.5 font-mono text-[10px] font-medium">{p.package_code}</span>
                        ))}
                        <span className="mt-0.5 inline-flex items-center gap-0.5 font-mono text-[10px] text-muted-foreground"><Link2 className="h-2.5 w-2.5" />{(c.packages[0].folios ?? [])[0]}</span>
                      </>
                    ) : estado === 'bloqueada' ? (
                      <Lock className="mt-1 h-4 w-4" strokeWidth={1.7} />
                    ) : (
                      <span className="mt-1 text-[10px] uppercase tracking-wide">Libre</span>
                    )}
                    {c.capacity > 1 && <span className="mt-0.5 text-[10px] text-muted-foreground">{c.packages.length}/{c.capacity}</span>}
                  </button>
                );
              })}
            </div>

            <div className="mt-5 rounded-xl border bg-card">
              <div className="flex items-center justify-between border-b px-4 py-2.5">
                <div className="flex items-center gap-2"><Package className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Bultos en el almacén de salida · trazabilidad</h2></div>
                <span className="text-[10px] text-muted-foreground">Sin movimiento de existencias</span>
              </div>
              <div className="divide-y">
                {data.celdas.flatMap((c) => c.packages.map((p) => ({ ...p, cell: c.code }))).map((p) => (
                  <div key={p.package_id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[12px]">
                    <span className="font-mono font-medium text-foreground">{p.package_code}</span>
                    <span className="text-muted-foreground">→</span>
                    <span className="font-mono text-muted-foreground">celda {p.cell}</span>
                    <span className="text-[11px] text-muted-foreground">{p.shipment_code} · {p.destino}</span>
                    <span className="ml-auto inline-flex items-center gap-1.5 rounded-md border bg-muted/30 px-2 py-1 font-mono text-[11px] text-foreground/80">
                      <Link2 className="h-3 w-3 text-primary" />{(p.folios ?? []).join(', ')} · {(p.units ?? []).join(', ')}
                    </span>
                  </div>
                ))}
                {!data.celdas.some((c) => c.packages.length) && <p className="px-4 py-4 text-xs text-muted-foreground">No hay bultos ubicados.</p>}
              </div>
            </div>
            <p className="mt-4 text-center text-[11px] text-muted-foreground">{data.conteo.total} celdas de salida activas</p>
          </div>

          <FormDialog open={!!celdaDialog} onOpenChange={(o) => !o && setCeldaDialog(null)} busy={busy}
            title={celdaDialog?.blocked ? `Desbloquear celda ${celdaDialog?.code}` : `Bloquear celda ${celdaDialog?.code ?? ''}`}
            description={celdaDialog?.blocked ? `Motivo actual: ${celdaDialog.block_reason}` : 'Una celda bloqueada no recibe bultos. Solo se bloquean celdas vacías.'}
            submitLabel={celdaDialog?.blocked ? 'Desbloquear' : 'Bloquear'} disabled={!celdaDialog?.blocked && !motivo.trim()}
            onSubmit={async () => {
              const r = await ejecutar(`/logistica/celdas/${celdaDialog.id}/bloqueo`, { expected_revision: celdaDialog.revision, bloquear: !celdaDialog.blocked,
                ...(celdaDialog.blocked ? {} : { motivo: motivo.trim() }) }, { success: celdaDialog.blocked ? `Celda ${celdaDialog.code} desbloqueada` : `Celda ${celdaDialog.code} bloqueada` });
              if (r) setCeldaDialog(null);
            }}>
            {!celdaDialog?.blocked && <Campo label="Motivo (obligatorio)"><Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} className="min-h-[60px] text-xs" /></Campo>}
          </FormDialog>

          <FormDialog open={!!nueva} onOpenChange={(o) => !o && setNueva(null)} title="Nueva celda de salida" busy={busy} submitLabel="Crear celda"
            disabled={!nueva?.code?.trim()}
            onSubmit={async () => {
              const r = await ejecutar('/logistica/celdas', { code: nueva.code.trim().toUpperCase(), capacity: Number(nueva.capacity) || 1 }, { success: (x) => `Celda ${x.cell_code} creada` });
              if (r) setNueva(null);
            }}>
            <Campo label="Código" hint="Pasillo y posición, p. ej. C-01"><Input value={nueva?.code ?? ''} onChange={(e) => setNueva((n) => ({ ...n, code: e.target.value }))} className="h-9 text-xs" /></Campo>
            <Campo label="Capacidad (bultos)"><Input type="number" min="1" max="50" value={nueva?.capacity ?? '1'} onChange={(e) => setNueva((n) => ({ ...n, capacity: e.target.value }))} className="h-9 text-xs" /></Campo>
          </FormDialog>
        </div>
      )}
    </VistaApi>
  );
};

export default AlmacenSalida;
