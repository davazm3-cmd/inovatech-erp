import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, History, Info, Lock, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { api } from '@/lib/api';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { CONTRA, contrasteMinimo } from '@/lib/marca';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { Aviso, ConfigSection, Consulta, Fichas, SettingRow, NativeSelect, avisarCambio, fechaHora, mensajeError, useRecargaAlCambiar } from './shared';

// Borradores de la categoría visible: cada sección versionada se registra para que la barra de guardado de la página
// guarde todas las secciones modificadas con un mismo motivo (una versión nueva por ámbito).
export const BorradoresContext = createContext(null);
export const useBorradores = () => useContext(BorradoresContext);
// Ámbitos registrados en este servidor (GET /configuracion/ajustes, solo con configuracion.leer, que lee todos): una sección
// «pendiente de integración» cuyo ámbito no figura muestra su aviso sin consultarlo. Sin lista (null), la sección consulta su
// ámbito y decide por la respuesta. Valor: { cargando, scopes: Set | null } o null.
export const RegistradosContext = createContext(null);

// Tipos de campo (estructura.js): toggle · select · text · textarea · color · int · decimal (número) · texto-num (decimal
// como texto, p. ej. dinero) · date · multi (varias opciones) · const (valor fijo) · enteros (lista corta de enteros, p. ej.
// límites de tramos) · info (sin dato) · grupo · registro (claves editables) · lista (filas de objetos). En un grupo,
// `opcional: true` permite omitir el subcampo.
// Las opciones pueden ser una lista o una función del contexto (catálogos cargados por la sección).
const opcionesDe = (field, ctx) => (typeof field.options === 'function' ? field.options(ctx) : field.options) ?? [];
const SIMPLES = new Set(['toggle', 'select', 'text', 'textarea', 'color', 'int', 'decimal', 'texto-num', 'date', 'multi', 'const', 'enteros']);
const esSimple = (f) => SIMPLES.has(f.type);

// ── Conversión payload ↔ formulario y validación de cliente (el servidor vuelve a validar con su esquema) ───────────
function aFormulario(field, valor) {
  switch (field.type) {
    case 'toggle': return Boolean(valor);
    case 'int': case 'decimal': case 'texto-num': return valor === null || valor === undefined ? '' : String(valor);
    case 'select': return valor === null || valor === undefined ? '' : String(valor);
    case 'text': case 'textarea': case 'color': case 'date': return valor ?? '';
    case 'multi': return Array.isArray(valor) ? [...valor] : [];
    case 'enteros': return Array.isArray(valor) ? valor.map(String) : [];
    case 'const': return field.valor;
    case 'grupo': return Object.fromEntries(field.fields.map((f) => [f.id, aFormularioCampo(f, valor?.[f.id])]));
    case 'registro': return Object.entries(valor ?? {}).map(([clave, v]) => ({ clave, valor: aFormulario(field.value, v) }));
    case 'lista': return (Array.isArray(valor) ? valor : []).map((fila) => aFormulario({ type: 'grupo', fields: field.fields }, fila));
    default: return null;
  }
}
function aFormularioCampo(f, valor) {
  return f.opcional ? { presente: valor !== undefined && valor !== null, valor: aFormulario(f, valor ?? undefined) } : aFormulario(f, valor);
}
// Sin configuración vigente, un campo puede proponer su valor `inicial` (p. ej., el método de costeo aprobado, D11).
export const formularioDe = (fields, payload) =>
  Object.fromEntries(fields.filter((f) => f.type !== 'info').map((f) => [f.id, aFormulario(f, payload ? (payload[f.id] ?? f.inicial) : f.inicial)]));
// Fila nueva de una lista (valores vacíos o los que proponga la definición).
const filaNueva = (field, extra = {}) => ({ ...aFormulario({ type: 'grupo', fields: field.fields }, undefined), ...(field.nuevo ?? {}), ...extra });

// El tope técnico de un entero de base de datos (2147483647) no es un límite que le importe a quien captura: solo se pide el mínimo.
const TOPE_TECNICO = 2147483647;
export function mensajeRango({ min, max }) {
  const sinTope = max === undefined || max >= TOPE_TECNICO;
  if (min !== undefined && sinTope) return `Debe ser ${min} o más.`;
  if (min === undefined && max !== undefined) return `Debe ser ${max} o menos.`;
  return `Debe estar entre ${min} y ${max}.`;
}
function numero(field, texto, ruta, errores, entero) {
  const t = String(texto ?? '').trim().replace(',', '.');
  if (!t && field.nullable) return null;
  const ok = entero ? /^-?\d+$/.test(t) : /^-?\d+(\.\d+)?$/.test(t);
  if (!ok) { errores[ruta] = entero ? 'Escribe un número entero.' : 'Escribe un número.'; return null; }
  const n = Number(t);
  if ((field.min !== undefined && n < field.min) || (field.max !== undefined && n > field.max)) errores[ruta] = mensajeRango(field);
  return n;
}
function fechaValida(t) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
}
function aPayload(field, form, ruta, errores) {
  switch (field.type) {
    case 'toggle': return Boolean(form);
    case 'int': return numero(field, form, ruta, errores, true);
    case 'decimal': return numero(field, form, ruta, errores, false);
    case 'texto-num': {
      const t = String(form ?? '').trim();
      if (!t) {
        if (!field.nullable) errores[ruta] = 'Obligatorio.';
        return field.nullable ? null : t;
      }
      if (!field.pattern.test(t)) errores[ruta] = field.patternHint || 'Formato no válido.';
      return t;
    }
    case 'date': {
      const t = String(form ?? '').trim();
      if (!fechaValida(t)) errores[ruta] = 'Fecha no válida (aaaa-mm-dd).';
      return t;
    }
    case 'select': {
      if (form === '' || form === null || form === undefined) {
        if (field.nullable) return null;
        errores[ruta] = 'Selecciona una opción.';
        return null;
      }
      return field.numeric ? Number(form) : form;
    }
    case 'multi': {
      const v = [...new Set(form ?? [])];
      if (field.min && v.length < field.min) errores[ruta] = field.min === 1 ? 'Elige al menos una opción.' : `Elige al menos ${field.min}.`;
      if (field.max && v.length > field.max) errores[ruta] = `Máximo ${field.max}.`;
      return v;
    }
    case 'enteros': {
      const v = [];
      for (const [i, t] of (form ?? []).entries()) {
        const e = {};
        v.push(numero(field, t, 'x', e, true));
        if (e.x && !errores[ruta]) errores[ruta] = `Valor ${i + 1}: ${e.x.charAt(0).toLowerCase()}${e.x.slice(1)}`;
      }
      if (errores[ruta]) return v;
      if (field.minItems && v.length < field.minItems) errores[ruta] = field.minItems === 1 ? 'Agrega al menos un valor.' : `Agrega al menos ${field.minItems} valores.`;
      else if (field.maxItems && v.length > field.maxItems) errores[ruta] = `Máximo ${field.maxItems} valores.`;
      else if (field.creciente && v.some((n, i) => i > 0 && n <= v[i - 1])) errores[ruta] = 'Cada valor debe ser mayor que el anterior.';
      return v;
    }
    case 'const': return field.valor;
    case 'color': {
      const t = String(form ?? '').trim();
      if (!/^#[0-9a-fA-F]{6}$/.test(t)) errores[ruta] = 'Usa el formato #RRGGBB.';
      return t;
    }
    case 'text': case 'textarea': {
      const t = String(form ?? '').trim();
      if (!t) {
        if (field.required) errores[ruta] = 'Obligatorio.';
        return field.nullable ? null : t;
      }
      if (field.max && t.length > field.max) errores[ruta] = `Máximo ${field.max} caracteres.`;
      else if (field.pattern && !field.pattern.test(t)) errores[ruta] = field.patternHint || 'Formato no válido.';
      return t;
    }
    case 'grupo': {
      const out = {};
      for (const f of field.fields) {
        if (f.opcional) {
          if (form?.[f.id]?.presente) out[f.id] = aPayload(f, form[f.id].valor, `${ruta}.${f.id}`, errores);
        } else out[f.id] = aPayload(f, form?.[f.id], `${ruta}.${f.id}`, errores);
      }
      return out;
    }
    case 'registro': {
      const out = {};
      (form ?? []).forEach((fila, i) => {
        const k = String(fila.clave ?? '').trim();
        if (!field.keyPattern.test(k)) errores[`${ruta}[${i}].clave`] = field.keyHint || 'Clave no válida.';
        else if (Object.prototype.hasOwnProperty.call(out, k)) errores[`${ruta}[${i}].clave`] = 'Clave repetida.';
        out[k] = aPayload(field.value, fila.valor, `${ruta}[${i}].valor`, errores);
      });
      const faltan = (field.clavesObligatorias ?? []).filter((k) => !Object.prototype.hasOwnProperty.call(out, k));
      if (faltan.length) errores[ruta] = field.clavesObligatoriasMensaje ?? `Falta: ${faltan.join(', ')}.`;
      return out;
    }
    case 'lista': {
      const filas = (form ?? []).map((fila, i) => aPayload({ type: 'grupo', fields: field.fields }, fila, `${ruta}[${i}]`, errores));
      if (field.max && filas.length > field.max) errores[ruta] = `Máximo ${field.max} filas.`;
      if (field.min && filas.length < field.min) errores[ruta] = `Agrega al menos ${field.min}.`;
      if (field.validarFila) {
        filas.forEach((fila, i) => {
          const m = field.validarFila(fila);
          if (m) errores[`${ruta}[${i}]`] = m;
        });
      }
      if (field.unico) {
        const vistos = new Map();
        filas.forEach((fila, i) => {
          const k = field.unico(fila);
          if (vistos.has(k)) errores[`${ruta}[${i}]`] = field.unicoMensaje || 'Fila repetida.';
          else vistos.set(k, i);
        });
      }
      // Reglas entre filas (p. ej. rangos consecutivos): [[índice o null (la lista), mensaje], …]; no pisa errores previos.
      if (field.validarLista) {
        for (const [i, m] of field.validarLista(filas) ?? []) {
          const k = i === null ? ruta : `${ruta}[${i}]`;
          if (!errores[k]) errores[k] = m;
        }
      }
      return filas;
    }
    default: return undefined;
  }
}
// `validar(payload)` de un campo de primer nivel cubre reglas entre campos (umbral ≤ ventana, rango existente…): devuelve
// un mensaje (para ese campo) o un objeto {ruta: mensaje}; no pisa un error ya detectado en esa ruta. Debe tolerar valores
// inválidos (p. ej. un número vacío llega como null).
export function payloadDe(fields, form, errores) {
  const payload = Object.fromEntries(fields.filter((f) => f.type !== 'info').map((f) => [f.id, aPayload(f, form[f.id], f.id, errores)]));
  for (const f of fields) {
    const r = f.validar?.(payload);
    if (!r) continue;
    for (const [k, m] of Object.entries(typeof r === 'string' ? { [f.id]: r } : r)) if (!errores[k]) errores[k] = m;
  }
  return payload;
}
// AUD-23 (David, 2026-10-06): reglas que solo se apagan con un permiso propio («Política de nómina» en nomina.politica). El servidor
// dice en `apagar_exige` cuáles son y si la sesión lo tiene; sin él, la que está encendida en la versión guardada (o ausente, que
// cuenta como encendida: el valor `inicial`) no se puede apagar aquí. Devuelve {campo: nombre del permiso}. El servidor lo rechaza
// con 403. AUD-32: «Quien calcula no aprueba» también está en la lista, sin `inicial`: ausente cuenta como apagada, como en el
// servidor (`sinValorDeFabrica`).
export function bloqueosDeApagado(apagarExige, formGuardado) {
  if (!apagarExige || apagarExige.puede || !formGuardado) return {};
  return Object.fromEntries(apagarExige.reglas.filter((k) => formGuardado[k] === true).map((k) => [k, apagarExige.etiqueta]));
}
const textoBloqueo = (permiso) => `Apagarla exige el permiso «${permiso}», que asigna Administración. Encenderla no lo exige.`;
// Un formulario que trae apagada una regla bloqueada (p. ej., al restaurar una versión anterior) no se guarda: se marca el campo.
export function erroresDeApagado(bloqueos, form, errores) {
  for (const [k, permiso] of Object.entries(bloqueos ?? {})) {
    if (form?.[k] === false && !errores[k]) errores[k] = `Apagar esta regla exige el permiso «${permiso}» (lo asigna Administración): vuelve a encenderla para guardar.`;
  }
}
const tieneErrores = (errores, prefijo) => Object.keys(errores).some((k) => k === prefijo || k.startsWith(`${prefijo}.`) || k.startsWith(`${prefijo}[`));
const Error_ = ({ texto }) => (texto ? <p role="alert" className="mt-0.5 text-[10px] text-red-700">{texto}</p> : null);

// ── Controles simples ───────────────────────────────────────────────────────────────────────────────────────────────
function Control({ field, valor, onChange, disabled, error, compacto, ctx }) {
  const invalid = Boolean(error);
  switch (field.type) {
    case 'toggle':
      return <Switch checked={!!valor} onCheckedChange={onChange} disabled={disabled} aria-label={field.label} />;
    case 'const':
      return (
        <span className="inline-flex items-center gap-2" title={field.constHint}>
          {typeof field.valor === 'boolean'
            ? <Switch checked={field.valor} disabled aria-label={field.label} />
            : <span className="font-mono text-xs">{String(field.valor)}</span>}
          <Lock className="h-3 w-3 text-muted-foreground" aria-hidden />
        </span>
      );
    case 'select': {
      const opciones = opcionesDe(field, ctx);
      const conActual = valor !== '' && !opciones.some((o) => String(o.value) === valor) ? [...opciones, { value: valor, label: `${valor} (no disponible)` }] : opciones;
      return (
        <NativeSelect value={valor} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-label={field.label}
          aria-invalid={invalid} className={cn(compacto ? 'w-full min-w-[110px]' : 'max-w-xs', invalid && 'border-red-400')}>
          {(valor === '' || field.nullable) && <option value="">{field.nullable ? (field.nullLabel ?? 'Sin valor') : 'Selecciona…'}</option>}
          {conActual.map((o) => <option key={String(o.value)} value={String(o.value)} disabled={Boolean(o.disabled) && String(o.value) !== valor}>{o.label}</option>)}
        </NativeSelect>
      );
    }
    case 'multi': {
      const opciones = opcionesDe(field, ctx);
      const extra = (valor ?? []).filter((v) => !opciones.some((o) => o.value === v)).map((v) => ({ value: v, label: `${v} (no disponible)` }));
      return (
        <div className={cn('rounded-md', invalid && 'ring-1 ring-red-400')}>
          <Fichas ariaLabel={field.label} valor={valor ?? []} onChange={onChange} disabled={disabled}
            opciones={[...opciones, ...extra].filter((o) => !o.disabled || (valor ?? []).includes(o.value)).map((o) => (o.disabled ? { ...o, disabled: false } : o))} />
        </div>
      );
    }
    case 'enteros': {
      const lista = valor ?? [];
      const completos = lista.length > 0 && lista.every((t) => /^\d+$/.test(String(t).trim()));
      return (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {lista.map((t, i) => (
              <span key={i} className="inline-flex items-center">
                <Input value={t} onChange={(e) => onChange(lista.map((x, j) => (j === i ? e.target.value : x)))} disabled={disabled} inputMode="numeric"
                  aria-label={`${field.label} ${i + 1}`} aria-invalid={invalid} className={cn('h-8 w-16 font-mono text-xs', invalid && 'border-red-400')} />
                {!disabled && (
                  <BotonIcono peligro label={`Quitar ${field.label} ${i + 1}`} onClick={() => onChange(lista.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></BotonIcono>
                )}
              </span>
            ))}
            {field.sufijo && <span className="text-[11px] text-muted-foreground">{field.sufijo}</span>}
            {!disabled && (!field.maxItems || lista.length < field.maxItems) && (
              <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" onClick={() => onChange([...lista, ''])}>
                <Plus className="h-3 w-3" /> {field.agregar ?? 'Agregar'}
              </Button>
            )}
          </div>
          {field.resumen && completos && <p className="text-[10px] text-muted-foreground">{field.resumen(lista.map(Number))}</p>}
        </div>
      );
    }
    case 'textarea':
      return (
        <Textarea value={valor} onChange={(e) => onChange(e.target.value)} rows={field.rows || 3} maxLength={field.max} disabled={disabled}
          aria-label={field.label} aria-invalid={invalid} className={cn('w-full max-w-xl text-xs disabled:opacity-50', invalid && 'border-red-400')} />
      );
    case 'color': {
      // H-109: aviso de contraste (no impide guardar): el color lo elige el laboratorio.
      const ratio = field.contraste ? contrasteMinimo(valor, CONTRA[field.contraste]) : null;
      return (
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span aria-hidden className="h-6 w-6 rounded border" style={{ background: /^#[0-9a-fA-F]{6}$/.test(valor) ? valor : 'transparent' }} />
            <Input value={valor} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-label={field.label} aria-invalid={invalid}
              maxLength={7} placeholder="#RRGGBB" className={cn('h-8 w-[110px] font-mono text-xs', invalid && 'border-red-400')} />
          </div>
          {ratio !== null && ratio < 4.5 && (
            <p className="max-w-xl text-[11px] leading-snug text-amber-800" data-testid={`contraste-${field.id}`}>
              {field.contraste === 'blanco' ? 'Con este color, el texto de los botones y los enlaces queda' : 'Con este color, los títulos quedan'} en{' '}
              {ratio.toFixed(2)}:1 de contraste; para leerse bien hace falta 4.5:1 o más (un tono más oscuro). Se puede guardar igual.
            </p>
          )}
        </div>
      );
    }
    case 'date':
      return (
        <Input type="date" value={valor} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-label={field.label} aria-invalid={invalid}
          className={cn('h-8 w-[150px] text-xs', invalid && 'border-red-400')} />
      );
    case 'int': case 'decimal': case 'texto-num':
      return (
        <div className="flex items-center gap-1.5">
          {field.prefijo && <span className="text-[11px] text-muted-foreground">{field.prefijo}</span>}
          <Input value={valor} onChange={(e) => onChange(e.target.value)} disabled={disabled} inputMode={field.type === 'int' ? 'numeric' : 'decimal'}
            placeholder={field.nullable ? (field.nullLabel ?? '—') : undefined}
            aria-label={field.label} aria-invalid={invalid} className={cn('h-8 font-mono text-xs', compacto && !field.nullable ? 'w-20' : 'w-24', invalid && 'border-red-400')} />
          {field.sufijo && <span className="text-[11px] text-muted-foreground">{field.sufijo}</span>}
        </div>
      );
    case 'text':
    default:
      return (
        <Input value={valor} onChange={(e) => onChange(e.target.value)} disabled={disabled} maxLength={field.max} placeholder={field.placeholder}
          aria-label={field.label} aria-invalid={invalid} className={cn('h-8 text-xs', compacto ? 'w-full min-w-[90px]' : 'w-full max-w-xs', invalid && 'border-red-400')} />
      );
  }
}

// Subcampo de un grupo (con casilla «Definir» si es opcional). Los grupos anidados se pintan como bloque.
function SubCampo({ f, valor, onChange, disabled, errores, ruta, ctx, etiqueta }) {
  const label = etiqueta ? `${etiqueta} · ${f.label}` : f.label;
  const cuerpo = (v, set, dis) => (f.type === 'grupo'
    ? <EditorGrupo field={f} valor={v} onChange={set} disabled={dis} errores={errores} ruta={ruta} ctx={ctx} etiqueta={label} />
    : <Control field={{ ...f, label }} valor={v} onChange={set} disabled={dis} error={errores[ruta]} compacto ctx={ctx} />);
  if (!f.opcional) {
    return (
      <div className={cn('space-y-1', f.type === 'grupo' && 'col-span-full')}>
        <span className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{f.label}</span>
        {cuerpo(valor, onChange, disabled)}
        <Error_ texto={f.type === 'grupo' ? null : errores[ruta]} />
      </div>
    );
  }
  return (
    <div className={cn('space-y-1', f.type === 'grupo' && 'col-span-full')}>
      <label className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        <Checkbox checked={valor.presente} disabled={disabled} aria-label={`Definir ${label}`}
          onCheckedChange={(v) => onChange({ ...valor, presente: Boolean(v) })} />
        {f.label}
        {!valor.presente && <span className="normal-case tracking-normal">· {f.heredaLabel ?? 'usa el valor general'}</span>}
      </label>
      {valor.presente && cuerpo(valor.valor, (nv) => onChange({ ...valor, valor: nv }), disabled)}
      <Error_ texto={f.type === 'grupo' ? null : errores[ruta]} />
    </div>
  );
}

function EditorGrupo({ field, valor, onChange, disabled, errores, ruta, ctx, etiqueta }) {
  const anchos = field.fields.some((f) => f.type === 'multi');
  return (
    <div className={cn('grid gap-2', anchos ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-2 sm:grid-cols-4', field.type === 'grupo' && etiqueta && 'rounded-md border bg-background/60 p-2')}>
      {field.fields.map((f) => (
        <SubCampo key={f.id} f={f} valor={valor[f.id]} onChange={(v) => onChange({ ...valor, [f.id]: v })} disabled={disabled}
          errores={errores} ruta={`${ruta}.${f.id}`} ctx={ctx} etiqueta={etiqueta} />
      ))}
    </div>
  );
}

const BotonIcono = ({ label, onClick, disabled, children, peligro }) => (
  <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label}
    className={cn('flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground disabled:opacity-30',
      peligro ? 'hover:bg-red-50 hover:text-red-700' : 'hover:bg-muted hover:text-foreground')}>
    {children}
  </button>
);

// ── Listas de objetos: tabla (pocas columnas) o tarjetas (muchas), con pestañas opcionales por un campo ──────────────
function EditorLista({ field, valor, onChange, disabled, errores, ruta, ctx }) {
  const tabs = field.tabs ? field.tabs.opciones(ctx, valor) : null;
  const [tab, setTab] = useState(null);
  const activa = tabs?.length ? (tabs.some((t) => t.value === tab) ? tab : tabs[0].value) : null;
  const columnas = field.fields.filter((f) => !(tabs?.length && f.id === field.tabs.campo));
  const visibles = valor.map((fila, i) => ({ fila, i })).filter(({ fila }) => activa === null || fila[field.tabs.campo] === activa);
  const set = (i, fila) => onChange(valor.map((x, j) => (j === i ? fila : x)));
  const mover = (pos, d) => {
    const a = visibles[pos].i, b = visibles[pos + d]?.i;
    if (b === undefined) return;
    const n = [...valor];
    [n[a], n[b]] = [n[b], n[a]];
    onChange(n);
  };
  const nombreFila = (fila, i) => (field.etiquetaFila ? field.etiquetaFila(fila, ctx) : null) || `fila ${i + 1}`;
  const etiquetaCelda = (c, fila, i) => `${c.label} · ${nombreFila(fila, i)}`;
  const acciones = (pos, i, fila) => !disabled && (
    <div className="flex items-center gap-0.5">
      {field.ordenable !== false && (
        <>
          <BotonIcono label={`Subir ${nombreFila(fila, i)}`} disabled={pos === 0} onClick={() => mover(pos, -1)}><ArrowUp className="h-3.5 w-3.5" /></BotonIcono>
          <BotonIcono label={`Bajar ${nombreFila(fila, i)}`} disabled={pos === visibles.length - 1} onClick={() => mover(pos, 1)}><ArrowDown className="h-3.5 w-3.5" /></BotonIcono>
        </>
      )}
      <BotonIcono peligro label={`Quitar ${nombreFila(fila, i)}`} onClick={() => onChange(valor.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></BotonIcono>
    </div>
  );
  return (
    <div className="w-full space-y-2">
      {tabs?.length > 0 && (
        <div role="tablist" aria-label={field.tabs.etiqueta} className="flex flex-wrap gap-1.5">
          {tabs.map((t) => (
            <button key={t.value} type="button" role="tab" aria-selected={t.value === activa} onClick={() => setTab(t.value)}
              className={cn('rounded-full border px-3 py-1 text-[11px] font-medium transition-colors',
                t.value === activa ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-background text-muted-foreground hover:text-foreground')}>
              {t.label}
              <span className="ml-1.5 text-[10px] opacity-70">{valor.filter((f) => f[field.tabs.campo] === t.value).length}</span>
            </button>
          ))}
        </div>
      )}
      {field.layout === 'tarjetas' ? (
        <div className="space-y-2">
          {visibles.map(({ fila, i }, pos) => (
            <div key={i} className={cn('rounded-lg border bg-background p-3', errores[`${ruta}[${i}]`] && 'border-red-300')}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-[12px] font-semibold text-foreground">{nombreFila(fila, i)}</p>
                {acciones(pos, i, fila)}
              </div>
              <Error_ texto={errores[`${ruta}[${i}]`]} />
              <div className="grid gap-2 sm:grid-cols-2">
                {columnas.map((c) => (
                  <label key={c.id} className={cn('space-y-1', (c.type === 'multi' || c.ancho) && 'sm:col-span-2')}>
                    <span className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{c.label}</span>
                    <Control field={{ ...c, label: etiquetaCelda(c, fila, i) }} valor={fila[c.id]} onChange={(v) => set(i, { ...fila, [c.id]: v })}
                      disabled={disabled} error={errores[`${ruta}[${i}].${c.id}`]} compacto ctx={{ ...ctx, fila }} />
                    <Error_ texto={errores[`${ruta}[${i}].${c.id}`]} />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead>
              <tr className="border-b text-[10px] uppercase tracking-wide text-muted-foreground">
                {columnas.map((c) => <th key={c.id} className="px-2 py-1.5 font-semibold">{c.label}</th>)}
                {!disabled && <th className="w-20" />}
              </tr>
            </thead>
            <tbody className="divide-y">
              {visibles.map(({ fila, i }, pos) => (
                <tr key={i} className={cn(errores[`${ruta}[${i}]`] && 'bg-red-50/50')}>
                  {columnas.map((c) => (
                    <td key={c.id} className="px-2 py-1.5 align-top">
                      <Control field={{ ...c, label: etiquetaCelda(c, fila, i) }} valor={fila[c.id]} onChange={(v) => set(i, { ...fila, [c.id]: v })}
                        disabled={disabled} error={errores[`${ruta}[${i}].${c.id}`]} compacto ctx={{ ...ctx, fila }} />
                      <Error_ texto={errores[`${ruta}[${i}].${c.id}`]} />
                    </td>
                  ))}
                  {!disabled && <td className="px-1 py-1.5 align-top">{acciones(pos, i, fila)}<Error_ texto={errores[`${ruta}[${i}]`]} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!visibles.length && <p className="text-[11px] text-muted-foreground">{field.vacio ?? 'Sin elementos.'}</p>}
      <Error_ texto={errores[ruta]} />
      {!disabled && (
        <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]"
          onClick={() => onChange([...valor, filaNueva(field, activa !== null ? { [field.tabs.campo]: activa } : {})])}>
          <Plus className="h-3 w-3" /> {field.agregar ?? 'Agregar'}
        </Button>
      )}
    </div>
  );
}

// ── Registros con clave (días por línea, estaciones, acciones por estación, ajustes por línea…) ─────────────────────
function SelectorClave({ field, fila, i, onChange, disabled, error, ctx, valor }) {
  const opciones = field.keyOptions ? field.keyOptions(ctx) : [];
  const ocupadas = new Set(valor.map((f) => f.clave));
  if (!opciones.length) {
    return (
      <Input value={fila.clave} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-label={`${field.keyLabel} ${i + 1}`}
        className={cn('h-8 w-28 font-mono text-xs', error && 'border-red-400')} />
    );
  }
  const lista = fila.clave && !opciones.some((o) => o.value === fila.clave) ? [...opciones, { value: fila.clave, label: `${fila.clave} (no disponible)` }] : opciones;
  return (
    <NativeSelect value={fila.clave} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-label={`${field.keyLabel} ${i + 1}`}
      className={cn(field.keyClassName ?? 'w-48', error && 'border-red-400')}>
      {!fila.clave && <option value="">Selecciona…</option>}
      {lista.map((o) => <option key={o.value} value={o.value} disabled={o.value !== fila.clave && (ocupadas.has(o.value) || Boolean(o.disabled))}>{o.label}</option>)}
    </NativeSelect>
  );
}

function EditorRegistro({ field, valor, onChange, disabled, errores, ruta, ctx }) {
  const setFila = (i, fila) => onChange(valor.map((x, j) => (j === i ? fila : x)));
  const etiquetaClave = (clave) => (field.keyOptions?.(ctx).find((o) => o.value === clave)?.label) || clave;
  const tabla = field.value.type !== 'lista' && (field.value.type !== 'grupo' || field.value.fields.every(esSimple));
  const quitar = (i, fila) => !disabled && (
    <BotonIcono peligro label={`Quitar ${fila.clave || 'fila'}`} onClick={() => onChange(valor.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></BotonIcono>
  );
  // Con claves de catálogo, no se agrega una fila si ya no queda ninguna opción libre.
  const libres = field.keyOptions ? field.keyOptions(ctx).filter((o) => !o.disabled && !valor.some((f) => f.clave === o.value)).length : null;
  const agregar = !disabled && (
    <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]" disabled={libres === 0}
      title={libres === 0 ? `Todas las opciones de ${field.keyLabel.toLowerCase()} ya tienen valor` : undefined}
      onClick={() => onChange([...valor, { clave: '', valor: aFormulario(field.value, undefined) }])}>
      <Plus className="h-3 w-3" /> Agregar {field.keyLabel.toLowerCase()}
    </Button>
  );
  if (!tabla) {
    return (
      <div className="w-full space-y-2">
        {valor.map((fila, i) => (
          <div key={i} className="rounded-lg border bg-background/60 p-2.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{field.keyLabel}</span>
                <SelectorClave field={field} fila={fila} i={i} valor={valor} ctx={ctx} disabled={disabled} error={errores[`${ruta}[${i}].clave`]}
                  onChange={(clave) => setFila(i, { ...fila, clave })} />
              </div>
              {quitar(i, fila)}
            </div>
            <Error_ texto={errores[`${ruta}[${i}].clave`]} />
            {field.value.type === 'lista'
              ? <EditorLista field={field.value} valor={fila.valor} onChange={(v) => setFila(i, { ...fila, valor: v })} disabled={disabled} errores={errores} ruta={`${ruta}[${i}].valor`} ctx={ctx} />
              : <EditorGrupo field={field.value} valor={fila.valor} onChange={(v) => setFila(i, { ...fila, valor: v })} disabled={disabled} errores={errores} ruta={`${ruta}[${i}].valor`} ctx={ctx}
                etiqueta={etiquetaClave(fila.clave)} />}
          </div>
        ))}
        {!valor.length && <p className="text-[11px] text-muted-foreground">{field.vacio ?? 'Sin elementos.'}</p>}
        <Error_ texto={errores[ruta]} />
        {agregar}
        {field.keyHint && <p className="text-[10px] text-muted-foreground">{field.keyHint}</p>}
      </div>
    );
  }
  const columnas = field.value.type === 'grupo' ? field.value.fields : [{ ...field.value, id: '_valor', label: field.value.sufijo ? `Valor (${field.value.sufijo})` : 'Valor' }];
  return (
    <div className="w-full space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[12px]">
          <thead>
            <tr className="border-b text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="px-2 py-1.5 font-semibold">{field.keyLabel}</th>
              {columnas.map((c) => <th key={c.id} className="px-2 py-1.5 font-semibold">{c.label}</th>)}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {valor.map((fila, i) => (
              <tr key={i}>
                <td className="px-2 py-1.5 align-top">
                  <SelectorClave field={field} fila={fila} i={i} valor={valor} ctx={ctx} disabled={disabled} error={errores[`${ruta}[${i}].clave`]}
                    onChange={(clave) => setFila(i, { ...fila, clave })} />
                  <Error_ texto={errores[`${ruta}[${i}].clave`]} />
                </td>
                {columnas.map((c) => {
                  const r = field.value.type === 'grupo' ? `${ruta}[${i}].valor.${c.id}` : `${ruta}[${i}].valor`;
                  const v = field.value.type === 'grupo' ? fila.valor[c.id] : fila.valor;
                  const set = (nv) => setFila(i, { ...fila, valor: field.value.type === 'grupo' ? { ...fila.valor, [c.id]: nv } : nv });
                  return (
                    <td key={c.id} className="px-2 py-1.5 align-top">
                      <Control field={{ ...c, label: `${c.label} · ${fila.clave || i + 1}`, sufijo: undefined }} valor={v} onChange={set} disabled={disabled} error={errores[r]} compacto ctx={ctx} />
                      <Error_ texto={errores[r]} />
                    </td>
                  );
                })}
                <td className="px-1 py-1.5 align-top">{quitar(i, fila)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!valor.length && <p className="text-[11px] text-muted-foreground">{field.vacio ?? 'Sin elementos.'}</p>}
      <Error_ texto={errores[ruta]} />
      {agregar}
      {field.keyHint && <p className="text-[10px] text-muted-foreground">{field.keyHint}</p>}
    </div>
  );
}

function CampoAmbito({ field, valor, onChange, disabled, errores, ctx, onNavigateModule, bloqueo }) {
  const ruta = field.id;
  // AUD-23: una regla que solo se apaga con un permiso que la sesión no tiene queda encendida y fija, con la explicación.
  if (bloqueo) {
    const fija = valor === true;
    return (
      <SettingRow field={field} onNavigateModule={onNavigateModule} error={errores[ruta]}>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <Control field={field} valor={valor} onChange={onChange} disabled={disabled || fija} error={errores[ruta]} ctx={ctx} />
          {fija && (
            <p className="flex max-w-[16rem] items-start gap-1 text-[10px] leading-snug text-amber-700 sm:text-right" data-bloqueo={field.id}>
              <Lock className="mt-0.5 h-2.5 w-2.5 shrink-0" aria-hidden /> {textoBloqueo(bloqueo)}
            </p>
          )}
        </div>
      </SettingRow>
    );
  }
  if (field.type === 'info') {
    return (
      <SettingRow field={field} onNavigateModule={onNavigateModule}>
        <div className="flex max-w-xs items-center gap-1.5 rounded-md border bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">
          <Info className="h-3.5 w-3.5 shrink-0" /><span>{field.valor(ctx)}</span>
        </div>
      </SettingRow>
    );
  }
  if (field.type === 'grupo' || field.type === 'registro' || field.type === 'lista') {
    const Editor = field.type === 'grupo' ? EditorGrupo : field.type === 'registro' ? EditorRegistro : EditorLista;
    return (
      <div className="border-b py-3.5 last:border-b-0">
        <SettingRow field={field} onNavigateModule={onNavigateModule} error={field.type !== 'grupo' && tieneErrores(errores, ruta) ? 'Revisa los valores marcados.' : null}>{null}</SettingRow>
        <Editor field={field} valor={valor} onChange={onChange} disabled={disabled} errores={errores} ruta={ruta} ctx={ctx} />
      </div>
    );
  }
  return (
    <SettingRow field={field} onNavigateModule={onNavigateModule} error={errores[ruta]}>
      <Control field={field} valor={valor} onChange={onChange} disabled={disabled} error={errores[ruta]} ctx={ctx} />
    </SettingRow>
  );
}

// Tarjetas para ámbitos cuyo payload es un conjunto de grupos (estados de clínica).
function Tarjetas({ fields, form, setCampo, disabled, errores, ctx }) {
  return (
    <div className="grid gap-2 py-3 sm:grid-cols-2">
      {fields.map((g) => (
        <div key={g.id} className="space-y-2 rounded-lg border bg-background p-3">
          <p className="text-[13px] font-semibold text-foreground">{g.label}</p>
          {g.fields.map((f) => {
            const ruta = `${g.id}.${f.id}`;
            const set = (v) => setCampo(g.id, { ...form[g.id], [f.id]: v });
            return f.type === 'toggle' ? (
              <label key={f.id} className="flex items-center justify-between gap-3 text-[11px] text-foreground/80">
                <span>{f.label}</span>
                <Control field={{ ...f, label: `${g.label}: ${f.label}` }} valor={form[g.id][f.id]} onChange={set} disabled={disabled} ctx={ctx} />
              </label>
            ) : (
              <div key={f.id}>
                <Control field={{ ...f, label: `${g.label}: ${f.label}` }} valor={form[g.id][f.id]} onChange={set} disabled={disabled} error={errores[ruta]} compacto ctx={ctx} />
                <Error_ texto={errores[ruta]} />
              </div>
            );
          })}
          {g.fields.find((f) => f.aplica) && <p className="text-[10px] text-emerald-700">{g.fields.find((f) => f.aplica).aplica}</p>}
        </div>
      ))}
    </div>
  );
}

// ── Historial de versiones del ámbito ───────────────────────────────────────────────────────────────────────────────
function Historial({ scope, data, puedeEditar, onRestaurar }) {
  const [abierta, setAbierta] = useState(null);
  const [error, setError] = useState('');
  const ver = async (revision) => {
    setError('');
    if (abierta?.revision === revision) { setAbierta(null); return; }
    try { setAbierta(await api(`/configuracion/ambitos/${scope}/versiones/${revision}`)); }
    catch (e) { setError(mensajeError(e)); }
  };
  return (
    <div className="space-y-2 border-t py-3">
      <p className="text-[11px] font-semibold text-foreground">Historial de versiones</p>
      {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
      <ol className="space-y-1.5">
        {data.versiones.map((v) => (
          <li key={v.revision} className="rounded-md border bg-background px-2.5 py-1.5 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="font-mono font-semibold">v{v.revision}</span>
                {v.revision === data.revision && <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">vigente</span>}
                <span className="ml-2 text-muted-foreground">{fechaHora(v.created_at)} · {v.actor}</span>
              </span>
              <span className="flex gap-1">
                <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-[10px]" onClick={() => ver(v.revision)}>
                  {abierta?.revision === v.revision ? 'Ocultar' : 'Ver'}
                </Button>
                {puedeEditar && v.revision !== data.revision && (
                  <Button type="button" size="sm" variant="outline" className="h-6 gap-1 px-2 text-[10px]"
                    onClick={async () => { try { onRestaurar((await api(`/configuracion/ambitos/${scope}/versiones/${v.revision}`)).payload); } catch (e) { setError(mensajeError(e)); } }}>
                    <RotateCcw className="h-3 w-3" /> Restaurar en el formulario
                  </Button>
                )}
              </span>
            </div>
            <p className="mt-0.5 text-muted-foreground">Motivo: {v.reason || '—'}</p>
            {abierta?.revision === v.revision && (
              <pre className="mt-1.5 max-h-48 overflow-auto rounded bg-muted/50 p-2 font-mono text-[10px] leading-relaxed">{JSON.stringify(abierta.payload, null, 2)}</pre>
            )}
          </li>
        ))}
      </ol>
      <p className="text-[10px] text-muted-foreground">Restaurar copia los valores en el formulario; al guardar se crea una versión nueva y la historia no se modifica.</p>
    </div>
  );
}

// ── Catálogos para las opciones de los campos (estaciones, líneas, nodos y personal) ───────────────────────────────
// `section.fuentes` elige qué lecturas cargar. Solo se piden las que el perfil puede leer (sin 403 en la consola); las
// estaciones y líneas también vienen en el catálogo de Destajo, que sirve de respaldo a quien no lee Producción. Finanzas
// lee las líneas por su permiso de configurar (estimaciones por línea; desde DEC-5 ya no lee Destajo de fábrica). Sin
// ninguna fuente, los campos muestran solo los valores actuales.
const FUENTES = {
  destajo: ['/destajo/configuracion', (d) => d.catalogos],
  estaciones: ['/produccion/estaciones', (d) => ({ estaciones: d.stations.map((s) => ({ code: s.code, label: s.label, kind: s.kind, active: s.active })) })],
  lineas: ['/produccion/lineas', (d) => ({ lineas: d.lines.map((l) => ({ code: l.code, label: l.label, active: l.active })) })],
  zonas: ['/configuracion/catalogos/zonas?inactivos=1', (d) => ({ zonas: d.items.map((z) => ({ code: z.code, label: z.label, active: z.active })) })],
  proveedores: ['/inventario/proveedores?estado=todos', (d) => ({ proveedores: d.items.map((p) => ({ code: p.code, label: `${p.code} · ${p.name}`, active: p.active })) })],
  inventario: ['/inventario/catalogos', (d) => ({
    categorias_inventario: d.categorias.map((c) => ({ code: c.code, label: c.label, active: c.active })),
    articulos: d.articulos.map((a) => ({ code: a.code, label: `${a.code} · ${a.name}`, active: a.active })),
    productos: (d.productos ?? []).map((p) => ({ code: p.id, label: p.name, active: p.active })),
  })],
  // R-76 (decisión 11): conceptos de Captura que cobran por pieza, para elegir el de «pieza adicional».
  conceptos: ['/captura/catalogo', (d) => ({
    conceptos_pieza: d.items.filter((i) => i.definition?.charge_unit === 'pieza')
      .map((i) => ({ code: i.id, label: i.definition.display_name, active: i.definition.enabled !== false })),
  })],
};
const LEE_FUENTE = {
  destajo: ['configuracion.leer', 'destajo.leer', 'destajo.configurar', 'nomina.leer'],
  estaciones: ['produccion.leer', 'configuracion.leer'],
  lineas: ['produccion.leer', 'configuracion.leer', 'finanzas.configurar'],
  zonas: ['configuracion.leer', 'logistica.leer'],
  proveedores: ['inventario.leer'],
  inventario: ['inventario.leer'],
  conceptos: ['catalogo.gestionar', 'configuracion.leer'],
};
function useCatalogos(fuentes = []) {
  const { can } = useSession();
  const pide = (f) => fuentes.includes(f) && can(...LEE_FUENTE[f]);
  const respaldo = ['estaciones', 'lineas'].some((f) => fuentes.includes(f) && !pide(f)) && can(...LEE_FUENTE.destajo);
  const destajo = useApiQuery(pide('destajo') || respaldo ? FUENTES.destajo[0] : null);
  const estaciones = useApiQuery(pide('estaciones') ? FUENTES.estaciones[0] : null);
  const lineas = useApiQuery(pide('lineas') ? FUENTES.lineas[0] : null);
  const zonas = useApiQuery(pide('zonas') ? FUENTES.zonas[0] : null);
  const proveedores = useApiQuery(pide('proveedores') ? FUENTES.proveedores[0] : null);
  const inventario = useApiQuery(pide('inventario') ? FUENTES.inventario[0] : null);
  const conceptos = useApiQuery(pide('conceptos') ? FUENTES.conceptos[0] : null);
  useRecargaAlCambiar(() => [destajo, estaciones, lineas, zonas, proveedores, inventario, conceptos].forEach((q) => q.data && q.reload()));
  return {
    ...(destajo.data ? FUENTES.destajo[1](destajo.data) : {}),
    ...(estaciones.data ? FUENTES.estaciones[1](estaciones.data) : {}),
    ...(lineas.data ? FUENTES.lineas[1](lineas.data) : {}),
    ...(zonas.data ? FUENTES.zonas[1](zonas.data) : {}),
    ...(proveedores.data ? FUENTES.proveedores[1](proveedores.data) : {}),
    ...(inventario.data ? FUENTES.inventario[1](inventario.data) : {}),
    ...(conceptos.data ? FUENTES.conceptos[1](conceptos.data) : {}),
  };
}

// ── Sección de un ámbito versionado ─────────────────────────────────────────────────────────────────────────────────
const MODULOS_PENDIENTES = { dentistas: 'Dentistas', logistica: 'Logística', finanzas: 'Finanzas' };
// Ámbitos que la sesión entrega a toda la interfaz (nombre del laboratorio e identidad visual): al guardarlos o restaurarlos
// se recarga la sesión para que el cambio se vea sin volver a entrar.
const AMBITOS_DE_SESION = new Set(['laboratorio.general', 'identidad.marca']);
export function AmbitoSection({ section, onNavigateModule }) {
  const { enviarComando } = useCommand();
  const { session, can, reload: recargarSesion } = useSession();
  const registrados = useContext(RegistradosContext);
  const pendiente = Boolean(section.pendienteIntegracion);
  const esperar = pendiente && Boolean(registrados?.cargando);
  const sinAmbito = pendiente && Boolean(registrados?.scopes) && !registrados.scopes.has(section.scope);
  const query = useApiQuery(esperar || sinAmbito ? null : `/configuracion/ajustes/${section.scope}`);
  const catalogos = useCatalogos(section.fuentes);
  const borradores = useBorradores();
  const [form, setForm] = useState(null);
  const [base, setBase] = useState(null);
  const [errores, setErrores] = useState({});
  // Tras un intento de guardar con errores, se revalida en cada cambio: los avisos desaparecen al corregir y no quedan
  // pegados a una fila que cambió de posición.
  const [enVivo, setEnVivo] = useState(false);
  const [conflicto, setConflicto] = useState('');
  const [historial, setHistorial] = useState(false);
  const data = query.data;
  // AUD-23: reglas encendidas en la versión guardada que esta sesión no puede apagar (sin el permiso que pide el servidor).
  const bloqueos = useMemo(() => (data?.puede_editar ? bloqueosDeApagado(data.apagar_exige, base ? JSON.parse(base.json) : null) : {}), [data, base]);

  useEffect(() => {
    if (!data) return;
    const f = formularioDe(section.fields, data.payload);
    setForm(f);
    setBase({ revision: data.revision, json: JSON.stringify(f) });
    setErrores({});
    setEnVivo(false);
  }, [data, section.fields]);
  useEffect(() => {
    if (!enVivo || !form) return;
    const e = {};
    payloadDe(section.fields, form, e);
    erroresDeApagado(bloqueos, form, e);
    setErrores(e);
  }, [enVivo, form, section.fields, bloqueos]);

  const dirty = Boolean(form && base && JSON.stringify(form) !== base.json);
  useEffect(() => { borradores?.marcar(section.scope, dirty); }, [borradores, section.scope, dirty]);
  useEffect(() => () => borradores?.marcar(section.scope, false), [borradores, section.scope]);

  // Último estado para las funciones registradas en la página (sin cierres obsoletos).
  const actual = useRef({});
  actual.current = { form, base, reload: query.reload, bloqueos };
  useEffect(() => borradores?.registrar(section.scope, {
    titulo: section.title,
    // Validación previa de todas las secciones modificadas: si alguna tiene valores por corregir no se guarda ninguna.
    validar: () => {
      const errs = {};
      payloadDe(section.fields, actual.current.form, errs);
      erroresDeApagado(actual.current.bloqueos, actual.current.form, errs);
      if (!Object.keys(errs).length) return true;
      setErrores(errs);
      setEnVivo(true);
      return false;
    },
    guardar: async (motivo) => {
      const { form: f, base: b, reload, bloqueos: bl } = actual.current;
      const errs = {};
      const payload = payloadDe(section.fields, f, errs);
      erroresDeApagado(bl, f, errs);
      if (Object.keys(errs).length) { setErrores(errs); setEnVivo(true); return { ok: false, mensaje: 'hay valores por corregir' }; }
      setErrores({});
      setEnVivo(false);
      try {
        const r = await enviarComando(`/configuracion/ajustes/${section.scope}`, { expected_revision: b.revision, payload, reason: motivo });
        // Confirmado por el servidor: lo guardado pasa a ser la base y la sección deja de estar «modificada» de inmediato
        // (sin esperar a la recarga), así un cambio de categoría inmediato no pide confirmar cambios ya guardados.
        setBase({ revision: r.revision, json: JSON.stringify(f) });
        borradores?.marcar(section.scope, false);
        setConflicto('');
        avisarCambio();
        await reload();
        if (AMBITOS_DE_SESION.has(section.scope)) recargarSesion();
        return { ok: true, revision: r.revision };
      } catch (error) {
        const mensaje = mensajeError(error);
        setConflicto(error.status === 409 ? `${mensaje}. Tus cambios no se guardaron: carga la versión vigente y vuelve a aplicarlos.` : mensaje);
        return { ok: false, mensaje };
      }
    },
    descartar: () => {
      const { base: b } = actual.current;
      if (b) setForm(JSON.parse(b.json));
      setErrores({});
      setEnVivo(false);
      setConflicto('');
    },
  }), [borradores, section.scope, section.title, section.fields, recargarSesion, enviarComando]);

  const puedeEditar = Boolean(data?.puede_editar);
  const ctx = { session, catalogos, form };
  const setCampo = (id, v) => setForm((prev) => ({ ...prev, [id]: v }));
  const meta = data && (
    <span className="hidden items-center gap-1.5 text-[10px] text-muted-foreground sm:inline-flex">
      {!puedeEditar && <Lock className="h-3 w-3 text-amber-700" aria-label="Solo lectura" />}
      {data.configurado ? `Revisión ${data.revision}` : 'Pendiente de configurar'}
      {dirty && <span className="rounded-full bg-amber-100 px-1.5 py-0.5 font-medium text-amber-700">modificado</span>}
    </span>
  );

  if (sinAmbito || (pendiente && query.error?.status === 403 && can('configuracion.leer'))) {
    return (
      <ConfigSection section={section} meta={<span className="hidden rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 sm:inline">Pendiente de integración</span>}>
        <Aviso tono="ambar" className="my-3">
          Esta configuración pertenece al módulo {MODULOS_PENDIENTES[section.pendienteIntegracion] ?? section.pendienteIntegracion}, que todavía no está integrado en
          este servidor. El formulario queda listo y se activará cuando el módulo registre su configuración; mientras tanto no se puede guardar.
        </Aviso>
      </ConfigSection>
    );
  }
  return (
    <ConfigSection section={section} meta={meta}>
      <Consulta query={query} label="Cargando configuración…" restricted="Tu perfil no puede consultar esta configuración.">
        {(d) => !form ? null : (
          <div data-scope={section.scope}>
            {section.nota && (
              <Aviso tono="info" className="mt-3">
                {Array.isArray(section.nota)
                  ? <ul className="list-disc space-y-0.5 pl-4" data-testid={`nota-${section.id}`}>{section.nota.map((t) => <li key={t}>{t}</li>)}</ul>
                  : section.nota}
              </Aviso>
            )}
            {/* H-48 (AUD-19, David, 2026-10-06): sin versión guardada, el recuadro de «datos que da el laboratorio» reemplaza al aviso genérico.
                La sección que ya declara el suyo (datosLaboratorio) lo muestra siempre en ConfigSection: no se repite aquí. */}
            {!d.configurado && !section.datosLaboratorio && (
              <AvisoDatosLaboratorio className="mt-3" testId={`aviso-datos-${section.id}`}
                mientras="los procesos que la necesitan responden «configuración pendiente». Complete los valores y guarde con un motivo.">
                {`Los valores de «${section.title}» los decide el laboratorio.`}
              </AvisoDatosLaboratorio>
            )}
            {conflicto && (
              <Aviso tono="rojo" className="mt-3">
                <p>{conflicto}</p>
                <Button size="sm" variant="outline" className="mt-1.5 h-7 bg-card text-[11px]"
                  onClick={() => { setConflicto(''); query.reload(); }}>Cargar la versión vigente (descarta tus cambios)</Button>
              </Aviso>
            )}
            {section.layout === 'tarjetas' ? (
              <Tarjetas fields={section.fields} form={form} setCampo={setCampo} disabled={!puedeEditar} errores={errores} ctx={ctx} />
            ) : (
              <div>
                {section.fields.map((field) => (
                  <CampoAmbito key={field.id} field={field} valor={form[field.id]} onChange={(v) => setCampo(field.id, v)} disabled={!puedeEditar}
                    errores={errores} ctx={ctx} onNavigateModule={onNavigateModule} bloqueo={field.type === 'toggle' ? bloqueos[field.id] : undefined} />
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-[10px] text-muted-foreground">
              <span>
                {d.configurado
                  ? `Versión vigente ${d.revision}${d.versiones[0] ? ` · ${fechaHora(d.versiones[0].created_at)} · ${d.versiones[0].actor}` : ''}`
                  : 'Sin versiones'}
                {!puedeEditar && ' · solo lectura para tu perfil'}
              </span>
              {d.versiones.length > 0 && (
                <Button type="button" size="sm" variant="ghost" className="h-6 gap-1 px-2 text-[10px]" onClick={() => setHistorial((v) => !v)} aria-expanded={historial}>
                  <History className="h-3 w-3" /> {historial ? 'Ocultar historial' : 'Historial'}
                </Button>
              )}
            </div>
            {historial && (
              <Historial scope={section.scope} data={d} puedeEditar={puedeEditar}
                onRestaurar={(payload) => setForm(formularioDe(section.fields, payload))} />
            )}
          </div>
        )}
      </Consulta>
    </ConfigSection>
  );
}
