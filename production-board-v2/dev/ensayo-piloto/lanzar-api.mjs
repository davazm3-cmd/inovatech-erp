// API del perfil en curso SIN dispatcher general: ningún evento se procesa salvo con despachar.mjs.
import {createApp} from '../../apps/api/src/app.js';
import {localConfig} from '../../apps/api/src/config.js';
const config=localConfig();const app=await createApp(config);
await app.listen({host:'127.0.0.1',port:config.apiPort});
console.log(`API de ensayo ${config.profile} en ${config.apiPort} (sin dispatcher)`);
for(const s of ['SIGINT','SIGTERM']) process.once(s,async()=>{await app.close();process.exit(0);});
