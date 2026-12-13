import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  detectRewindProvider,
  isRewindProviderName,
  normalizeRewindPreference,
  resolveRewindEffective,
} from "../lib/rewind-provider.js";

function fakeHome(t, files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rewind-provider-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return root;
}

test("only other rewind packages count as providers", () => {
  assert.equal(isRewindProviderName("dsh-rewind-plugin"), true);
  assert.equal(isRewindProviderName("@someone/dsh-rewind"), true);
  assert.equal(isRewindProviderName("rewind-provider"), true);
  assert.equal(isRewindProviderName("dsh-purge-community"), false);
  assert.equal(isRewindProviderName("dsh-purge-panel"), false);
  assert.equal(isRewindProviderName("dsh-mcp"), false);
  assert.equal(isRewindProviderName(""), false);
});

test("an empty profile reports nothing and auto keeps the button", (t) => {
  const home = fakeHome(t, { "profiles/web/package.json": JSON.stringify({ name: "web" }) });
  const provider = detectRewindProvider({ dshHome: home });
  assert.deepEqual(provider.names, []);
  assert.equal(provider.detected, false);
  assert.deepEqual(provider.profiles, ["web"]);
  assert.equal(resolveRewindEffective("auto", provider), true);
});

test("a manifest dependency is detected and auto hides the button", (t) => {
  const home = fakeHome(t, {
    "profiles/web/package.json": JSON.stringify({
      dependencies: { "dsh-rewind-plugin": "^0.24.0" },
    }),
  });
  const provider = detectRewindProvider({ dshHome: home });
  assert.deepEqual(provider.names, ["dsh-rewind-plugin"]);
  assert.equal(provider.detected, true);
  assert.ok(provider.sources.includes("manifest"));
  assert.equal(resolveRewindEffective("auto", provider), false);
});

test("node_modules entries are detected, including scoped packages", (t) => {
  const home = fakeHome(t, {
    "profiles/web/package.json": "{}",
    "profiles/web/node_modules/dsh-rewind-plugin/package.json": "{}",
    "profiles/web/node_modules/@someone/dsh-rewind/package.json": "{}",
    "profiles/web/node_modules/dsh-mcp/package.json": "{}",
  });
  const provider = detectRewindProvider({ dshHome: home });
  assert.deepEqual(provider.names, ["@someone/dsh-rewind", "dsh-rewind-plugin"]);
  assert.ok(provider.sources.includes("node_modules"));
});

test("a cordis patch row that pulls in a rewind plugin is detected", (t) => {
  const home = fakeHome(t, {
    "profiles/web/package.json": "{}",
    "profiles/web/cordis.patch.yml": [
      "- insert:",
      "    - id: rewind-ui",
      "      name: dsh-rewind-plugin",
    ].join("\n"),
  });
  const provider = detectRewindProvider({ dshHome: home });
  assert.deepEqual(provider.names, ["dsh-rewind-plugin"]);
  assert.ok(provider.sources.includes("profile-config"));
});

test("the pnpm store next to the profiles is not mistaken for a profile", (t) => {
  const home = fakeHome(t, {
    "profiles/web/package.json": "{}",
    "profiles/node_modules/dsh-rewind-plugin/package.json": "{}",
  });
  const provider = detectRewindProvider({ dshHome: home });
  assert.deepEqual(provider.profiles, ["web"]);
  assert.equal(provider.detected, false);
});

test("explicit preferences win over detection", (t) => {
  const home = fakeHome(t, {
    "profiles/web/package.json": JSON.stringify({ dependencies: { "dsh-rewind-plugin": "1" } }),
  });
  const provider = detectRewindProvider({ dshHome: home });
  assert.equal(resolveRewindEffective(true, provider), true);
  assert.equal(resolveRewindEffective(false, provider), false);
  assert.equal(resolveRewindEffective("auto", provider), false);
  assert.equal(resolveRewindEffective(false, { detected: false }), false);
});

test("unknown stored values fall back to auto", () => {
  assert.equal(normalizeRewindPreference(true), true);
  assert.equal(normalizeRewindPreference(false), false);
  assert.equal(normalizeRewindPreference("auto"), "auto");
  assert.equal(normalizeRewindPreference(undefined), "auto");
  assert.equal(normalizeRewindPreference("on"), "auto");
  assert.equal(normalizeRewindPreference(1), "auto");
});
