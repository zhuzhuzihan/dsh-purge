// The composer asks one question — "do I render?" — and the answer has to
// follow rewindEffective, not the stored preference. These cases pin that down
// together with the three-state bodies the settings page sends.
import test from "node:test";
import assert from "node:assert/strict";

let reply = null;
const posts = [];

globalThis.fetch = async (_url, init) => {
  const method = String(init?.method || "GET").toUpperCase();
  if (method === "POST") {
    const body = JSON.parse(String(init.body || "null"));
    posts.push(body);
    const value = body && body.rewind;
    const effective =
      value === true ? true : value === false ? false : reply.previewAuto;
    reply = { ...reply, rewind: value, rewindEffective: effective };
  }
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    text: async () => JSON.stringify(reply),
  };
};

let seq = 0;
async function fresh() {
  seq += 1;
  return import(`../src/state/rewind-visibility.js?case=${seq}`);
}

function providerState({ detected, preference = "auto", effective }) {
  return {
    ok: true,
    rewind: preference,
    rewindEffective: effective,
    rewindProvider: {
      detected,
      names: detected ? ["dsh-rewind-plugin"] : [],
      sources: detected ? ["manifest"] : [],
      profiles: ["web"],
    },
    previewAuto: !detected,
  };
}

test("automatic hides the button when another rewind plugin is installed", async () => {
  reply = providerState({ detected: true, effective: false });
  const mod = await fresh();
  const seen = [];
  const stop = mod.subscribeRewind((next) => seen.push(next));
  const state = await mod.readRewindVisibility();
  assert.equal(state.effective, false);
  assert.equal(state.preference, "auto");
  assert.deepEqual(state.provider.names, ["dsh-rewind-plugin"]);
  assert.equal(seen[seen.length - 1].effective, false);
  stop();
});

test("automatic shows the button when nothing else provides rewind", async () => {
  reply = providerState({ detected: false, effective: true });
  const mod = await fresh();
  const state = await mod.readRewindVisibility();
  assert.equal(state.effective, true);
  assert.equal(state.preference, "auto");
  assert.equal(state.provider.detected, false);
});

test("an older host that only sends a boolean still works", async () => {
  reply = { ok: true, rewind: true };
  const mod = await fresh();
  const state = await mod.readRewindVisibility();
  assert.equal(state.effective, true);
  assert.equal(state.preference, true);
  assert.equal(state.provider, null);
});

test("saving sends true / false / auto and adopts the host answer", async () => {
  reply = providerState({
    detected: true,
    preference: "auto",
    effective: false,
  });
  const mod = await fresh();
  assert.equal((await mod.saveRewindVisibility(true)).effective, true);
  assert.equal((await mod.saveRewindVisibility(false)).effective, false);
  assert.equal((await mod.saveRewindVisibility("auto")).effective, false);
  assert.deepEqual(posts, [
    { rewind: true },
    { rewind: false },
    { rewind: "auto" },
  ]);
});

test("an unknown preference from storage is treated as automatic", async () => {
  reply = { ok: true, rewind: "on", rewindEffective: true };
  const mod = await fresh();
  const state = await mod.readRewindVisibility();
  assert.equal(state.preference, "auto");
  assert.equal(state.effective, true);
});

test("a failing host reports instead of guessing", async () => {
  reply = { ok: false, error: "无法读取回退按钮设置" };
  const mod = await fresh();
  await assert.rejects(mod.readRewindVisibility(), /无法读取回退按钮设置/);
});
