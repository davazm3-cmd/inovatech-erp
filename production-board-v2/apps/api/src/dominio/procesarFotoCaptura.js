import sharp from 'sharp';
import {ApiError} from '../security.js';
const formats={'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'};
export async function procesarFotoCaptura(content,mediaType){
 const format=formats[mediaType];if(!format)return content;
 try{
  const source=sharp(content,{failOn:'error'}),meta=await source.metadata();
  if(meta.format!==format||meta.pages>1)throw new Error('Formato de foto incompatible o animado');
  // autoOrient aplica EXIF antes de eliminarlo; no resize, withMetadata ni copia original.
  const output=await source.autoOrient().toFormat(format).toBuffer({resolveWithObject:true});
  const swap=[5,6,7,8].includes(meta.orientation);
  if(output.info.width!==(swap?meta.height:meta.width)||output.info.height!==(swap?meta.width:meta.height))throw new Error('La foto cambió de tamaño');
  return output.data;
 }catch{throw new ApiError(422,'CONTENIDO_NO_COINCIDE','No se pudo preparar la foto con su orientación y sin metadatos. Revisa el archivo.');}
}
