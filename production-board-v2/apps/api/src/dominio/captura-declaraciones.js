import{ApiError}from'../security.js';import{validarPrincipalDeclarado}from'../../../../shared/captura-declaraciones.mjs';
export function exigirPrincipalDeclaradoCaptura(works,catalogo=null){const errors=validarPrincipalDeclarado(works,catalogo);if(errors.length){const e=errors[0];throw new ApiError(422,e.codigo,e.mensaje);}}
