// Who else can undo a message in this profile?
//
// Purge's own composer rewind was retired in 1.7.22 (#326) because it fought
// with dsh-rewind-plugin (#302) and took room away on mobile (#214). Bringing
// the button back has to stay out of the way of a rewind plugin the user may
// already have installed, so the UI asks this module first:
//
//   auto (default) → show only when nothing else provides rewind
//   true           → always show
//   false          → never show
//
// Detection is deliberately redundant: a package can sit in the profile
// manifest, in node_modules, or be pulled in by a cordis patch row without
// either. Nothing here throws — a broken profile must not break the panel.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findDshHome } from "./core.js";

const SELF = new Set(["dsh-purge-community", "dsh-purge", "dsh-purge-panel"]);
// dsh-rewind-plugin, @scope/dsh-rewind, rewind-provider, dsh-message-rewind…
const HINT = /rewind/i;

function basePackageName(value) {
  const parts = String(value || "").replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length >= 2 && parts[parts.length - 2].startsWith("@"))
    return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
  return parts[parts.length - 1] || "";
}

export function isRewindProviderName(name) {
  const value = String(name || "").trim();
  if (!value) return false;
  const base = basePackageName(value);
  if (!base || SELF.has(base)) return false;
  return HINT.test(base);
}

function selfPackageDir() {
  try {
    const pkg = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
    return { dir: pkg, real: fs.realpathSync(pkg) };
  } catch {
    return null;
  }
}

/** <dshHome>/profiles/<name> containing this very package, if it can be seen. */
function profileFromPackagePath() {
  const self = selfPackageDir();
  if (!self) return "";
  const nodeModules = path.dirname(self.dir);
  if (path.basename(nodeModules) !== "node_modules") return "";
  const profile = path.dirname(nodeModules);
  return path.basename(path.dirname(profile)) === "profiles" ? profile : "";
}

/** Same thing, resolved through realpath so pnpm and linked installs still match. */
function profileByRealPath(dshHome) {
  const self = selfPackageDir();
  if (!self) return "";
  const root = path.join(dshHome || findDshHome() || "", "profiles");
  let names = [];
  try {
    names = fs.readdirSync(root);
  } catch {
    return "";
  }
  for (const name of names) {
    const installed = path.join(root, name, "node_modules", "dsh-purge-community");
    try {
      if (fs.realpathSync(installed) === self.real) return path.join(root, name);
    } catch {
      // not installed here
    }
  }
  return "";
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function scanManifest(profile, add) {
  const pkg = readJson(path.join(profile, "package.json"));
  if (!pkg) return;
  for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    const rows = pkg[field];
    if (!rows || typeof rows !== "object") continue;
    for (const name of Object.keys(rows)) if (isRewindProviderName(name)) add(name, "manifest");
  }
}

function scanNodeModules(profile, add) {
  const root = path.join(profile, "node_modules");
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    if (entry.name.startsWith("@")) {
      let scoped = [];
      try {
        scoped = fs.readdirSync(path.join(root, entry.name), { withFileTypes: true });
      } catch {
        continue;
      }
      for (const child of scoped) {
        const full = `${entry.name}/${child.name}`;
        if (isRewindProviderName(full)) add(full, "node_modules");
      }
      continue;
    }
    if (isRewindProviderName(entry.name)) add(entry.name, "node_modules");
  }
}

/**
 * A patch row can pull a plugin in without touching the manifest, so the
 * profile YAML is read as plain text: `name: dsh-rewind-plugin` is enough.
 */
function scanProfileConfig(profile, add) {
  for (const file of ["cordis.yml", "cordis.yaml", "cordis.patch.yml", "cordis.patch.yaml"]) {
    const full = path.join(profile, file);
    let text = "";
    try {
      text = fs.readFileSync(full, "utf8");
    } catch {
      continue;
    }
    // Only "name:" carries a package name; "id:" is a local row id such as
    // "rewind-ui" and would report a plugin that is not installed.
    for (const match of text.matchAll(/^\s*(?:-\s*)?name\s*:\s*['"]?([^'"\s#]+)/gm)) {
      if (isRewindProviderName(match[1])) add(match[1], "profile-config");
    }
  }
}

/**
 * @returns {{detected: boolean, names: string[], sources: string[], profiles: string[]}}
 */
export function detectRewindProvider(options = {}) {
  const dshHome = options.dshHome || findDshHome() || "";
  const names = new Map();
  const sources = new Set();
  const add = (name, source) => {
    const key = basePackageName(name);
    if (!key) return;
    const known = names.get(key);
    names.set(key, known ? [...new Set([...(Array.isArray(known) ? known : [known]), source])] : source);
    sources.add(source);
  };

  // The profile we are installed in, then every other profile as a fallback:
  // a rewind plugin installed in the neighbouring profile still renders in the
  // same browser, so reporting it is the safer default.
  const own = options.profile || profileFromPackagePath() || profileByRealPath(dshHome);
  const scanned = [];
  if (own) scanned.push(own);
  const root = path.join(dshHome, "profiles");
  let siblings = [];
  try {
    siblings = fs.readdirSync(root);
  } catch {
    siblings = [];
  }
  for (const name of siblings) {
    // profiles/ also holds the pnpm store and dot-directories; they are not
    // profiles and scanning them reports nonsense names.
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = path.join(root, name);
    try {
      if (!fs.statSync(full).isDirectory()) continue;
    } catch {
      continue;
    }
    if (full !== own) scanned.push(full);
  }

  for (const profile of scanned) {
    scanManifest(profile, add);
    scanNodeModules(profile, add);
    scanProfileConfig(profile, add);
  }

  const list = [...names.keys()].sort();
  return {
    detected: list.length > 0,
    names: list,
    sources: [...sources].sort(),
    profiles: scanned.map((p) => path.basename(p)).sort(),
  };
}

/** Preference → what the composer should actually do. */
export function resolveRewindEffective(preference, provider) {
  if (preference === true) return true;
  if (preference === false) return false;
  return !(provider && provider.detected);
}

/** Normalise whatever tuning.json or an HTTP caller handed us. */
export function normalizeRewindPreference(value) {
  if (value === true) return true;
  if (value === false) return false;
  return "auto";
}
