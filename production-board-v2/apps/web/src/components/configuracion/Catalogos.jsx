import { useState } from 'react';
import {CAPTURA_CATALOGOS_UI,AtributosCatalogoCaptura,erroresAtributosCatalogoCaptura,cuerpoAtributosCatalogoCaptura} from './CapturaCatalogosCampos';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { Aviso, Campo, CompactTable, Confirmar, Consulta, EstadoPill, RowMenu, mensajeError } from './shared';
import { COLORES_REPARTO, DIAS_REPARTO } from '../../../../../shared/reparto-colores.mjs';
import { fechaHora as fechaHoraLab } from '@/lib/fechas';

// ESC-C4: color de reparto y días de salida de una zona de entrega (la etiqueta del bulto los imprime).
const muestraColor = (clave) => COLORES_REPARTO[clave] ?? null;
function AtributosZona({ value, disabled, onChange }) {
  const dias = value?.dias ?? [];
  return (
    <>
      <Campo label="Color de la zona" htmlFor="zona-color" hint="El color con que se marca el bulto de esta zona. Sin color: la etiqueta la imprime sin fondo.">
        <select id="zona-color" value={value?.color ?? ''} disabled={disabled} onChange={(e) => onChange({ ...value, dias, color: e.target.value || null })}
          className="h-8 rounded-md border bg-background px-2 text-xs">
          <option value="">Sin color</option>
          {Object.entries(COLORES_REPARTO).map(([k, c]) => <option key={k} value={k}>{c.nombre}</option>)}
        </select>
      </Campo>
      <Campo label="Días de reparto" htmlFor="zona-dias">
        <div id="zona-dias" className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6, 7].map((d) => (
            <label key={d} className="flex items-center gap-1 text-xs">
              <input type="checkbox" disabled={disabled} checked={dias.includes(d)}
                onChange={(e) => onChange({ ...value, color: value?.color ?? null, dias: e.target.checked ? [...dias, d].sort((a, b) => a - b) : dias.filter((x) => x !== d) })} />
              {DIAS_REPARTO[d].nombre}
            </label>
          ))}
        </div>
      </Campo>
    </>
  );
}
const ChipColor = ({ clave }) => {
  const c = muestraColor(clave);
  return c ? <span className="rounded px-1.5 py-0.5 text-xs font-bold uppercase" style={{ background: c.fondo, color: c.texto }}>{c.nombre}</span> : <span className="text-muted-foreground">—</span>;
};

// Catálogo técnico (tech_catalog_items). El código es la identidad estable que guardan los documentos: no se edita y
// los elementos no se borran (desactivar no altera documentos previos).
function ElementoDialog({ clave, titulo, item, onClose, onDone }) {
  const captura=Boolean(CAPTURA_CATALOGOS_UI[clave]),interno=clave==='pruebas',zona=clave==='zonas';
  const sistemas=useApiQuery(clave==='implante_conexiones'?'/configuracion/catalogos/implante_sistemas?inactivos=1':null);
  const { enviarComando } = useCommand();
  const [form, setForm] = useState({ code: item?.code ?? '', label: item?.label ?? '', description: item?.description ?? '', ordinal: item ? String(item.ordinal) : '',attributes:item?.attributes??{} });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const codigoOk = /^[a-z0-9][a-z0-9_.-]{0,39}$/.test(form.code.trim());
  const ordinalOk = form.ordinal.trim() === '' || (/^\d+$/.test(form.ordinal.trim()) && Number(form.ordinal) <= 100000);
  const valido = (item || interno || codigoOk) && (!captura||!erroresAtributosCatalogoCaptura(clave,form.attributes).length) && form.label.trim() && form.label.trim().length <= 160 && form.description.length <= 1000 && ordinalOk;
  const enviar = async () => {
    setOcupado(true); setError('');
    const ordinal = form.ordinal.trim() === '' ? undefined : Number(form.ordinal);
    const campos = { label: form.label.trim(), description: form.description.trim() || null, ...(captura?{attributes:cuerpoAtributosCatalogoCaptura(clave,form.attributes)}:{}), ...(zona?{attributes:{color:form.attributes?.color??null,dias:form.attributes?.dias??[]}}:{}), ...(ordinal === undefined ? {} : { ordinal }) };
    try {
      if (item) await enviarComando(`/configuracion/catalogos/${clave}/${item.id}`, { ...campos, expected_revision: item.revision, active: item.active });
      else await enviarComando(`/configuracion/catalogos/${clave}`, { ...campos, ...(interno?{}:{code:form.code.trim()}) });
      toast.success(item ? 'Elemento actualizado' : 'Elemento agregado', { description: `${titulo} · ${form.label.trim()}` });
      onDone();
    } catch (e) {
      setError(e.status === 409 && e.code === 'REVISION_CAMBIO' ? `${mensajeError(e)}. Cierra y vuelve a abrir para ver la versión vigente.` : mensajeError(e));
    } finally { setOcupado(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{item ? `Editar ${interno?item.label:item.code}` : `Agregar a ${titulo}`}</DialogTitle>
          <DialogDescription className="text-xs">{interno?'El laboratorio escribe el nombre. El código interno se asigna solo y se conserva.':'La clave identifica al elemento en los documentos y no se puede cambiar.'}</DialogDescription>
        </DialogHeader>
        {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
        {!item && !interno && (
          <Campo label="Clave" htmlFor="cat-code" hint="Minúsculas, números, punto, guion o guion bajo (máx. 40)." error={form.code && !codigoOk ? 'Formato no válido.' : null}>
            <Input id="cat-code" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} maxLength={40} className="h-8 font-mono text-xs" />
          </Campo>
        )}
        <Campo label="Nombre" htmlFor="cat-label"><Input id="cat-label" value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} maxLength={captura?undefined:160} className="h-8 text-xs" /></Campo>
        <Campo label="Descripción (opcional)" htmlFor="cat-desc">
          <Textarea id="cat-desc" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} maxLength={captura?undefined:1000} rows={2} className="text-xs" />
        </Campo>
        <Campo label="Orden" htmlFor="cat-ord" hint={item ? 'Posición en las listas (menor primero).' : 'Vacío: al final de la lista.'} error={ordinalOk ? null : 'Número entero de 0 a 100000.'}>
          <Input id="cat-ord" value={form.ordinal} onChange={(e) => setForm((f) => ({ ...f, ordinal: e.target.value }))} inputMode="numeric" className="h-8 w-28 font-mono text-xs" />
        </Campo>
        {zona&&<AtributosZona value={form.attributes} disabled={ocupado} onChange={attributes=>setForm(f=>({...f,attributes}))}/>}
        {captura&&<AtributosCatalogoCaptura clave={clave} value={form.attributes} systems={sistemas.data?.items??[]} disabled={ocupado} onChange={attributes=>setForm(f=>({...f,attributes}))}/>}
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
          <Button size="sm" onClick={enviar} disabled={ocupado || !valido}>{ocupado ? 'Guardando…' : item ? 'Guardar' : 'Agregar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CatalogoView({ clave }) {
  const captura=Boolean(CAPTURA_CATALOGOS_UI[clave]),interno=clave==='pruebas';
  const { enviarComando } = useCommand();
  const [inactivos, setInactivos] = useState(false);
  const query = useApiQuery(`/configuracion/catalogos/${clave}?inactivos=${inactivos ? '1' : '0'}`);
  const [dialogo, setDialogo] = useState(null);
  const [estado, setEstado] = useState(null);
  const [historial,setHistorial]=useState(null);
  const history=useApiQuery(historial?`/configuracion/catalogos/${clave}/${historial.id}/versiones`:null);
  const [ocupado, setOcupado] = useState(false);
  const cambiarEstado = async () => {
    setOcupado(true);
    try {
      await enviarComando(`/configuracion/catalogos/${clave}/${estado.id}`, { expected_revision: estado.revision, label: estado.label, description: estado.description, ordinal: estado.ordinal, ...(captura?{attributes:estado.attributes}:{}), active: !estado.active });
      toast.success(estado.active ? 'Elemento desactivado' : 'Elemento reactivado', { description: estado.label });
      setEstado(null);
      query.reload();
    } catch (e) { toast.error(mensajeError(e)); } finally { setOcupado(false); }
  };
  return (
    <Consulta query={query} label="Cargando catálogo…" restricted="Tu perfil no puede consultar este catálogo.">
      {(data) => (
        <div className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3 pt-2">
            <p className="text-xs text-muted-foreground">{data.items.length} registros{inactivos ? ' (incluye inactivos)' : ' activos'}</p>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Switch checked={inactivos} onCheckedChange={setInactivos} aria-label={`Mostrar inactivos de ${data.titulo}`} /> Mostrar inactivos
              </label>
              <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!data.puede_editar} title={data.puede_editar ? undefined : 'Tu perfil no puede editar este catálogo'}
                onClick={() => setDialogo({ item: null })}>
                <Plus className="h-3.5 w-3.5" /> Agregar
              </Button>
            </div>
          </div>
          <CompactTable
            rows={data.items}
            rowClassName={(r) => (r.active ? undefined : 'opacity-60')}
            columns={[
              ...(interno?[]:[{ key: 'code', label: 'Clave', render: (r) => <span className="font-mono text-xs text-muted-foreground">{r.code}</span> }]),
              { key: 'label', label: 'Nombre', render: (r) => <span className="font-medium text-foreground">{r.label}</span> },
              ...(clave==='zonas'?[
                { key: 'color', label: 'Color', render: (r) => <ChipColor clave={r.attributes?.color} /> },
                { key: 'dias', label: 'Días', render: (r) => <span className="whitespace-nowrap text-muted-foreground">{(r.attributes?.dias ?? []).map((d) => DIAS_REPARTO[d]?.nombre.slice(0, 3)).join(' · ') || '—'}</span> },
              ]:[]),
              { key: 'description', label: 'Descripción', render: (r) => <span className="text-muted-foreground">{r.description || '—'}</span> },
              { key: 'estado', label: 'Estado', cellClassName: 'whitespace-nowrap', render: (r) => <EstadoPill estado={r.active ? 'activo' : 'inactivo'} /> },
              { key: 'acciones', label: '', className: 'w-10', render: (r) => (
                <RowMenu label={`Acciones de ${r.label}`} acciones={[
                  ...(captura?[{label:'Ver versiones…',onSelect:()=>setHistorial(r)}]:[]),
                  { label: 'Editar…', disabled: !data.puede_editar, onSelect: () => setDialogo({ item: r }) },
                  { label: r.active ? 'Desactivar' : 'Reactivar', destructive: r.active, disabled: !data.puede_editar, onSelect: () => setEstado(r) },
                ]} />
              ) },
            ]}
          />
          {dialogo && <ElementoDialog clave={clave} titulo={data.titulo} item={dialogo.item} onClose={() => setDialogo(null)} onDone={() => { setDialogo(null); query.reload(); }} />}
          {historial&&<Dialog open onOpenChange={v=>{if(!v)setHistorial(null);}}><DialogContent><DialogHeader><DialogTitle>Versiones de {historial.label}</DialogTitle><DialogDescription>Historia de nombres, atributos y bajas. No se modifica.</DialogDescription></DialogHeader><Consulta query={history} label="Cargando versiones…">{result=><ol>{result.items.map(v=><li key={v.revision}><strong>Versión {v.revision} · {v.label}</strong><p>{v.active?'Activo':'Inactivo'} · {fechaHoraLab(v.recorded_at)}</p><AtributosCatalogoCaptura clave={clave} value={v.attributes} disabled onChange={()=>{}}/><p>{v.actor_id?'Autor registrado en la auditoría.':'Autor no registrado.'}</p></li>)}</ol>}</Consulta></DialogContent></Dialog>}
          <Confirmar abierto={Boolean(estado)} titulo={estado?.active ? 'Desactivar elemento' : 'Reactivar elemento'} accion={estado?.active ? 'Desactivar' : 'Reactivar'}
            destructiva={estado?.active} ocupado={ocupado} onConfirmar={cambiarEstado} onCancelar={() => setEstado(null)}
            descripcion={estado?.active
              ? <p>«{estado?.label}» dejará de ofrecerse en las listas. Los documentos que ya lo usan no cambian.</p>
              : <p>«{estado?.label}» volverá a ofrecerse en las listas.</p>} />
        </div>
      )}
    </Consulta>
  );
}
