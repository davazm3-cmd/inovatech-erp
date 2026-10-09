import { useState } from 'react';
import { CalendarClock, AlertTriangle, RotateCcw, Trash2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { fmtQty, fmtMoney, isQty, TONE_TEXT, fmtCaducidad } from './meta';
import { StateBadge } from './shared';
import { AvisoConteoCiego, QueryState, Kpi, CampoSelect, CampoTexto, CampoNota } from './ui';
import { useInvCommand, useInvQuery, usePermisos } from './useInventario';

// Ventanas de consulta (filtro de vista). La ventana del laboratorio y el umbral crítico son configuración
// (inventario.caducidad); «Todo el horizonte» no tiene límite.
const RANGOS = [
  { id: 'cfg', label: 'Ventana configurada' },
  { id: '30', label: '30 días' },
  { id: '60', label: '60 días' },
  { id: '90', label: '90 días' },
  { id: 'todo', label: 'Todo el horizonte' },
];

const tono = (dias, critico) => {
  if (dias < 0) return 'red';
  if (critico !== null && dias <= critico) return 'red';
  if (dias <= 60) return 'orange';
  if (dias <= 90) return 'amber';
  return 'emerald';
};

function BajaDialog({ fila, onClose }) {
  const catalogos = useInvQuery('/inventario/catalogos');
  const motivos = (catalogos.data?.motivos_merma ?? []).filter((m) => m.active);
  const [motivo, setMotivo] = useState('caducidad');
  const [cantidad, setCantidad] = useState(fila.on_hand.replace(/\.?0+$/, ''));
  const [nota, setNota] = useState('');
  const { run, busy } = useInvCommand();
  const enviar = async () => {
    const r = await run('/inventario/mermas', { kind: 'baja', lot_id: fila.lot.id, warehouse_id: fila.warehouse.id, quantity: cantidad.trim(), reason_code: motivo, note: nota.trim() || null },
      { success: (x) => `${x.folio} registrada: baja de ${fmtQty(x.quantity, x.unit)}` });
    if (r) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Dar de baja lote vencido</DialogTitle>
          <DialogDescription className="text-xs">
            {fila.sku.name} · lote <span className="font-mono">{fila.lot.code}</span> · {fila.warehouse.name}. Se registra una merma de tipo «baja» en el libro mayor.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <CampoTexto label={`Cantidad (${fila.sku.unit}) · existencia ${fmtQty(fila.on_hand)}`} value={cantidad} onChange={setCantidad} />
          <CampoSelect label="Motivo (catálogo de merma)" value={motivo} onChange={setMotivo} options={motivos.map((m) => ({ value: m.code, label: m.label }))} />
          <CampoNota value={nota} onChange={setNota} placeholder="Disposición del material…" />
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancelar</Button>
          <Button size="sm" variant="destructive" disabled={busy || !isQty(cantidad) || !motivo} onClick={enviar}>
            {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Registrar baja
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const PorCaducar = ({ onSelectLot }) => {
  const [rango, setRango] = useState('cfg');
  const permisos = usePermisos();
  const [baja, setBaja] = useState(null);
  const query = useInvQuery(rango === 'cfg' ? '/inventario/por-caducar' : `/inventario/por-caducar?dias=${rango}`);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <CalendarClock className="h-4 w-4 text-amber-600" />
        <h2 className="text-sm font-semibold">Materiales por caducar</h2>
        <span className="text-[11px] text-muted-foreground">· horizonte</span>
        <Select value={rango} onValueChange={setRango}>
          <SelectTrigger aria-label="Horizonte de caducidad" className="h-8 w-[180px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            {RANGOS.map((r) => <SelectItem key={r.id} value={r.id}>{r.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {query.data && <span className="text-[11px] text-muted-foreground">Fecha del laboratorio {query.data.lab_date}</span>}
      </div>

      <AvisoConteoCiego aviso={query.data?.blind_count} />
      <QueryState query={query}>
        {(d) => {
          if (!d.configurado && rango === 'cfg') {
            return (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-16 text-center">
                <CalendarClock className="h-8 w-8 text-muted-foreground/40" />
                <p className="text-sm font-medium text-foreground">La ventana de caducidad no está configurada</p>
                <p className="text-[11px] text-muted-foreground">Define inventario.caducidad en Configuración o elige un horizonte manual arriba.</p>
              </div>
            );
          }
          const conCostos = !!d.costs.method;
          const rows = d.items;
          return (
            <>
              <div className="grid shrink-0 grid-cols-2 gap-3 border-b bg-muted/20 px-4 py-3 sm:grid-cols-4 sm:px-5">
                <Kpi label={d.ventana_dias ? `Lotes en ${d.ventana_dias} días` : 'Lotes con caducidad'} value={d.kpis.lotes} tone="amber" />
                <Kpi label="Vencidos con existencia" value={d.kpis.vencidos} tone="red" />
                <Kpi label={d.umbral_critico_dias !== null ? `Críticos (≤ ${d.umbral_critico_dias} días)` : 'Críticos (umbral sin configurar)'} value={d.kpis.criticos ?? '—'} tone="red" />
                <Kpi label="Valor en riesgo" value={conCostos ? fmtMoney(d.kpis.valor_en_riesgo) : d.costs.visible ? 'Sin método de costeo' : 'Restringido'} tone="orange" />
              </div>
              <div className="min-h-0 flex-1 overflow-auto">
                {rows.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
                    <CalendarClock className="h-8 w-8 text-muted-foreground/40" />
                    <p className="text-sm font-medium text-foreground">Ningún material por caducar en este horizonte</p>
                    <p className="text-[11px] text-muted-foreground">Amplía el rango para revisar un horizonte más largo.</p>
                  </div>
                ) : (
                  <Table>
                    <TableHeader className="sticky top-0 bg-card">
                      <TableRow>
                        <TableHead className="text-xs">Material / Lote</TableHead>
                        <TableHead className="text-xs">Almacén</TableHead>
                        <TableHead className="text-xs">Estado</TableHead>
                        <TableHead className="text-right text-xs">Cantidad</TableHead>
                        <TableHead className="text-xs">Caducidad</TableHead>
                        <TableHead className="text-right text-xs">Días</TableHead>
                        {conCostos && <TableHead className="text-right text-xs">Valor</TableHead>}
                        <TableHead className="w-24" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((e) => {
                        const dias = e.lot.days_to_expiry;
                        return (
                          <TableRow key={`${e.lot.id}|${e.warehouse.id}`} className="cursor-pointer hover:bg-muted/40" onClick={() => onSelectLot && onSelectLot(e.lot.id)}>
                            <TableCell>
                              <div className="truncate text-[12px] font-medium text-foreground">{e.sku.name}</div>
                              <div className="font-mono text-[10px] text-muted-foreground">{e.lot.code}</div>
                            </TableCell>
                            <TableCell className="text-[11px] text-foreground/80">{e.warehouse.name}</TableCell>
                            <TableCell><StateBadge state={e.state} /></TableCell>
                            <TableCell className="text-right font-mono text-[12px] tabular-nums text-foreground">{fmtQty(e.on_hand, e.sku.unit)}</TableCell>
                            <TableCell className="text-[11px] text-foreground/80">{fmtCaducidad(e.lot.expires_at)}</TableCell>
                            <TableCell className={cn('text-right font-mono text-[12px] font-semibold tabular-nums', TONE_TEXT[tono(dias, d.umbral_critico_dias)])}>
                              {dias < 0 ? 'Vencido' : `${dias} d`}
                            </TableCell>
                            {conCostos && (e.value === null
                              ? <TableCell className="text-right text-[11px] font-medium text-amber-700">Sin costo</TableCell>
                              : <TableCell className="text-right font-mono text-[12px] tabular-nums text-foreground">{fmtMoney(e.value)}</TableCell>)}
                            <TableCell onClick={(ev) => ev.stopPropagation()}>
                              {dias < 0 && permisos.ajustar && (
                                <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-[11px] text-red-700" onClick={() => setBaja(e)} data-testid="inv-caducar-baja">
                                  <Trash2 className="h-3 w-3" /> Dar de baja
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </div>
              <div className="flex shrink-0 items-center justify-between border-t bg-card px-4 py-2 sm:px-5">
                <p className="text-[11px] text-muted-foreground">
                  {d.kpis.vencidos > 0 ? (
                    <span className="inline-flex items-center gap-1 text-red-600">
                      <AlertTriangle className="h-3 w-3" /> {d.kpis.vencidos} posición(es) vencida(s) con existencia — {permisos.ajustar ? 'dar de baja con «Dar de baja»' : 'requiere baja por un responsable de almacén'}.
                    </span>
                  ) : `${rows.length} posiciones en ventana`}
                </p>
                <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => setRango('cfg')}>
                  <RotateCcw className="h-3 w-3" /> Restablecer
                </Button>
              </div>
            </>
          );
        }}
      </QueryState>
      {baja && <BajaDialog fila={baja} onClose={() => setBaja(null)} />}
    </div>
  );
};

export default PorCaducar;
