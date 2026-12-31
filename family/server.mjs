import {createServer} from 'node:http';
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {lstatSync,readFileSync} from 'node:fs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {pathToFileURL} from 'node:url';
import backend,{researchLocal} from './backend.mjs';
import {Db} from './sqlite.mjs';

const HOST='rodniy.com',ORIGIN='https://'+HOST,BASE='/family/';
const SID='__Secure-family_session',CSRF='__Secure-family_login';
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const SESSION_MS=12*60*60*1000,MAX_SESSIONS=64;
const headers={
 'Cache-Control':'private, no-store, max-age=0',
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
 'X-Robots-Tag':'noindex, nofollow, noarchive','Cross-Origin-Resource-Policy':'same-origin',
 'X-Frame-Options':'DENY','Permissions-Policy':'geolocation=(),microphone=(),camera=()'
};
const PAGE_POLICY="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'";
const LOGIN_POLICY="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'";
const token=()=>randomBytes(32).toString('base64url');
const digest=s=>createHash('sha256').update(s,'utf8').digest();
const matches=(a,b)=>typeof a==='string' && typeof b==='string' && TOKEN.test(a)&&TOKEN.test(b)&&timingSafeEqual(Buffer.from(a,'ascii'),Buffer.from(b,'ascii'));
const keyFor=s=>digest(s).toString('hex');
function cookie(name,value,seconds){
 return name+'='+value+'; Path='+BASE+'; Max-Age='+seconds+'; Secure; HttpOnly; SameSite=Strict';
}
function getCookie(req,name){
 const raw=req.headers.cookie;
 if(typeof raw!=='string'||raw.length>8192)return null;
 const matches=raw.split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='));
 if(matches.length!==1)return null;
 const value=matches[0].slice(name.length+1);
 return TOKEN.test(value)?value:null;
}
const trustedOrigin=req=>req.headers.origin===ORIGIN&&
   (req.headers['sec-fetch-site']===undefined||req.headers['sec-fetch-site']==='same-origin');
const jsonError=(res,status,error)=>send(res,status,JSON.stringify({error}),{'Content-Type':'application/json; charset=utf-8','Content-Security-Policy':"default-src 'none'; sandbox; frame-ancestors 'none'"});
function send(res,status,body='',extra={}){
 res.writeHead(status,{...headers,...extra});
 res.end(body);
}
const redirect=(res,target,cookies=[])=>send(res,303,'',{'Location':target,...(cookies.length?{'Set-Cookie':cookies}:{})});
function formPage({kind,challenge,message=''}) {
 const login=kind==='login', title=login?'Семейное древо':'Выйти из анкеты?';
 return '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><style>'+
 'body{margin:0;padding:24px;min-height:80vh;display:grid;place-items:center;font:17px/1.5 system-ui,sans-serif;background:#eef4ff;color:#122746}main{background:white;padding:30px;border:1px solid #d5e0f1;border-radius:20px;width:min(100%,400px);box-sizing:border-box;box-shadow:0 16px 44px #142e5010}h1{font-size:24px;margin:0 0 12px}p{margin:0 0 18px}label{display:block;font-weight:600;margin-bottom:8px}input{box-sizing:border-box;width:100%;padding:14px;font:inherit;border-radius:8px;border:1px solid #90a4be}button,a{box-sizing:border-box;display:block;width:100%;padding:12px 18px;font:600 17px system-ui;text-align:center;border-radius:8px;text-decoration:none;margin-top:16px}button{background:#215dcc;color:#fff;border:none;cursor:pointer}a{color:#215dcc}.warn{color:#a32832}</style><main><h1>'+title+'</h1>'+
 (message?'<p class="warn" role="alert">'+message+'</p>':'')+
 '<p>'+(login?'Закрытое семейное пространство. Введите код доступа.':'На этом устройстве потребуется снова ввести код доступа.')+'</p>'+
 '<form method="post" action="./'+kind+'"><input type="hidden" name="csrf" value="'+challenge+'">'+
 (login?'<label for="password">Код доступа</label><input id="password" type="password" name="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" required maxlength="43">':'')+
 '<button type="submit">'+(login?'Войти':'Выйти')+'</button></form>'+ (login?'':'<a href="./">Остаться</a>')+'</main></html>';
}
function loginPage(res,status=200,message=''){
 const nonce=token();
 return send(res,status,formPage({kind:'login',challenge:nonce,message}),{
  'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':LOGIN_POLICY,
  'Set-Cookie':cookie(CSRF,nonce,600),...(status===429?{'Retry-After':'60'}:{})});
}
async function readLimited(input,limit) {
 let total=0;const chunks=[];
 for await(const part of input){
   const chunk=Buffer.isBuffer(part)?part:Buffer.from(part);total+=chunk.length;
   if(total>limit)throw Error('too_large');
   chunks.push(chunk);
 }
 return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,total));
}
function formContent(req){return typeof req.headers['content-type']==='string'&&req.headers['content-type'].split(';')[0].trim().toLowerCase()==='application/x-www-form-urlencoded';}
function formFields(body,expected){
 const p=new URLSearchParams(body);
 if([...p.keys()].length!==expected.length||expected.some(k=>p.getAll(k).length!==1))return null;
 return Object.fromEntries(p);
}
async function streamResponse(res,response){
 const out={...headers,...Object.fromEntries(response.headers)};
 res.writeHead(response.status,out);
 if(!response.body){res.end();return;}
 await pipeline(Readable.fromWeb(response.body),res);
}
export function familyServer({db,page,profiles,passwordDigest,clock=()=>Date.now()}){
 if(!db||typeof page!=='string'||typeof profiles!=='string'||!Buffer.isBuffer(passwordDigest)||passwordDigest.length!==32)throw Error('configuration_unavailable');
 const sessions=new Map(),failures=[];
 function clean(){
   const now=clock();for(const [key,s] of sessions)if(s.expire<=now)sessions.delete(key);
   while(failures.length&&failures[0]<=now-60_000)failures.shift();
 }
 function session(req){
   clean();const value=getCookie(req,SID);if(!value)return null;
   const key=keyFor(value),s=sessions.get(key);return s?{key,...s}:null;
 }
 function loginSuccess(req,res){
   const old=session(req);if(old)sessions.delete(old.key);
   while(sessions.size>=MAX_SESSIONS)sessions.delete(sessions.keys().next().value);
   const sid=token();
   sessions.set(keyFor(sid),{expire:clock()+SESSION_MS,csrf:token()});
   return redirect(res,BASE,[cookie(SID,sid,SESSION_MS/1000),cookie(CSRF,'',0)]);
 }
 const server=createServer({requestTimeout:30000,headersTimeout:12000,keepAliveTimeout:5000,maxHeaderSize:16384},async(req,res)=>{
  try{
   // The proxy is the TLS boundary, not any user-supplied forwarded headers.
   // Only one configured browser origin; never derive it from the request.
   if(req.headers.host!==HOST||typeof req.url!=='string'||!req.url.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\'))return jsonError(res,400,'invalid_request');
   const url=new URL(req.url,ORIGIN);
   if(url.origin!==ORIGIN)return jsonError(res,400,'invalid_request');
   const path=url.pathname,method=req.method,api=path.startsWith('/api/');
   const user=session(req);
   if(path==='/login'){
     if(method==='GET')return user?redirect(res,BASE):loginPage(res);
     if(method!=='POST'||!trustedOrigin(req)||!formContent(req))return jsonError(res,403,'forbidden');
     clean();
     if(failures.length>=12){req.resume();return loginPage(res,429,'Слишком много попыток. Подождите минуту.');}
     // Reserve the slot before reads to make concurrent submissions count.
     failures.push(clock());
     if(Number(req.headers['content-length'])>2048){req.resume();return jsonError(res,413,'too_large');}
     let fields;
     try{fields=formFields(await readLimited(req,2048),['csrf','password']);}catch{return jsonError(res,400,'invalid_request');}
     const nonce=getCookie(req,CSRF);
     if(!fields||!matches(fields.csrf,nonce))return jsonError(res,403,'forbidden');
     const pwd=fields.password;
     const calculated=digest(typeof pwd==='string'?pwd:'');
     const same=timingSafeEqual(calculated,passwordDigest);
     if(typeof pwd!=='string'||!TOKEN.test(pwd)||!same)return loginPage(res,401,'Не удалось войти. Проверьте код.');
     return loginSuccess(req,res);
   }
   if(!user){
     req.resume();
     return api?jsonError(res,401,'authentication_required'):redirect(res,BASE+'login');
   }
   if(path==='/logout'){
     if(method==='GET')return send(res,200,formPage({kind:'logout',challenge:user.csrf}),{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':LOGIN_POLICY});
     if(method!=='POST'||!trustedOrigin(req)||!formContent(req))return jsonError(res,403,'forbidden');
     if(Number(req.headers['content-length'])>2048){req.resume();return jsonError(res,413,'too_large');}
     let fields;try{fields=formFields(await readLimited(req,2048),['csrf']);}catch{return jsonError(res,400,'invalid_request');}
     if(!fields||!matches(fields.csrf,user.csrf))return jsonError(res,403,'forbidden');
     sessions.delete(user.key);
     return redirect(res,BASE+'login',[cookie(SID,'',0),cookie(CSRF,'',0)]);
   }
   if(path==='/'&&method==='GET')return send(res,200,page,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':PAGE_POLICY});
   if(!api)return jsonError(res,404,'not_found');
   // Administrative research endpoints have no network dispatch, despite
   // authenticated browser. Family's read-only findings remain available.
   if(path==='/api/submissions'||path.startsWith('/api/submissions/')||path==='/api/research'&&method!=='GET')return jsonError(res,404,'not_found');
   if(method!=='GET'&&method!=='POST')return jsonError(res,405,'method_not_allowed');
   if(method==='POST'&&(!trustedOrigin(req)||req.headers['x-family-write']!=='1'))return jsonError(res,403,'forbidden');
   const h=new Headers();
   for(const k of ['origin','sec-fetch-site','content-type','content-length','x-family-write']){
     const v=req.headers[k];if(typeof v==='string')h.set(k,v);
   }
   if(method==='POST'&&Number(req.headers['content-length'])>8*1024*1024+4096){req.resume();return jsonError(res,413,'too_large');}
   const request=new Request(ORIGIN+url.pathname+url.search,{method,headers:h,
     ...(method==='POST'?{body:Readable.toWeb(req),duplex:'half'}:{})});
   const response=await backend.fetch(request,{DB:db,KIN_PROFILES:profiles,PAGE:page});
   return await streamResponse(res,response);
  }catch{
   // Never print request details, response payloads or exception messages.
   if(!res.headersSent)jsonError(res,503,'temporarily_unavailable');
   else res.destroy();
  }
 });
 server.on('clientError',(_error,socket)=>{socket.destroy();});
 return server;
}

function readFile(path,max){
 const st=lstatSync(path);
 if(!st.isFile()||st.size>max)throw Error('configuration_unavailable');
 return readFileSync(path,'utf8');
}
function passwordHash(){
 const encoded=readFile('/data/access.sha256',96);
 if(!/^[0-9a-fA-F]{64}\n?$/.test(encoded))throw Error('configuration_unavailable');
 return Buffer.from(encoded.slice(0,64),'hex');
}
async function main(){
 let db;
 try{
   // Both entry points require the private DB and expected environment.
   db=new Db('/data/family.sqlite3');
   if(process.argv[2]==='research'){
     const [method,path]=process.argv.slice(3);
     if(process.argv.length!==5||!['GET','POST'].includes(method)||typeof path!=='string')throw Error('bad_cli_request');
     const b=method==='POST'?JSON.parse(await readLimited(process.stdin,512*1024+4096)):null;
     const result=await researchLocal(db,method,path,b);
     process.stdout.write(await result.text()+'\n');
     process.exitCode=result.ok?0:1;db.close();return;
   }
   if(process.argv.length!==2)throw Error('bad_cli_request');
   const page=readFile('/app/index.html',4*1024*1024);
   const profiles=readFile('/data/display-profiles.json',4096);
   const server=familyServer({db,page,profiles,passwordDigest:passwordHash()});
   server.on('error',()=>{process.stderr.write('server_unavailable\n');process.exitCode=1;try{db.close();}catch{}});
   server.listen(3000,'0.0.0.0');
   const stop=()=>{server.close(()=>{try{db.close();}catch{};process.exitCode=0;});};
   process.once('SIGTERM',stop);process.once('SIGINT',stop);
 }catch{
   if(db)try{db.close();}catch{}
   // Fixed code, no stack trace, no values.
   process.stderr.write('family_service_unavailable\n');process.exitCode=1;
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
