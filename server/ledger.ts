import type { Express, Router } from "express";

// All finance endpoints are mounted after the existing owner-session middleware.
// Never forward client cookies, headers or user-selected destinations.
export function registerLedger(app: Express, api: Router) {
  app.get("/tricount/dollar.svg", (_req, res) => {
    res.type("image/svg+xml").send(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
<rect width="32" height="32" fill="black"/>
<path stroke="white" stroke-width="3" fill="none" d="M16 3v26M23 11C23 4 9 4 9 11S23 15 23 21S9 28 9 21"/>
</svg>`);
  });
  app.get("/tricount", (_req, res) => res.redirect(302, "/tricount/"));
  app.get("/tricount/", (_req, res) => {
    res.set("Cache-Control", "private, no-store").type("html").send(`<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Сверка · rodniy.com</title><link rel="icon" href="/tricount/dollar.svg" type="image/svg+xml">
<style>body{margin:0;font:16px/1.5 system-ui;background:#f2f6f6;color:#173541}main{max-width:355px;margin:14vh auto;padding:32px}form{background:white;padding:26px;border-radius:18px;box-shadow:0 7px 35px #163f4210}h1{margin:0 0 8px}button,input{width:100%;padding:13px;font:inherit;border:1px solid #b7c9c7;border-radius:10px;box-sizing:border-box;margin:8px 0 16px}button{background:#096654;color:white;cursor:pointer}p{color:#4b6269}</style></head>
<body><nav id="rodniy-switch" aria-label="Раздел сайта" style="display:flex;justify-content:center;align-items:center;gap:16px;padding:6px;background:#fff;color:#173541;font:600 14px/1.5 system-ui;border-bottom:1px solid #dae5e3">
<a href="/" style="color:#096654;padding:9px 12px;text-decoration:underline;text-underline-offset:3px">← Шахматы</a>
<span aria-current="page" style="background:#e2f3ee;color:#095949;border-radius:8px;padding:7px 12px">Финансы</span>
</nav><main><form hidden><h1>Сверка</h1><p>Используйте пароль шахматного тренажёра на rodniy.com.</p><label>Пароль владельца<input required type="password" autocomplete="current-password"></label><button>Войти</button></form><p role="status">Проверяем вход…</p></main><script src="/tricount/start.js"></script></body></html>`);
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
 page.head.querySelectorAll('link[rel~="icon"]').forEach(icon=>icon.remove());
 page.head.append(document.querySelector('link[rel="icon"]'));
 document.head.replaceChildren(...page.head.childNodes);
 document.body.replaceChildren(document.getElementById("rodniy-switch"),...page.body.childNodes);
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
