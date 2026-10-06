import {createApp} from './app.js';
import {cargarConfig} from './config.js';
const config=cargarConfig();
const app=await createApp(config,{dispatcher:true});
await app.listen({host:config.apiHost,port:config.apiPort});
console.log(`Innovatech API (${config.environment}): http://${config.apiHost}:${config.apiPort}`);
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{await app.close();process.exit(0);});
