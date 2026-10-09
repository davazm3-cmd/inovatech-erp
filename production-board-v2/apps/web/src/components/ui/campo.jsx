import { Children, Fragment, cloneElement, isValidElement, useId } from 'react';
import { Select } from './select';

// H-50 y H-51 (auditoría 2026-10-06, etapa 6): el nombre de un campo queda conectado a su control. Las envolturas «Campo» de
// los módulos (Inventarios, Logística) reciben el control como hijo; aquí se le da un id (useId) para la etiqueta
// (<label htmlFor>) y, si corresponde, aria-required, aria-invalid y aria-describedby (ayuda y motivo del error). Así el
// lector de pantalla dice qué se pide, un clic en el nombre lleva al control y getByLabel lo encuentra.
// Se toma el PRIMER control: un elemento nativo (input, textarea, select, button), un componente (Input, Textarea,
// SelectTrigger…) o, dentro de un <Select> de Radix, su SelectTrigger. Los contenedores (<div> con un icono, fragmentos) se
// recorren; las <label> anidadas (casillas con su propio texto) se respetan tal cual. Un id que ya traiga el control se usa.
const NATIVOS = new Set(['input', 'textarea', 'select', 'button']);

function vincular(nodo, attrs, estado) {
  return Children.map(nodo, (hijo) => {
    if (estado.id || !isValidElement(hijo)) return hijo;
    if (hijo.type === Select) {
      const hijos = vincular(hijo.props.children, attrs, estado);
      return estado.id ? cloneElement(hijo, undefined, hijos) : hijo;
    }
    if (hijo.type === Fragment || (typeof hijo.type === 'string' && !NATIVOS.has(hijo.type))) {
      if (hijo.type === 'label') return hijo;
      const hijos = vincular(hijo.props.children, attrs, estado);
      return estado.id ? cloneElement(hijo, undefined, hijos) : hijo;
    }
    estado.id = hijo.props.id || attrs.id;
    const describedBy = [hijo.props['aria-describedby'], attrs.describedBy].filter(Boolean).join(' ') || undefined;
    return cloneElement(hijo, {
      id: estado.id,
      ...(attrs.required ? { 'aria-required': true } : {}),
      ...(attrs.invalid ? { 'aria-invalid': true } : {}),
      ...(describedBy ? { 'aria-describedby': describedBy } : {}),
    });
  });
}

// Devuelve los hijos con el control vinculado, el id del control (null si no hay ninguno) y los ids de ayuda y error.
export function useControlAsociado(children, { htmlFor, required, error, hint } = {}) {
  const base = useId();
  const idAyuda = `${base}-ayuda`, idError = `${base}-error`;
  const describedBy = [error ? idError : null, hint ? idAyuda : null].filter(Boolean).join(' ') || undefined;
  const estado = { id: null };
  const hijos = vincular(children, { id: htmlFor || `${base}-control`, required, invalid: Boolean(error), describedBy }, estado);
  return { hijos, idControl: htmlFor || estado.id, idAyuda, idError };
}

// Marca de obligatorio junto al nombre: un asterisco dibujado con CSS (::after), así el texto de la etiqueta no cambia (las
// búsquedas por texto siguen encontrando «Cliente»); quien usa lector de pantalla lo oye por aria-required en el control.
export const CLASE_OBLIGATORIO = "after:ml-0.5 after:text-red-700 after:content-['*']";

// «Para continuar falta …» (H-51): lo que impide enviar un formulario, dicho junto al botón apagado. `lista` admite valores
// falsos (se ignoran) para escribir las condiciones en línea.
export const Faltan = ({ lista, className }) => {
  const items = (lista ?? []).filter(Boolean);
  if (!items.length) return null;
  const texto = items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
  // Concordancia: «falta el motivo», «faltan el cliente y el monto».
  return <p className={className ?? 'text-[11px] text-amber-800'} role="status" data-testid="form-faltan">Para continuar {items.length === 1 ? 'falta' : 'faltan'} {texto}.</p>;
};

// Motivo por el que el campo bloquea el envío, debajo del control (H-51).
export const ErrorCampo = ({ id, children, testId }) => (children ? (
  <p id={id} className="text-[10px] leading-snug text-red-700" data-testid={testId}>{children}</p>
) : null);
