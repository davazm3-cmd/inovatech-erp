// Compatibilidad de fuentes y dependencias; cambios exclusivos de herramientas/docs
// pueden compartir un respaldo sin exigir igualdad literal de HEAD.
import {spawnSync} from 'node:child_process';
const paths=Object.freeze(['production-board-v2/apps/api/src','production-board-v2/apps/api/migrations',
  'production-board-v2/apps/api/package.json','production-board-v2/apps/web','production-board-v2/shared',
  'production-board-v2/package.json','production-board-v2/package-lock.json','production-board-v2/.nvmrc']);
export function verificarCompatibilidadCodigo(commit,{cwd=process.cwd()}={}) {
  if(!/^[a-f0-9]{40}$/.test(commit??''))throw new Error('CODIGO_RESPALDO_INVALIDO');
  const run=(args,directory=cwd)=>spawnSync('git',args,{cwd:directory,encoding:'utf8'});
  const root=run(['rev-parse','--show-toplevel']);
  if(root.status!==0)throw new Error('CODIGO_RESPALDO_SIN_REPOSITORIO');
  const directory=root.stdout.trim();
  if(run(['cat-file','-e',commit+'^{commit}'],directory).status!==0)throw new Error('CODIGO_RESPALDO_NO_DISPONIBLE');
  const dirty=run(['status','--porcelain','--',...paths],directory);
  if(dirty.status!==0)throw new Error('CODIGO_RESPALDO_GIT_FALLO');
  if(dirty.stdout.trim())throw new Error('CODIGO_RESPALDO_PRODUCTO_SIN_COMMIT');
  const diff=run(['diff','--quiet',commit,'HEAD','--',...paths],directory);
  if(diff.status===1)throw new Error('CODIGO_RESPALDO_INCOMPATIBLE');
  if(diff.status!==0)throw new Error('CODIGO_RESPALDO_GIT_FALLO');
  const head=run(['rev-parse','HEAD'],directory);
  if(head.status!==0)throw new Error('CODIGO_RESPALDO_GIT_FALLO');
  return {source_commit:commit,target_commit:head.stdout.trim(),product_tree_equal:true};
}
