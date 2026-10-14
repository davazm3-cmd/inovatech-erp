import assert from 'node:assert/strict';

// Snapshot que el servidor publica para esta orden; el envío declara exactamente esos medios.
export async function mediosActuales(request, base, headers, orderId) {
 const id=encodeURIComponent(orderId);
 const paths=[`/api/v1/archivos?entidad=orden&id=${id}&incluir_retirados=1`,`/api/v1/captura/ordenes/${id}/escaneos`];
 const responses=await Promise.all(paths.map(path=>request.get(base+path,{headers})));
 const [files,links]=await Promise.all(responses.map(response=>response.json()));
 responses.forEach((response,index)=>assert.equal(response.status(),200,JSON.stringify(index?links:files)));
 return {
  attachment_ids:(files.items??[]).filter(file=>!file.withdrawn).map(file=>file.id),
  scan_link_ids:(links.items??[]).filter(link=>link.current).map(link=>link.id),
 };
}
