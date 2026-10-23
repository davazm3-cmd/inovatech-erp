const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const roles={unidad:'Unidad',pilar_puente:'Pilar de puente',pontico:'Póntico',diente_repuesto:'Diente repuesto',pilar_removible:'Pilar de removible',anclaje_componente:'Anclaje de componente',sitio_planeado:'Sitio planeado'};
export function svgOdontogramaImpresion(document,work){
 const rows=document.mouth_rows??[],states=new Map((document.tooth_states??[]).map(t=>[t.tooth,t]));
 const cell=48,left=24,rowHeight=84,width=left*2+Math.max(1,...rows.map(r=>r.teeth.length))*cell;
 const content=rows.map((r,ri)=>{
  const y=ri*rowHeight+24;
  const teeth=r.teeth.map((n,i)=>{
   const x=left+i*cell+cell/2,st=states.get(n)?.state??'normal';
   const papers=work.lines.flatMap(l=>l.teeth.filter(t=>t.tooth===n).map(t=>`${l.concept}: ${roles[t.role]??''}`));
   const title=`${n} · ${st==='ausente'?'Ausente':st==='implante'?'Implante':'Normal'}${papers.length?' · '+papers.join('; '):''}`;
   const symbol=st==='ausente'?`<path d="M${x-12} ${y+11}l24 24m0-24l-24 24" stroke="black"/>`:st==='implante'?`<path d="M${x-7} ${y+14}h14m-7 0v19m-5-5h10" stroke="black"/>`:'';
   return `<g><title>${esc(title)}</title><rect x="${x-15}" y="${y+8}" width="30" height="30" rx="5" fill="${papers.length?'#ddd':'white'}" stroke="black"/>${symbol}<text x="${x}" y="${y+54}" text-anchor="middle" font-size="12">${n}</text>${papers.length?`<text x="${x}" y="${y+69}" text-anchor="middle" font-size="10">●</text>`:''}</g>`;
  }).join('');
  const connectors=work.lines.flatMap(l=>l.connectors).filter(k=>r.teeth.includes(k.tooth_a)&&r.teeth.includes(k.tooth_b)).map(k=>`<line x1="${left+r.teeth.indexOf(k.tooth_a)*cell+cell/2}" x2="${left+r.teeth.indexOf(k.tooth_b)*cell+cell/2}" y1="${y+5}" y2="${y+5}" stroke="black" stroke-width="2"/>`).join('');
  return `<text x="${left}" y="${y}" font-size="11">${esc(r.label)} · ${r.arch==='superior'?'Superior':'Inferior'}</text>${teeth}${connectors}`;
 }).join('');
 return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Odontograma clínico completo" viewBox="0 0 ${width} ${rows.length*rowHeight+24}">${content}</svg><p>Normal: contorno · Ausente: cruz · Implante: tornillo · ●: participa en este trabajo. Los papeles, colores y motivos se detallan por línea.</p>`;
}
