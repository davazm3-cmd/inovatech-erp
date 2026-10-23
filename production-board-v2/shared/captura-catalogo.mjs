// SPEC §5.5: vocabulario propio del catálogo; sin políticas o valores comerciales de fábrica.
export const TIPOS_CAPTURA = ['fija','removible','implante','ortodoncia','guardas','servicios'];
export const UNIDADES_COBRO = ['pieza','unidad_puente','papel_puente','aparato','arcada','protesis','gancho','cantidad','celda','incluido'];
export const PAPELES_CAPTURA = ['unidad','pilar_puente','pontico','diente_repuesto','pilar_removible','anclaje_componente','sitio_planeado'];
import {CLAVES_FORMATO_IMPLANTE} from './captura-formato-implante.mjs';
export const CAMPOS_CLINICOS = ['grosor','esquema_oclusal','borde','ganchos','color','nivel_proteccion','espacio_interoclusal',...CLAVES_FORMATO_IMPLANTE];
export function claveBusquedaConcepto(nombre) {
  return nombre.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/\s+/g,' ');
}
