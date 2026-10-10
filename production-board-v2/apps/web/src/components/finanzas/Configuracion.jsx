import { useEffect, useState } from 'react';
import { Settings2, Tags, CreditCard, Percent, FileText, Building2, Lock, ShieldCheck, Save, History, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { ApiEstado, Badge } from './shared';
import { useComando } from './useComando';
import { useEntorno } from '@/lib/session';

// Configuración financiera: ámbitos versionados del laboratorio (settings_versions). Cada guardado es una versión
// inmutable con motivo; el servidor valida el esquema y la revisión (409 si otro la cambió). Escritura: finanzas.configurar
// (o configuracion.gestionar). En desarrollo, los valores de la semilla son ejemplos que el laboratorio debe confirmar.
// Fase 2: días de crédito de proveedores (finanzas.cxp) y depreciación (finanzas.depreciacion, decisión pendiente del
// negocio). El método de costeo de inventario y la vida útil de equipos se muestran como referencia: se editan en su módulo.
const AMBITOS = ['finanzas.credito', 'finanzas.aging', 'finanzas.cxp', 'finanzas.depreciacion', 'finanzas.estimaciones_flujo', 'inventario.costeo',
  'equipos.vida_util', 'comercial.precios', 'produccion.costos'];
const EDITABLES_AQUI = new Set(['finanzas.credito', 'finanzas.aging', 'finanzas.cxp', 'finanzas.depreciacion', 'finanzas.estimaciones_flujo']);
const METODOS_DEPRECIACION = { linea_recta: 'Línea recta', saldos_decrecientes: 'Saldos decrecientes' };
const ETIQUETAS = {
  dias_credito_default: 'Días de crédito por defecto (si el cliente no tiene los suyos)', avisar_tope_credito: 'Avisar cuando el saldo excede el límite de crédito del cliente',
  bloquear_con_vencido: 'Bloquear la aprobación de órdenes de clientes con cargos vencidos', precio_por_segmento: 'Precio por segmento', redondeo: 'Redondeo de precios',
  mostrar_iva_incluido: 'Mostrar IVA incluido (solo preferencia; sin cálculo fiscal)', costo_demora_up_dia: 'Costo de demora por UP y día', costo_hora_espera_wip: 'Costo por hora de espera en proceso',
  margen_promedio_up: 'Margen promedio por UP', costo_retrabajo_up: 'Costo de un retrabajo', costo_hora_restriccion: 'Costo de una hora de la restricción',
  'finanzas.cxp.dias_credito_default': 'Días de crédito de proveedores por defecto', dias_por_proveedor: 'Días de crédito por proveedor (código)',
  tolerancia_factura_pct: 'Tolerancia de la factura de proveedor (%)', excedente_autoriza_otra_persona: 'El excedente de una factura lo autoriza otra persona',
  metodo: 'Método', valor_residual_pct: 'Valor residual (% del costo)', factor_saldos_decrecientes: 'Factor de saldos decrecientes',
  fecha_base: 'Fecha base (compra o instalación)', vida_util_default_anios: 'Vida útil por defecto (años)', umbral_evaluar_pct: 'Umbral para evaluar reposición (% de vida)',
  evaluar_con_desgaste_alto: 'Evaluar con desgaste alto', estimacion_reposicion: 'Estimación operativa de reposición', moneda: 'Moneda',
};
const etiqueta = (scope, k) => ETIQUETAS[`${scope}.${k}`] || ETIQUETAS[k] || k;
// Valores con nombre propio (el resto se muestra tal cual). Redondeo de precios: DP1, al centavo por línea (H-73).
const VALORES = { 'comercial.precios.redondeo': { ninguno: 'Al centavo por línea, mitad hacia arriba (el total no se redondea)' } };
const textoValor = (v, scope, k) => (VALORES[`${scope}.${k}`]?.[v] ?? (typeof v === 'boolean' ? (v ? 'Sí' : 'No') : Array.isArray(v) ? v.join(', ') : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}: ${x}`).join(' · ') : String(v)));

function Formulario({ scope, payload, onChange }) {
  if (scope === 'finanzas.credito') {
    return (
      <div className="grid gap-3">
        <div className="grid gap-1.5">
          <Label className="text-xs" htmlFor="cfg-dias">{ETIQUETAS.dias_credito_default}</Label>
          <Input id="cfg-dias" type="number" min={0} max={365} value={payload.dias_credito_default ?? ''} onChange={(e) => onChange({ ...payload, dias_credito_default: e.target.value === '' ? '' : Number(e.target.value) })} className="h-8 w-32 text-xs" />
        </div>
        {['avisar_tope_credito', 'bloquear_con_vencido'].map((k) => (
          <label key={k} className="flex items-center justify-between gap-3 text-xs">
            <span>{ETIQUETAS[k]}</span>
            <Switch checked={Boolean(payload[k])} onCheckedChange={(x) => onChange({ ...payload, [k]: x })} aria-label={ETIQUETAS[k]} />
          </label>
        ))}
      </div>
    );
  }
  if (scope === 'finanzas.aging') {
    return (
      <div className="grid gap-1.5">
        <Label className="text-xs" htmlFor="cfg-tramos">Límites de los tramos (días vencidos, crecientes, separados por coma)</Label>
        <Input id="cfg-tramos" value={payload._texto ?? (payload.limites_dias || []).join(', ')} onChange={(e) => onChange({ ...payload, _texto: e.target.value })} className="h-8 text-xs" placeholder="30, 60, 90" />
        <p className="text-[10px] text-muted-foreground">Con 30, 60, 90 los tramos son: Corriente, 1–30, 31–60, 61–90 y Más de 90 días.</p>
      </div>
    );
  }
  if (scope === 'finanzas.estimaciones_flujo') {
    const pct = payload.material_pct_por_linea || {};
    return (
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {Object.keys({ fija: 0, removible: 0, implanto: 0, otros: 0, ...pct }).map((k) => (
            <div key={k} className="grid gap-1">
              <Label className="text-[11px]" htmlFor={`cfg-mat-${k}`}>Material % · {k}</Label>
              <Input id={`cfg-mat-${k}`} type="number" min={0} max={100} step="0.1" value={pct[k] ?? ''} className="h-8 text-xs"
                onChange={(e) => onChange({ ...payload, material_pct_por_linea: { ...pct, [k]: e.target.value === '' ? '' : Number(e.target.value) } })} />
            </div>
          ))}
        </div>
        <div className="grid gap-1.5">
          <Label className="text-xs" htmlFor="cfg-mano">Mano de obra estimada por minuto de proceso (MXN)</Label>
          <Input id="cfg-mano" type="number" min={0} step="0.01" value={payload.mano_obra_por_minuto ?? ''} className="h-8 w-40 text-xs"
            onChange={(e) => onChange({ ...payload, mano_obra_por_minuto: e.target.value === '' ? '' : Number(e.target.value) })} />
        </div>
      </div>
    );
  }
  if (scope === 'finanzas.cxp') {
    const filas = payload._filas ?? Object.entries(payload.dias_por_proveedor || {}).map(([code, dias]) => ({ code, dias }));
    const set = (f) => onChange({ ...payload, _filas: f });
    return (
      <div className="grid gap-3">
        <div className="grid gap-1.5">
          <Label className="text-xs" htmlFor="cfg-cxp-dias">{etiqueta(scope, 'dias_credito_default')}</Label>
          <Input id="cfg-cxp-dias" type="number" min={0} max={365} value={payload.dias_credito_default ?? ''} className="h-8 w-32 text-xs"
            onChange={(e) => onChange({ ...payload, dias_credito_default: e.target.value === '' ? '' : Number(e.target.value) })} />
          <p className="text-[10px] text-muted-foreground">El catálogo de proveedores de Inventarios no tiene días de crédito: aquí se fijan para el vencimiento de sus facturas.</p>
        </div>
        <div className="grid gap-1.5">
          <Label className="text-xs">{ETIQUETAS.dias_por_proveedor}</Label>
          {filas.map((f, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input value={f.code} onChange={(e) => set(filas.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} placeholder="PRV-A" className="h-8 w-32 font-mono text-xs" aria-label={`Código de proveedor ${i + 1}`} />
              <Input type="number" min={0} max={365} value={f.dias} onChange={(e) => set(filas.map((x, j) => (j === i ? { ...x, dias: e.target.value === '' ? '' : Number(e.target.value) } : x)))}
                className="h-8 w-24 text-xs" aria-label={`Días de crédito del proveedor ${i + 1}`} />
              <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => set(filas.filter((_, j) => j !== i))} aria-label="Quitar proveedor"><X className="h-3.5 w-3.5" /></Button>
            </div>
          ))}
          <Button variant="outline" size="sm" className="h-7 w-fit gap-1 bg-card text-[11px]" onClick={() => set([...filas, { code: '', dias: '' }])}><Plus className="h-3.5 w-3.5" /> Agregar proveedor</Button>
        </div>
      </div>
    );
  }
  if (scope === 'finanzas.depreciacion') {
    return (
      <div className="grid gap-3">
        <div className="grid gap-1.5">
          <Label className="text-xs">{ETIQUETAS.metodo}</Label>
          <Select value={payload.metodo || ''} onValueChange={(x) => onChange({ ...payload, metodo: x })}>
            <SelectTrigger className="h-8 w-56 text-xs" aria-label="Método de depreciación"><SelectValue placeholder="Selecciona" /></SelectTrigger>
            <SelectContent>{Object.entries(METODOS_DEPRECIACION).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="cfg-residual">{ETIQUETAS.valor_residual_pct}</Label>
            <Input id="cfg-residual" type="number" min={0} max={100} step="0.1" value={payload.valor_residual_pct ?? ''} className="h-8 text-xs"
              onChange={(e) => onChange({ ...payload, valor_residual_pct: e.target.value === '' ? '' : Number(e.target.value) })} />
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="cfg-factor">{ETIQUETAS.factor_saldos_decrecientes}</Label>
            <Input id="cfg-factor" type="number" min={1} max={3} step="0.1" value={payload.factor_saldos_decrecientes ?? ''} className="h-8 text-xs"
              onChange={(e) => onChange({ ...payload, factor_saldos_decrecientes: e.target.value === '' ? '' : Number(e.target.value) })} />
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label className="text-xs">{ETIQUETAS.fecha_base}</Label>
          <Select value={payload.fecha_base || ''} onValueChange={(x) => onChange({ ...payload, fecha_base: x })}>
            <SelectTrigger className="h-8 w-56 text-xs" aria-label="Fecha base de la depreciación"><SelectValue placeholder="Selecciona" /></SelectTrigger>
            <SelectContent><SelectItem value="compra">Fecha de compra</SelectItem><SelectItem value="instalacion">Fecha de instalación</SelectItem></SelectContent>
          </Select>
        </div>
        <p className="text-[10px] text-muted-foreground">Depreciación de gestión, no fiscal. El factor solo aplica a saldos decrecientes (p. ej. 2 = doble saldo decreciente).</p>
      </div>
    );
  }
  return null;
}

// Normaliza el borrador al esquema del servidor (sin campos auxiliares; vacíos fuera).
function payloadFinal(scope, p) {
  if (scope === 'finanzas.aging') {
    const lista = String(p._texto ?? (p.limites_dias || []).join(',')).split(',').map((x) => x.trim()).filter(Boolean).map(Number);
    return { limites_dias: lista };
  }
  if (scope === 'finanzas.estimaciones_flujo') {
    return { material_pct_por_linea: Object.fromEntries(Object.entries(p.material_pct_por_linea || {}).filter(([, x]) => x !== '')), mano_obra_por_minuto: p.mano_obra_por_minuto };
  }
  if (scope === 'finanzas.cxp') {
    // AUD-110: la tolerancia y «lo autoriza otra persona» se editan en Configuración › Finanzas; aquí se conservan como están
    // (antes se perdían al guardar desde esta pestaña y la regla volvía a encendida).
    const { _filas, ...resto } = p;
    const filas = _filas ?? Object.entries(p.dias_por_proveedor || {}).map(([code, dias]) => ({ code, dias }));
    return { ...resto, dias_credito_default: p.dias_credito_default,
      dias_por_proveedor: Object.fromEntries(filas.filter((f) => String(f.code).trim() && f.dias !== '').map((f) => [String(f.code).trim(), f.dias])) };
  }
  return p;
}

function AmbitoCard({ item }) {
  const det = useApiQuery(`/configuracion/ajustes/${item.scope}`, { keepPrevious: false });
  const [editando, setEditando] = useState(false);
  const [borrador, setBorrador] = useState(null);
  const [motivo, setMotivo] = useState('');
  const { run, busy } = useComando();
  useEffect(() => { if (!editando) { setBorrador(det.data?.payload ? { ...det.data.payload } : null); setMotivo(''); } }, [det.data, editando]);
  const editableAqui = EDITABLES_AQUI.has(item.scope) && det.data?.puede_editar;
  const guardar = async () => {
    const res = await run(`/configuracion/ajustes/${item.scope}`, { expected_revision: det.data.revision, payload: payloadFinal(item.scope, borrador || {}), reason: motivo.trim() }, {
      exito: (r) => `${item.titulo}: versión ${r.revision} guardada`,
      onError: (e) => { if (e.code === 'REVISION_CAMBIO') det.reload(); },
    });
    if (res.ok) { setEditando(false); det.reload(); }
  };
  return (
    <div className="flex flex-col rounded-xl border bg-card p-4" data-testid={`fin-cfg-${item.scope}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[13px] font-semibold text-foreground">{item.titulo}</p>
          <p className="font-mono text-[10px] text-muted-foreground">{item.scope}</p>
        </div>
        {item.configurado ? <Badge tone="emerald">Versión {item.revision}</Badge> : <Badge tone="amber">Sin configurar</Badge>}
      </div>
      <ApiEstado query={det} loadingLabel="Cargando…">
        {(d) => (
          <div className="mt-3 flex flex-1 flex-col gap-3">
            {editando ? (
              <>
                <Formulario scope={item.scope} payload={borrador || {}} onChange={setBorrador} />
                <div className="grid gap-1.5">
                  <Label className="text-xs" htmlFor={`cfg-motivo-${item.scope}`}>Motivo del cambio</Label>
                  <Input id={`cfg-motivo-${item.scope}`} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} className="h-8 text-xs" placeholder="Obligatorio (queda en el historial)" />
                </div>
                <div className="flex gap-2">
                  <Button size="sm" className="gap-1.5" onClick={guardar} disabled={!motivo.trim() || busy}><Save className="h-3.5 w-3.5" /> Guardar versión</Button>
                  <Button size="sm" variant="outline" onClick={() => setEditando(false)}>Cancelar</Button>
                </div>
              </>
            ) : d.payload ? (
              <dl className="grid gap-1.5">
                {Object.entries(d.payload).map(([k, x]) => (
                  <div key={k} className="flex items-start justify-between gap-3 text-[12px]">
                    <dt className="text-muted-foreground">{etiqueta(item.scope, k)}</dt>
                    <dd className="text-right font-mono">{k === 'metodo' && METODOS_DEPRECIACION[x] ? METODOS_DEPRECIACION[x] : textoValor(x, item.scope, k)}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-[11px] text-amber-800">Sin configuración vigente: las vistas que dependen de ella muestran «configuración pendiente».</p>
            )}
            {!editando && (
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  <History className="h-3 w-3" /> {d.versiones[0] ? `${d.versiones[0].actor} · ${new Date(d.versiones[0].created_at).toLocaleDateString('es-MX')} · ${d.versiones[0].reason || 'sin motivo'}` : 'Sin versiones'}
                </span>
                {editableAqui ? (
                  <Button size="sm" variant="outline" className="h-7 bg-card text-[11px]" onClick={() => setEditando(true)}>Editar</Button>
                ) : (
                  <span className="text-[10px] text-muted-foreground">{EDITABLES_AQUI.has(item.scope) ? 'Solo lectura para tu perfil' : 'Se edita en su módulo (Configuración, Producción, Inventarios o Equipos)'}</span>
                )}
              </div>
            )}
          </div>
        )}
      </ApiEstado>
    </div>
  );
}

const FUERA = [
  { icon: Tags, titulo: 'Listas de precios', texto: 'Las listas por cliente y segmento viven en Configuración y Dentistas; Finanzas usa el importe congelado al aprobar la orden.' },
  { icon: CreditCard, titulo: 'Métodos de pago', texto: 'Fijados por la política ACC-04: solo efectivo y transferencia, por usuarios internos con la concesión de pago manual (se concede en Configuración). Sin cuentas bancarias ni pasarela.' },
  { icon: Percent, titulo: 'Anticipos y parcialidades', texto: 'Regla confirmada: un pago sin aplicar es anticipo y se aplica (FIFO por fecha) al nacer el cargo de la orden. No hay porcentajes de anticipo configurables.' },
  { icon: FileText, titulo: 'Comprobantes', texto: 'El estado de cuenta se imprime desde su pestaña. No hay plantillas ni envío por correo en este entorno.' },
  { icon: Building2, titulo: 'Datos fiscales', texto: 'Fuera de alcance: sin CFDI, timbrado, RFC validado ni facturación fiscal. «Facturar» en este sistema solo autoriza notas internas; las facturas de proveedor se capturan con el importe total del documento, sin calcular IVA.' },
];

const Configuracion = () => {
  const lista = useApiQuery('/configuracion/ajustes');
  const entorno = useEntorno();
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
      <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
        <Lock className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          Políticas versionadas del laboratorio: cada cambio lleva su motivo. Sin reglas fiscales.
          {entorno === 'desarrollo' && ' Los valores de la semilla son ejemplos tomados del prototipo: confírmalos o cámbialos.'}
        </p>
      </div>
      <div className="mt-4 flex items-center gap-2">
        <Settings2 className="h-4 w-4 text-primary" />
        <h2 className="text-sm font-semibold">Configuración financiera</h2>
      </div>
      <ApiEstado query={lista} loadingLabel="Cargando configuración…" restrictedTitle="Configuración restringida">
        {(d) => {
          const items = AMBITOS.map((s) => d.items.find((x) => x.scope === s)).filter(Boolean);
          return (
            <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {items.map((it) => <AmbitoCard key={it.scope} item={it} />)}
            </div>
          );
        }}
      </ApiEstado>
      <div className="mt-6 flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">Fuera del alcance de esta pantalla</h2>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {FUERA.map((s) => {
          const Icon = s.icon;
          return (
            <div key={s.titulo} className={cn('flex flex-col rounded-xl border bg-card p-4 opacity-90')}>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600"><Icon className="h-4 w-4" strokeWidth={1.8} /></span>
              <p className="mt-3 text-[13px] font-semibold text-foreground">{s.titulo}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{s.texto}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default Configuracion;
