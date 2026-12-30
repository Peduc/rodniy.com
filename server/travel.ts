import type { Express, Router } from "express";

// The only upstream is the owner's private Site. Do not expose its bearer,
// forward browser credentials, or accept arbitrary upstream URLs or paths.
const origin = "https://werchter-roadtrip-2027.cocoasquid131072.chatgpt.site";
const assets = new Map([
  ["ui", { path: "/", type: /^text\/html(?:;|$)/i }],
  ["style.css", { path: "/style.css", type: /^text\/css(?:;|$)/i }],
  ["data.js", { path: "/data.js", type: /^(?:text|application)\/javascript(?:;|$)/i }],
  ["geo.js", { path: "/geo.js", type: /^(?:text|application)\/javascript(?:;|$)/i }],
  ["app.js", { path: "/app.js", type: /^(?:text|application)\/javascript(?:;|$)/i }],
]);
const maxBytes = 2 * 1024 * 1024;

export function registerTravel(app: Express, api: Router) {
  app.get("/travel", (_req, res) => res.redirect(302, "/travel/"));
  app.get("/travel/", (_req, res) => {
    res.set("Cache-Control", "private, no-store").type("html").send(`<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Путешествия · rodniy.com</title>
<style id="shell-style">body{margin:0;font:16px/1.5 system-ui;background:#111d26;color:#f4f6f7}main#shell{max-width:390px;margin:12vh auto;padding:24px}form{background:#1b2c36;padding:24px;border:1px solid #37515c;border-radius:14px}h1{margin:0 0 8px}button,input{display:block;width:100%;padding:12px;font:inherit;border:1px solid #8aa4ab;border-radius:8px;box-sizing:border-box;margin:8px 0 16px}button{background:#7caeff;color:#101b36;cursor:pointer;font-weight:600}a{color:#91bfff}p{color:#b4c6cc}[hidden]{display:none!important}</style></head>
<body><main id="shell"><nav><a href="/">Шахматы</a> · <a href="/tricount/">Финансы</a></nav>
<form hidden><h1>Путешествия</h1><p>Используйте пароль владельца rodniy.com.</p><label>Пароль<input required type="password" autocomplete="current-password"></label><button>Войти</button></form>
<p role="status">Проверяем вход…</p><p id="fallback" hidden><a href="/chess/api/travel/open">Открыть личный сайт отдельно</a></p></main>
<script src="/travel/start.js"></script></body></html>`);
  });
  app.get("/travel/start.js", (_req, res) => {
    res.set("Cache-Control", "no-store").type("application/javascript").send(`(async()=>{
const form=document.querySelector('form'),msg=document.querySelector('[role=status]'),fallback=document.getElementById('fallback');
const prefix='/chess/api/travel/';
function error(showFallback){
  const p=document.querySelector('[role=status]')||document.body.appendChild(document.createElement('p'));
  p.textContent='Не удалось загрузить план. ';
  const retry=document.createElement('button');retry.textContent='Повторить';retry.addEventListener('click',()=>location.reload());p.append(retry);
  if(showFallback){
    const a=document.createElement('a');a.href=prefix+'open';a.textContent='Открыть личный сайт отдельно';p.append(a);
  }
}
async function loadScript(name){
  await new Promise((ok,no)=>{
    const s=document.createElement('script');s.src=prefix+name;
    const t=setTimeout(()=>{s.remove();no(Error('timeout'))},15000);
    s.onload=()=>{clearTimeout(t);ok()};
    s.onerror=()=>{clearTimeout(t);s.remove();no(Error('script'))};
    document.body.append(s);
  });
}
async function openTravel(){
  const r=await fetch(prefix+'ui',{cache:'no-store',signal:AbortSignal.timeout(16000)});
  if(r.status===401){form.hidden=false;msg.textContent='';fallback.hidden=true;return}
  if(r.status===503||r.status===502){form.hidden=true;msg.textContent='План пока недоступен здесь.';fallback.hidden=false;return}
  if(!r.ok)throw Error('ui');
  const page=new DOMParser().parseFromString(await r.text(),'text/html');
  // Only the three known, same-origin authenticated scripts are executable.
  page.querySelectorAll('script,base,iframe,object,embed,meta[http-equiv],link').forEach(e=>e.remove());
  for(const e of page.body.querySelectorAll('*'))for(const a of [...e.attributes])if(/^on/i.test(a.name))e.removeAttribute(a.name);
  const css=document.createElement('link');css.rel='stylesheet';css.href=prefix+'style.css';
  await new Promise((ok,no)=>{
    const t=setTimeout(()=>{css.remove();no(Error('style'))},15000);
    css.onload=()=>{clearTimeout(t);ok()};
    css.onerror=()=>{clearTimeout(t);css.remove();no(Error('style'))};
    document.head.append(css);
  });
  document.title=page.title||'Путешествия · rodniy.com';
  document.getElementById('shell-style')?.remove();
  document.body.replaceChildren(...page.body.childNodes);
  for(const name of ['data.js','geo.js','app.js'])await loadScript(name);
}
form.addEventListener('submit',async e=>{
  e.preventDefault();const btn=form.querySelector('button'),input=form.querySelector('input');btn.disabled=true;
  try{
    const r=await fetch('/chess/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:input.value})});
    input.value='';
    if(!r.ok){msg.textContent=r.status===429?'Слишком много попыток. Повторите позже.':'Не удалось войти. Проверьте пароль.';return}
    await openTravel();
  }catch{error(true)}finally{btn.disabled=false}
});
try{await openTravel()}catch{error(true)}
})();`);
  });

  // Existing API-wide owner-session and origin middleware are installed first.
  api.all("/travel/:asset", async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    if (req.method !== "GET") return res.set("Allow", "GET").sendStatus(405);
    const asset = String(req.params.asset);
    // Authenticated fallback: browser signs into the original owner-private Site.
    // Never place its service bearer in URL, redirects or browser content.
    if (asset === "open") return res.redirect(302, origin + "/");
    const spec = assets.get(asset);
    if (!spec) return res.sendStatus(404);
    const token = process.env.RODNIY_TRAVEL_TOKEN;
    if (!token) return res.status(503).json({ error: "Интеграция ещё не настроена." });
    try {
      const upstream = await fetch(origin + spec.path, {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(12000),
        headers: { "OAI-Sites-Authorization": "Bearer " + token },
      });
      const type = upstream.headers.get("content-type") || "";
      const length = Number(upstream.headers.get("content-length"));
      if (!upstream.ok || !spec.type.test(type) || length > maxBytes || !upstream.body) {
        await upstream.body?.cancel();
        throw Error("Unexpected upstream response");
      }
      const reader = upstream.body.getReader();
      let size = 0;
      const chunks: Uint8Array[] = [];
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > maxBytes) { await reader.cancel(); throw Error("Upstream asset too large"); }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      res.status(200).set("Content-Type", type).send(Buffer.concat(chunks));
    } catch {
      res.status(502).json({ error: "Личный сайт временно недоступен." });
    }
  });
}
