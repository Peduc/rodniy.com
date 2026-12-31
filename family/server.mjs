import {createServer} from 'node:http';
import {randomBytes,createHash,timingSafeEqual,scrypt} from 'node:crypto';
import {promisify} from 'node:util';
import {lstatSync,readFileSync,openSync,closeSync,writeFileSync,fchmodSync,fstatSync,fsyncSync,renameSync,unlinkSync,constants as fsConstants} from 'node:fs';
import {dirname,basename,join} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {pathToFileURL} from 'node:url';
import backend,{researchLocal} from './backend.mjs';
import {Db} from './sqlite.mjs';

const HOST='rodniy.com',ORIGIN='https://'+HOST,BASE='/family/';
const SID='__Secure-family_session',CSRF='__Secure-family_login',CHANGE_CSRF='__Secure-family_change';
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const SESSION_MS=12*60*60*1000,MAX_SESSIONS=64,FORM_MS=600_000,MAX_FORM_CHALLENGES=512;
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
// Fixed KDF parameters (bounded ~32 MiB RAM; three passes). No parameters
// supplied by a request or untrusted configuration are accepted.
const deriveAsync=promisify(scrypt),KDF=Object.freeze({N:32768,r:8,p:3,maxmem:48*1024*1024});
const KDF_PREFIX='scrypt-v1$32768$8$3$';
const CURRENT_FILE='/data/access.sha256';
function validInput(value){
 return typeof value==='string' && Buffer.byteLength(value,'utf8')<=512 &&
    value.length<=256 && !/[\u0000-\u001f\u007f]/.test(value) && value.isWellFormed();
}
// The identical, dependency-free validator runs locally and on the server.
// Count Unicode code points, not UTF-16 units. Never echo password contents.
function codeProblem(value){
 if(typeof value!=='string'||value==='')return 'Поле «Новый код» пустое. Введите код вручную.';
 if(/[\u0000-\u001f\u007f]/.test(value))return 'В новом коде есть табуляция или другой управляющий символ. Введите код вручную.';
 if(/[\ud800-\udfff]/u.test(value))return 'В новом коде есть повреждённый символ. Введите код вручную.';
 if(!value.trim())return 'Новый код не может состоять только из пробелов.';
 const n=Array.from(value).length;
 if(n<10||n>128)return 'Нужно от 10 до 128 символов. Получено: '+n+'.';
 return '';
}
// Only a count and a confirmation indicator are rendered, never the input.
function checkChangeForm(){
 const field=document.getElementById('newCode'),again=document.getElementById('confirmCode');
 const lengthHint=document.getElementById('codeLength'),matchHint=document.getElementById('codeMatch');
 const form=field.form;
 function hint(el,text,state){
   if(el.textContent!==text)el.textContent=text;
   if(el.dataset.state!==state)el.dataset.state=state;
 }
 function update(strict){
   const next=field.value,repeat=again.value,n=Array.from(next).length;
   const error=codeProblem(next);
   const different=repeat!==next;
   const showError=!!(strict||n);
   hint(lengthHint,!showError?'Не менее 10 символов':error||('Длина подходит: '+n),!showError?'idle':error?'bad':'good');
   hint(matchHint,(!repeat&&!strict)?'':different?'Коды не совпадают':next?'Коды совпадают':'',(!repeat&&!strict)?'idle':different?'bad':'good');
   field.setAttribute('aria-invalid',String(!!(showError&&error)));
   again.setAttribute('aria-invalid',String(!!((repeat||strict)&&different)));
   return error?field:different?again:null;
 }
 for(const type of ['input','change','focusin','focusout'])form.addEventListener(type,()=>update(false));
 window.addEventListener('pageshow',()=>update(false));
 form.addEventListener('invalid',()=>update(true),true);
 form.addEventListener('submit',event=>{
   const bad=update(true);
   if(bad){event.preventDefault();bad.focus();}
 });
 update(false);
}
function fixedToken(s,n){
 if(typeof s!=='string'||!(/^[A-Za-z0-9_-]+$/).test(s))throw Error('credential_unavailable');
 const b=Buffer.from(s,'base64url');
 if(b.length!==n||b.toString('base64url')!==s)throw Error('credential_unavailable');
 return b;
}
export function loadCredential(path){
 const fd=openSync(path,fsConstants.O_RDONLY|fsConstants.O_NOFOLLOW);
 try{
   const st=fstatSync(fd);
   if(!st.isFile()||st.size>256)throw Error('credential_unavailable');
   const raw=readFileSync(fd,'utf8'),encoded=raw.endsWith('\n')?raw.slice(0,-1):raw;
   if(/^[0-9a-fA-F]{64}$/.test(encoded))return {raw,kind:'legacy',hash:Buffer.from(encoded,'hex')};
   if(!encoded.startsWith(KDF_PREFIX))throw Error('credential_unavailable');
   const parts=encoded.slice(KDF_PREFIX.length).split('$');
   if(parts.length!==2)throw Error('credential_unavailable');
   return {raw,kind:'scrypt',salt:fixedToken(parts[0],16),hash:fixedToken(parts[1],32)};
 }finally{closeSync(fd);}
}
async function verifyCode(record,value){
 if(!validInput(value))return false;
 if(record.kind==='legacy'){
   const same=timingSafeEqual(digest(value),record.hash);
   return TOKEN.test(value)&&same;
 }
 const actual=await deriveAsync(Buffer.from(value,'utf8'),record.salt,32,KDF);
 return timingSafeEqual(actual,record.hash);
}
async function encodeCode(value){
 const salt=randomBytes(16),hash=await deriveAsync(Buffer.from(value,'utf8'),salt,32,KDF);
 return KDF_PREFIX+salt.toString('base64url')+'$'+hash.toString('base64url')+'\n';
}
// Atomically replace the current record only if it is still the one verified.
// A process-local KDF lock prevents concurrent expensive requests; an exclusive
// short-lived lock file protects the compare/rename even between processes.
function replaceCredential(path,expected,encoded){
 const dir=dirname(path),lock=path+'.change.lock',temporary=join(dir,'.'+basename(path)+'.'+token()+'.tmp');
 let lockFd=null,tempFd=null,dirFd=null,created=false,renamed=false,durable=false;
 try{
   lockFd=openSync(lock,fsConstants.O_WRONLY|fsConstants.O_CREAT|fsConstants.O_EXCL,0o600);
   if(loadCredential(path).raw!==expected)throw Error('credential_changed');
   dirFd=openSync(dir,fsConstants.O_RDONLY|fsConstants.O_DIRECTORY);
   // Check directory fsync support before any visible change.
   fsyncSync(dirFd);
   tempFd=openSync(temporary,fsConstants.O_WRONLY|fsConstants.O_CREAT|fsConstants.O_EXCL,0o600);created=true;
   fchmodSync(tempFd,0o600);writeFileSync(tempFd,encoded,'utf8');fsyncSync(tempFd);closeSync(tempFd);tempFd=null;
   renameSync(temporary,path);renamed=true;
   try{fsyncSync(dirFd);durable=true;}catch{}
   return durable;
 }catch(e){
   // Never revert to the old record if rename already succeeded.
   if(renamed)return false;
   throw e;
 }finally{
   if(tempFd!==null)try{closeSync(tempFd);}catch{}
   if(created&&!renamed)try{unlinkSync(temporary);}catch{}
   if(dirFd!==null)try{closeSync(dirFd);}catch{}
   if(lockFd!==null){try{closeSync(lockFd);}catch{}try{unlinkSync(lock);}catch{}}
 }
}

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
function formPage({kind,challenge,scriptNonce,message='',notice=''}) {
 const login=kind==='login',change=kind==='change-code';
 const title=login?'Семейное древо':change?'Сменить код доступа':'Выйти из анкеты?';
 const field=(name,label,autocomplete,min='')=>'<label for="'+name+'">'+label+'</label><div class="input-row"><input id="'+name+'" type="password" name="'+name+'" autocomplete="'+autocomplete+'" autocapitalize="none" spellcheck="false" required maxlength="256"'+min+'><button type="button" class="toggle" data-for="'+name+'" aria-controls="'+name+'" aria-pressed="false">Показать</button></div>';
 const inputs=login?field('password','Код доступа','current-password'):change?
   field('current','Текущий код','current-password')+field('newCode','Новый код','new-password',' minlength="10" aria-describedby="codeLength"')+
   '<div class="hint" id="codeLength" role="status">Не менее 10 символов</div>'+
   field('confirmCode','Повторите новый код','new-password',' minlength="10" aria-describedby="codeMatch"')+
   '<div class="hint" id="codeMatch" role="status"></div>':'';
 return '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="referrer" content="same-origin"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><style>'+
 'body{margin:0;padding:24px;min-height:80vh;display:grid;grid-template-columns:minmax(0,1fr);place-items:center;font:17px/1.5 system-ui,sans-serif;background:#eef4ff;color:#122746}main{background:white;padding:26px;border:1px solid #d5e0f1;border-radius:20px;width:min(100%,460px);min-width:0;box-sizing:border-box;box-shadow:0 16px 44px #142e5010}h1{font-size:24px;margin:0 0 12px}p{margin:0 0 18px}label{display:block;font-weight:600;margin:12px 0 6px}input{box-sizing:border-box;width:100%;padding:13px;font:inherit;border-radius:8px;border:1px solid #90a4be;min-width:0}.input-row{display:flex;gap:6px;align-items:stretch}button,a{box-sizing:border-box;display:block;width:100%;padding:12px 14px;font:600 16px system-ui;text-align:center;border-radius:8px;text-decoration:none;margin-top:16px}button{background:#215dcc;color:#fff;border:none;cursor:pointer}.toggle{width:auto;flex:none;margin:0;background:#eef4ff;color:#174992;padding:0 10px;font-size:13px}a{color:#215dcc}.warn{color:#a32832}.notice{background:#edf5ff;color:#164f92;padding:11px;border-radius:8px}.small{font-size:14px;color:#415775}@media(max-width:480px){body{padding:12px;min-height:80vh}main{padding:18px;border-radius:14px}h1{font-size:22px}p{margin-bottom:12px}label{margin-top:9px}input{padding:11px 9px}.toggle{padding:0 7px}button,a{margin-top:12px}.toggle{margin:0}}@media(prefers-color-scheme:dark){body{background:#0e192a;color:#e4ecf7}main{background:#142237;border-color:#394e69}input{background:#0d1929;color:#f0f5fc;border-color:#60758c}.toggle{background:#253752;color:#b6d1ff}a{color:#9bc1ff}.warn{color:#ff9ca7}.notice{background:#253752;color:#c4d9ff}.small{color:#a8bbd5}}.hint{font-size:14px;margin-top:4px;min-height:1.5em;color:#415775}.hint[data-state=good]{color:#124f97}.hint[data-state=bad]{color:#a32832}input[aria-invalid=true]{border-color:currentColor}@media(prefers-color-scheme:dark){.hint{color:#a8bbd5}.hint[data-state=good]{color:#91ccff}.hint[data-state=bad]{color:#ff9ca7}}</style><main><h1>'+title+'</h1>'+
 (message?'<p class="warn" role="alert">'+message+'</p>':'')+(notice?'<p class="notice" role="status">'+notice+'</p>':'')+
 '<p>'+(login?'Закрытое семейное пространство. Введите код доступа.':change?'Введите текущий код один раз, придумайте новый и повторите его. После смены всем участникам потребуется войти с новым кодом.':'На этом устройстве потребуется снова ввести код доступа.')+'</p>'+
 '<form method="post" action="./'+kind+'"><input type="hidden" name="csrf" value="'+challenge+'">'+inputs+
 (change?'<p class="small">От 10 до 128 символов. Кириллица разрешена. Регистр и пробелы учитываются.</p>':'')+
 '<button type="submit">'+(login?'Войти':change?'Сменить код':'Выйти')+'</button></form>'+
 (login?'<a href="./change-code">Сменить код доступа</a>':change?'<a href="./">Отмена</a>':'<a href="./">Остаться</a>')+'</main>'+
 '<script nonce="'+scriptNonce+'">for(const b of document.querySelectorAll("[data-for]"))b.addEventListener("click",()=>{const f=document.getElementById(b.dataset.for);const show=f.type==="password";f.type=show?"text":"password";b.textContent=show?"Скрыть":"Показать";b.setAttribute("aria-pressed",String(show));});'+
 (change?codeProblem.toString()+';('+checkChangeForm.toString()+')();':'')+'</script></html>';
}
// HTML form navigation with no-referrer can send Origin:null. Do not relax
// trustedOrigin; preserve the canonical origin on these auth documents only.
function formHeaders(scriptNonce){
 return {'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'same-origin',
  'Content-Security-Policy':LOGIN_POLICY+(scriptNonce?"; script-src 'nonce-"+scriptNonce+"'":"")};
}
function recoveryPage(res,kind,status=403,message='Не удалось безопасно отправить форму. Откройте её заново в обычной вкладке браузера и повторите.'){
 // Static safe link and message; never issue/rotate CSRF cookies because of
 // foreign or null-Origin POST, and never reflect submitted form data.
 const target=kind==='change-code'?'./change-code':kind==='logout'?'./logout':'./login';
 return send(res,status,'<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="referrer" content="same-origin"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Откройте форму заново</title><style>body{font:17px/1.6 system-ui,sans-serif;padding:24px;background:#eef4ff;color:#122746}main{max-width:460px;margin:7vh auto;background:white;padding:22px;border:1px solid #d5e0f1;border-radius:14px}a{display:block;color:#215dcc;font-weight:600;padding:12px 0}@media(prefers-color-scheme:dark){body{background:#0e192a;color:#e4ecf7}main{background:#142237;border-color:#394e69}a{color:#9bc1ff}}</style><main><h1>Откройте форму заново</h1><p role="alert">'+message+'</p><a href="'+target+'" target="_top">Открыть форму</a><a href="./" target="_top">На главную</a></main></html>',formHeaders());
}
function challengeCookie(kind,value){return (kind==='login'?CSRF:CHANGE_CSRF)+'_'+value.slice(0,22);}
function formResponse(res,kind,challenge,status=200,message='',notice=''){
 // Keep CSRF and CSP nonce separate; the same valid CSRF cookie may be
 // reused across tabs, but each document receives a fresh CSP nonce.
 const scriptNonce=token();
 return send(res,status,formPage({kind,challenge,scriptNonce,message,notice}),{
  ...formHeaders(scriptNonce),'Set-Cookie':cookie(challengeCookie(kind,challenge),challenge,FORM_MS/1000),
  ...(status===429?{'Retry-After':'60'}:{})});
}
function logoutPage(res,user,status=200,message=''){
 const scriptNonce=token();
 return send(res,status,formPage({kind:'logout',challenge:user.csrf,scriptNonce,message}),formHeaders(scriptNonce));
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
export function familyServer({db,page,profiles,credentialPath=CURRENT_FILE,clock=()=>Date.now()}){
 if(!db||typeof page!=='string'||typeof profiles!=='string'||typeof credentialPath!=='string')throw Error('configuration_unavailable');
 let credential=loadCredential(credentialPath),credentialBusy=false,activeApiWrites=0;
 const sessions=new Map(),failures=[],formChallenges=new Map();
 function pruneFormChallenges(){
   const now=clock();
   for(const [value,record] of formChallenges)if(record.expire<=now)formChallenges.delete(value);
 }
 function validFormChallenge(req,kind,value){
   if(typeof value!=='string'||!TOKEN.test(value))return false;
   const record=formChallenges.get(value);
   return !!record&&record.kind===kind&&record.expire>clock()&&matches(value,getCookie(req,challengeCookie(kind,value)));
 }
 function issueFormChallenge(req,kind){
   pruneFormChallenges();
   const raw=req.headers.cookie;
   // Reuse a valid cookie if present. Distinct cookie names also handle two
   // first GETs arriving in parallel before any cookie could have been set.
   if(typeof raw==='string'&&raw.length<=8192)for(const entry of raw.split(';')){
     const parts=entry.trim().split('=');
     if(parts.length!==2)continue;
     const [name,value]=parts;
     if(TOKEN.test(value)&&name===challengeCookie(kind,value)&&validFormChallenge(req,kind,value)){
       formChallenges.delete(value);
       formChallenges.set(value,{kind,expire:clock()+FORM_MS});
       return value;
     }
   }
   const value=token();
   while(formChallenges.size>=MAX_FORM_CHALLENGES)formChallenges.delete(formChallenges.keys().next().value);
   formChallenges.set(value,{kind,expire:clock()+FORM_MS});
   return value;
 }
 function respondForm(req,res,kind,status=200,message='',notice=''){
   return formResponse(res,kind,issueFormChallenge(req,kind),status,message,notice);
 }
 function refreshCredential(){
   try{
     const fresh=loadCredential(credentialPath);
     if(fresh.raw!==credential.raw){credential=fresh;sessions.clear();formChallenges.clear();}
   }catch{sessions.clear();formChallenges.clear();throw Error('credential_unavailable');}
   return credential;
 }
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
   refreshCredential();
   const user=session(req);
   if(path==='/login'||path==='/change-code'){
     const change=path==='/change-code',kind=change?'change-code':'login';
     const respond=(_res,status=200,message='',notice='')=>respondForm(req,res,kind,status,message,notice);
     if(method==='GET'){
       if(change)return respond(res);
       if(user)return redirect(res,BASE);
       return respond(res,200,'',url.searchParams.get('changed')==='1'?'Код изменён. Войдите с новым кодом.':url.searchParams.get('changed')==='check'?'Код заменён. Проверьте вход с новым кодом; подтверждение записи на диск не получено.':'');
     }
     if(method!=='POST'||!trustedOrigin(req)||!formContent(req)){req.resume();return recoveryPage(res,kind);}
     if(Number(req.headers['content-length'])>8192){req.resume();return recoveryPage(res,kind,413,'Форма слишком большая. Откройте её заново.');}
     let fields;
     try{fields=formFields(await readLimited(req,8192),change?['csrf','current','newCode','confirmCode']:['csrf','password']);}
     catch{return recoveryPage(res,kind,400,'Не удалось прочитать форму. Откройте её заново.');}
     if(!fields||!validFormChallenge(req,kind,fields.csrf))
       return respond(res,403,'Форма устарела или браузер не передал её cookie. Введите код заново. Если окно встроено в другое приложение, откройте сайт в обычной вкладке Safari.');
     if(change){
       const problem=codeProblem(fields.newCode);
       if(problem)return respond(res,422,problem);
       if(fields.confirmCode!==fields.newCode)return respond(res,422,'Новый код и подтверждение не совпали.');
       if(fields.current===fields.newCode)return respond(res,422,'Выберите новый код, отличный от текущего.');
     }
     clean();
     if(failures.length>=12||credentialBusy)return respond(res,429,'Слишком много попыток или выполняется другая проверка. Повторите через минуту.');
     failures.push(clock());credentialBusy=true;
     try{
       const verified=refreshCredential();
       const ok=await verifyCode(verified,change?fields.current:fields.password);
       if(!ok)return respond(res,401,change?'Текущий код неверен. Ничего не изменилось.':'Не удалось войти. Проверьте код.');
       if(refreshCredential().raw!==verified.raw)return respond(res,409,'Код уже изменился. Введите действующий код.');
       if(!change)return loginSuccess(req,res);
       const encoded=await encodeCode(fields.newCode);
       // Do not invalidate sessions in the middle of an admitted family write.
       // No await between this check, atomic credential replacement and clearing.
       if(activeApiWrites)return respond(res,409,'Сейчас сохраняется анкета. Подождите и повторите смену кода.');
       let durable;
       try{durable=replaceCredential(credentialPath,verified.raw,encoded);}
       catch{
         refreshCredential();
         return respond(res,409,'Не удалось сохранить новый код. Возможно, он уже изменён на другом устройстве или хранилище недоступно.');
       }
       try{refreshCredential();}finally{sessions.clear();formChallenges.clear();}
       failures.length=0;
       return redirect(res,BASE+'login?changed='+(durable?'1':'check'),[cookie(SID,'',0),cookie(CSRF,'',0),cookie(CHANGE_CSRF,'',0)]);
     }finally{credentialBusy=false;}
   }
   if(!user){
     req.resume();
     return api?jsonError(res,401,'authentication_required'):redirect(res,BASE+'login');
   }
   if(path==='/logout'){
     if(method==='GET')return logoutPage(res,user);
     if(method!=='POST'||!trustedOrigin(req)||!formContent(req)){req.resume();return recoveryPage(res,'logout');}
     if(Number(req.headers['content-length'])>2048){req.resume();return recoveryPage(res,'logout',413,'Форма слишком большая. Откройте её заново.');}
     let fields;try{fields=formFields(await readLimited(req,2048),['csrf']);}catch{return recoveryPage(res,'logout',400,'Не удалось прочитать форму. Откройте её заново.');}
     if(!fields||!matches(fields.csrf,user.csrf))return logoutPage(res,user,403,'Форма выхода устарела. Подтвердите выход ещё раз.');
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
   let response;
   if(method==='POST')activeApiWrites++;
   try{response=await backend.fetch(request,{DB:db,KIN_PROFILES:profiles,PAGE:page});}
   finally{if(method==='POST')activeApiWrites--;}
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
   const server=familyServer({db,page,profiles,credentialPath:CURRENT_FILE});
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
