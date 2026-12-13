// The switch that explains itself: auto / always show / always hide, plus the
// one line that tells the user which plugin made Purge step aside. Rendered
// straight from src so the copy and the wiring are covered, not the bundle.
import test from "node:test";
import assert from "node:assert/strict";
import { create, act } from "react-test-renderer";
import { h } from "../src/shared/react.js";
import { RewindSetting } from "../src/components/rewind-setting.js";
import { setTranslate, zh } from "../src/shared/locale.js";

setTranslate((key) => zh[key] || key);

let reply = null;
const posts = [];

globalThis.fetch = async (_url, init) => {
  const method = String(init?.method || "GET").toUpperCase();
  if (method === "POST") {
    const body = JSON.parse(String(init.body || "null"));
    posts.push(body);
    const value = body && body.rewind;
    reply = {
      ...reply,
      rewind: value,
      rewindEffective:
        value === true ? true : value === false ? false : reply.previewAuto,
    };
  }
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    text: async () => JSON.stringify(reply),
  };
};

function detected() {
  reply = {
    ok: true,
    rewind: "auto",
    rewindEffective: false,
    rewindProvider: {
      detected: true,
      names: ["dsh-rewind-plugin"],
      sources: ["node_modules"],
      profiles: ["web"],
    },
    previewAuto: false,
  };
}

async function mount() {
  let tree;
  await act(async () => {
    tree = create(h(RewindSetting));
    await new Promise((r) => setTimeout(r, 20));
  });
  return tree;
}

test("the select offers automatic, always show and always hide", async () => {
  detected();
  const tree = await mount();
  const select = tree.root.findByType("select");
  assert.equal(select.props.value, "auto");
  assert.deepEqual(
    select.findAllByType("option").map((o) => o.props.value),
    ["auto", "on", "off"],
  );
  await act(async () => tree.unmount());
});

test("a detected plugin is named in the status line", async () => {
  detected();
  const tree = await mount();
  const texts = tree.root
    .findAll((x) => x.type === "p")
    .map((x) => x.children.join(""));
  assert.ok(
    texts.some((t) => t.includes("检测到 dsh-rewind-plugin")),
    `expected the status line to name the plugin, got ${JSON.stringify(texts)}`,
  );
  await act(async () => tree.unmount());
});

test("switching to always-hide posts false and keeps the row in sync", async () => {
  detected();
  posts.length = 0;
  const tree = await mount();
  const select = () => tree.root.findByType("select");
  await act(async () => {
    select().props.onChange({ target: { value: "off" } });
    await new Promise((r) => setTimeout(r, 20));
  });
  assert.deepEqual(posts, [{ rewind: false }]);
  assert.equal(select().props.value, "off");
  await act(async () => tree.unmount());
});

test("with nothing detected the status line says the button shows", async () => {
  reply = {
    ok: true,
    rewind: "auto",
    rewindEffective: true,
    rewindProvider: {
      detected: false,
      names: [],
      sources: [],
      profiles: ["web"],
    },
    previewAuto: true,
  };
  const tree = await mount();
  const texts = tree.root
    .findAll((x) => x.type === "p")
    .map((x) => x.children.join(""));
  assert.ok(
    texts.some((t) => t.includes("未检测到其他回退插件")),
    `expected the not-detected copy, got ${JSON.stringify(texts)}`,
  );
  await act(async () => tree.unmount());
});
