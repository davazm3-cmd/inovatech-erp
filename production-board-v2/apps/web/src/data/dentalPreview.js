export * from '../../../../shared/dental-catalog.mjs';
import {variants} from '../../../../shared/dental-catalog.mjs';
const position = (tooth,support,role,treatment,confirmed=true) => ({tooth,absent:null,support,role,treatments:[treatment],material:role==='removable'?'Diente acrílico demo':'Cerámica demo',component:support==='implant'?'component-ti':'',confirmed});
export function initialDentalWorks(configuration=variants) {
 return [
  {id:'bridge',quantity:1,title:'Puente 34–36',category:'Fija',variant:'bridge',arch:'lower',colors:{work:{guide:'ceramic-a',tone:'C-01'},substrate:{guide:'die-a',tone:'M-01'},gum:{guide:'',tone:''}},positions:configuration.bridge.examplePositions.map(n=>position(n,n===35?'none':'natural',n===35?'pontic':'abutment','bridge',false))},
  {id:'total',quantity:1,title:'Removible total superior',category:'Removible',variant:'total',arch:'upper',colors:{work:{guide:'acrylic-a',tone:'D-01'},substrate:{guide:'',tone:''},gum:{guide:'gum-a',tone:'E-01'}},positions:configuration.total.examplePositions.map(n=>position(n,'none','removable','removable'))},
  {id:'mixed',quantity:1,title:'Coronas mixtas 11 y 21',category:'Fija',variant:'mixed',arch:'upper',colors:{work:{guide:'ceramic-a',tone:'C-03'},substrate:{guide:'die-b',tone:'N-10'},gum:{guide:'',tone:''}},positions:configuration.mixed.examplePositions.map(n=>position(n,n===21?'implant':'natural','crown','crown'))},
 ];
}
