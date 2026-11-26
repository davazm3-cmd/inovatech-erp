import { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Trash2, PackageMinus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import { useApiQuery } from '@/lib/useApi';
import { scaled, toText } from '@/lib/decimal4';
import { CampoSelect, CampoTexto, CampoNota } from './ui';
import { useInvCommand, useInvQuery } from './useInventario';
import PosicionSelect from './PosicionSelect';
import { RESERVATION_STATUS, fmtQty, isQty } from './meta';
import { Pill } from './shared';

const nuevaLinea = () => ({ key: Math.random().toString(36).slice(2), sku_id: '', pos: '', quantity: '', sugerido: null });
const sinCeros = (q) => String(q).replace(/\.?0+$/, '');
// Pendiente de planificación de la línea (D20): estimado − real − aceptado en la versión vigente, calculado por el servidor.
export const porConsumir = (m) => Math.max(0, Number(m.por_consumir ?? 0));
// Presentación (el servidor decide), por artículo, de lo que se va a registrar (D20):
// · exceso: la parte que llevaría el real por encima del estimado (pide un motivo del catálogo, E5-2);
// · cubierto: la parte que cubriría material que una diferencia aceptada declaró no consumido (pide la constancia de quien
//   consume; la línea queda con cobertura duplicada, D25).
// Aritmética exacta (enteros escalados a 4 decimales, como numeric(14,4) del servidor); `total` ya viene escalado.
const E = (texto) => scaled(String(texto ?? '0'));
const max0 = (v) => (v > 0n ? v : 0n);
export const excesoDe = (m, total) => {
  const est = E(m?.estimated), real = E(m?.real);
  return max0(real + total - est) - max0(real - est);
};
const duplicadaCon = (m, real) => {
  const est = E(m?.estimated), acc = E(m?.accepted), resto = max0(est - real);
  return acc - (acc < resto ? acc : resto);
};
export const cubiertoDe = (m, total) => duplicadaCon(m, E(m?.real) + total) - duplicadaCon(m, E(m?.real));
export const totalEscalado = (cantidades) => cantidades.reduce((acc, q) => acc + E(q.trim()), 0n);

// Registro de consumo de material por unidad de producción (UP): lote, cantidad y confirmación humana (040). Se registra lo
// que realmente se usó: el estimado de la receta es una referencia, no una cantidad obligatoria (D20), y lo que lo supere
// exige un motivo del catálogo.
// - Desde lo entregado: el surtido ya llevó el material a la custodia de producción del trabajo; el consumo la descuenta y
//   carga su costo una sola vez. No mueve existencia del almacén.
// - Directo de un almacén: resta existencia del lote elegido; primero cubre la reserva del trabajo (mismo artículo) y exige
//   lote vigente, sin retención y con cobertura.
// `precargar` (desde Producción, al completar una estación): llena las líneas con lo que el nodo actual aún no consume.
export default function ConsumoSheet({ open, onOpenChange, unitId: unidadFija = null, precargar = false, onDone }) {
  const catalogos = useInvQuery(open ? '/inventario/catalogos' : null);
  const ups = useInvQuery(open && !unidadFija ? '/inventario/consumo-up?estado=activas' : null);
  const [unitId, setUnitId] = useState(unidadFija ?? '');
  const [origen, setOrigen] = useState('');
  const [warehouse, setWarehouse] = useState('');
  const [lineas, setLineas] = useState([nuevaLinea()]);
  const [station, setStation] = useState('');
  const [staff, setStaff] = useState('');
  const [rework, setRework] = useState('');
  const [nota, setNota] = useState('');
  const [motivoExceso, setMotivoExceso] = useState('');
  const [constancia, setConstancia] = useState(false);
  const detalle = useInvQuery(open && unitId ? `/inventario/consumo-up/${unitId}` : null);
  const retrabajos = useApiQuery(open && unitId ? `/calidad/retrabajos?unit_id=${unitId}` : null);
  const { run, busy } = useInvCommand();
  const cat = catalogos.data;

  useEffect(() => {
    if (!open) return;
    setUnitId(unidadFija ?? ''); setLineas([nuevaLinea()]); setStaff(''); setRework(''); setNota(''); setOrigen(''); setMotivoExceso(''); setConstancia(false);
  }, [open, unidadFija]);
  useEffect(() => { setOrigen(''); setLineas([nuevaLinea()]); }, [unitId]);
  const custodia = useMemo(() => detalle.data?.custody ?? [], [detalle.data]);
  // Por omisión se consume de lo entregado al trabajo cuando hay algo asignado; si no, directo de un almacén.
  useEffect(() => { if (open && detalle.data && !origen) setOrigen(custodia.length ? 'custodia' : 'almacen'); }, [open, detalle.data, origen, custodia]);
  useEffect(() => { if (cat && !warehouse) setWarehouse(cat.default_warehouse_id); }, [cat, warehouse]);
  useEffect(() => { if (detalle.data?.unit?.station_id) setStation(detalle.data.unit.station_id); }, [detalle.data]);
  const [precargado, setPrecargado] = useState(false);
  useEffect(() => { if (open) setPrecargado(false); }, [open]);
  // Líneas para consumir q del artículo: de lo entregado, repartidas por lote en el orden que da el servidor (caducidad).
  // La cantidad queda vacía: el estimado pendiente solo se ofrece como referencia («usar estimado»).
  const lineasDe = (m, q, desde) => {
    if (desde !== 'custodia') return [{ ...nuevaLinea(), sku_id: m.sku_id, sugerido: q > 0 ? sinCeros(q.toFixed(4)) : null }];
    const out = [];
    let resta = q;
    for (const k of custodia.filter((x) => x.sku_id === m.sku_id)) {
      if (resta <= 0) break;
      const toma = Math.min(resta, Number(k.assigned));
      out.push({ ...nuevaLinea(), sku_id: m.sku_id, pos: `${k.lot_id}|${k.sku_id}`, sugerido: sinCeros(toma.toFixed(4)) });
      resta -= toma;
    }
    return out;
  };
  useEffect(() => {
    if (!open || !precargar || precargado || !detalle.data || !origen) return;
    const lineasPrevias = detalle.data.materials.filter((m) => m.current_node && porConsumir(m) > 0).flatMap((m) => lineasDe(m, porConsumir(m), origen));
    if (lineasPrevias.length) setLineas(lineasPrevias);
    setPrecargado(true);
  }, [open, precargar, precargado, detalle.data, origen]); // eslint-disable-line react-hooks/exhaustive-deps

  const articulos = useMemo(() => (cat?.articulos ?? []).filter((a) => a.active), [cat]);
  const setLinea = (key, patch) => setLineas((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const usarMaterial = (m) => setLineas((ls) => {
    const nuevas = lineasDe(m, origen === 'custodia' ? Math.min(porConsumir(m) || Number(m.asignado), Number(m.asignado)) : porConsumir(m), origen);
    const conservar = ls.filter((l) => l.sku_id);
    return [...conservar, ...(nuevas.length ? nuevas : [{ ...nuevaLinea(), sku_id: m.sku_id }])];
  });
  const cambiarOrigen = (v) => { setOrigen(v); setLineas([nuevaLinea()]); };
  const opcionesCustodia = (skuId) => custodia.filter((k) => !skuId || k.sku_id === skuId)
    .map((k) => ({ value: `${k.lot_id}|${k.sku_id}`, label: `${k.sku_code} · lote ${k.lot_code} · asignado ${fmtQty(k.assigned, k.unit)}` }));
  const validas = lineas.filter((l) => l.pos && isQty(l.quantity));
  // D20 por artículo: consumo superior a lo estimado (E5-2) y cobertura de lo aceptado como diferencia (regla 8).
  const materiales = detalle.data?.materials ?? [];
  const porArticulo = [...new Set(validas.map((l) => l.sku_id || l.pos.split('|')[1]))].map((skuId) => {
    const m = materiales.find((x) => x.sku_id === skuId);
    const total = totalEscalado(validas.filter((l) => (l.sku_id || l.pos.split('|')[1]) === skuId).map((l) => l.quantity));
    return { skuId, code: m?.sku_code ?? articulos.find((a) => a.id === skuId)?.code ?? '', unit: m?.unit ?? '', exceso: excesoDe(m, total),
      cubierto: cubiertoDe(m, total), aceptado: m?.accepted ?? '0' };
  });
  const excesos = porArticulo.filter((x) => x.exceso > 0n);
  const cubiertos = porArticulo.filter((x) => x.cubierto > 0n);
  const listo = unitId && origen && (origen === 'custodia' || warehouse) && validas.length === lineas.length && validas.length > 0
    && (!excesos.length || motivoExceso) && (!cubiertos.length || constancia);

  const enviar = async () => {
    const r = await run('/inventario/consumos', {
      unit_id: unitId, warehouse_id: origen === 'custodia' ? null : warehouse,
      lines: lineas.map((l) => ({ lot_id: l.pos.split('|')[0], quantity: l.quantity.trim() })),
      station_id: station || null, staff_id: staff || null, rework_id: rework || null, note: nota.trim() || null,
      ...(excesos.length ? { excess_reason_code: motivoExceso } : {}),
      ...(cubiertos.length ? { acknowledge_accepted_difference: true } : {}),
    }, { success: (x) => `Consumo registrado en ${x.unit_code}: ${x.lines.map((l) => `${l.folio} ${fmtQty(l.quantity, l.unit)}`).join(', ')}`, listaFoto: true });
    if (r) { onOpenChange(false); onDone && onDone(r); }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2 text-base"><PackageMinus className="h-4 w-4 text-primary" /> Registrar consumo por UP</SheetTitle>
          <SheetDescription className="text-xs">
            Registra lo que realmente se usó, ligado a la orden y a la unidad de producción. Lo entregado por el surtido está en la custodia de
            producción del trabajo: consumirlo no mueve el almacén. El consumo directo resta existencia del lote elegido y primero cubre la reserva del trabajo.
          </SheetDescription>
        </SheetHeader>
        {/* La columna puede encogerse por debajo del texto más largo (lotes, almacenes): los selectores lo recortan y la hoja no se
            ensancha más que la pantalla. */}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 px-4 py-4">
          {unidadFija ? (
            <p className="rounded-md border bg-muted/30 p-2 text-[11px]">Unidad {detalle.data?.unit?.code ?? '…'} · {detalle.data?.unit?.folio ?? ''} · {detalle.data?.unit?.work_name ?? ''}</p>
          ) : (
            <CampoSelect label="Unidad de producción" value={unitId} onChange={setUnitId} testId="inv-consumo-up"
              options={(ups.data?.items ?? []).filter((u) => u.status !== 'entregada' && u.status !== 'cancelada').map((u) => ({ value: u.id, label: `${u.code} · ${u.folio} · ${u.work_name} · ${u.station_label}` }))} />
          )}
          {detalle.data && detalle.data.materials.length > 0 && (
            <div className="rounded-md border bg-muted/20 p-2">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Material del trabajo · estimado de la receta (referencia, no obligatorio)</p>
              <ul className="space-y-1">
                {detalle.data.materials.map((m) => (
                  <li key={m.sku_id} className="grid gap-0.5 text-[11px]">
                    <div className="flex min-w-0 items-center justify-between gap-2">
                      <span className="min-w-0 truncate">{m.sku_name}{m.route_node ? ` · nodo ${m.route_node}` : ''}{m.current_node ? ' · esta estación' : ''}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {m.reservation_status && <Pill meta={RESERVATION_STATUS[m.reservation_status]} />}
                        <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[10px] text-primary" disabled={origen === 'custodia' && !(Number(m.asignado) > 0)}
                          onClick={() => usarMaterial(m)}>Usar</Button>
                      </span>
                    </div>
                    {/* Cantidades en su propio renglón: se ajustan al ancho de la hoja en lugar de ensancharla. */}
                    <span className="font-mono text-[10.5px] text-muted-foreground" data-testid={`inv-consumo-material-${m.sku_code}`}
                      title={`Estimado ${fmtQty(m.estimated, m.unit)} · real ${fmtQty(m.real, m.unit)}${Number(m.accepted) > 0 ? ` · diferencia aceptada ${fmtQty(m.accepted, m.unit)}` : ''}`}>
                      estimado {fmtQty(m.estimated, m.unit)} · real {fmtQty(m.real, m.unit)}{Number(m.accepted) > 0 ? ` · aceptado ${fmtQty(m.accepted, m.unit)}` : ''} · por consumir {fmtQty(String(porConsumir(m)), m.unit)}
                      {Number(m.asignado) > 0 ? ` · asignado ${fmtQty(m.asignado, m.unit)}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {unitId && (
            <CampoSelect label="Origen del material" value={origen} onChange={cambiarOrigen} testId="inv-consumo-origen"
              options={[
                { value: 'custodia', label: custodia.length ? 'Entregado al trabajo (custodia de producción)' : 'Entregado al trabajo (no hay material asignado)', disabled: !custodia.length },
                { value: 'almacen', label: 'Directo de un almacén' },
              ]} />
          )}
          {origen === 'almacen' && (
            <CampoSelect label="Almacén de salida" value={warehouse} onChange={(v) => { setWarehouse(v); setLineas((ls) => ls.map((l) => ({ ...l, pos: '' }))); }}
              options={(cat?.almacenes ?? []).filter((w) => w.active).map((w) => ({ value: w.id, label: w.name }))} />
          )}
          {lineas.map((l, i) => (
            <div key={l.key} className="grid grid-cols-[minmax(0,1fr)] gap-2 rounded-lg border p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-muted-foreground">Línea {i + 1}</span>
                {lineas.length > 1 && <Button variant="ghost" size="sm" className="h-6 px-1.5" onClick={() => setLineas((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 className="h-3 w-3" /></Button>}
              </div>
              {origen === 'custodia' ? (
                <CampoSelect label="Material entregado (lote)" value={l.pos} testId={`inv-consumo-custodia-${i}`}
                  onChange={(v) => setLinea(l.key, { pos: v, sku_id: v.split('|')[1] })} options={opcionesCustodia()} />
              ) : (
                <>
                  <CampoSelect label="Artículo" value={l.sku_id} onChange={(v) => setLinea(l.key, { sku_id: v, pos: '' })} testId={`inv-consumo-sku-${i}`}
                    options={articulos.map((a) => ({ value: a.id, label: `${a.code} · ${a.name}` }))} />
                  <PosicionSelect skuId={l.sku_id} warehouseId={warehouse} soloElegibles fefo value={l.pos} onChange={(v) => setLinea(l.key, { pos: v })} testId={`inv-consumo-lote-${i}`} />
                </>
              )}
              <CampoTexto label="Cantidad realmente usada" value={l.quantity} onChange={(v) => setLinea(l.key, { quantity: v })} placeholder="0" data-testid={`inv-consumo-cantidad-${i}`} />
              {l.sugerido && (
                <p className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                  <span>Estimado pendiente {l.sugerido} (referencia de la receta, no obligatorio)</span>
                  <Button variant="ghost" size="sm" className="h-5 px-1.5 text-[10px] text-primary" onClick={() => setLinea(l.key, { quantity: l.sugerido })}
                    data-testid={`inv-consumo-usar-estimado-${i}`}>Usar estimado</Button>
                </p>
              )}
            </div>
          ))}
          <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => setLineas((ls) => [...ls, nuevaLinea()])}><Plus className="h-3.5 w-3.5" /> Agregar lote</Button>
          <div className="grid grid-cols-2 gap-3">
            <CampoSelect label="Estación" value={station} onChange={setStation} ninguno="Sin estación"
              options={(cat?.estaciones ?? []).map((s) => ({ value: s.id, label: s.label }))} />
            <CampoSelect label="Técnico / responsable" value={staff} onChange={setStaff} ninguno="Sin responsable"
              options={(cat?.personal ?? []).map((p) => ({ value: p.id, label: p.name }))} />
          </div>
          {retrabajos.data?.items?.length > 0 && (
            <CampoSelect label="Retrabajo (si el consumo es por retrabajo)" value={rework} onChange={setRework} ninguno="No es retrabajo"
              options={retrabajos.data.items.map((r) => ({ value: r.id, label: `${r.code} · ${r.status}` }))} />
          )}
          {excesos.length > 0 && (
            <div className="grid gap-1.5 rounded-md border border-amber-200 bg-amber-50 p-2.5" data-testid="inv-consumo-exceso">
              <p className="text-[11px] text-amber-800">
                Supera lo estimado: {excesos.map((x) => `${x.code} ${fmtQty(toText(x.exceso), x.unit)}`).join(', ')}. Elige el motivo (queda registrado con el consumo).
              </p>
              <CampoSelect label="Motivo del consumo superior" value={motivoExceso} onChange={setMotivoExceso} testId="inv-consumo-motivo-exceso"
                options={(cat?.motivos_consumo_adicional ?? []).filter((x) => x.active).map((x) => ({ value: x.code, label: x.label }))} />
            </div>
          )}
          {cubiertos.length > 0 && (
            <div className="grid gap-1.5 rounded-md border border-orange-200 bg-orange-50 p-2.5" data-testid="inv-consumo-cobertura">
              <p className="text-[11px] text-orange-800">
                Cubre material que una diferencia aceptada declaró no consumido: {cubiertos.map((x) => `${x.code} ${fmtQty(toText(x.cubierto), x.unit)} (aceptado ${fmtQty(x.aceptado, x.unit)})`).join(', ')}.
                Si se registra, la diferencia queda como historia y la línea con cobertura duplicada hasta que se decida qué hacer con la aceptación (D25). El costo es el real.
              </p>
              <label className="flex items-start gap-2 text-[11px] text-orange-900">
                <Checkbox checked={constancia} onCheckedChange={(on) => setConstancia(on === true)} data-testid="inv-consumo-constancia" />
                Confirmo que este material se usó aunque la diferencia lo declaró no consumido.
              </label>
            </div>
          )}
          <CampoNota value={nota} onChange={setNota} placeholder="Detalle del consumo…" />
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button className="gap-1.5" disabled={!listo || busy} onClick={enviar} data-testid="inv-consumo-registrar">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageMinus className="h-4 w-4" />} Registrar consumo
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
