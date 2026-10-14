import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {toggleElementoCaptura,erroresElementosCaptura} from './captura-plan-editor.mjs';
export default function ElementosCaptura({value=[],available=[],warnings=[],onChange,disabled=false,required=false,scanPresent=false,configurationMissing=false}){
 const other=value.find(i=>i.kind==='otro'),errors=erroresElementosCaptura(value),unlisted=value.filter(i=>i.kind==='catalogo'&&!available.some(a=>a.code===i.item_code));
 return <fieldset data-help-id="captura.elementos" className="captura-elementos" disabled={disabled}><legend>Lo que envía la clínica</legend><p>Estos elementos no se cobran ni son material de Inventarios.</p>
 {configurationMissing&&<p role="alert">El laboratorio debe configurar la lista para los tipos de trabajo elegidos.</p>}
 {available.map(item=><label key={item.code}><input type="checkbox" checked={value.some(i=>i.kind==='catalogo'&&i.item_code===item.code)} onChange={e=>onChange(toggleElementoCaptura(value,{kind:'catalogo',item_code:item.code,label:item.label},e.target.checked))}/>{item.label}</label>)}
 {unlisted.map(item=><p key={item.item_code}>{item.label??'Elemento guardado'} · Ya no se ofrece en la lista actual; se conserva en el historial.</p>)}
 <label><input type="checkbox" checked={Boolean(other)} onChange={e=>onChange(toggleElementoCaptura(value,{kind:'otro',other_text:''},e.target.checked))}/>Otro</label>
 {other&&<label>Qué envía en «Otro»<textarea value={other.other_text??''} aria-invalid={Boolean(errors.length)} onChange={e=>onChange(value.map(i=>i.kind==='otro'?{...i,other_text:e.target.value}:i))}/><small>{longitudTexto(other.other_text)} / 100 caracteres</small></label>}
 {scanPresent&&<p>El escaneo vigente cuenta como elemento enviado.</p>}
 {required&&!scanPresent&&!value.length&&<p role="alert">Marque al menos un elemento enviado. El enlace o el archivo de escaneo también cuentan.</p>}
 {errors.map(text=><p role="alert" key={text}>{text}</p>)}{warnings.map((warning,i)=><p key={warning.code??i}>{warning.message??warning}</p>)}
 </fieldset>;
}
