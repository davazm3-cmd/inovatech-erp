import {createApp} from './app.js';
import {localConfig} from './config.js';
const config=localConfig();
const app=await createApp(config,{dispatcher:true});
await app.listen({host:'127.0.0.1',port:config.apiPort});
console.log(`Innovatech API local sintética: http://127.0.0.1:${config.apiPort} (sin uso real)`);
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{await app.close();process.exit(0);});
