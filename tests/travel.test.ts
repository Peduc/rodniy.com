import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

process.env.DATABASE_PATH = "/tmp/rodniy-validation/travel-" + randomUUID() + ".sqlite";
process.env.OWNER_PASSWORD = "travel-integration-test-password";
const { app } = await import("../server/index.ts");
const { db } = await import("../server/db.ts");
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:" + (server.address() as any).port;
const realFetch = globalThis.fetch;
const origin = "https://werchter-roadtrip-2027.cocoasquid131072.chatgpt.site";
const serviceToken = "mock-travel-bearer-not-a-secret";

test("Travel login shell and all planner resources use the existing owner session", async (t) => {
  t.after(async () => {
    delete process.env.RODNIY_TRAVEL_TOKEN;
    await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    db.close();
  });
  const seen: Array<{url: string; options?: RequestInit}> = [];
  let upstreamContentType = "";
  let upstreamStatus = 200;
  const responses = new Map([
    ["/", ["text/html; charset=utf-8", "<html><head><title>Private fixture</title></head><body>AUTHENTICATED_FIXTURE</body></html>"]],
    ["/style.css", ["text/css", "body{color:blue}"]],
    ["/data.js", ["text/javascript", "window.TRIP_DATA = {};"]],
    ["/geo.js", ["application/javascript; charset=utf-8", "window.EUROPE_SHAPES = {};"]],
    ["/app.js", ["text/javascript", "console.log('fixture')"]],
  ]);
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, options?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith(origin + "/")) return realFetch(input, options);
    seen.push({url, options});
    const response = responses.get(new URL(url).pathname);
    assert.ok(response, "unexpected upstream path");
    return new Response(response[1], {
      status: upstreamStatus,
      headers: {"Content-Type": upstreamContentType || response[0]},
    });
  });
  const bare = await realFetch(base + "/travel", {redirect:"manual"});
  assert.equal(bare.status, 302);
  assert.equal(bare.headers.get("location"), "/travel/");
  const shell = await realFetch(base + "/travel/");
  assert.equal(shell.status, 200);
  assert.match(shell.headers.get("cache-control") || "", /no-store/);
  assert.match(shell.headers.get("content-security-policy") || "", /script-src 'self'/);
  const html = await shell.text();
  assert.match(html, /\/travel\/start\.js/);
  assert.match(html, /Пароль владельца|пароль владельца/);
  assert.doesNotMatch(html, /AUTHENTICATED_FIXTURE|mock-travel-bearer|chatgpt\.site/);
  const script = await realFetch(base + "/travel/start.js");
  assert.match(await script.text(), /\/chess\/api\/travel\//);
  assert.equal(seen.length, 0);
  for (const asset of ["ui","style.css","data.js","geo.js","app.js","open","unknown"]) {
    const response = await realFetch(base + "/chess/api/travel/" + asset, {redirect:"manual"});
    assert.equal(response.status, 401);
    assert.match(response.headers.get("cache-control") || "", /no-store/);
  }
  assert.equal(seen.length, 0, "anonymous requests must never contact upstream");

  const login = await realFetch(base + "/chess/api/login", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:process.env.OWNER_PASSWORD})});
  assert.equal(login.status, 200);
  const setCookie = login.headers.get("set-cookie") || "";
  assert.match(setCookie, /Path=\/chess/);
  assert.match(setCookie, /HttpOnly/i);
  const cookie = setCookie.split(";")[0];
  const request = (asset: string, options: RequestInit = {}) => realFetch(base + "/chess/api/travel/" + asset, {
    redirect:"manual", ...options, headers: {Cookie:cookie, ...options.headers},
  });
  const unconfigured = await request("ui");
  assert.equal(unconfigured.status, 503);
  assert.equal(seen.length, 0);
  const fallback = await request("open");
  assert.equal(fallback.status, 302);
  assert.equal(fallback.headers.get("location"), origin + "/");
  assert.doesNotMatch(fallback.headers.get("location") || "", /mock-travel-bearer/);

  process.env.RODNIY_TRAVEL_TOKEN = serviceToken;
  for (const asset of ["ui","style.css","data.js","geo.js","app.js"]) {
    const response = await request(asset + "?untrusted=query", {headers:{"X-Untrusted":"ignored"}});
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") || "", /private, no-store/);
    assert.equal(await response.text(), responses.get(asset === "ui" ? "/" : "/" + asset)![1]);
  }
  assert.equal(seen.length, 5);
  for (const req of seen) {
    assert.equal(req.url.includes("?"), false);
    assert.equal(req.options?.redirect, "error");
    assert.deepEqual(req.options?.headers, {"OAI-Sites-Authorization":"Bearer " + serviceToken});
  }
  assert.equal((await request("arbitrary")).status, 404);
  assert.equal((await request("data.js", {method:"POST"})).status, 405);
  assert.equal(seen.length, 5);

  upstreamContentType = "text/html";
  const wrongType = await request("app.js");
  assert.equal(wrongType.status, 502);
  assert.doesNotMatch(await wrongType.text(), /mock-travel-bearer|AUTHENTICATED_FIXTURE/);
  upstreamContentType = "";
  upstreamStatus = 403;
  assert.equal((await request("ui")).status, 502);
  const logout = await realFetch(base + "/chess/api/logout", {method:"POST",headers:{Cookie:cookie}});
  assert.equal(logout.status, 200);
  assert.equal((await request("ui")).status, 401);
});
