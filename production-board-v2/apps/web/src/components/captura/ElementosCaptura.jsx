import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {toggleElementoCaptura} from './captura-plan-editor.mjs';
import {textoLimiteOtro,TEXTO_OTRO_VACIO,TEXTO_ELEMENTO_REQUERIDO,textoElementosSinLista} from '../../../../../shared/captura-textos-elementos.mjs';
// V-202 y V-037 con el texto literal de la SPEC.
const erroresOtro=items=>items.filter(i=>i.kind==='otro').flatMap(i=>{const n=longitudTexto(i.other_text);return !n?[TEXTO_OTRO_VACIO]:n>100?[textoLimiteOtro(n)]:[];});
export default function ElementosCaptura({value=[],available=[],warnings=[],onChange,disabled=false,required=false,scanPresent=false,configurationMissing=[],laboratorio=false,sinTipo=false}){
 const other=value.find(i=>i.kind==='otro'),errors=erroresOtro(value),unlisted=value.filter(i=>i.kind==='catalogo'&&!available.some(a=>a.code===i.item_code));
 return <fieldset data-help-id="captura.elementos" className="captura-elementos" disabled={disabled}><legend>Lo que envía el dentista/clínica</legend><p>No se cobran ni son material de Inventarios. Si marca algo, la orden se entrega solo por Logística.</p>
 {/* Maqueta (David, 2026-10-28): la lista se ve completa; sin tipo elegido queda bloqueada porque lo que se marca depende del tipo (R-132). */}
 {sinTipo&&<p data-capture-id="captura.elementos-captura.mensaje-sin-tipo" data-capture-kind="mensaje" className="captura-elementos-aviso">Elige el tipo de trabajo para marcar lo que envía el dentista/clínica.</p>}
 {configurationMissing.length>0&&<p data-capture-id="captura.elementos-captura.error-01" role="alert" className="rounded-lg border border-violet-200 bg-violet-50/70 px-3 py-2 text-sm leading-relaxed text-violet-900">{textoElementosSinLista({tipo:configurationMissing,laboratorio})}</p>}
 {/* David (2026-10-28): en orden alfabético; «Otro» siempre al final. */}
 <div className="captura-elementos-lista">{[...available].sort((a,b)=>String(a.label).localeCompare(String(b.label),'es',{sensitivity:'base'})).map(item=><label className="captura-checkbox" data-capture-instance={item.code} key={item.code}><input data-capture-id="captura.elementos-captura.campo-01" type="checkbox" disabled={sinTipo} checked={value.some(i=>i.kind==='catalogo'&&i.item_code===item.code)} onChange={e=>onChange(toggleElementoCaptura(value,{kind:'catalogo',item_code:item.code,label:item.label},e.target.checked))}/>{item.label}</label>)}
 {unlisted.map(item=><p key={item.item_code}>{item.label??'Elemento guardado'} · Ya no se ofrece en la lista actual; se conserva en el historial.</p>)}
 <label className="captura-checkbox"><input data-capture-id="captura.elementos-captura.campo-02" type="checkbox" checked={Boolean(other)} onChange={e=>onChange(toggleElementoCaptura(value,{kind:'otro',other_text:''},e.target.checked))}/>Otro</label></div>
 {other&&<label>Qué envía en «Otro»<textarea data-capture-id="captura.elementos-captura.campo-03" rows={1} placeholder="Describe el elemento" value={other.other_text??''} aria-invalid={Boolean(errors.length)} onChange={e=>onChange(value.map(i=>i.kind==='otro'?{...i,other_text:e.target.value}:i))}/><small data-capture-id="captura.elementos-captura.mensaje-01" data-capture-kind="mensaje">{longitudTexto(other.other_text)} / 100 caracteres</small></label>}
 <p data-capture-id="captura.elementos-captura.mensaje-02" data-capture-kind="mensaje" className="captura-elementos-nota">Un escaneo vigente también cuenta como elemento enviado.</p>
 {required&&!scanPresent&&!value.length&&<p data-capture-id="captura.elementos-captura.error-02" role="alert">{TEXTO_ELEMENTO_REQUERIDO}</p>}
 {errors.map(text=><p data-capture-instance={text} data-capture-id="captura.elementos-captura.error-03" role="alert" key={text}>{text}</p>)}{warnings.map((warning,i)=><p data-capture-instance={warning.code??i} key={warning.code??i}>{warning.message??warning}</p>)}
 </fieldset>;
}
