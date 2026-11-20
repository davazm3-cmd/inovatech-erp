import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Plus, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { CampoSelect, CampoTexto, CampoNota } from './ui';
import { Faltan } from '@/components/ui/campo';
import { useInvCommand, useInvQuery, usePermisos } from './useInventario';
import PosicionSelect from './PosicionSelect';
import { HOLD_KINDS, isQty, fmtQty, enRevisionTecnica } from './meta';

// Tipos del prototipo y el comando real que los registra. Recepción, surtido de reservas y ajuste tienen su propio
// flujo (pestañas Recepción, Surtido y consumo, Conteos): aquí se ofrece ir a ellos en lugar de duplicarlos.
const TIPOS = [
  { id: 'transferencia', label: 'Transferencia entre almacenes', ver: (p) => p.transferir, ayuda: 'Mueve existencia de un lote a otro almacén (par de movimientos ligados).' },
  { id: 'merma', label: 'Merma', ver: (p) => p.ajustar, ayuda: 'Resta existencia por pérdida, con motivo del catálogo.' },
  { id: 'baja', label: 'Baja (caducado / dañado)', ver: (p) => p.ajustar, ayuda: 'Resta existencia no apta (vencida, dañada o en recall).' },
  { id: 'consumo', label: 'Consumo por UP', ver: (p) => p.consumir, ayuda: 'Abre el registro de consumo de una unidad de producción.' },
  { id: 'devolucion', label: 'Devolución de UP a almacén', ver: (p) => p.surtir,
    ayuda: 'Regresa material entregado a una UP y aún no consumido. Por excedente no genera necesidad; por sustitución el trabajo conserva la suya y se reserva otra vez. Por excedente sin consumo registrado de un material con requisito técnico o que no puede medirse, la diferencia pasa a revisión técnica antes de cerrar.' },
  { id: 'cuarentena', label: 'Cuarentena', ver: (p) => p.ajustar,
    ayuda: 'Retiene el lote completo donde está (no mueve existencia) hasta liberarlo. Para separar una cantidad y que Calidad la evalúe, traspásala al almacén de cuarentena.' },
  { id: 'bloqueo', label: 'Bloqueo', ver: (p) => p.ajustar, ayuda: 'Retiene el lote (no mueve existencia) hasta liberarlo.' },
  { id: 'danado', label: 'Marcar como dañado', ver: (p) => p.ajustar, ayuda: 'Retiene el lote como dañado hasta su baja o liberación.' },
  { id: 'liberacion', label: 'Liberación de retención', ver: (p) => p.ajustar, ayuda: 'Libera una retención activa.' },
  { id: 'recepcion', label: 'Recepción → pestaña Recepción', ver: (p) => p.recibir, ir: 'recepcion' },
  { id: 'surtido', label: 'Surtido de reservas → Surtido y consumo', ver: (p) => p.surtir, ir: 'surtido' },
  { id: 'ajuste', label: 'Ajuste → Conteos cíclicos (con aprobación)', ver: (p) => p.ajustar, ir: 'conteos' },
];

export default function MovimientoSheet({ open, onOpenChange, onNavigate, onConsumo, tipoInicial = null }) {
  const permisos = usePermisos();
  const { can } = useSession();
  const tipos = useMemo(() => TIPOS.filter((t) => t.ver(permisos)), [permisos]);
  const [tipo, setTipo] = useState('');
  const [sku, setSku] = useState('');
  const [pos, setPos] = useState('');
  const [posInfo, setPosInfo] = useState(null);
  const [cantidad, setCantidad] = useState('');
  const [destino, setDestino] = useState('');
  const [ubicacion, setUbicacion] = useState('');
  const [motivo, setMotivo] = useState('');
  const [station, setStation] = useState('');
  const [staff, setStaff] = useState('');
  const [unitId, setUnitId] = useState('');
  const [lote, setLote] = useState('');
  const [motivoDev, setMotivoDev] = useState('excedente');
  const [alcance, setAlcance] = useState('todos');
  const [hold, setHold] = useState('');
  const [nota, setNota] = useState('');
  const catalogos = useInvQuery(open ? '/inventario/catalogos' : null);
  const cat = catalogos.data;
  const ups = useInvQuery(open && ['merma', 'devolucion'].includes(tipo) ? '/inventario/consumo-up?estado=activas' : null);
  const lotes = useInvQuery(open && sku && ['cuarentena', 'bloqueo', 'danado'].includes(tipo) ? `/inventario/lotes?sku_id=${sku}&limit=100` : null);
  // Devolución: solo vuelve lo entregado a la UP y aún sin consumir (su custodia de producción, por lote).
  const custodiaUp = useInvQuery(open && tipo === 'devolucion' && unitId ? `/inventario/consumo-up/${unitId}` : null);
  const enCustodia = (custodiaUp.data?.custody ?? []).filter((k) => k.sku_id === sku);
  const loteDevuelto = enCustodia.find((k) => k.lot_id === lote);
  const retenciones = useInvQuery(open && tipo === 'liberacion' ? '/inventario/retenciones?estado=activas' : null);
  const { run, busy } = useInvCommand();

  // El tipo inicial se aplica solo al abrir el panel: después manda lo que elija el usuario (antes, cada render lo
  // devolvía al tipo inicial porque `tipos` se recalcula y desde Merma o Devolución no se podía cambiar de tipo).
  const abierto = useRef(false);
  useEffect(() => {
    if (!open) { abierto.current = false; return; }
    const recienAbierto = !abierto.current;
    abierto.current = true;
    setTipo((t) => (recienAbierto && tipoInicial) || t || tipos.find((x) => !x.ir)?.id || '');
  }, [open, tipos, tipoInicial]);
  useEffect(() => { setPos(''); setPosInfo(null); setLote(''); }, [sku, tipo]);
  useEffect(() => { if (tipo === 'devolucion') setLote(''); }, [unitId]); // eslint-disable-line react-hooks/exhaustive-deps
  const meta = TIPOS.find((t) => t.id === tipo);
  const motivosMerma = (cat?.motivos_merma ?? []).filter((m) => m.active);

  const cerrar = () => {
    onOpenChange(false);
    setSku(''); setCantidad(''); setMotivo(''); setNota(''); setUnitId(''); setHold(''); setUbicacion(''); setMotivoDev('excedente');
  };
  const [lotId, whId] = pos ? pos.split('|') : [null, null];

  const enviar = async () => {
    let r = null;
    if (tipo === 'transferencia') {
      r = await run('/inventario/transferencias', { lot_id: lotId, from_warehouse_id: whId, to_warehouse_id: destino, quantity: cantidad.trim(), reason: nota.trim() || null, location_id: ubicacion || null },
        { success: (x) => `${x.folio} registrada: ${fmtQty(x.quantity, x.unit)}` });
    } else if (tipo === 'merma' || tipo === 'baja') {
      r = await run('/inventario/mermas', { kind: tipo, lot_id: lotId, warehouse_id: whId, quantity: cantidad.trim(), reason_code: motivo, station_id: station || null,
        staff_id: staff || null, unit_id: unitId || null, note: nota.trim() || null }, { success: (x) => `${x.folio} registrada: ${fmtQty(x.quantity, x.unit)}` });
    } else if (tipo === 'devolucion') {
      r = await run('/inventario/devoluciones', { unit_id: unitId, lot_id: lote, warehouse_id: destino, quantity: cantidad.trim(), motivo: motivoDev, note: nota.trim() || null },
        { success: (x) => `${x.returns.map((d) => d.folio).join(', ')}: devolución de ${fmtQty(x.quantity, x.unit)}${x.additional_reservation ? ` · se reservan ${fmtQty(x.additional_reservation.additional)} para sustituirlo` : ''}${enRevisionTecnica(x.difference)}` });
    } else if (['cuarentena', 'bloqueo', 'danado'].includes(tipo)) {
      r = await run('/inventario/retenciones', { lot_id: lote, warehouse_id: alcance === 'todos' ? null : alcance, kind: tipo, reason: nota.trim() },
        { success: (x) => `${x.folio}: lote retenido (${HOLD_KINDS[x.kind]?.label})` });
    } else if (tipo === 'liberacion') {
      r = await run(`/inventario/retenciones/${hold}/liberacion`, { reason: nota.trim() }, { success: (x) => `${x.folio} liberada` });
    }
    if (r) cerrar();
  };

  const almacenesActivos = (cat?.almacenes ?? []).filter((w) => w.active);
  const articulos = (cat?.articulos ?? []).filter((a) => a.active);
  const valido = (() => {
    if (tipo === 'transferencia') return lotId && destino && destino !== whId && isQty(cantidad);
    if (tipo === 'merma' || tipo === 'baja') return lotId && motivo && isQty(cantidad);
    if (tipo === 'devolucion') return unitId && lote && destino && isQty(cantidad);
    if (['cuarentena', 'bloqueo', 'danado'].includes(tipo)) return lote && nota.trim();
    if (tipo === 'liberacion') return hold && nota.trim();
    return false;
  })();
  // H-51: qué falta para registrar, dicho junto al botón apagado; la cantidad explica su formato junto al campo.
  const motivoCantidad = cantidad?.trim() && !isQty(cantidad) ? 'Escribe una cantidad mayor que cero con punto decimal (hasta 4 decimales, sin separadores de miles).' : null;
  const falta = (() => {
    const q = !cantidad?.trim() ? 'la cantidad' : motivoCantidad && 'una cantidad válida';
    const art = !meta?.ir && tipo !== 'consumo' && tipo !== 'liberacion' && !sku && 'el artículo';
    if (tipo === 'transferencia') return [art, sku && !lotId && 'el lote y almacén de origen', q, !destino && 'el almacén destino', destino && destino === whId && 'un almacén destino distinto del de origen'];
    if (tipo === 'merma' || tipo === 'baja') return [art, sku && !lotId && 'el lote y almacén', q, !motivo && 'el motivo'];
    if (tipo === 'devolucion') return [art, !unitId && 'la unidad de producción', sku && unitId && !lote && 'el lote entregado sin consumir', q, !destino && 'el almacén que recibe'];
    if (['cuarentena', 'bloqueo', 'danado'].includes(tipo)) return [art, sku && !lote && 'el lote', !nota.trim() && 'el motivo'];
    if (tipo === 'liberacion') return [!hold && 'la retención activa', !nota.trim() && 'el motivo'];
    return [];
  })();

  return (
    <Sheet open={open} onOpenChange={(o) => (o ? onOpenChange(o) : cerrar())}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-base">Registrar movimiento</SheetTitle>
          <SheetDescription className="text-xs">
            Cada registro se valida y persiste en el servidor: el saldo cambia solo por movimientos del libro mayor (append-only).
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-3 px-4 py-4">
          <CampoSelect label="Tipo de movimiento" value={tipo} onChange={setTipo} options={tipos.map((t) => ({ value: t.id, label: t.label }))} testId="inv-mov-tipo" />
          {meta?.ayuda && <p className="-mt-1 text-[10px] text-muted-foreground">{meta.ayuda}</p>}

          {/* AUD-65: «Ir a…» solo si la sesión puede abrir esa pestaña (Recepción tiene su propio permiso). */}
          {meta?.ir && puedeAbrir('inventarios', meta.ir, can) && (
            <Button variant="outline" className="gap-1.5" onClick={() => { cerrar(); onNavigate(meta.ir); }}>
              Ir a {meta.ir === 'recepcion' ? 'Recepción' : meta.ir === 'surtido' ? 'Surtido y consumo' : 'Conteos cíclicos'} <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
          {tipo === 'consumo' && (
            <Button variant="outline" className="gap-1.5" onClick={() => { cerrar(); onConsumo(); }}>Abrir registro de consumo por UP <ArrowRight className="h-3.5 w-3.5" /></Button>
          )}

          {!meta?.ir && tipo !== 'consumo' && tipo !== 'liberacion' && (
            <CampoSelect label="Artículo" required value={sku} onChange={setSku} options={articulos.map((a) => ({ value: a.id, label: `${a.code} · ${a.name}` }))} testId="inv-mov-sku" />
          )}

          {['transferencia', 'merma', 'baja'].includes(tipo) && (
            <PosicionSelect skuId={sku} value={pos} fefo={tipo === 'transferencia'} onChange={(v, info) => { setPos(v); setPosInfo(info); }} label={tipo === 'transferencia' ? 'Lote y almacén de origen' : 'Lote y almacén'} testId="inv-mov-posicion" required />
          )}
          {['cuarentena', 'bloqueo', 'danado'].includes(tipo) && (
            <CampoSelect label="Lote" required value={lote} onChange={setLote} disabled={!sku} testId="inv-mov-lote"
              options={(lotes.data?.items ?? []).map((l) => ({ value: l.id, label: `${l.code} · ${fmtQty(l.on_hand, l.unit)}${l.held ? ' · retenido' : ''}` }))} />
          )}

          {tipo === 'devolucion' && (
            <>
              <CampoSelect label="Unidad de producción" required value={unitId} onChange={setUnitId} testId="inv-mov-up"
                options={(ups.data?.items ?? []).map((u) => ({ value: u.id, label: `${u.code} · ${u.folio} · ${u.work_name}` }))} />
              <CampoSelect label="Lote entregado sin consumir" required value={lote} onChange={setLote} disabled={!sku || !unitId} testId="inv-mov-lote"
                options={enCustodia.map((k) => ({ value: k.lot_id, label: `${k.lot_code} · ${fmtQty(k.assigned, k.unit)} sin consumir` }))} />
              {sku && unitId && custodiaUp.data && enCustodia.length === 0 && (
                <p className="text-[11px] text-muted-foreground" data-testid="inv-mov-sin-custodia">Esta UP no tiene material de este artículo entregado y sin consumir: no hay nada que devolver.</p>
              )}
            </>
          )}

          {['transferencia', 'merma', 'baja', 'devolucion'].includes(tipo) && (
            <CampoTexto label={`Cantidad${posInfo ? ` (${posInfo.sku.unit}) · existencia ${fmtQty(posInfo.on_hand)}` : ''}${tipo === 'devolucion' && loteDevuelto ? ` (${loteDevuelto.unit}) · hasta ${fmtQty(loteDevuelto.assigned)}` : ''}`}
              value={cantidad} onChange={setCantidad} placeholder="0" data-testid="inv-mov-cantidad" required error={motivoCantidad} errorTestId="inv-mov-cantidad-error" />
          )}

          {tipo === 'transferencia' && (
            <>
              <CampoSelect label="Almacén destino" required value={destino} onChange={(v) => { setDestino(v); setUbicacion(''); }} testId="inv-mov-destino"
                options={almacenesActivos.filter((w) => w.id !== whId).map((w) => ({ value: w.id, label: w.name }))} />
              <CampoSelect label="Ubicación en destino (opcional)" value={ubicacion} onChange={setUbicacion} ninguno="Sin ubicación"
                options={(cat?.ubicaciones ?? []).filter((u) => u.warehouse_id === destino).map((u) => ({ value: u.id, label: `${u.code} · ${u.label}` }))} />
              {almacenesActivos.find((w) => w.id === destino)?.kind === 'cuarentena' && (
                <p className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-800" data-testid="inv-mov-aviso-cuarentena">
                  Almacén de cuarentena: lo trasladado queda en evaluación, con su origen, y fuera del disponible. Solo Calidad lo libera o lo declara no apto
                  {' '}(Inventarios → Material entregado → Cuarentena).
                </p>
              )}
            </>
          )}

          {(tipo === 'merma' || tipo === 'baja') && (
            <>
              <CampoSelect label="Motivo (catálogo técnico de merma)" required value={motivo} onChange={setMotivo} testId="inv-mov-motivo"
                options={motivosMerma.map((m) => ({ value: m.code, label: m.label }))} />
              <div className="grid grid-cols-2 gap-3">
                <CampoSelect label="Etapa (estación)" value={station} onChange={setStation} ninguno="Sin etapa" options={(cat?.estaciones ?? []).map((s) => ({ value: s.id, label: s.label }))} />
                <CampoSelect label="Responsable" value={staff} onChange={setStaff} ninguno="Sin responsable" options={(cat?.personal ?? []).map((p) => ({ value: p.id, label: p.name }))} />
              </div>
              <CampoSelect label="Unidad de producción (opcional)" value={unitId} onChange={setUnitId} ninguno="No ligada a una UP"
                options={(ups.data?.items ?? []).map((u) => ({ value: u.id, label: `${u.code} · ${u.folio} · ${u.work_name}` }))} />
              <p className="text-[10px] text-muted-foreground">La evidencia (foto o PDF) se adjunta desde la pestaña Merma, una vez registrada.</p>
            </>
          )}

          {tipo === 'devolucion' && (
            <>
              <CampoSelect label="Almacén que recibe" required value={destino} onChange={setDestino} testId="inv-mov-recibe" options={almacenesActivos.map((w) => ({ value: w.id, label: w.name }))} />
              <CampoSelect label="Motivo de la devolución" value={motivoDev} onChange={setMotivoDev} testId="inv-mov-devolucion-motivo"
                options={[{ value: 'excedente', label: 'Excedente: el trabajo ya no lo necesita' }, { value: 'sustitucion', label: 'Sustitución: el trabajo lo sigue necesitando' }]} />
              <p className="text-[10px] text-muted-foreground">Solo vuelve lo entregado y aún sin consumir, al costo de su entrega; lo consumido no se devuelve. Una devolución nunca reabre demanda por sí sola: solo la sustitución deja pendiente lo que el trabajo necesita. Material dañado no se devuelve: decláralo perdido o no apto en Material entregado.</p>
            </>
          )}

          {['cuarentena', 'bloqueo', 'danado'].includes(tipo) && (
            <CampoSelect label="Alcance" value={alcance} onChange={setAlcance}
              options={[{ value: 'todos', label: 'Todos los almacenes' }, ...almacenesActivos.map((w) => ({ value: w.id, label: w.name }))]} />
          )}

          {tipo === 'liberacion' && (
            <CampoSelect label="Retención activa" required value={hold} onChange={setHold}
              options={(retenciones.data?.items ?? []).filter((h) => !h.recall_id).map((h) => ({ value: h.id, label: `${h.folio} · ${HOLD_KINDS[h.kind]?.label} · ${h.sku_code} · ${h.lot_code} · ${h.warehouse_code ?? 'todos'}` }))} />
          )}

          {!meta?.ir && tipo !== 'consumo' && (
            <CampoNota label={['cuarentena', 'bloqueo', 'danado', 'liberacion'].includes(tipo) ? 'Motivo' : 'Nota / motivo'} required={['cuarentena', 'bloqueo', 'danado', 'liberacion'].includes(tipo)} value={nota} onChange={setNota} placeholder="Detalle del movimiento…" />
          )}
        </div>
        {!meta?.ir && tipo !== 'consumo' && (
          <SheetFooter className="flex-col gap-2 px-4 pb-6 sm:flex-col sm:space-x-0">
            {!valido && !busy && <Faltan lista={falta} />}
            <Button className="gap-1.5" disabled={!valido || busy} onClick={enviar} data-testid="inv-mov-registrar">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Registrar
            </Button>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}
