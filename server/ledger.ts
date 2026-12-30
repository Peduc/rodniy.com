import { resolve } from "node:path";
import type { Express, Router } from "express";

// All finance endpoints are mounted after the existing owner-session middleware.
// Never forward client cookies, headers or user-selected destinations.
export function registerLedger(app: Express, api: Router) {
  for (const file of ["sverka.svg", "sverka-32.png", "sverka-180.png"]) {
    app.get("/tricount/" + file, (_req, res) => {
      res.sendFile(resolve("server/branding", file));
    });
  }
  app.get("/tricount", (_req, res) => res.redirect(302, "/tricount/"));
  app.get("/tricount/", (_req, res) => {
    res.set("Cache-Control", "private, no-store").type("html").send(`<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Сверка · rodniy.com</title><link rel="icon" type="image/png" sizes="32x32" href="/tricount/sverka-32.png">
<link rel="apple-touch-icon" sizes="180x180" href="/tricount/sverka-180.png">
<style id="sverka-brand">
#sverka-chess{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;width:1.55em;height:1.55em;margin-inline-start:4px;color:inherit;opacity:.65;font:normal 19px/1 system-ui;text-decoration:none;border-radius:50%;letter-spacing:normal;flex:none}
#sverka-chess:hover,#sverka-chess:focus-visible{opacity:1;background:color-mix(in srgb,currentColor 10%,transparent)}
#sverka-logo{display:inline-block;width:clamp(26px,3vw,34px);height:clamp(26px,3vw,34px);vertical-align:middle;flex:none}
@media(max-width:520px){#sverka-chess{margin:0;font-size:16px}}
</style>
<style>body{margin:0;font:16px/1.5 system-ui;background:#f2f6f6;color:#173541}main{max-width:355px;margin:14vh auto;padding:32px}form{background:white;padding:26px;border-radius:18px;box-shadow:0 7px 35px #163f4210}h1{margin:0 0 8px}button,input{width:100%;padding:13px;font:inherit;border:1px solid #b7c9c7;border-radius:10px;box-sizing:border-box;margin:8px 0 16px}button{background:#096654;color:white;cursor:pointer}p{color:#4b6269}</style></head>
<body><main><form hidden><h1><img id="sverka-logo" src="/tricount/sverka.svg" alt=""> Сверка<a id="sverka-chess" href="/" title="Шахматы" aria-label="Шахматы">♞︎</a></h1><p>Используйте пароль шахматного тренажёра на rodniy.com.</p><label>Пароль владельца<input required type="password" autocomplete="current-password"></label><button>Войти</button></form><p role="status">Проверяем вход…</p></main><script src="/tricount/start.js"></script></body></html>`);
  });
  app.get("/tricount/start.js", (_req, res) => {
    res.set("Cache-Control","no-store").type("application/javascript").send(`(async()=>{
const form=document.querySelector('form'),msg=document.querySelector('[role=status]');
async function openLedger(){
 const controller=new AbortController();
 const deadline=setTimeout(()=>controller.abort(),12000);
 let r,html;
 try{
  r=await fetch('/chess/api/ledger/ui',{cache:'no-store',signal:controller.signal});
  html=await r.text();
 }finally{clearTimeout(deadline)}
 if(r.status===401){form.hidden=false;msg.textContent='';return}
 if(!r.ok)throw Error();
 const page=new DOMParser().parseFromString(html,'text/html');
 page.querySelectorAll('script').forEach(s=>s.remove());
 // Keep the initial PNG links connected while the private page loads.
 page.head.querySelectorAll('link[rel*="icon"]').forEach(icon=>icon.remove());
 document.head.querySelectorAll('title,style:not(#sverka-brand)').forEach(node=>node.remove());
 document.head.append(...page.head.querySelectorAll('title,style,link'));
 const chess=document.getElementById('sverka-chess');
 const logo=document.getElementById('sverka-logo');
 document.body.replaceChildren(...page.body.childNodes);

 // The ledger service supplies the header. Anchor to its visible name, independent of theme.
 function brandHeader(){
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  for(let text=walker.nextNode();text;text=walker.nextNode()){
   if(text.data.trim()!=='Сверка' || text.parentElement.closest('script,style,template'))continue;
   const title=text.parentElement;
   const group=title.closest('header,nav,[role=banner],.brand,.topbar') || title.parentElement;
   const mark=group.querySelector('.logo,.mark,.brand-icon,.brand-mark');
   const old=mark && !mark.contains(title) ? mark : group.querySelector('svg,img');
   if(old && !old.contains(title) && !old.closest('button')){
    old.replaceWith(logo);
   }else if(!logo.isConnected){
    title.prepend(logo);
   }
   const link=title.closest('a,button');
   if(link)link.after(chess);
   else text.after(chess);
   return true;
  }
  return false;
 }
 brandHeader();
 const lazyExcel=document.querySelector('[data-lazy-excel]');
 for(const path of (lazyExcel?['app.js']:['excel.js','app.js'])){
  await new Promise((ok,no)=>{
   const script=document.createElement('script');
   const timer=setTimeout(()=>{script.remove();no(Error())},12000);
   script.src='/chess/api/ledger/'+path;
   script.onload=()=>{clearTimeout(timer);ok()};
   script.onerror=()=>{clearTimeout(timer);no(Error())};
   document.body.append(script);
  });
 }
 if(!chess.isConnected || !logo.isConnected)brandHeader();
}
function error(){
 const p=document.querySelector('#loadstate')||document.querySelector('[role=status]')||document.body.appendChild(document.createElement('p'));
 p.hidden=false;p.textContent='Не удалось загрузить Сверку. ';
 const retry=document.createElement('button');retry.textContent='Повторить';retry.onclick=()=>location.reload();p.append(retry)
}
form.onsubmit=async e=>{
 e.preventDefault();form.querySelector('button').disabled=true;
 try{
 const input=form.querySelector('input');
 const r=await fetch('/chess/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:input.value})});
 input.value='';
 if(!r.ok){msg.textContent=r.status===429?'Слишком много попыток. Повторите через 15 минут.':'Не удалось войти. Проверьте пароль.';return}
 await openLedger()
 }catch{error()}finally{form.querySelector('button').disabled=false}
};
try{await openLedger()}catch{error()}
})();`);
  });
  api.all("/ledger/:action", async (req, res) => {
    res.set("Cache-Control","private, no-store");
    const action = String(req.params.action);
    const read = ["ui","excel.js","app.js"].includes(action);
    if (read ? req.method !== "GET" : req.method !== "POST" ||
        !["history","review","save","sheets"].includes(action) ||
        req.headers.origin !== "https://rodniy.com" || !req.is("application/json"))
      return res.sendStatus(403);
    try {
      const cfg = JSON.parse(process.env.RODNIY_LEDGER || "{}");
      const host = new URL(cfg.origin);
      if (host.protocol !== "https:" || !host.hostname.endsWith(".chatgpt.site") || !cfg.access || !cfg.key) throw Error();
      const up = await fetch(host.origin + (action==="ui"?"/":"/"+action), {
        method:req.method, redirect:"error", signal:AbortSignal.timeout(read?12000:action==="history"?18000:100000),
        headers:{"OAI-Sites-Authorization":"Bearer "+cfg.access,"X-Ledger-Service":cfg.key,
          ...(!read?{"Content-Type":"application/json","Origin":host.origin}:{})},
        body:read?undefined:JSON.stringify(req.body)
      });
      const type = up.headers.get("content-type") || "";
      if(!type.startsWith(read?(action==="ui"?"text/html":"text/javascript"):"application/json"))throw Error();
      res.status(up.status).set("Content-Type",type).send(Buffer.from(await up.arrayBuffer()));
    } catch {
      res.status(502).json({error:"Сервис временно недоступен. Проверьте статус перед повтором."});
    }
  });
}
