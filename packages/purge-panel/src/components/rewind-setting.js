import { h, useEffect, useState } from "../shared/react.js";
import { useT } from "../shared/locale.js";
import {
  readRewindVisibility,
  saveRewindVisibility,
  subscribeRewind,
} from "../state/rewind-visibility.js";

// auto | on | off. "auto" is the default: show the button only when this
// profile has no other rewind plugin, so two undo buttons never sit in the same
// composer again (#302) and nobody has to hunt for a switch first (#214).
const MODES = [
  ["auto", "rewind.mode.auto", "自动"],
  ["on", "rewind.mode.on", "总是显示"],
  ["off", "rewind.mode.off", "总是隐藏"],
];

export function RewindSetting() {
  const t = useT();
  const [state, setState] = useState({
    effective: false,
    preference: "auto",
    provider: null,
  });
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeRewind((next) => {
      if (active) setState(next);
    });
    readRewindVisibility().then(
      () => {
        if (active) setReady(true);
      },
      (e) => {
        if (active) setError(e.message);
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [attempt]);

  async function change(event) {
    const raw = event.target.value;
    const value = raw === "on" ? true : raw === "off" ? false : "auto";
    setBusy(true);
    setError("");
    try {
      await saveRewindVisibility(value);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const provider = state.provider;
  const detected = provider && provider.detected;
  const names =
    detected && Array.isArray(provider.names) ? provider.names.join(", ") : "";
  const status = detected
    ? String(
        t("rewind.detected") || "检测到 {names}，自动模式已隐藏回退按钮",
      ).replace("{names}", names)
    : t("rewind.notDetected");

  return h(
    "section",
    { className: "dshpp-composer-settings" },
    h("h3", null, t("rewind.settings")),
    h(
      "label",
      { className: "dshpp-setting-row" },
      t("rewind.show"),
      h(
        "select",
        {
          value:
            state.preference === true
              ? "on"
              : state.preference === false
                ? "off"
                : "auto",
          disabled: !ready || busy,
          onChange: change,
        },
        ...MODES.map(([value, key, fallback]) =>
          h("option", { value }, t(key) || fallback),
        ),
      ),
    ),
    h("p", { className: "dshpp-rewind-status" }, status),
    error &&
      h(
        "div",
        { role: "alert" },
        error,
        !ready &&
          h(
            "button",
            {
              type: "button",
              onClick: () => {
                setError("");
                setAttempt(attempt + 1);
              },
            },
            t("rewind.readAgain"),
          ),
      ),
  );
}
