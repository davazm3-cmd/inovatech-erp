// El arnés exige que responda el realm de pruebas antes de crear la base. La prueba de carga usa sesiones sintéticas
// (no inicia sesión por OIDC), así que basta con publicar el documento de descubrimiento en 127.0.0.1:58092.
import {createServer} from 'node:http';
const base='http://127.0.0.1:58092/realms/innovatech-local';
createServer((req,res)=>{
  if(req.url==='/realms/innovatech-local/.well-known/openid-configuration'){
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify({issuer:base,authorization_endpoint:base+'/protocol/openid-connect/auth',
      token_endpoint:base+'/protocol/openid-connect/token',jwks_uri:base+'/protocol/openid-connect/certs',
      end_session_endpoint:base+'/protocol/openid-connect/logout',response_types_supported:['code'],
      subject_types_supported:['public'],id_token_signing_alg_values_supported:['RS256']}));
  }else{res.writeHead(404);res.end();}
}).listen(58092,'127.0.0.1');
