import {useEffect,useRef} from 'react';

export default function SalidaCapturaDialog({pending,saving,canSave,onSave,onDiscard,onStay}) {
 const dialog=useRef(null),stay=useRef(null);
 useEffect(()=>{const element=dialog.current;element.showModal();stay.current?.focus();return()=>element.close();},[]);
 return <dialog ref={dialog} aria-labelledby="captura-exit-title" onCancel={event=>{event.preventDefault();onStay();}}>
  <h2 id="captura-exit-title">Salir de captura</h2>
  <p>{pending?'Hay una acción o archivos pendientes. Recupere o complete su resultado antes de salir.':'Hay cambios sin guardar. Elija cómo continuar.'}</p>
  {!canSave&&!pending&&<p>Para conservar esta edición, use su acción de registro en la pantalla antes de salir.</p>}
  <button type="button" disabled={!canSave||pending||saving} onClick={onSave}>Guardar borrador y salir</button>
  <button type="button" disabled={pending||saving} onClick={onDiscard}>Descartar cambios y salir</button>
  <button ref={stay} type="button" disabled={saving} onClick={onStay}>Quedarme aquí</button>
 </dialog>;
}
