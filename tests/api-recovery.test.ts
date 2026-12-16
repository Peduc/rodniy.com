import { test } from "node:test";
import assert from "node:assert/strict";
import { api, ApiError } from "../src/api.ts";

test("retry transient gateway reads once but never repeat writes or throttled reads", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => ++calls === 2
      ? Response.json({ok:true}) : new Response(null, {status:502});
    assert.deepEqual(await api("/session"), {ok:true});
    assert.equal(calls,2);
    await assert.rejects(api("/import", {owner:"test"}), ApiError);
    assert.equal(calls,3);
    globalThis.fetch = async () => {
      calls++;
      return new Response(null,{status:503,headers:{"Retry-After":"90"}});
    };
    await assert.rejects(api("/settings"), ApiError);
    assert.equal(calls,4);
  } finally {
    globalThis.fetch = original;
  }
});
