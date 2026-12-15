import { useEffect, useState } from 'react';
import { Search, RotateCcw, ShoppingCart, Plus, Trash2, Loader2, Send, XCircle, PackageCheck, Lock, Pencil, ShieldCheck, Coins } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { PO_STATUS, PO_APPROVAL, fmtQty, fmtMoney, fmtDate, fmtDateTime, fmtVence, loteVigente, isQty } from './meta';
import { toneBadge, Field } from './shared';
import { QueryState, Vacio, CampoSelect, CampoTexto, CampoCaducidad, CampoNota, MotivoDialog, NoDisponible } from './ui';
import { useDebounced, useInvCommand, useInvQuery, usePermisos } from './useInventario';
import Evidencias from './Evidencias';
import CorregirCaptura from './CorregirCaptura';
import DevolucionesOC from './DevolucionesOC';

const lineaVacia = () => ({ key: Math.random().toString(36).slice(2), sku_id: '', quantity: '', unit_cost: '' });
const LOTE_RE = /^[A-Za-z0-9][A-Za-z0-9._\-/]*$/;
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

// OC directa (sin solicitud) o edición de un borrador: proveedor, almacén y líneas. Editar proveedor, almacén o líneas de una
// OC aprobada anula su aprobación (el servidor lo aplica); fecha y notas no. AUD-03: el costo unitario solo lo captura quien
// tiene el permiso de costos (es opcional: lo que falte se captura antes de aprobar y enviar); sin el permiso no se muestra ni
// se envía, y al editar se conservan los precios ya capturados de cada artículo, salvo si cambia el proveedor (R16/R25): el
// servidor deja entonces pendientes todos los precios y solo vale el que se escriba en ese mismo cambio. Por eso, al elegir
// otro proveedor, el formulario vacía los precios precargados (eran del anterior) y los repone si se vuelve al original.
const precioValido = (v) => v.trim() === '' || isQty(v, { positive: false });
const sinCeros = (v) => (v ?? '').replace(/\.?0+$/, '');
function NuevaOC({ open, onOpenChange, onCreada, orden = null }) {
  const permisos = usePermisos();
  // Opciones de Compras (AUD-21): las mismas para quien compra y para quien solo ve Compras («Pagos y costos»).
  const catalogos = useInvQuery(open ? '/inventario/compras/catalogos' : null);
  const cat = catalogos.data;
  const [supplier, setSupplier] = useState('');
  const [warehouse, setWarehouse] = useState('');
  const [fecha, setFecha] = useState('');
  const [notas, setNotas] = useState('');
  const [lineas, setLineas] = useState([lineaVacia()]);
  const { run, busy } = useInvCommand();
  useEffect(() => {
    if (!open) return;
    if (orden) {
      setSupplier(orden.supplier_id); setWarehouse(orden.warehouse_id); setFecha(orden.expected_date ?? ''); setNotas(orden.notes ?? '');
      setLineas(orden.lines_list.map((l) => ({ key: `l${l.line}`, sku_id: l.sku_id, quantity: sinCeros(l.quantity), unit_cost: sinCeros(l.unit_cost) })));
    } else { setSupplier(''); setFecha(''); setNotas(''); setLineas([lineaVacia()]); }
  }, [open, orden]);
  useEffect(() => { if (cat && !warehouse && !orden) setWarehouse(cat.default_warehouse_id ?? ''); }, [cat, warehouse, orden]);
  const setLinea = (key, patch) => setLineas((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  // R16/R25: otro proveedor no hereda los precios del borrador (eran del anterior); el original recupera los suyos.
  const cambiaProveedor = Boolean(orden && supplier && supplier !== orden.supplier_id);
  const elegirProveedor = (v) => {
    if (orden && v !== supplier) {
      const originales = new Map(orden.lines_list.map((l) => [l.sku_id, sinCeros(l.unit_cost)]));
      setLineas((ls) => ls.map((l) => ({ ...l, unit_cost: v === orden.supplier_id ? (originales.get(l.sku_id) ?? '') : '' })));
    }
    setSupplier(v);
  };
  const validas = lineas.every((l) => l.sku_id && isQty(l.quantity) && (!permisos.costos || precioValido(l.unit_cost)));
  const repetidas = new Set(lineas.map((l) => l.sku_id)).size !== lineas.length;
  const conPrecio = (l) => permisos.costos && l.unit_cost.trim() !== '';
  const enviar = async () => {
    const campos = {
      supplier_id: supplier, warehouse_id: warehouse, expected_date: fecha || null, notes: notas.trim() || null,
      lines: lineas.map((l) => ({ sku_id: l.sku_id, quantity: l.quantity.trim(), ...(conPrecio(l) ? { unit_cost: l.unit_cost.trim() } : {}) })),
    };
    const quedanPendientes = cambiaProveedor && lineas.some((l) => !conPrecio(l));
    const r = orden
      ? await run(`/inventario/compras/ordenes/${orden.id}`, { expected_revision: orden.revision, ...campos },
        { success: (x) => `${x.folio} guardada${x.approval_status === 'pendiente' && orden.approval_status === 'aprobada' ? ': la aprobación anterior dejó de valer' : ''}${quedanPendientes ? ' · cambió el proveedor: precios pendientes' : ''}` })
      : await run('/inventario/compras/ordenes', campos, { success: (x) => `${x.folio} creada en borrador${x.approval_status === 'pendiente' ? ' · pendiente de aprobación' : ''}` });
    if (r) { onOpenChange(false); onCreada?.(r.purchase_order_id); }
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="text-base">{orden ? `Editar ${orden.folio} (borrador)` : 'Nueva orden de compra directa'}</SheetTitle>
          <SheetDescription className="text-xs">
            {orden ? 'Cambiar proveedor, almacén o líneas anula la aprobación vigente y exige aprobarla de nuevo; la fecha esperada y las notas no.'
              : 'Sin solicitud previa. Queda en borrador; si la política de compras exige aprobación, no se envía hasta que alguien con permiso la apruebe. El envío es un registro interno (este entorno no manda correos).'}
            {permisos.costos ? ' El costo unitario puede quedar pendiente: sin todos los precios la OC no se aprueba ni se envía.'
              : ' El precio de cada línea lo captura quien tiene el permiso de costos («Pagos y costos»); al editar se conservan los precios ya capturados, salvo si cambia el proveedor.'}
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-3 px-4 py-4">
          <CampoSelect label="Proveedor" value={supplier} onChange={elegirProveedor} testId="inv-oc-proveedor"
            options={(cat?.proveedores ?? []).filter((p) => p.active).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))} />
          {cambiaProveedor && (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800" data-testid="inv-oc-cambio-proveedor">
              {permisos.costos
                ? 'Cambiaste el proveedor: los precios del anterior no pasan al nuevo. Escribe los del nuevo proveedor o déjalos pendientes; sin todos los precios la OC no se aprueba ni se envía.'
                : 'Cambiar el proveedor deja todas las líneas con precio pendiente: quien tiene el permiso de costos («Pagos y costos») vuelve a capturarlos antes de que la OC se apruebe y se envíe.'}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <CampoSelect label="Almacén destino" value={warehouse} onChange={setWarehouse} options={(cat?.almacenes ?? []).filter((w) => w.active).map((w) => ({ value: w.id, label: w.name }))} />
            <CampoTexto label="Fecha esperada" type="date" value={fecha} onChange={setFecha} />
          </div>
          <div className="grid gap-2">
            {lineas.map((l, i) => (
              <div key={l.key} className="grid gap-2 rounded-lg border p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">Línea {i + 1}</span>
                  {lineas.length > 1 && <Button variant="ghost" size="sm" className="h-6 px-1.5" onClick={() => setLineas((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 className="h-3 w-3" /></Button>}
                </div>
                <CampoSelect label="Artículo" value={l.sku_id} onChange={(v) => setLinea(l.key, { sku_id: v })}
                  options={(cat?.articulos ?? []).filter((a) => a.active).map((a) => ({ value: a.id, label: `${a.code} · ${a.name} (${a.unit})` }))} />
                <div className="grid grid-cols-2 gap-2">
                  <CampoTexto label="Cantidad" value={l.quantity} onChange={(v) => setLinea(l.key, { quantity: v })} placeholder="0" data-testid={`inv-oc-linea-cantidad-${i}`} />
                  {permisos.costos && (
                    <CampoTexto label="Costo unitario (MXN, opcional)" value={l.unit_cost} onChange={(v) => setLinea(l.key, { unit_cost: v })} placeholder="pendiente" data-testid={`inv-oc-linea-costo-${i}`} />
                  )}
                </div>
              </div>
            ))}
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setLineas((ls) => [...ls, lineaVacia()])}><Plus className="h-3.5 w-3.5" /> Agregar línea</Button>
            {repetidas && <p className="text-xs text-red-700">Un artículo solo puede aparecer una vez por OC.</p>}
          </div>
          <CampoNota label="Notas" value={notas} onChange={setNotas} />
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button className="gap-1.5" disabled={!supplier || !warehouse || !validas || repetidas || busy} onClick={enviar} data-testid="inv-oc-crear">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} {orden ? 'Guardar borrador' : 'Crear OC'}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

// Capturar precios del borrador (AUD-03): solo con el permiso de costos. Se envían las líneas con precio escrito; las demás
// no cambian. Cambiar un precio de una OC aprobada vence su aprobación (el servidor lo aplica).
function CapturarPrecios({ orden, onOpenChange }) {
  const open = !!orden;
  const [precios, setPrecios] = useState({});
  const { run, busy } = useInvCommand();
  useEffect(() => {
    if (open) setPrecios(Object.fromEntries((orden?.lines_list ?? []).map((l) => [l.line, (l.unit_cost ?? '').replace(/\.?0+$/, '')])));
  }, [open, orden]);
  const lineas = (orden?.lines_list ?? []).filter((l) => (precios[l.line] ?? '').trim() !== '');
  const validas = lineas.length > 0 && lineas.every((l) => isQty(precios[l.line].trim(), { positive: false }));
  const enviar = async () => {
    const r = await run(`/inventario/compras/ordenes/${orden.id}/precios`, {
      expected_revision: orden.revision, lines: lineas.map((l) => ({ line: l.line, unit_cost: precios[l.line].trim() })),
    }, { success: (x) => `${x.folio}: precios guardados${x.approval_status === 'pendiente' && orden.approval_status === 'aprobada' ? ' · la aprobación anterior dejó de valer' : ''}` });
    if (r) onOpenChange(false);
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="text-base">Capturar precios · {orden?.folio}</SheetTitle>
          <SheetDescription className="text-xs">
            Costo unitario por línea en MXN. Lo captura quien tiene el permiso de costos; Almacén prepara la OC y la recibe sin ver precios. Sin todos los precios la OC no se aprueba ni se envía.
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-2 px-4 py-4">
          {(orden?.lines_list ?? []).map((l, i) => (
            <div key={l.line} className="grid grid-cols-[1fr_9rem] items-end gap-2 rounded-lg border p-2.5">
              <div className="min-w-0 text-[12px]">
                <span className="font-medium">{l.line}. {l.sku_code} · {l.sku_name}</span>
                <div className="font-mono text-xs text-muted-foreground">{fmtQty(l.quantity, l.unit)}{l.priced ? '' : ' · precio pendiente'}</div>
              </div>
              <CampoTexto label={`Costo por ${l.unit}`} value={precios[l.line] ?? ''} onChange={(v) => setPrecios((p) => ({ ...p, [l.line]: v }))} placeholder="0.00"
                data-testid={`inv-oc-precio-linea-${i}`} />
            </div>
          ))}
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button className="gap-1.5" disabled={!validas || busy} onClick={enviar} data-testid="inv-oc-precios-guardar">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Coins className="h-4 w-4" />} Guardar precios
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

// D21: diferencias al recibir. Lo dañado que se acepta va a cuarentena; lo rechazado y lo que no llegó siguen pendientes en la OC.
const DIFERENCIAS = [
  { campo: 'damaged_accepted', q: 'dq', r: 'dr', label: 'Llegó dañado (se acepta a cuarentena)', testid: 'danado', ayuda: 'Qué daño trae' },
  { campo: 'rejected', q: 'rq', r: 'rr', label: 'Rechazado', testid: 'rechazado', ayuda: 'Por qué se rechaza' },
  { campo: 'missing', q: 'mq', r: 'mr', label: 'No llegó', testid: 'faltante', ayuda: 'Qué dice la remisión' },
];
const DIF_KIND = { danado_aceptado: 'Dañado, aceptado a cuarentena', rechazado: 'Rechazado', faltante: 'No llegó' };

// Recepción contra OC: por línea pendiente, lote existente del artículo o lote nuevo (código + vencimiento) y cantidad.
function RecibirOC({ orden, onOpenChange }) {
  const open = !!orden;
  const [referencia, setReferencia] = useState('');
  const [capturas, setCapturas] = useState({});
  const [cuarentena, setCuarentena] = useState('');
  const { run, busy } = useInvCommand();
  // D21: si el laboratorio tiene varios almacenes de cuarentena activos, quien recibe elige a cuál va lo dañado
  // (vienen en el detalle de la OC, que también lee quien solo recibe).
  const cuarentenas = orden?.quarantine_warehouses ?? [];
  useEffect(() => { if (open) { setReferencia(''); setCapturas({}); setCuarentena(''); } }, [open, orden?.id]);
  const set = (line, patch) => setCapturas((c) => ({ ...c, [line]: { modo: 'nuevo', ...c[line], ...patch } }));
  const pendientes = (orden?.lines_list ?? []).filter((l) => Number(l.pending) > 0);
  const hay = (v, k) => Boolean(v[k]?.trim?.());
  // D21: cada línea puede traer lo bueno, lo dañado que se acepta (a cuarentena), lo rechazado y lo que no llegó; cada diferencia con su motivo.
  const lineas = Object.entries(capturas).filter(([, v]) => v.quantity || DIFERENCIAS.some((d) => hay(v, d.q)));
  const entra = (v) => Boolean(v.quantity) || hay(v, 'dq');
  const difValida = (v) => DIFERENCIAS.every((d) => !hay(v, d.q) || (isQty(v[d.q]) && hay(v, d.r)));
  const sinCaducidad = new Set(pendientes.filter((l) => l.no_expiry).map((l) => String(l.line)));
  const caducidadValida = (line, v) => (v.no_caduca && sinCaducidad.has(line)) || FECHA_RE.test(v.expires_at ?? '');
  const loteValido = (line, v) => !entra(v) || (v.modo === 'existente' ? v.lot_id : (LOTE_RE.test(v.code ?? '') && caducidadValida(line, v)));
  const pideCuarentena = lineas.some(([, v]) => hay(v, 'dq')) && cuarentenas.length > 1;
  const validas = lineas.length > 0 && (!pideCuarentena || Boolean(cuarentena)) && lineas.every(([line, v]) => (!v.quantity || isQty(v.quantity)) && difValida(v) && loteValido(line, v));
  const enviar = async () => {
    const r = await run(`/inventario/compras/ordenes/${orden.id}/recepcion`, {
      expected_revision: orden.revision, reference: referencia.trim() || undefined,
      ...(pideCuarentena ? { quarantine_warehouse_id: cuarentena } : {}),
      lines: lineas.map(([line, v]) => ({
        line: Number(line),
        ...(!entra(v) ? {} : v.modo === 'existente' ? { lot_id: v.lot_id }
          : { new_lot: { code: v.code.trim(), expires_at: v.no_caduca && sinCaducidad.has(line) ? null : v.expires_at } }),
        ...(v.quantity ? { quantity: v.quantity.trim() } : {}),
        ...Object.fromEntries(DIFERENCIAS.filter((d) => hay(v, d.q)).map((d) => [d.campo, { quantity: v[d.q].trim(), reason: v[d.r].trim() }])),
      })),
    }, { success: (x) => `${x.folio}: recepción registrada${x.lines.length ? ` (${x.status === 'recibida' ? 'completa' : 'parcial'}) · ${x.lines.map((l) => `${l.lot_code}${l.lot_created ? ' (nuevo)' : ''}`).join(', ')}` : ' (sin entrada de material)'}${x.differences?.length ? ' · con diferencias' : ''}` });
    if (r) onOpenChange(false);
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="text-base">Recibir {orden?.folio}</SheetTitle>
          <SheetDescription className="text-xs">
            {orden?.supplier} → {orden?.warehouse_name}. Cada lote necesita vencimiento conocido y vigente; recibir más de lo pedido solo dentro de la tolerancia configurada.
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-3 px-4 py-4">
          <CampoTexto label="Referencia (remisión / factura del proveedor)" value={referencia} onChange={setReferencia} placeholder={orden?.folio} />
          {pideCuarentena && (
            <CampoSelect label="Almacén de cuarentena para lo dañado" value={cuarentena} onChange={setCuarentena}
              options={cuarentenas.map((w) => ({ value: w.id, label: w.name }))} testId="inv-oc-cuarentena" />
          )}
          {pendientes.length === 0 && <p className="text-xs text-muted-foreground">No hay líneas pendientes.</p>}
          {pendientes.map((l) => {
            const c = capturas[l.line] ?? { modo: 'nuevo' };
            return (
              <div key={l.line} className="grid gap-2 rounded-lg border p-2.5" data-testid="inv-oc-recibir-linea">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-medium">{l.line}. {l.sku_code} · {l.sku_name}</span>
                  <span className="font-mono text-xs text-muted-foreground">pendiente {fmtQty(l.pending, l.unit)}</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" size="sm" variant={c.modo === 'nuevo' ? 'default' : 'outline'} className="h-7 text-xs" onClick={() => set(l.line, { modo: 'nuevo' })}>Lote nuevo</Button>
                  <Button type="button" size="sm" variant={c.modo === 'existente' ? 'default' : 'outline'} className="h-7 text-xs" onClick={() => set(l.line, { modo: 'existente' })}>Lote existente</Button>
                </div>
                {c.modo === 'existente' ? (
                  <LoteExistente skuId={l.sku_id} value={c.lot_id ?? ''} onChange={(v) => set(l.line, { lot_id: v })} />
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <CampoTexto label="Código de lote" value={c.code ?? ''} onChange={(v) => set(l.line, { code: v })} placeholder="LOTE-0001" data-testid="inv-oc-lote" />
                    <CampoCaducidad value={c.expires_at} onChange={(v) => set(l.line, { expires_at: v })} noCaduca={Boolean(c.no_caduca)}
                      onNoCaduca={(on) => set(l.line, { no_caduca: on })} permitido={l.no_expiry} testId="inv-oc-vence" />
                  </div>
                )}
                <CampoTexto label={`Cantidad recibida en buen estado (${l.unit})`} value={c.quantity ?? ''} onChange={(v) => set(l.line, { quantity: v })} placeholder={l.pending.replace(/\.?0+$/, '')} data-testid="inv-oc-cantidad" />
                {DIFERENCIAS.map((d) => (
                  <div key={d.campo} className="grid grid-cols-2 gap-2">
                    <CampoTexto label={`${d.label} (${l.unit})`} value={c[d.q] ?? ''} onChange={(v) => set(l.line, { [d.q]: v })} data-testid={`inv-oc-${d.testid}`} />
                    <CampoTexto label="Motivo" value={c[d.r] ?? ''} onChange={(v) => set(l.line, { [d.r]: v })} placeholder={d.ayuda} data-testid={`inv-oc-${d.testid}-motivo`} />
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button className="gap-1.5" disabled={!validas || busy} onClick={enviar} data-testid="inv-oc-recibir-confirmar">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageCheck className="h-4 w-4" />} Registrar recepción
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function LoteExistente({ skuId, value, onChange }) {
  const lotes = useInvQuery(`/inventario/lotes?sku_id=${skuId}&limit=100`);
  return (
    <CampoSelect label="Lote" value={value} onChange={onChange}
      placeholder={lotes.data && !lotes.data.items.length ? 'El artículo no tiene lotes: usa «Lote nuevo»' : 'Selecciona…'}
      options={(lotes.data?.items ?? []).map((x) => ({ value: x.id, label: `${x.code} · ${fmtVence(x.expires_at)}`, disabled: !loteVigente(x) }))} />
  );
}

function OCDetalle({ id }) {
  const permisos = usePermisos();
  const query = useInvQuery(`/inventario/compras/ordenes/${id}`);
  const [dialogo, setDialogo] = useState(null); // cancelar | cerrar | aprobar
  const [recibir, setRecibir] = useState(false);
  const [editar, setEditar] = useState(false);
  const [capturar, setCapturar] = useState(false);
  const [corregir, setCorregir] = useState(null); // movimiento de una línea de recepción (D15)
  const { run, busy } = useInvCommand();
  const enviar = (o) => run(`/inventario/compras/ordenes/${o.id}/envio`, { expected_revision: o.revision }, { success: (x) => `${x.folio} enviada (registro interno)` });
  // Aprobación vigente: aprobada y sin cambios relevantes después (huella).
  const vigente = (o) => o.approval_status === 'aprobada' && !o.approval_stale;
  // AUD-03: sin todos los precios no se aprueba ni se envía (los captura quien tiene el permiso de costos).
  const faltan = (o) => (o.missing_prices > 0 ? `Faltan precios en ${o.missing_prices} línea(s): los captura quien tiene el permiso de costos («Pagos y costos»).` : null);
  const bloqueoEnvio = (o) => faltan(o) ?? (o.policy?.requiere_aprobacion && !vigente(o)
    ? `La política de compras exige aprobar la OC antes de enviarla${o.approval_stale ? ' (cambió después de aprobarse)' : ''}.` : null);
  return (
    <QueryState query={query}>
      {(o) => (
        <div className="flex h-full min-h-0 w-full flex-col">
          <div className="shrink-0 border-b bg-card px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-base font-bold text-foreground">{o.folio}</span>
              <span className={cn('whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs font-medium', toneBadge(PO_STATUS[o.status]?.tone))}>{PO_STATUS[o.status]?.label}</span>
              <span className={cn('whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs font-medium', toneBadge(PO_APPROVAL[o.approval_status]?.tone))} data-testid="inv-oc-aprobacion">
                {o.approval_stale ? 'Aprobación vencida por cambios' : PO_APPROVAL[o.approval_status]?.label}
              </span>
              {o.requests.length > 0 && <span className="font-mono text-xs text-muted-foreground">· {o.requests.map((r) => r.folio).join(', ')}</span>}
              {o.status === 'borrador' && o.missing_prices > 0 && (
                <span className={cn('whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs font-medium', toneBadge('amber'))} data-testid="inv-oc-precios-pendientes">
                  {o.missing_prices} línea(s) sin precio
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">{o.supplier} → {o.warehouse_name}{o.total ? ` · total ${fmtMoney(o.total)}` : ''}</p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
              <Field label="Creada" value={`${fmtDateTime(o.created_at)} · ${o.created_by}`} />
              <Field label="Enviada" value={o.sent_at ? `${fmtDateTime(o.sent_at)} · ${o.sent_by}` : '—'} />
              <Field label="Fecha esperada" value={fmtDate(o.expected_date)} />
              <Field label="Aprobación" value={o.approval_status === 'aprobada'
                ? `${o.approval_basis === 'solicitudes' ? `Heredada de ${o.requests.map((r) => r.folio).join(', ')}` : `${o.approved_by}`} · ${fmtDateTime(o.approved_at)}${o.approval_note ? ` · ${o.approval_note}` : ''}`
                : o.approval_status === 'no_requerida' ? `No requerida al enviar${o.send_policy?.origen ? ` (${o.send_policy.origen})` : ''}` : 'Pendiente'} />
              {o.edited_at && <Field label="Último cambio relevante" value={`${fmtDateTime(o.edited_at)} · ${o.edited_by}`} />}
              {o.cancel_reason && <Field label="Cancelación" value={o.cancel_reason} />}
              {o.close_reason && <Field label="Cierre con faltante" value={o.close_reason} />}
              {o.notes && <Field label="Notas" value={o.notes} />}
            </dl>
            <Separator className="my-4" />
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Artículo</th>
                    <th className="px-3 py-2 text-right font-medium">Pedido</th>
                    {o.prices_visible && <th className="px-3 py-2 text-right font-medium">Costo unit.</th>}
                    {o.prices_visible && <th className="px-3 py-2 text-right font-medium">Importe</th>}
                    <th className="px-3 py-2 text-right font-medium">Recibido</th>
                    <th className="px-3 py-2 text-right font-medium">Pendiente</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {o.lines_list.map((l) => (
                    <tr key={l.line}>
                      <td className="px-3 py-2"><span className="font-mono text-xs text-muted-foreground">{l.sku_code}</span><div className="text-foreground">{l.sku_name}</div>
                        {!l.priced && <span className="text-xs font-medium text-amber-700">Precio pendiente</span>}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtQty(l.quantity, l.unit)}</td>
                      {o.prices_visible && <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtMoney(l.unit_cost)}</td>}
                      {o.prices_visible && <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtMoney(l.amount)}</td>}
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">{fmtQty(l.received_qty)}</td>
                      <td className={cn('px-3 py-2 text-right font-mono tabular-nums', Number(l.pending) > 0 ? 'text-amber-700' : 'text-muted-foreground')}>{fmtQty(l.pending)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {o.receipts.length > 0 && (
              <div className="mt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Recepciones</h3>
                <ul className="mt-2 space-y-1.5">
                  {o.receipts.map((r) => (
                    <li key={r.id} className="rounded-md border bg-muted/20 px-2.5 py-1.5 text-xs">
                      <span className="font-medium">{fmtDateTime(r.created_at)} · {r.received_by}</span> · ref. {r.reference}
                      {(r.lines ?? []).map((x) => (
                        <div key={x.movement_id} className="flex items-center gap-2 font-mono text-xs text-muted-foreground" data-testid="inv-oc-recepcion-linea">
                          <span className="min-w-0 flex-1">
                            L{x.po_line} {x.sku_code} {x.lot_code} {fmtQty(x.quantity)}
                            {Number(x.corrected) > 0 && <span className="text-amber-700"> · corregido {fmtQty(x.corrected)}, queda {fmtQty(x.net)}</span>}
                          </span>
                          {permisos.ajustar && Number(x.net) > 0 && (
                            <Button size="sm" variant="ghost" className="h-5 px-1.5 text-xs" data-testid="inv-oc-recepcion-corregir"
                              onClick={() => setCorregir(x.movement_id)}>Corregir</Button>
                          )}
                        </div>
                      ))}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {o.receipts.some((r) => r.differences?.length) && (
              <div className="mt-4" data-testid="inv-oc-diferencias">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Diferencias al recibir</h3>
                <ul className="mt-2 space-y-1.5">
                  {o.receipts.flatMap((r) => r.differences ?? []).map((d) => (
                    <li key={d.id} className="rounded-md border bg-amber-50/40 px-2.5 py-1.5 text-xs" data-testid="inv-oc-diferencia">
                      <span className="font-medium">{DIF_KIND[d.kind] ?? d.kind}</span> · L{d.po_line} {d.sku_code} · <span className="font-mono">{fmtQty(d.quantity)}</span>
                      {d.quarantine_folio && <span className="font-mono"> · {d.quarantine_folio}</span>}
                      <div className="text-muted-foreground">{d.reason}{d.note ? ` · ${d.note}` : ''} · {d.by}, {fmtDateTime(d.created_at)}</div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {o.receipts.length > 0 && (permisos.recibir || permisos.comprar || permisos.costos || permisos.aprobarCompras) && <DevolucionesOC orden={o} puedeDevolver={permisos.recibir} />}
            <div className="mt-4"><Evidencias entidad="orden_compra" id={o.id} puedeSubir={permisos.comprar || permisos.recibir} /></div>
            {corregir && <CorregirCaptura movementId={corregir} onClose={() => setCorregir(null)} />}
            {o.status === 'borrador' && <div className="mt-3"><NoDisponible>Enviar la OC al proveedor por correo no está disponible en este entorno: «Enviar» la registra como enviada.</NoDisponible></div>}
          </div>
          <div className="shrink-0 border-t bg-card px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              {o.can_capture_prices && (
                <Button size="sm" variant="outline" className="gap-1.5" disabled={busy} onClick={() => setCapturar(true)} data-testid="inv-oc-precios"><Coins className="h-3.5 w-3.5" /> Capturar precios</Button>
              )}
              {o.status === 'borrador' && permisos.aprobarCompras && !vigente(o) && (
                <Button size="sm" variant="outline" className="gap-1.5" disabled={busy || Boolean(faltan(o))} title={faltan(o) ?? undefined} onClick={() => setDialogo('aprobar')} data-testid="inv-oc-aprobar"><ShieldCheck className="h-3.5 w-3.5" /> Aprobar</Button>
              )}
              {o.status === 'borrador' && permisos.comprar && (
                <Button size="sm" variant="outline" className="gap-1.5" disabled={busy} onClick={() => setEditar(true)} data-testid="inv-oc-editar"><Pencil className="h-3.5 w-3.5" /> Editar</Button>
              )}
              {o.status === 'borrador' && permisos.comprar && (
                <Button size="sm" className="gap-1.5" disabled={busy || Boolean(bloqueoEnvio(o))} title={bloqueoEnvio(o) ?? undefined} onClick={() => enviar(o)} data-testid="inv-oc-enviar"><Send className="h-3.5 w-3.5" /> Enviar</Button>
              )}
              {o.status === 'borrador' && bloqueoEnvio(o) && <span className="text-xs text-amber-700" data-testid="inv-oc-bloqueo-envio">{bloqueoEnvio(o)}</span>}
              {['enviada', 'parcial'].includes(o.status) && permisos.recibir && (
                <Button size="sm" className="gap-1.5" onClick={() => setRecibir(true)} data-testid="inv-oc-recibir"><PackageCheck className="h-3.5 w-3.5" /> Recibir</Button>
              )}
              {(o.status === 'borrador' || (o.status === 'enviada' && o.receipts.length === 0)) && permisos.comprar && (
                <Button variant="ghost" size="sm" className="gap-1.5 text-red-700" onClick={() => setDialogo('cancelar')} data-testid="inv-oc-cancelar"><XCircle className="h-3.5 w-3.5" /> Cancelar OC</Button>
              )}
              {(o.status === 'parcial' || (o.status === 'enviada' && o.receipts.length > 0)) && permisos.comprar && (
                <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setDialogo('cerrar')} data-testid="inv-oc-cerrar"><Lock className="h-3.5 w-3.5" /> {o.status === 'parcial' ? 'Cerrar con faltante' : 'Cerrar con motivo'}</Button>
              )}
              <span className="ml-auto text-xs text-muted-foreground" data-testid="inv-oc-precios-visibilidad">
                {!o.prices_visible ? 'Precios ocultos: requieren el permiso de costos o el de aprobar compras'
                  : permisos.costos ? 'Precios visibles por el permiso de costos' : 'Precios visibles por el permiso de aprobar compras'}
              </span>
            </div>
          </div>
          <RecibirOC orden={recibir ? o : null} onOpenChange={(v) => !v && setRecibir(false)} />
          <NuevaOC open={editar} onOpenChange={setEditar} orden={editar ? o : null} />
          <CapturarPrecios orden={capturar ? o : null} onOpenChange={(v) => !v && setCapturar(false)} />
          {/* AUD-21: quien aprueba compras ve el precio de cada línea y el total de lo que aprueba. */}
          <MotivoDialog open={dialogo === 'aprobar'} onOpenChange={(v) => !v && setDialogo(null)} busy={busy} label="Comentario de la aprobación"
            title={`Aprobar ${o.folio}`} confirmLabel="Aprobar OC"
            description={`Aprueba proveedor, almacén, líneas y precios tal como están. Si después cambian, la aprobación deja de valer.${o.policy?.aprobador_distinto ? ' Con aprobador distinto, no aprueba quien creó la OC ni quien la modificó.' : ''}`}
            onConfirm={async (nota) => {
              const r = await run(`/inventario/compras/ordenes/${o.id}/aprobacion`, { expected_revision: o.revision, note: nota }, { success: (x) => `${x.folio} aprobada` });
              if (r) setDialogo(null);
              return !!r;
            }}>
            <div className="grid gap-1 rounded-md border bg-muted/30 px-2.5 py-1.5 text-xs" data-testid="inv-oc-aprobar-total">
              <span>{o.supplier} → {o.warehouse_name}</span>
              {o.prices_visible && o.lines_list.map((l) => (
                <span key={l.line} className="font-mono text-xs text-muted-foreground">{l.line}. {l.sku_code} · {fmtQty(l.quantity, l.unit)} × {fmtMoney(l.unit_cost)} = {fmtMoney(l.amount)}</span>
              ))}
              <span className="font-semibold">{o.total ? `Total de la OC: ${fmtMoney(o.total)}` : 'Total no disponible: faltan precios o no tienes permiso para verlos.'}</span>
            </div>
          </MotivoDialog>
          <MotivoDialog open={['cancelar', 'cerrar'].includes(dialogo)} onOpenChange={(v) => !v && setDialogo(null)} busy={busy} destructive={dialogo === 'cancelar'}
            title={dialogo === 'cancelar' ? `Cancelar ${o.folio}` : `Cerrar ${o.folio} con motivo`} confirmLabel={dialogo === 'cancelar' ? 'Cancelar OC' : 'Cerrar OC'}
            description={dialogo === 'cancelar' ? 'Una OC sin recepciones se cancela; con recepciones solo se cierra.' : 'Lo pendiente o rechazado deja de esperarse (sale de «en pedido» del reorden).'}
            onConfirm={async (motivo) => {
              const r = await run(`/inventario/compras/ordenes/${o.id}/${dialogo === 'cancelar' ? 'cancelacion' : 'cierre'}`, { expected_revision: o.revision, reason: motivo },
                { success: (x) => `${x.folio}: ${PO_STATUS[x.status]?.label}` });
              if (r) setDialogo(null);
              return !!r;
            }} />
        </div>
      )}
    </QueryState>
  );
}

export default function OrdenesCompra({ abrirId, onAbierto }) {
  const permisos = usePermisos();
  const [search, setSearch] = useState('');
  const [estado, setEstado] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [nueva, setNueva] = useState(false);
  const q = useDebounced(search.trim());
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (estado !== 'all') params.set('estado', estado);
  const lista = useInvQuery(`/inventario/compras/ordenes?${params}`);
  useEffect(() => { if (abrirId) { setSelectedId(abrirId); onAbierto && onAbierto(); } }, [abrirId, onAbierto]);
  const items = lista.data?.items ?? [];
  const selected = selectedId ?? items[0]?.id ?? null;
  const hasFilters = search.trim() !== '' || estado !== 'all';
  const clear = () => { setSearch(''); setEstado('all'); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar OC o proveedor…" className="h-8 pl-8 text-xs" />
        </div>
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger aria-label="Filtrar por estado" className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {Object.entries(PO_STATUS).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>}
        {permisos.comprar && <Button size="sm" className="h-8 gap-1.5" onClick={() => setNueva(true)} data-testid="inv-oc-nueva"><Plus className="h-3.5 w-3.5" /> OC directa</Button>}
      </div>
      <QueryState query={lista}>
        {() => (items.length === 0 ? (
          <Vacio icon={ShoppingCart} title={hasFilters ? 'Ninguna OC coincide con los filtros' : 'Sin órdenes de compra'} description="Genera una OC desde una solicitud aprobada o crea una OC directa." />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <div className="shrink-0 border-b bg-muted/20 p-2 lg:hidden">
              <Select value={selected ?? ''} onValueChange={setSelectedId}>
                <SelectTrigger aria-label="Orden de compra seleccionada" className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {items.map((o) => <SelectItem key={o.id} value={o.id}>{o.folio} · {o.supplier} · {PO_STATUS[o.status]?.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="hidden min-h-0 w-96 flex-col gap-2 overflow-y-auto border-r bg-muted/20 p-3 lg:flex">
              {items.map((o) => (
                <button key={o.id} onClick={() => setSelectedId(o.id)} data-testid="inv-oc-item"
                  className={cn('w-full rounded-lg border bg-card p-3 text-left transition-colors', selected === o.id ? 'border-primary ring-1 ring-primary/30' : 'border-border hover:border-primary/40')}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">{o.folio}</span>
                    <span className={cn('whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs font-medium', toneBadge(PO_STATUS[o.status]?.tone))}>{PO_STATUS[o.status]?.label}</span>
                  </div>
                  {o.status === 'borrador' && (
                    <span className={cn('mt-1 inline-block whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs font-medium', toneBadge(PO_APPROVAL[o.approval_status]?.tone))}>
                      {o.approval_stale ? 'Aprobación vencida por cambios' : PO_APPROVAL[o.approval_status]?.label}
                    </span>
                  )}
                  <p className="mt-1.5 line-clamp-1 text-[13px] font-medium text-foreground">{o.supplier}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{o.lines_received}/{o.lines} línea(s) recibidas · {o.warehouse_code}{o.total ? ` · ${fmtMoney(o.total)}` : ''}
                    {o.status === 'borrador' && o.missing_prices > 0 ? <span className="text-amber-700"> · precios pendientes</span> : null}</p>
                </button>
              ))}
            </div>
            <div className="flex min-h-0 flex-1">
              {selected && <OCDetalle key={selected} id={selected} />}
            </div>
          </div>
        ))}
      </QueryState>
      <NuevaOC open={nueva} onOpenChange={setNueva} onCreada={setSelectedId} />
    </div>
  );
}
