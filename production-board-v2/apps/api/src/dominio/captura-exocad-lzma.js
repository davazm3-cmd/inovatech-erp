import{execFile}from'node:child_process';import{ExocadPendiente}from'../../../../shared/captura-exocad-xml.mjs';
// Optional existing system tool, no shell or file paths from request data. Installs nothing.
export function crearDecoderWorkParams({executable='xz',timeoutMs=5000}={}){return(compressed,{maxBytes=2097152}={})=>new Promise((resolve,reject)=>{
 if(!Buffer.isBuffer(compressed)||compressed.length>2097152){reject(new ExocadPendiente('DATOS_INVALIDOS','WorkParams no es un bloque LZMA permitido.'));return;}
 const child=execFile(executable,['--decompress','--stdout','--format=lzma','--memlimit-decompress=32MiB'],{encoding:'buffer',maxBuffer:maxBytes,timeout:timeoutMs,shell:false},(error,output)=>{if(error){reject(new ExocadPendiente('CONFIGURACION_PENDIENTE',error.code==='ENOENT'?'El decodificador LZMA configurado no está disponible.':'WorkParams no se pudo descomprimir dentro de los límites técnicos.'));return;}resolve(output);});child.stdin.on('error',()=>{});child.stdin.end(compressed);
 });}
