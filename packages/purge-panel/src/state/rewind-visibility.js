// A single preference shared by the settings and composer slots in this client.
//
// The host answers with two things: the stored preference (rewind: true | false
// | "auto") and what it actually resolved after looking for another rewind
// plugin (rewindEffective). The composer only cares about the second one; the
// settings page shows both so "why is my button gone" has a visible answer.
import { apiJson } from "../api/client.js";

const EMPTY = { effective: false, preference: "auto", provider: null };
let state = EMPTY;
let pendingRead;
const listeners = new Set();

function emit(next) {
  state = next;
  for (const listener of listeners) listener(next);
  return next;
}

export function subscribeRewind(listener) {
  listeners.add(listener);
  listener(state);
  return () => listeners.delete(listener);
}

function stateFrom(reply) {
  if (!reply || reply.ok !== true)
    throw new Error(reply?.error || "无法读取回退按钮设置");
  const provider = reply.rewindProvider || null;
  const preference =
    reply.rewind === true || reply.rewind === false ? reply.rewind : "auto";
  const effective =
    typeof reply.rewindEffective === "boolean"
      ? reply.rewindEffective
      : preference !== false;
  return { effective, preference, provider };
}

export function readRewindVisibility() {
  if (pendingRead) return pendingRead;
  const request = apiJson("/dsh-purge/boost")
    .then((reply) => (pendingRead === request ? emit(stateFrom(reply)) : state))
    .finally(() => {
      if (pendingRead === request) pendingRead = undefined;
    });
  pendingRead = request;
  return request;
}

/** @param {boolean|"auto"} preference */
export async function saveRewindVisibility(preference) {
  const value =
    preference === true || preference === false ? preference : "auto";
  const reply = await apiJson("/dsh-purge/boost", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rewind: value }),
  });
  const saved = stateFrom(reply);
  pendingRead = undefined;
  return emit(saved);
}
