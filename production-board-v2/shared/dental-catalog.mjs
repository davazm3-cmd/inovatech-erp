// Synthetic design fixtures only. No clinical minima or operational catalog.
export const upper = [18,17,16,15,14,13,12,11,21,22,23,24,25,26,27,28];
export const lower = [48,47,46,45,44,43,42,41,31,32,33,34,35,36,37,38];
export const supports = {natural:'Muñón natural',implant:'Implante',none:'Sin soporte en esta posición'};
export const functions = {abutment:'Pilar de puente',pontic:'Póntico',crown:'Corona individual',removable:'Diente de prótesis removible'};
// Code lists reproduced exactly from David's verified manufacturer annex (2026-09-25).
// Verification of the reference is distinct from laboratory approval/material compatibility.
export const previewIdentity = {id:'PREVIEW-01',patient:'Paciente ficticio',requester:'Dentista ficticio'};
export const guides = [
 {id:'vita-classical',use:'work',family:'fixed',name:'VITA classical A1–D4',verified:true,source:'Anexo 25-09-2026 · VITA CAD/CAM multiColor, VITA YZ ST Multicolor',tones:['A1','A2','A3','A3.5','A4','B1','B2','B3','B4','C1','C2','C3','C4','D2','D3','D4']},
 {id:'vita-toothguide-3d',use:'work',family:'fixed',name:'VITA Toothguide 3D-MASTER con Bleached Shades',verified:true,source:'Anexo 25-09-2026 · VITA Toothguide 26 + 3; LUMEX AC, DENTINE',tones:['0M1','0M2','0M3','1M1','1M2','2L1.5','2L2.5','2M1','2M2','2M3','2R1.5','2R2.5','3L1.5','3L2.5','3M1','3M2','3M3','3R1.5','3R2.5','4L1.5','4L2.5','4M1','4M2','4M3','4R1.5','4R2.5','5M1','5M2','5M3']},
 {id:'ips-natural-die',use:'substrate',name:'IPS Natural Die Material',verified:true,source:'Anexo 25-09-2026 · Ivoclar IPS Natural Die Material, Shades',tones:['ND1','ND2','ND3','ND4','ND5','ND6','ND7','ND8','ND9']},
 {id:'acrylic-a',use:'work',family:'removable',name:'Dientes demo · guía A',tones:['D-01','D-02']},
 {id:'acrylic-b',use:'work',family:'removable',name:'Dientes demo · guía B',tones:['D-10','D-20']},
 {id:'gum-a',use:'gum',name:'Encía demo · guía A',tones:['E-01','E-02']},
 {id:'gum-b',use:'gum',name:'Encía demo · guía B',tones:['R-10','R-20']},
];
export const components = [
 {id:'component-ti',name:'Pilar implantario demo · referencia TI',material:'Titanio sintético de catálogo'},
 {id:'component-zr',name:'Pilar implantario demo · referencia ZR',material:'Zirconia sintética de catálogo'},
];
export const variants = {
 bridge:{examplePositions:[34,35,36],supports:['natural','implant','none'],name:'Puente fijo · soportes mixtos',family:'fixed',functions:['abutment','pontic'],materials:['Cerámica demo','Resina demo'],treatments:[{id:'bridge',name:'Restauración de puente',functions:['abutment','pontic']}]},
 total:{examplePositions:[18,17,16,15,14,13,12,11,21,22,23,24,25,26,27,28],supports:['none'],name:'Prótesis total superior convencional',family:'removable',functions:['removable'],materials:['Diente acrílico demo','Diente de resina demo'],treatments:[{id:'removable',name:'Diente de prótesis total',functions:['removable']}]},
 mixed:{examplePositions:[11,21],supports:['natural','implant'],name:'Coronas · soportes mixtos',family:'fixed',functions:['crown'],materials:['Cerámica demo','Resina demo'],treatments:[{id:'crown',name:'Corona completa',functions:['crown']},{id:'provisional',name:'Ensayo de provisional',functions:['crown']}]},
};
