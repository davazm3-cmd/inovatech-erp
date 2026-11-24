// Recarga segura cuando falta una parte del portal (David, 2026-11-19, opción 1).
//
// Tras publicar una versión nueva, los archivos de la anterior dejan de existir (cada parte lleva su huella en el nombre). Una
// pestaña abierta con la versión vieja que abre un módulo por primera vez pide un archivo que ya no está y la descarga falla.
// Entonces:
//   · Si no hay nada que perder, la página se recarga sola, una única vez (sessionStorage evita el ciclo).
//   · Si hay algo que perder (una marca propia de cambios sin guardar, texto escrito desde el último cambio de módulo
//     completado o una escritura en curso), o si ya se recargó hace poco, no se recarga: la pantalla anterior sigue montada
//     (el cambio de módulo es una transición de React y queda pendiente) y se muestra un aviso con «Recargar» y «Seguir aquí».
//
// Las marcas propias (Captura, Configuración, editor de rutas, Mi cuenta, Checklist, Tiempos, Precios) mandan sobre la general:
// si alguna dice que hay cambios, no hay recarga automática. La general se enciende con cualquier escritura del usuario en un
// campo y se apaga cuando un cambio de módulo o pantalla termina bien (la pantalla nueva ya está montada).
//
// Regla única de cambios sin guardar (David, 2026-11-22): la marca propia es la única fuente. Mientras una pantalla tenga su
// marca, (a) salir de ella pregunta con el diálogo genérico (lib/guardaSalida.js, components/layout/ConfirmarSalida.jsx),
// (b) cerrar o recargar la pestaña pide confirmación y (c) no hay recarga automática. El texto escrito en buscadores o filtros
// (la marca general) solo cuenta para (c); nunca hace preguntar al cerrar la pestaña. La marca vive mientras la pantalla está
// montada: si se desmonta sin guardar ni descartar, se borra sola (limpieza del efecto de useCambiosSinGuardar).
import { createElement, useEffect, useRef, useSyncExternalStore } from 'react';

const CLAVE_RECARGA = 'inovatech.recarga-parte';
const VENTANA_SIN_CICLO_MS = 2 * 60 * 1000;

// marca → {id, fuente}; `fuente.current` = {etiqueta, descartar} de la pantalla (opcionales).
const marcasPropias = new Map();
// Captura es la ÚNICA excepción a la regla única (David, 2026-11-22): conserva su propio flujo de salida y sus avisos al cerrar
// la pestaña; su marca solo cuenta para no recargar (c). Ninguna otra pantalla se agrega aquí.
const FUERA_DE_LA_REGLA = new Set(['captura']);
let escrituraGeneral = false;
let escriturasEnCurso = 0;
let huboPantalla = false; // ya se montó alguna pantalla: «Seguir aquí» puede volver a ella

// --- Marcas ---
export function registrarCambios(id, fuente = { current: null }) {
  const marca = `${id}:${Math.random().toString(36).slice(2)}`;
  marcasPropias.set(marca, { id, fuente });
  return () => { marcasPropias.delete(marca); };
}
// Mientras `sucio` sea verdadero, la pantalla declara cambios sin guardar. `opciones`: {etiqueta, descartar}; la etiqueta se
// lee en el diálogo genérico («Tienes cambios sin guardar en …») y `descartar` se llama con «Descartar y salir» (solo hace
// falta si el borrador sobrevive a salir de la pantalla, como los de Configuración al cambiar de categoría).
export function useCambiosSinGuardar(id, sucio, opciones) {
  const fuente = useRef(opciones);
  useEffect(() => { fuente.current = opciones; });
  useEffect(() => (sucio ? registrarCambios(id, fuente) : undefined), [id, sucio]);
}
const marcasDeLaRegla = () => [...marcasPropias.entries()].filter(([, m]) => !FUERA_DE_LA_REGLA.has(m.id));
// (a) y (b): hay al menos una marca propia sujeta a la regla.
export function hayCambiosSinGuardar() { return marcasDeLaRegla().length > 0; }
export function etiquetasCambios() {
  return [...new Set(marcasDeLaRegla().map(([, m]) => m.fuente.current?.etiqueta ?? m.id))];
}
// «Descartar y salir»: cada pantalla descarta lo suyo, sus marcas dejan de contar y lo escrito ya no se protege.
export function descartarCambios() {
  for (const [marca, m] of marcasDeLaRegla()) { m.fuente.current?.descartar?.(); marcasPropias.delete(marca); }
  escrituraGeneral = false;
}
export function marcarModuloListo() { escrituraGeneral = false; }
// Lo escrito se descartó a propósito (p. ej. «Descartar y salir» de Configuración): ya no hay texto que proteger.
export function olvidarTextoEscrito() { escrituraGeneral = false; }
export function iniciarEscritura() {
  escriturasEnCurso++;
  let hecho = false;
  return () => { if (!hecho) { hecho = true; escriturasEnCurso--; } };
}

export function motivoParaNoRecargar() {
  if (marcasPropias.size) return 'cambios';
  if (escrituraGeneral) return 'texto';
  if (escriturasEnCurso > 0) return 'escritura';
  return null;
}

let instalado = false;
export function instalarDetectorCambios() {
  if (instalado || typeof document === 'undefined') return;
  instalado = true;
  // Fase de captura: cuenta aunque el campo detenga la propagación. Solo eventos del usuario (isTrusted).
  const marcar = (e) => { if (e.isTrusted) escrituraGeneral = true; };
  document.addEventListener('input', marcar, true);
  document.addEventListener('change', marcar, true);
  // (b) Un solo aviso al cerrar o recargar la pestaña, solo con marcas propias (nunca por texto en buscadores o filtros). Se
  // instala después de instalarSalidaSesion, que lo detiene al cerrar sesión.
  window.addEventListener('beforeunload', (e) => {
    if (!hayCambiosSinGuardar()) return;
    e.preventDefault();
    e.returnValue = '';
  });
}

// --- Recarga única ---
function recargoHacePoco() {
  try {
    const t = Number(window.sessionStorage.getItem(CLAVE_RECARGA));
    return Number.isFinite(t) && t > 0 && Date.now() - t < VENTANA_SIN_CICLO_MS;
  } catch { return true; } // Sin sessionStorage no se puede evitar el ciclo: no se recarga sola.
}
function anotarRecarga() {
  try { window.sessionStorage.setItem(CLAVE_RECARGA, String(Date.now())); return true; } catch { return false; }
}

// --- Aviso visible (lo pinta AvisoParteNoCargada) ---
let aviso = null;
const oyentes = new Set();
const emitir = () => { for (const f of oyentes) f(); };
const suscribir = (f) => { oyentes.add(f); return () => oyentes.delete(f); };
export const avisoParteActual = () => aviso;
export function useAvisoParte() { return useSyncExternalStore(suscribir, avisoParteActual, () => null); }
export function cerrarAvisoParte() {
  const a = aviso;
  aviso = null;
  emitir();
  a?.reintentable.forEach((f) => f());
}
export function recargarAhora() {
  anotarRecarga();
  window.location.reload();
}

const pendiente = () => new Promise(() => {});

// Decide qué hacer con una parte que no se pudo descargar. Devuelve la promesa que React verá: nunca se resuelve (la
// transición queda pendiente y la pantalla anterior sigue montada).
function alFallar(error, reiniciar) {
  const motivo = motivoParaNoRecargar() ?? (recargoHacePoco() ? 'repetido' : null);
  if (!motivo && anotarRecarga()) {
    window.location.reload();
    return pendiente();
  }
  console.error('[portal] No se pudo cargar una parte del portal:', error);
  const reintentable = new Set([...(aviso?.reintentable ?? []), reiniciar]);
  aviso = { motivo: motivo ?? 'repetido', reintentable, conPantalla: huboPantalla };
  emitir();
  return pendiente();
}

// Sustituto de React.lazy: si la descarga falla, aplica la regla anterior en vez de lanzar el error a la pantalla de error.
// Al cerrar el aviso se olvida el intento fallido y la siguiente apertura vuelve a pedir el archivo.
export function lazySegura(cargar) {
  let estado = null;
  const reiniciar = () => { if (estado && !estado.modulo) estado = null; };
  const obtener = () => {
    if (!estado) {
      const promesa = cargar().then(
        (m) => { estado = { modulo: m.default }; },
        (e) => alFallar(e, reiniciar),
      );
      estado = { promesa };
    }
    return estado;
  };
  function ParteSegura(props) {
    const e = obtener();
    if (!e.modulo) throw e.promesa;
    return createElement(Montada, { componente: e.modulo, props });
  }
  return ParteSegura;
}
function Montada({ componente, props }) {
  useEffect(() => { huboPantalla = true; marcarModuloListo(); }, []);
  return createElement(componente, props);
}

// Solo para pruebas unitarias.
export function _reiniciarParaPruebas() {
  marcasPropias.clear(); escrituraGeneral = false; escriturasEnCurso = 0; aviso = null; huboPantalla = false;
}
