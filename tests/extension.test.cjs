const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const os = require("node:os");

const ROOT = path.resolve(__dirname, "..");
const MIRROR_ID = "roam-omarchy-theme-roamstudio";
const OLD_SETTINGS_MIRROR_ID = "roam-omarchy-theme-roamstudio-settings";
const UI_ID = "roam-omarchy-theme-roamstudio-ui";
const FALLBACK_ID = "roam-omarchy-theme-css";
// The page-wide list of loaded copies (see the template's single-running-copy guard).
const COPIES_KEY = Symbol.for("roam-omarchy-theme/loaded-copies");

// Synthetic Roam Studio–shaped stylesheets (not Roam Studio's own CSS): root
// tokens with light-dark(), an option class, body text, a !important link, an
// OS-dark media branch and plenty of non-color values that must survive verbatim.
const RS_THEME_A = `html:root { color-scheme: light dark !important; }
html:root.bp3-dark { color-scheme: dark !important; }
html:root.bp3-light { color-scheme: light !important; }
:root {
  --rs-main-background: light-dark(#ffffff, #1c1c1e);
  --rs-accent: light-dark(#2b67c6, #639af8);
  --rs-text-muted: light-dark(#6e7781, #8b949e);
  --rs-tag-color: light-dark(#2b67c6, #639af8);
  --rs-font-family: "Inter", "Gray Sans", sans-serif;
  --rs-font-size: 15px;
  --rs-radius: 6px;
}
html.roamstudio-gruvbox-hard { --rs-main-background: light-dark(#f9f5d7, #1d2021); }
body { color: light-dark(#1f2328, #e6e6e6); background: var(--rs-main-background); font-family: var(--rs-font-family); }
.rm-page-ref { color: light-dark(#2b67c6, #639af8) !important; border-bottom: 1px solid light-dark(#d0d7de, #30363d); padding: 0 2px; }
.rm-page-ref--tag { color: var(--rs-tag-color); }
.rm-block__input { font-family: Tan, Gold, serif; letter-spacing: -0.01em; }
@media (prefers-color-scheme: dark) { .rm-spacer { background-color: #2d2d30; } }
`;

const RS_THEME_B = `:root {
  --rs-main-background: light-dark(#fbfaf8, #252321);
  --rs-accent: light-dark(#b4532a, #e0875a);
  --rs-font-family: "Avenir Next", system-ui;
  --rs-block-spacing: 3px;
}
body { color: light-dark(#2e2a26, #ece6df); background: var(--rs-main-background); }
.rm-title-display { font-weight: 650; color: light-dark(#2e2a26, #ece6df); }
`;

// Deeper than the compiler's nesting limit: a stylesheet it refuses to recolor.
const nestedVar = (depth) => {
  let value = "#ff0000";
  for (let i = 0; i < depth; i++) value = `var(--x${i}, ${value})`;
  return value;
};
const BAD_SETTINGS = `:root:root { --rs-tag-color: ${nestedVar(40)}; }`;
const BAD_THEME = `:root { --rs-main-background: ${nestedVar(40)}; }`;

const DARK = { version: 1, mode: "dark", colors: { background: "#222222", foreground: "#c2c2b0", accent: "#78824b", red: "#b36d43", bright_red: "#c27b52" } };
const LIGHT = { version: 1, mode: "light", colors: { background: "#eff1f5", foreground: "#4c4f69" } };

const flush = () => new Promise((resolve) => setImmediate(resolve));
// Far more observer deliveries than any real sequence in these tests needs.
const RUNAWAY_DELIVERIES = 2000;

/**
 * A small DOM that follows the parts of the CSSOM and MutationObserver specs the
 * extension depends on: a <style> gets a new, enabled sheet whenever its text
 * changes or it is inserted, and none while disconnected; `disabled` reflects
 * `sheet.disabled`; text lives in Text nodes; DOMTokenList add/remove always queue
 * a record (toggle only on change); records carry oldValue, added/removed nodes and
 * siblings; takeRecords() empties the queue.
 */
function createFakeEnv({
  userAgent = "Mozilla/5.0 (X11; Linux x86_64)",
  platform = "Linux x86_64",
  withBlueprint = true,
  classes: initialClasses = ["bp3-light"],
} = {}) {
  const attrs = new Map();
  const classes = new Set(initialClasses);
  const styles = new Map();
  const observers = [];
  // Observer callbacks delivered, and whether they passed RUNAWAY_DELIVERIES: observers
  // answering each other's writes forever would otherwise hang the test.
  const observerLog = { created: 0, deliveries: 0, runaway: false };
  const counters = { lookups: 0 };
  let doc;

  function contains(ancestor, node) {
    for (let cur = node; cur; cur = cur.parentNode) if (cur === ancestor) return true;
    return false;
  }

  function record(target, rec) {
    const full = {
      type: rec.type,
      target,
      attributeName: rec.attributeName ?? null,
      oldValue: rec.oldValue ?? null,
      addedNodes: rec.addedNodes ?? [],
      removedNodes: rec.removedNodes ?? [],
      previousSibling: rec.previousSibling ?? null,
      nextSibling: rec.nextSibling ?? null,
    };
    for (const obs of observers) {
      for (const { target: watched, options } of obs.targets) {
        if (!(watched === target || (options.subtree && contains(watched, target)))) continue;
        if (full.type === "attributes" && !options.attributes && !options.attributeOldValue) continue;
        if (full.type === "childList" && !options.childList) continue;
        if (full.type === "characterData" && !options.characterData) continue;
        const keepOld = full.type === "attributes" ? options.attributeOldValue : options.characterDataOldValue;
        obs.queue.push({ ...full, oldValue: keepOld ? full.oldValue : null });
        obs.schedule();
        break;
      }
    }
  }

  class FakeText {
    constructor(data) {
      this.nodeType = 3;
      this.parentNode = null;
      this._data = String(data);
    }
    get data() {
      return this._data;
    }
    set data(value) {
      const old = this._data;
      this._data = String(value);
      record(this, { type: "characterData", oldValue: old });
      this.parentNode?._updateSheet();
    }
  }

  class FakeElement {
    constructor(tag) {
      this.nodeType = 1;
      this.tagName = tag.toUpperCase();
      this.id = "";
      this.parentNode = null;
      this.childNodes = [];
      this._sheet = null;
    }
    get isConnected() {
      return contains(doc.head, this);
    }
    get firstChild() {
      return this.childNodes[0] ?? null;
    }
    get textContent() {
      return this.childNodes.map((node) => node.data).join("");
    }
    set textContent(value) {
      const removed = this.childNodes.splice(0);
      for (const node of removed) node.parentNode = null;
      const text = String(value);
      const added = text ? [new FakeText(text)] : [];
      for (const node of added) {
        node.parentNode = this;
        this.childNodes.push(node);
      }
      if (removed.length || added.length) record(this, { type: "childList", addedNodes: added, removedNodes: removed });
      this._updateSheet();
    }
    // HTML "update a style block": a new sheet for the current text, or none.
    _updateSheet() {
      if (this.tagName !== "STYLE") return;
      this._sheet = this.isConnected ? { disabled: false, text: this.textContent } : null;
    }
    get sheet() {
      return this._sheet;
    }
    get disabled() {
      return this._sheet ? this._sheet.disabled : false;
    }
    set disabled(value) {
      if (this._sheet) this._sheet.disabled = Boolean(value);
    }
    get nextSibling() {
      const parent = this.parentNode;
      if (!parent) return null;
      return parent.children[parent.children.indexOf(this) + 1] ?? null;
    }
    remove() {
      this.parentNode?.removeChild(this);
    }
  }

  const head = {
    nodeType: 1,
    tagName: "HEAD",
    id: "",
    parentNode: null,
    children: [],
    isConnected: true,
    appendChild(node) {
      return head.insertBefore(node, null);
    },
    insertBefore(node, ref) {
      if (node.parentNode) node.parentNode.removeChild(node);
      let index = ref ? head.children.indexOf(ref) : head.children.length;
      if (index < 0) index = head.children.length;
      const previousSibling = head.children[index - 1] ?? null;
      const nextSibling = head.children[index] ?? null;
      head.children.splice(index, 0, node);
      node.parentNode = head;
      record(head, { type: "childList", addedNodes: [node], previousSibling, nextSibling });
      node._updateSheet?.();
      return node;
    },
    removeChild(node) {
      const index = head.children.indexOf(node);
      const previousSibling = head.children[index - 1] ?? null;
      const nextSibling = head.children[index + 1] ?? null;
      if (index >= 0) head.children.splice(index, 1);
      node.parentNode = null;
      record(head, { type: "childList", removedNodes: [node], previousSibling, nextSibling });
      node._updateSheet?.();
      return node;
    },
    querySelector(selector) {
      if (selector === "style#blueprint-css") return head.children.find((n) => n.id === "blueprint-css") || null;
      return null;
    },
  };

  // `class` and `style` exist as attributes once written, even when emptied.
  const present = { class: classes.size > 0, style: false };
  const classText = () => [...classes].join(" ");
  const styleText = () => [...styles].map(([name, { value, priority }]) => `${name}: ${value}${priority ? ` !${priority}` : ""};`).join(" ");
  const classRecord = (oldValue) => {
    present.class = true;
    record(documentElement, { type: "attributes", attributeName: "class", oldValue });
  };
  const styleRecord = (oldValue) => {
    present.style = true;
    record(documentElement, { type: "attributes", attributeName: "style", oldValue });
  };
  const documentElement = {
    nodeType: 1,
    tagName: "HTML",
    getAttribute: (name) => {
      if (name === "class") return present.class ? classText() : null;
      if (name === "style") return present.style ? styleText() : null;
      return attrs.has(name) ? attrs.get(name) : null;
    },
    hasAttribute: (name) => (name === "class" || name === "style" ? present[name] : attrs.has(name)),
    setAttribute: (name, value) => {
      const old = documentElement.getAttribute(name);
      attrs.set(name, String(value));
      record(documentElement, { type: "attributes", attributeName: name, oldValue: old });
    },
    removeAttribute: (name) => {
      if (!documentElement.hasAttribute(name)) return;
      const old = documentElement.getAttribute(name);
      if (name === "class") classes.clear();
      if (name === "style") styles.clear();
      if (name in present) present[name] = false;
      else attrs.delete(name);
      record(documentElement, { type: "attributes", attributeName: name, oldValue: old });
    },
    classList: {
      contains: (token) => classes.has(token),
      add: (...tokens) => {
        const old = documentElement.getAttribute("class");
        for (const t of tokens) classes.add(t);
        classRecord(old);
      },
      remove: (...tokens) => {
        const old = documentElement.getAttribute("class");
        for (const t of tokens) classes.delete(t);
        classRecord(old);
      },
      toggle: (token, force) => {
        const old = documentElement.getAttribute("class");
        if (classes.has(token)) {
          if (force === true) return true;
          classes.delete(token);
          classRecord(old);
          return false;
        }
        if (force === false) return false;
        classes.add(token);
        classRecord(old);
        return true;
      },
      [Symbol.iterator]: () => [...classes][Symbol.iterator](),
    },
    style: {
      getPropertyValue: (name) => styles.get(name)?.value ?? "",
      getPropertyPriority: (name) => styles.get(name)?.priority ?? "",
      setProperty: (name, value, priority = "") => {
        const old = documentElement.getAttribute("style");
        styles.set(name, { value: String(value), priority });
        styleRecord(old);
      },
      removeProperty: (name) => {
        if (!styles.has(name)) return;
        const old = documentElement.getAttribute("style");
        styles.delete(name);
        styleRecord(old);
      },
    },
  };

  doc = {
    documentElement,
    head,
    createElement: (tag) => new FakeElement(tag),
    getElementById: (id) => {
      counters.lookups++;
      return head.children.find((n) => n.id === id) || null;
    },
  };

  const addStyle = (id, text, ref = null) => {
    const el = new FakeElement("style");
    el.id = id;
    el.textContent = text;
    head.insertBefore(el, ref);
    return el;
  };

  const blueprintStyle = withBlueprint ? addStyle("blueprint-css", ".bp3-dark { color: #f5f8fa; }") : null;

  const storage = new Map();
  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };

  const eventSources = [];
  class FakeEventSource {
    constructor(url) {
      this.url = url;
      this.closed = false;
      this.listeners = new Map();
      this.onerror = null;
      eventSources.push(this);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const remaining = this.listeners.get(type)?.filter((item) => item !== fn);
      if (remaining?.length) this.listeners.set(type, remaining);
      else this.listeners.delete(type);
    }
    emit(type, data) {
      for (const fn of this.listeners.get(type) || []) fn({ data, currentTarget: this });
    }
    close() {
      this.closed = true;
    }
  }

  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      this.queue = [];
      this.scheduled = false;
      observers.push(this);
      observerLog.created++;
    }
    observe(target, options = {}) {
      this.targets = this.targets.filter((t) => t.target !== target);
      this.targets.push({ target, options });
    }
    takeRecords() {
      return this.queue.splice(0);
    }
    disconnect() {
      this.targets = [];
      this.queue = [];
    }
    schedule() {
      if (this.scheduled) return;
      this.scheduled = true;
      queueMicrotask(() => {
        this.scheduled = false;
        const records = this.queue.splice(0);
        if (!records.length) return;
        if (++observerLog.deliveries > RUNAWAY_DELIVERIES) {
          observerLog.runaway = true;
          return;
        }
        this.callback(records, this);
      });
    }
  }

  return {
    attrs,
    classes,
    styles,
    head,
    blueprintStyle,
    doc,
    addStyle,
    localStorage,
    eventSources,
    observers,
    observerLog,
    counters,
    FakeEventSource,
    FakeMutationObserver,
    navigator: { userAgent, platform, clipboard: { writeText: async () => {} } },
    ids: () => head.children.map((n) => n.id),
  };
}

/** The value of a custom property as the cascade sees it: last declaration in any enabled sheet. */
function effectiveToken(env, token) {
  let value = null;
  for (const node of env.head.children) {
    if (node.tagName !== "STYLE" || !node.sheet || node.sheet.disabled) continue;
    for (const m of node.sheet.text.matchAll(new RegExp(`${token}\\s*:\\s*([^;}]+)`, "g"))) value = m[1].trim();
  }
  return value;
}

/** Enabled sheets that declare a token. */
function enabledDeclaring(env, token) {
  return env.head.children.filter((n) => n.sheet && !n.sheet.disabled && n.sheet.text.includes(`${token}:`)).map((n) => n.id);
}

async function loadFreshExtensionModule({ releaseRef } = {}) {
  const { renderExtension } = await import(pathToFileURL(path.join(ROOT, "scripts", "render.mjs")).href);
  const template = fs.readFileSync(path.join(ROOT, "src", "extension.js.tpl"), "utf8");
  const roamStudioSource = fs.readFileSync(path.join(ROOT, "src", "roamstudio.mjs"), "utf8");
  const rendered = renderExtension(template, {
    themeCss: "html[data-omarchy-active='true'] { color: var(--omarchy-foreground); }",
    roamStudioSource,
    ...(releaseRef ? { releaseRef } : {}),
  });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "roam-omarchy-depot-"));
  const modPath = path.join(tmpDir, "extension.mjs");
  fs.writeFileSync(modPath, rendered, "utf8");
  const mod = (await import(pathToFileURL(modPath).href)).default;
  return { mod, cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }) };
}

async function loadRoamStudio() {
  return import(pathToFileURL(path.join(ROOT, "src", "roamstudio.mjs")).href);
}

// Minimal React stand-in: renders function components once (no re-render) so the
// panel can be read without a DOM. Effects are collected, not run, unless a test
// mounts a component with mount().
const hookLog = { effects: [] };
const fakeReact = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useState: (init) => [typeof init === "function" ? init() : init, () => {}],
  useRef: (initial) => ({ current: initial }),
  useEffect: (effect) => {
    hookLog.effects.push(effect);
  },
};

/** Renders a component, runs its effects, and returns its tree plus an unmount(). */
function mount(Component) {
  hookLog.effects = [];
  const tree = Component();
  const cleanups = hookLog.effects.map((effect) => effect()).filter((fn) => typeof fn === "function");
  hookLog.effects = [];
  return { tree, unmount: () => cleanups.forEach((fn) => fn()) };
}

function textOf(tree) {
  if (tree === null || tree === undefined || tree === false) return "";
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  return (tree.children || []).map(textOf).join("");
}

function findAll(tree, predicate, out = []) {
  if (!tree || typeof tree !== "object") return out;
  if (predicate(tree)) out.push(tree);
  for (const child of tree.children || []) findAll(child, predicate, out);
  return out;
}

function installGlobals(env, { react = false } = {}) {
  // Descriptors, not values: reading Node's own globalThis.localStorage warns.
  const descriptor = (name) => Object.getOwnPropertyDescriptor(globalThis, name);
  const prev = {
    document: globalThis.document,
    localStorage: descriptor("localStorage"),
    EventSource: globalThis.EventSource,
    MutationObserver: globalThis.MutationObserver,
    navigator: descriptor("navigator"),
    roamAlphaAPI: globalThis.roamAlphaAPI,
    React: globalThis.React,
    copies: globalThis[COPIES_KEY],
  };
  // Each test starts on a page with no copy loaded.
  delete globalThis[COPIES_KEY];
  globalThis.document = env.doc;
  Object.defineProperty(globalThis, "localStorage", { value: env.localStorage, configurable: true, writable: true });
  globalThis.EventSource = env.FakeEventSource;
  globalThis.MutationObserver = env.FakeMutationObserver;
  Object.defineProperty(globalThis, "navigator", { value: env.navigator, configurable: true });
  globalThis.roamAlphaAPI = { platform: { isDesktop: true, isMobileApp: false, isIOS: false } };
  if (react) globalThis.React = fakeReact;
  return () => {
    globalThis.document = prev.document;
    if (prev.localStorage) Object.defineProperty(globalThis, "localStorage", prev.localStorage);
    else delete globalThis.localStorage;
    globalThis.EventSource = prev.EventSource;
    globalThis.MutationObserver = prev.MutationObserver;
    if (prev.navigator) Object.defineProperty(globalThis, "navigator", prev.navigator);
    globalThis.roamAlphaAPI = prev.roamAlphaAPI;
    globalThis.React = prev.React;
    globalThis[COPIES_KEY] = prev.copies;
  };
}

/** Records timers the extension starts, so tests can check none outlive teardown. */
function trackTimers() {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const pending = new Map();
  globalThis.setTimeout = (fn, ms, ...args) => {
    const id = realSet(() => {
      pending.delete(id);
      fn(...args);
    }, ms);
    pending.set(id, ms);
    return id;
  };
  globalThis.clearTimeout = (id) => {
    pending.delete(id);
    realClear(id);
  };
  return {
    pending,
    restore: () => {
      for (const id of pending.keys()) realClear(id);
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
    },
  };
}

/** Captures console.warn so expected warnings never reach the test output. */
function captureWarnings() {
  const real = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args);
  return { warnings, restore: () => (console.warn = real) };
}

function loadWithApi(mod) {
  const commands = [];
  const panels = [];
  mod.onload({
    extensionAPI: {
      ui: { commandPalette: { addCommand: (c) => commands.push(c) } },
      settings: { panel: { create: (p) => panels.push(p) } },
    },
  });
  // The status tag is the control's first child (Retry/toggle follow it).
  const status = () => textOf(panels[0].settings[0].action.component().children[0]);
  const component = (id) => panels[0].settings.find((s) => s.id === id).action.component;
  return { commands, panels, status, component };
}

/** Normalizes colors and prefers-color-scheme preludes so only non-color text remains. */
function skeleton(css) {
  return css
    .replace(/@media\s+(?:\(prefers-color-scheme:\s*(?:dark|light)\)|not all|all)\s*\{/g, "@media M {")
    .replace(/#[0-9a-f]{3,8}\b|rgba?\([^()]*\)/gi, "C");
}

function lightDark(css, token) {
  const m = css.match(new RegExp(`${token}:\\s*light-dark\\(([^,]+),\\s*([^)]+)\\)`));
  assert.ok(m, `${token} keeps its light-dark() pair`);
  return { light: m[1].trim(), dark: m[2].trim() };
}

async function withExtension(envOptions, body, { releaseRef } = {}) {
  const env = createFakeEnv(envOptions);
  const restore = installGlobals(env, { react: true });
  const { mod, cleanup } = await loadFreshExtensionModule({ releaseRef });
  try {
    await body(env, mod);
  } finally {
    try {
      mod.onunload();
    } finally {
      restore();
      cleanup();
    }
  }
}

test("Stays completely inert on non-Linux platforms (macOS/Windows/mobile), even with Roam Studio present", async () => {
  for (const [userAgent, platform] of [
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)", "MacIntel"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Win32"],
    ["Mozilla/5.0 (Linux; Android 14; Pixel 8)", "Linux armv8l"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", "iPhone"],
  ]) {
    const env = createFakeEnv({ userAgent, platform });
    const theme = env.addStyle("roamstudio-theme", RS_THEME_A);
    env.localStorage.setItem("roam-omarchy-theme:palette", JSON.stringify(DARK));
    const restore = installGlobals(env, { react: true });
    const { mod, cleanup } = await loadFreshExtensionModule();
    try {
      const { status } = loadWithApi(mod);
      await flush();
      assert.equal(env.eventSources.length, 0, `${platform}: zero network`);
      assert.deepEqual(env.ids(), ["blueprint-css", "roamstudio-theme"], `${platform}: zero CSS`);
      assert.equal(theme.disabled, false);
      assert.equal(env.blueprintStyle.disabled, false);
      assert.equal(env.attrs.size, 0);
      assert.equal(env.styles.size, 0);
      assert.deepEqual([...env.classes], ["bp3-light"]);
      assert.equal(env.observerLog.created, 0, `${platform}: no observers`);
      assert.equal(status(), "Inactive (Omarchy runs on Linux)");
      mod.onunload();
      assert.deepEqual(env.ids(), ["blueprint-css", "roamstudio-theme"]);
    } finally {
      restore();
      cleanup();
    }
  }
});

test("Blueprint fallback: connects to the 127.0.0.1 SSE bridge, injects CSS & palette live, suppresses Blueprint, toggles, and cleans up on unload", async () => {
  const env = createFakeEnv();
  const restore = installGlobals(env, { react: true });
  const { mod, cleanup } = await loadFreshExtensionModule();
  try {
    const { commands, panels, status } = loadWithApi(mod);

    assert.equal(env.eventSources.length, 1);
    assert.equal(env.eventSources[0].url, "http://127.0.0.1:47391/events");
    // Before first palette arrives, zero CSS is injected.
    assert.equal(env.doc.getElementById(FALLBACK_ID), null);
    assert.equal(env.blueprintStyle.disabled, false);
    assert.equal(status(), "Connecting…");

    // Invalid payload is ignored.
    env.eventSources[0].emit("palette", JSON.stringify({ version: 1, mode: "dark", colors: { background: "red", foreground: "#ffffff" } }));
    assert.equal(env.doc.getElementById(FALLBACK_ID), null);

    // Valid dark palette activates immediately.
    env.eventSources[0].emit("palette", JSON.stringify(DARK));
    assert.ok(env.doc.getElementById(FALLBACK_ID));
    assert.equal(env.attrs.get("data-omarchy-active"), "true");
    assert.equal(env.attrs.get("data-omarchy-mode"), "dark");
    assert.equal(env.classes.has("bp3-dark"), true);
    assert.equal(env.classes.has("bp3-light"), false);
    assert.equal(env.styles.get("--omarchy-background").value, "#222222");
    assert.equal(env.blueprintStyle.disabled, true);
    assert.ok(env.localStorage.getItem("roam-omarchy-theme:palette"));
    assert.equal(status(), "Connected · dark · Blueprint");

    // Live switch to light palette updates without reload.
    env.eventSources[0].emit("palette", JSON.stringify(LIGHT));
    assert.equal(env.attrs.get("data-omarchy-mode"), "light");
    assert.equal(env.classes.has("bp3-light"), true);
    assert.equal(env.classes.has("bp3-dark"), false);
    assert.equal(env.styles.get("--omarchy-background").value, "#eff1f5");
    assert.equal(env.styles.has("--omarchy-accent"), false);
    assert.equal(status(), "Connected · light · Blueprint");

    // Toggle off via Command Palette removes injected style & restores Blueprint.
    assert.equal(commands.length, 1);
    commands[0].callback();
    assert.equal(env.doc.getElementById(FALLBACK_ID), null);
    assert.equal(env.attrs.has("data-omarchy-active"), false);
    assert.equal(env.blueprintStyle.disabled, false);
    assert.equal(env.eventSources[0].closed, true);
    assert.equal(status(), "Paused on this device");
    assert.ok(env.observers.every((o) => o.targets.length === 0), "observers disconnected while paused");

    // Toggle back on reconnects & restores cached palette immediately.
    commands[0].callback();
    assert.equal(env.eventSources.length, 2);
    assert.ok(env.doc.getElementById(FALLBACK_ID));
    assert.equal(env.attrs.get("data-omarchy-mode"), "light");
    assert.equal(status(), "Connecting…");
    env.eventSources[1].onerror();
    assert.equal(status(), "Bridge not running (using cached light · Blueprint)");

    // Unload closes EventSource and completely restores DOM.
    mod.onunload();
    assert.equal(env.eventSources[1].closed, true);
    assert.deepEqual(env.ids(), ["blueprint-css"]);
    assert.equal(env.attrs.size, 0);
    assert.equal(env.styles.size, 0);
    assert.deepEqual([...env.classes], ["bp3-light"]);
    assert.equal(env.blueprintStyle.disabled, false);
    assert.ok(env.observers.every((o) => o.targets.length === 0));
    assert.equal(panels.length, 1);
  } finally {
    restore();
    cleanup();
  }
});

test("Roam Studio mode: recolors only colors + mode, preserves layout, fonts, settings and modules, and restores everything", async () => {
  const rs = await loadRoamStudio();
  const env = createFakeEnv();
  const theme = env.addStyle("roamstudio-theme", RS_THEME_A);
  const fonts = env.addStyle("roamstudio-fonts", '@font-face { font-family: "Inter"; src: url(data:font/woff2;base64,AAAA) format("woff2"); }');
  const module = env.addStyle("roamstudio-module-hide-sidebar", ".rm-sidebar { border-color: var(--rs-card-ring); }");
  const restore = installGlobals(env, { react: true });
  const { mod, cleanup } = await loadFreshExtensionModule();
  try {
    const { commands, status } = loadWithApi(mod);
    env.eventSources[0].emit("palette", JSON.stringify(DARK));
    await flush();

    // Mirror sits right after Roam Studio's (disabled) theme; no Blueprint CSS is injected
    // and a standalone Blueprint theme is suppressed here too.
    assert.deepEqual(env.ids(), ["blueprint-css", "roamstudio-theme", MIRROR_ID, "roamstudio-fonts", "roamstudio-module-hide-sidebar", UI_ID]);
    assert.equal(theme.disabled, true);
    assert.equal(env.blueprintStyle.disabled, true, "standalone Blueprint is suppressed in Roam Studio mode");
    assert.equal(env.doc.getElementById(FALLBACK_ID), null);
    assert.equal(fonts.disabled, false);
    assert.equal(module.disabled, false);
    assert.match(fonts.textContent, /font-family: "Inter"/);
    assert.equal(status(), "Connected · dark · Roam Studio");

    // Mode + root state.
    assert.equal(env.classes.has("bp3-dark"), true);
    assert.equal(env.classes.has("bp3-light"), false);
    assert.equal(env.attrs.get("data-omarchy-active"), "true");
    assert.equal(env.attrs.get("data-omarchy-mode"), "dark");
    assert.equal(env.styles.get("--omarchy-accent").value, "#78824b");
    assert.match(env.doc.getElementById(UI_ID).textContent, /\.roamstudio-dm-toggle \{ display: none !important; \}/);

    // Only colors changed: every selector, !important, font, size, spacing and radius is identical.
    const mirror = env.doc.getElementById(MIRROR_ID);
    assert.equal(skeleton(mirror.textContent), skeleton(RS_THEME_A));
    for (const fragment of [
      '--rs-font-family: "Inter", "Gray Sans", sans-serif;',
      "--rs-font-size: 15px;",
      "--rs-radius: 6px;",
      "font-family: Tan, Gold, serif; letter-spacing: -0.01em;",
      "padding: 0 2px;",
      "!important; border-bottom: 1px solid light-dark(",
    ]) {
      assert.ok(mirror.textContent.includes(fragment), `keeps ${fragment}`);
    }
    // Colors follow Omarchy: page background and body text are the palette's own.
    assert.equal(lightDark(mirror.textContent, "--rs-main-background").dark, "#222222");
    assert.match(mirror.textContent, /body \{ color: light-dark\([^,]+, #c2c2b0\)/);
    assert.match(mirror.textContent, /@media all \{ \.rm-spacer/);
    const link = rs.parseColor(mirror.textContent.match(/\.rm-page-ref \{ color: light-dark\([^,]+, ([^)]+)\)/)[1]);
    assert.ok(rs.contrast(link, rs.parseColor("#222222")) >= 4.5 - 0.01, "link text stays readable");

    // RS's own light/dark toggle cannot override Omarchy's mode.
    env.doc.documentElement.classList.remove("bp3-dark");
    env.doc.documentElement.classList.add("bp3-light");
    await flush();
    assert.equal(env.classes.has("bp3-dark"), true);
    assert.equal(env.classes.has("bp3-light"), false);

    // Option classes (e.g. Gruvbox hard) re-anchor the transfer: its background is exact.
    env.doc.documentElement.classList.add("roamstudio-gruvbox-hard");
    await flush();
    assert.match(env.doc.getElementById(MIRROR_ID).textContent, /roamstudio-gruvbox-hard \{ --rs-main-background: light-dark\([^,]+, #222222\)/);

    // Settings appear and update live, recolored in place inside Roam Studio's own
    // element: non-color tokens survive, color tokens follow Omarchy.
    const SETTINGS_1 = ":root:root {\n  --rs-font-size: 17px;\n  --rs-page-link-color: light-dark(#cf222e, #ff7b72);\n  --rs-tag-color: var(--rs-accent);\n}\n";
    const settings = env.addStyle("roamstudio-settings", SETTINGS_1);
    await flush();
    assert.equal(env.doc.getElementById(OLD_SETTINGS_MIRROR_ID), null, "no separate settings mirror");
    assert.deepEqual(env.ids().slice(-2), [UI_ID, "roamstudio-settings"]);
    assert.equal(settings.disabled, false, "the settings sheet stays Roam Studio's own, enabled");
    assert.notEqual(settings.textContent, SETTINGS_1);
    assert.equal(skeleton(settings.textContent), skeleton(SETTINGS_1));
    assert.match(settings.textContent, /--rs-font-size: 17px;/);
    assert.match(settings.textContent, /--rs-tag-color: var\(--rs-accent\);/);
    const pageLink = lightDark(settings.textContent, "--rs-page-link-color");
    assert.notEqual(pageLink.dark, "#ff7b72");
    assert.ok(rs.contrast(rs.parseColor(pageLink.dark), rs.parseColor("#222222")) >= 4.5 - 0.01);

    const SETTINGS_2 = ":root:root {\n  --rs-font-size: 19px;\n  --rs-h1-color: light-dark(#0969da, #58a6ff);\n}\n";
    settings.textContent = SETTINGS_2;
    await flush();
    assert.equal(settings.disabled, false);
    assert.match(settings.textContent, /--rs-font-size: 19px;/);
    assert.doesNotMatch(settings.textContent, /17px|page-link/);
    assert.equal(skeleton(settings.textContent), skeleton(SETTINGS_2));

    // Theme switch in Roam Studio: the mirror follows the new theme's layout.
    theme.textContent = RS_THEME_B;
    await flush();
    assert.equal(theme.disabled, true);
    const switched = env.doc.getElementById(MIRROR_ID).textContent;
    assert.equal(skeleton(switched), skeleton(RS_THEME_B));
    assert.match(switched, /--rs-font-family: "Avenir Next", system-ui;/);
    assert.match(switched, /font-weight: 650;/);
    assert.equal(lightDark(switched, "--rs-main-background").dark, "#222222");

    // Omarchy switches to a light palette live.
    env.eventSources[0].emit("palette", JSON.stringify(LIGHT));
    await flush();
    assert.equal(env.classes.has("bp3-light"), true);
    assert.equal(env.classes.has("bp3-dark"), false);
    assert.equal(lightDark(env.doc.getElementById(MIRROR_ID).textContent, "--rs-main-background").light, "#eff1f5");
    assert.equal(status(), "Connected · light · Roam Studio");

    // Pause restores Roam Studio exactly as it was (its own settings text too); resume follows again.
    commands[0].callback();
    assert.deepEqual(env.ids(), ["blueprint-css", "roamstudio-theme", "roamstudio-fonts", "roamstudio-module-hide-sidebar", "roamstudio-settings"]);
    assert.equal(theme.disabled, false);
    assert.equal(settings.textContent, SETTINGS_2);
    assert.equal(settings.disabled, false);
    assert.equal(env.blueprintStyle.disabled, false);
    assert.equal(env.attrs.size, 0);
    assert.equal(env.styles.size, 0);
    assert.deepEqual([...env.classes].sort(), ["bp3-light", "roamstudio-gruvbox-hard"]);
    commands[0].callback();
    await flush();
    assert.ok(env.doc.getElementById(MIRROR_ID));
    assert.notEqual(settings.textContent, SETTINGS_2);
    assert.equal(theme.disabled, true);
    assert.equal(env.blueprintStyle.disabled, true);

    // Unload restores everything and disconnects.
    mod.onunload();
    assert.deepEqual(env.ids(), ["blueprint-css", "roamstudio-theme", "roamstudio-fonts", "roamstudio-module-hide-sidebar", "roamstudio-settings"]);
    assert.equal(theme.disabled, false);
    assert.equal(settings.disabled, false);
    assert.equal(theme.textContent, RS_THEME_B);
    assert.equal(settings.textContent, SETTINGS_2);
    assert.equal(env.blueprintStyle.disabled, false);
    assert.equal(env.attrs.size, 0);
    assert.equal(env.styles.size, 0);
    assert.deepEqual([...env.classes].sort(), ["bp3-light", "roamstudio-gruvbox-hard"]);
    assert.ok(env.eventSources.every((s) => s.closed));
    assert.ok(env.observers.every((o) => o.targets.length === 0));
    // Nothing reacts after unload.
    theme.textContent = RS_THEME_A;
    settings.textContent = SETTINGS_1;
    await flush();
    assert.equal(env.doc.getElementById(MIRROR_ID), null);
    assert.equal(theme.disabled, false);
    assert.equal(settings.textContent, SETTINGS_1);
  } finally {
    restore();
    cleanup();
  }
});

test("Switches live between Roam Studio and the Blueprint fallback without reloading", async () => {
  const env = createFakeEnv();
  env.localStorage.setItem("roam-omarchy-theme:palette", JSON.stringify(DARK));
  const restore = installGlobals(env, { react: true });
  const { mod, cleanup } = await loadFreshExtensionModule();
  try {
    // Cached palette applies before the bridge answers: Blueprint fallback first.
    const { status } = loadWithApi(mod);
    assert.ok(env.doc.getElementById(FALLBACK_ID));
    assert.equal(env.blueprintStyle.disabled, true);
    env.eventSources[0].onerror();
    assert.equal(status(), "Bridge not running (using cached dark · Blueprint)");

    // Roam Studio gets enabled: Blueprint fallback is released, Roam Studio recolored.
    const SETTINGS = ":root:root { --rs-h2-color: light-dark(#8250df, #d2a8ff); }";
    const theme = env.addStyle("roamstudio-theme", RS_THEME_A);
    const settings = env.addStyle("roamstudio-settings", SETTINGS);
    await flush();
    assert.equal(env.doc.getElementById(FALLBACK_ID), null);
    assert.equal(env.blueprintStyle.disabled, true, "Blueprint stays suppressed across the engine switch");
    assert.equal(theme.disabled, true);
    assert.equal(settings.disabled, false);
    assert.notEqual(settings.textContent, SETTINGS);
    assert.deepEqual(env.ids(), ["blueprint-css", "roamstudio-theme", MIRROR_ID, "roamstudio-settings", UI_ID]);
    assert.equal(env.classes.has("bp3-dark"), true);
    assert.equal(status(), "Bridge not running (using cached dark · Roam Studio)");

    // Roam Studio gets disabled (it removes its styles): back to the Blueprint fallback.
    theme.remove();
    settings.remove();
    await flush();
    assert.deepEqual(env.ids(), ["blueprint-css", FALLBACK_ID]);
    assert.equal(env.blueprintStyle.disabled, true);
    assert.equal(env.classes.has("bp3-dark"), true);
    assert.equal(env.attrs.get("data-omarchy-active"), "true");
    assert.equal(status(), "Bridge not running (using cached dark · Blueprint)");
    // Its detached settings element got Roam Studio's own text back.
    assert.equal(settings.textContent, SETTINGS);

    // And back again, with a different Roam Studio theme.
    const again = env.addStyle("roamstudio-theme", RS_THEME_B);
    await flush();
    assert.deepEqual(env.ids(), ["blueprint-css", "roamstudio-theme", MIRROR_ID, UI_ID]);
    assert.equal(again.disabled, true);
    assert.equal(env.blueprintStyle.disabled, true);

    mod.onunload();
    assert.deepEqual(env.ids(), ["blueprint-css", "roamstudio-theme"]);
    assert.equal(again.disabled, false);
    assert.equal(env.blueprintStyle.disabled, false);
    assert.deepEqual([...env.classes], ["bp3-light"]);
    assert.equal(env.attrs.size, 0);
    assert.equal(env.styles.size, 0);
  } finally {
    restore();
    cleanup();
  }
});

test("Standalone Blueprint is suppressed in both engines whichever loads first, and its own disabled state is restored", async () => {
  // Blueprint before Roam Studio, and already disabled by the user: stays disabled after unload.
  await withExtension({}, async (env, mod) => {
    env.blueprintStyle.disabled = true;
    env.localStorage.setItem("roam-omarchy-theme:palette", JSON.stringify(DARK));
    const { commands } = loadWithApi(mod);
    assert.equal(env.blueprintStyle.disabled, true);
    env.addStyle("roamstudio-theme", RS_THEME_A);
    await flush();
    assert.equal(env.blueprintStyle.disabled, true);
    commands[0].callback(); // pause
    assert.equal(env.blueprintStyle.disabled, true, "user-disabled Blueprint stays disabled");
    commands[0].callback(); // resume
    // A text rewrite gives Blueprint a fresh, enabled sheet: suppressed again.
    env.blueprintStyle.textContent = ".bp3-dark { color: #ffffff; }";
    assert.equal(env.blueprintStyle.disabled, false);
    await flush();
    assert.equal(env.blueprintStyle.disabled, true);
    mod.onunload();
    assert.equal(env.blueprintStyle.disabled, true, "restored to the original (disabled) state");
  });

  // Roam Studio first; Blueprint loads later, while following.
  await withExtension({ withBlueprint: false }, async (env, mod) => {
    env.localStorage.setItem("roam-omarchy-theme:palette", JSON.stringify(DARK));
    const theme = env.addStyle("roamstudio-theme", RS_THEME_A);
    const { commands } = loadWithApi(mod);
    assert.equal(theme.disabled, true);
    const blueprint = env.addStyle("blueprint-css", ".bp3-dark { color: #f5f8fa; }", env.head.children[0]);
    assert.equal(blueprint.disabled, false);
    await flush();
    assert.equal(blueprint.disabled, true, "late Blueprint is suppressed in Roam Studio mode");
    commands[0].callback(); // pause
    assert.equal(blueprint.disabled, false);
    commands[0].callback(); // resume
    assert.equal(blueprint.disabled, true);
    // Roam Studio goes away: the fallback keeps it suppressed.
    theme.remove();
    await flush();
    assert.ok(env.doc.getElementById(FALLBACK_ID));
    assert.equal(blueprint.disabled, true);
    // A replaced Blueprint node is suppressed; the old one is released.
    blueprint.remove();
    const replacement = env.addStyle("blueprint-css", ".bp3-dark { color: #eeeeee; }");
    await flush();
    assert.equal(replacement.disabled, true);
    mod.onunload();
    assert.equal(replacement.disabled, false);
  });
});

test("Roam Studio settings are recolored in place: its native sheet.disabled probe reads the theme default and nothing stale stays enabled", async () => {
  await withExtension({}, async (env, mod) => {
    const SETTINGS = ":root:root {\n  --rs-tag-color: light-dark(#cf222e, #ff7b72);\n  --rs-font-size: 17px;\n}\n";
    const theme = env.addStyle("roamstudio-theme", RS_THEME_A);
    const settings = env.addStyle("roamstudio-settings", SETTINGS);
    const { commands } = loadWithApi(mod);
    const commandsPause = () => commands[0].callback();
    env.eventSources[0].emit("palette", JSON.stringify(DARK));
    await flush();
    const mirror = env.doc.getElementById(MIRROR_ID);
    const themeDefault = lightDark(mirror.textContent, "--rs-tag-color");
    const custom = lightDark(settings.textContent, "--rs-tag-color");
    assert.notEqual(custom.dark, "#ff7b72", "settings are recolored");
    assert.deepEqual(enabledDeclaring(env, "--rs-tag-color"), [MIRROR_ID, "roamstudio-settings"]);

    // Roam Studio's "Theme default" swatch: disable the settings sheet, read, re-enable.
    const textNode = settings.firstChild;
    env.counters.lookups = 0;
    settings.sheet.disabled = true;
    const probed = effectiveToken(env, "--rs-tag-color");
    settings.sheet.disabled = false;
    const after = effectiveToken(env, "--rs-tag-color");
    assert.equal(probed, `light-dark(${themeDefault.light}, ${themeDefault.dark})`, "probe sees the (recolored) theme default");
    assert.equal(after, `light-dark(${custom.light}, ${custom.dark})`, "re-enabling restores the recolored setting");
    await flush();
    assert.equal(env.counters.lookups, 0, "the probe triggers no reconcile");
    assert.equal(settings.firstChild, textNode);
    assert.equal(theme.disabled, true, "Roam Studio's original theme stays disabled");
    assert.deepEqual(enabledDeclaring(env, "--rs-tag-color"), [MIRROR_ID, "roamstudio-settings"], "no stale sheet enabled");

    // Roam Studio re-applies identical settings (a new text node): rendered again.
    settings.textContent = SETTINGS;
    assert.equal(effectiveToken(env, "--rs-tag-color"), "light-dark(#cf222e, #ff7b72)");
    await flush();
    assert.equal(effectiveToken(env, "--rs-tag-color"), `light-dark(${custom.light}, ${custom.dark})`);

    // Roam Studio writes back exactly the text it reads (our render): that is now its
    // own text, told apart by the new text node, and what unload must leave in place.
    const echoed = settings.textContent;
    settings.textContent = echoed;
    await flush();
    env.eventSources.at(-1).emit("palette", JSON.stringify(LIGHT));
    commandsPause();
    assert.equal(settings.textContent, echoed, "Roam Studio's own last write is kept");
    commandsPause();
    await flush();

    // A probe while Roam Studio writes new settings mid-probe: the new text wins and is recolored.
    settings.sheet.disabled = true;
    settings.textContent = SETTINGS.replace("17px", "18px");
    settings.sheet.disabled = false;
    await flush();
    assert.match(settings.textContent, /--rs-font-size: 18px;/);
    assert.notEqual(lightDark(settings.textContent, "--rs-tag-color").dark, "#ff7b72");
    assert.equal(settings.disabled, false);

    // Another extension keeps the settings sheet disabled: our writes keep it so.
    settings.disabled = true;
    const before = settings.textContent;
    env.eventSources.at(-1).emit("palette", JSON.stringify(DARK));
    await flush();
    assert.notEqual(settings.textContent, before, "re-rendered for the new palette");
    assert.equal(settings.disabled, true);
    settings.disabled = false;

    // Pause and unload put Roam Studio's newest text back.
    mod.onunload();
    assert.equal(settings.textContent, SETTINGS.replace("17px", "18px"));
    assert.equal(effectiveToken(env, "--rs-tag-color"), "light-dark(#cf222e, #ff7b72)");
    assert.equal(theme.disabled, false);
  });
});

test("Theme and settings are rendered in document (cascade) order", async () => {
  for (const settingsFirst of [false, true]) {
    await withExtension({ withBlueprint: false }, async (env, mod) => {
      // Same specificity as the theme's :root: whichever comes later wins.
      const SETTINGS = ":root { --rs-main-background: light-dark(#ff0000, #ff0000); }";
      const theme = env.addStyle("roamstudio-theme", RS_THEME_A);
      const settings = env.addStyle("roamstudio-settings", SETTINGS, settingsFirst ? theme : null);
      env.localStorage.setItem("roam-omarchy-theme:palette", JSON.stringify(DARK));
      loadWithApi(mod);
      const mirror = env.doc.getElementById(MIRROR_ID);
      const winner = settingsFirst ? mirror.textContent : settings.textContent;
      // The background that wins the cascade is the one anchored on Omarchy's.
      assert.equal(lightDark(winner, "--rs-main-background").dark, "#222222", settingsFirst ? "theme wins" : "settings win");
    });
  }
});

test("A same-mode appearance choice made in Roam Studio while following survives unload", async () => {
  for (const pending of [false, true]) {
    // Roam Studio on Auto (no mode class), Omarchy light.
    await withExtension({ classes: [] }, async (env, mod) => {
      env.localStorage.setItem("roam-omarchy-theme:palette", JSON.stringify(LIGHT));
      env.addStyle("roamstudio-theme", RS_THEME_A);
      loadWithApi(mod);
      assert.deepEqual([...env.classes], ["bp3-light"]);
      // The user picks Light in Roam Studio: it removes both classes and adds one back.
      env.doc.documentElement.classList.remove("bp3-dark", "bp3-light");
      env.doc.documentElement.classList.add("bp3-light");
      if (!pending) await flush();
      mod.onunload();
      assert.deepEqual([...env.classes], ["bp3-light"], `forced Light kept (${pending ? "records still queued" : "after reconcile"})`);
    });
  }
  // Without a new choice, Auto is restored, down to the absent attributes.
  await withExtension({ classes: [] }, async (env, mod) => {
    env.localStorage.setItem("roam-omarchy-theme:palette", JSON.stringify(LIGHT));
    env.addStyle("roamstudio-theme", RS_THEME_A);
    loadWithApi(mod);
    assert.equal(env.doc.documentElement.hasAttribute("style"), true);
    mod.onunload();
    assert.deepEqual([...env.classes], []);
    assert.equal(env.doc.documentElement.hasAttribute("class"), false);
    assert.equal(env.doc.documentElement.hasAttribute("style"), false);
  });
  await withExtension({ classes: [] }, async (env, mod) => {
    env.localStorage.setItem("roam-omarchy-theme:palette", JSON.stringify(LIGHT));
    env.addStyle("roamstudio-theme", RS_THEME_A);
    loadWithApi(mod);
    env.doc.documentElement.classList.add("roamstudio-gruvbox-hard");
    await flush();
    mod.onunload();
    assert.deepEqual([...env.classes], ["roamstudio-gruvbox-hard"]);
  });
});

test("Recolor failures are keyed by every input, shown in the status, and recover after a fixed settings edit", async () => {
  const captured = captureWarnings();
  try {
    await withExtension({}, async (env, mod) => {
      const GOOD = ":root:root { --rs-tag-color: light-dark(#cf222e, #ff7b72); }";
      const theme = env.addStyle("roamstudio-theme", RS_THEME_A);
      const settings = env.addStyle("roamstudio-settings", GOOD);
      const { status, component, commands } = loadWithApi(mod);
      env.eventSources[0].emit("palette", JSON.stringify(DARK));
      await flush();
      assert.ok(env.doc.getElementById(MIRROR_ID));

      // A bad settings edit: Roam Studio keeps its own colors, intact, and the UI says so.
      settings.textContent = BAD_SETTINGS;
      await flush();
      assert.equal(env.doc.getElementById(MIRROR_ID), null);
      assert.equal(theme.disabled, false);
      assert.equal(settings.textContent, BAD_SETTINGS);
      assert.equal(env.classes.has("bp3-dark"), true, "light/dark still follows Omarchy");
      assert.equal(status(), "Connected · dark · Roam Studio · own colors (recolor failed)");
      const tag = findAll(component("omarchy-status")(), (n) => n.type === "span")[0];
      assert.match(textOf(tag), /recolor failed/);
      assert.equal(captured.warnings.length, 1);

      // Same inputs: not retried, not warned again.
      env.doc.documentElement.classList.add("rm-unrelated-class");
      await flush();
      env.eventSources[0].emit("palette", JSON.stringify(DARK));
      assert.equal(captured.warnings.length, 1);
      // Any input changing (here the palette) retries.
      env.eventSources[0].emit("palette", JSON.stringify(LIGHT));
      assert.equal(captured.warnings.length, 2);

      // Roam Studio writes fixed settings: recolored again.
      settings.textContent = GOOD;
      await flush();
      assert.ok(env.doc.getElementById(MIRROR_ID));
      assert.equal(theme.disabled, true);
      assert.notEqual(settings.textContent, GOOD);
      assert.equal(status(), "Connected · light · Roam Studio");
      assert.equal(captured.warnings.length, 2);

      // A failure while writing (not compiling) is keyed the same way: the same
      // inputs are not attempted again until one of them changes.
      const createElement = env.doc.createElement;
      let attempts = 0;
      env.doc.createElement = () => {
        attempts++;
        throw new Error("blocked");
      };
      commands[0].callback(); // pause
      commands[0].callback(); // resume: a fresh mirror is needed
      assert.equal(attempts, 1);
      assert.equal(env.doc.getElementById(MIRROR_ID), null);
      assert.equal(env.doc.getElementById(UI_ID), null);
      assert.equal(theme.disabled, false);
      assert.equal(settings.textContent, GOOD, "settings put back on failure");
      // The bridge answers with the same (light) palette: same inputs, not retried.
      env.eventSources[1].emit("palette", JSON.stringify(LIGHT));
      env.doc.documentElement.classList.add("rm-another-unrelated-class");
      await flush();
      assert.equal(attempts, 1, "same inputs: not retried");
      assert.equal(status(), "Connected · light · Roam Studio · own colors (recolor failed)");
      assert.equal(env.doc.getElementById(MIRROR_ID), null);
      env.doc.createElement = createElement;
      env.eventSources[1].emit("palette", JSON.stringify(DARK));
      assert.ok(env.doc.getElementById(MIRROR_ID), "a new input retries and succeeds");
      assert.ok(env.doc.getElementById(UI_ID));
      assert.equal(status(), "Connected · dark · Roam Studio");
      assert.equal(captured.warnings.length, 3);
    });
  } finally {
    captured.restore();
  }
});

test("A replaced Roam Studio theme node gets a fresh render and a fresh failure key", async () => {
  const captured = captureWarnings();
  try {
    await withExtension({}, async (env, mod) => {
      const first = env.addStyle("roamstudio-theme", RS_THEME_A);
      const { status } = loadWithApi(mod);
      env.eventSources[0].emit("palette", JSON.stringify(DARK));
      await flush();
      const rendered = env.doc.getElementById(MIRROR_ID).textContent;

      // Same text, new node: the mirror follows the new node; the old one is let go.
      first.remove();
      const second = env.addStyle("roamstudio-theme", RS_THEME_A);
      await flush();
      assert.equal(second.disabled, true);
      assert.equal(second.nextSibling, env.doc.getElementById(MIRROR_ID));
      assert.equal(env.ids().filter((id) => id === MIRROR_ID).length, 1);
      assert.equal(env.doc.getElementById(MIRROR_ID).textContent, rendered);

      // A bad theme fails; a replacement node with the same bad text is a new input.
      second.textContent = BAD_THEME;
      await flush();
      assert.equal(captured.warnings.length, 1);
      assert.equal(second.disabled, false);
      assert.match(status(), /recolor failed/);
      second.remove();
      const third = env.addStyle("roamstudio-theme", BAD_THEME);
      await flush();
      assert.equal(captured.warnings.length, 2);
      assert.equal(third.disabled, false);

      // A good replacement recovers with its own render.
      third.remove();
      const fourth = env.addStyle("roamstudio-theme", RS_THEME_B);
      await flush();
      assert.equal(fourth.disabled, true);
      assert.equal(skeleton(env.doc.getElementById(MIRROR_ID).textContent), skeleton(RS_THEME_B));
      assert.equal(status(), "Connected · dark · Roam Studio");
    });
  } finally {
    captured.restore();
  }
});

test("Unrelated <head> changes are ignored; watched elements and the theme/mirror order are followed; own writes never re-trigger", async () => {
  await withExtension({ withBlueprint: false }, async (env, mod) => {
    const theme = env.addStyle("roamstudio-theme", RS_THEME_A);
    env.addStyle("roamstudio-settings", ":root:root { --rs-tag-color: light-dark(#cf222e, #ff7b72); }");
    loadWithApi(mod);
    env.eventSources[0].emit("palette", JSON.stringify(DARK));
    await flush();
    await flush();

    // One reconcile's worth of lookups, from a synchronous palette update that
    // rewrites the mirror, the settings in place and the root classes...
    env.counters.lookups = 0;
    env.eventSources[0].emit("palette", JSON.stringify(LIGHT));
    const perReconcile = env.counters.lookups;
    assert.ok(perReconcile > 0);
    // ...and none of those writes queues another one.
    await flush();
    assert.equal(env.counters.lookups, perReconcile, "own writes never re-trigger");

    env.counters.lookups = 0;
    const other = env.addStyle("some-other-extension", ".x { color: #123456; }");
    await flush();
    other.textContent = ".x { color: #654321; }";
    await flush();
    other.firstChild.data = ".x { color: #111111; }";
    await flush();
    other.remove();
    await flush();
    assert.equal(env.counters.lookups, 0, "no reconcile for unrelated styles");

    // Something inserted between the theme and its mirror: the mirror moves back, once.
    env.addStyle("wedge", ".y { color: #222222; }", theme.nextSibling);
    await flush();
    assert.equal(env.counters.lookups, perReconcile);
    assert.equal(theme.nextSibling.id, MIRROR_ID);

    // The theme's text is watched, including a direct Text node edit.
    theme.firstChild.data = RS_THEME_B;
    await flush();
    assert.ok(env.counters.lookups > 0);
    assert.equal(skeleton(env.doc.getElementById(MIRROR_ID).textContent), skeleton(RS_THEME_B));
    assert.equal(theme.disabled, true);

    // Removing our own mirror is repaired.
    env.doc.getElementById(MIRROR_ID).remove();
    await flush();
    assert.equal(theme.nextSibling?.id, MIRROR_ID);
  });
});

test("Unload with a pending bridge reconnect leaves no timer, connection or observer behind", async () => {
  const timers = trackTimers();
  try {
    await withExtension({}, async (env, mod) => {
      env.localStorage.setItem("roam-omarchy-theme:palette", JSON.stringify(DARK));
      env.addStyle("roamstudio-theme", RS_THEME_A);
      loadWithApi(mod);
      env.eventSources[0].onerror();
      assert.equal([...timers.pending.values()].includes(1000), true, "a reconnect is scheduled");
      mod.onunload();
      assert.equal(timers.pending.size, 0);
      assert.ok(env.eventSources.every((s) => s.closed));
      assert.ok(env.observers.every((o) => o.targets.length === 0 && o.queue.length === 0));
    });
  } finally {
    timers.restore();
  }
});

test("The clipboard feedback timer is cleared when the settings panel unmounts", async () => {
  const timers = trackTimers();
  try {
    await withExtension({}, async (env, mod) => {
      const { component } = loadWithApi(mod);
      const { tree, unmount } = mount(component("omarchy-bridge-setup"));
      const copy = findAll(tree, (n) => n.type === "button" && textOf(n) === "Copy")[0];
      await copy.props.onClick();
      await copy.props.onClick();
      assert.deepEqual([...timers.pending.values()], [2000], "one feedback timer at a time");
      unmount();
      assert.equal(timers.pending.size, 0);
    });
  } finally {
    timers.restore();
  }
});

// Roam can load the extension twice on one page: a developer copy registered twice, or
// a Roam Depot install beside a developer copy. Each copy is its own module, as here.
async function loadTwoCopies() {
  const first = await loadFreshExtensionModule();
  const second = await loadFreshExtensionModule();
  return { first, second, cleanup: () => { first.cleanup(); second.cleanup(); } };
}

const settle = async () => { for (let i = 0; i < 5; i++) await flush(); };
const openSources = (env) => env.eventSources.filter((source) => !source.closed);

test("Two copies on one page never fight: only the newest runs, and either copy's controls act on it", async () => {
  const env = createFakeEnv();
  const restore = installGlobals(env, { react: true });
  const warned = captureWarnings();
  const copies = await loadTwoCopies();
  try {
    const a = loadWithApi(copies.first.mod);
    const b = loadWithApi(copies.second.mod);
    // The bridge broadcasts to every open connection.
    for (const source of openSources(env)) source.emit("palette", JSON.stringify(DARK));
    await settle();
    assert.equal(env.observerLog.runaway, false, "the copies' observers settle instead of answering each other forever");

    // The newer copy took over; the first closed its bridge connection and wrote nothing.
    assert.equal(openSources(env).length, 1);
    assert.equal(env.eventSources[0].closed, true);
    assert.deepEqual(env.ids().filter((id) => id === FALLBACK_ID), [FALLBACK_ID]);
    assert.equal(env.attrs.get("data-omarchy-mode"), "dark");
    assert.equal(env.blueprintStyle.disabled, true);
    assert.equal(warned.warnings.length, 1, "a second copy is reported once");

    // Both settings panels show the running copy, and the idle copy's command drives it.
    assert.equal(a.status(), "Connected · dark · Blueprint");
    assert.equal(b.status(), "Connected · dark · Blueprint");
    a.commands[0].callback();
    assert.equal(env.doc.getElementById(FALLBACK_ID), null);
    assert.equal(b.status(), "Paused on this device");
    a.commands[0].callback();
    assert.ok(env.doc.getElementById(FALLBACK_ID), "resumes on the cached palette");
    assert.equal(openSources(env).length, 1);
    await settle();
    assert.equal(env.observerLog.runaway, false);

    // Unloading the idle copy leaves the running copy's theme alone.
    copies.first.mod.onunload();
    await settle();
    assert.deepEqual(env.ids().filter((id) => id === FALLBACK_ID), [FALLBACK_ID]);
    assert.equal(env.attrs.get("data-omarchy-active"), "true");
    assert.equal(env.blueprintStyle.disabled, true);
    assert.equal(openSources(env).length, 1);

    copies.second.mod.onunload();
    assert.deepEqual(env.ids(), ["blueprint-css"]);
    assert.equal(env.attrs.size, 0);
    assert.equal(env.styles.size, 0);
    assert.equal(env.blueprintStyle.disabled, false);
    assert.equal(openSources(env).length, 0);
    assert.ok(env.observers.every((o) => o.targets.length === 0));
  } finally {
    warned.restore();
    restore();
    copies.cleanup();
  }
});

test("When the running copy unloads, the newest copy still loaded takes over where it left off", async () => {
  const env = createFakeEnv();
  const restore = installGlobals(env, { react: true });
  const warned = captureWarnings();
  const copies = await loadTwoCopies();
  try {
    const a = loadWithApi(copies.first.mod);
    loadWithApi(copies.second.mod);
    openSources(env).at(-1).emit("palette", JSON.stringify(DARK));
    await settle();

    copies.second.mod.onunload();
    // The first copy resumes at once on the palette the second one cached, and reconnects.
    assert.deepEqual(env.ids().filter((id) => id === FALLBACK_ID), [FALLBACK_ID]);
    assert.equal(env.attrs.get("data-omarchy-mode"), "dark");
    assert.equal(env.blueprintStyle.disabled, true);
    assert.equal(openSources(env).length, 1);
    assert.equal(a.status(), "Connecting…");
    openSources(env)[0].emit("palette", JSON.stringify(LIGHT));
    assert.equal(env.attrs.get("data-omarchy-mode"), "light");
    assert.equal(a.status(), "Connected · light · Blueprint");
    await settle();
    assert.equal(env.observerLog.runaway, false);

    copies.first.mod.onunload();
    assert.deepEqual(env.ids(), ["blueprint-css"]);
    assert.equal(env.attrs.size, 0);
    assert.equal(env.blueprintStyle.disabled, false);
    assert.equal(openSources(env).length, 0);
  } finally {
    warned.restore();
    restore();
    copies.cleanup();
  }
});

test("Settings and README pin the installer, Python download and uninstaller to one commit", async () => {
  const { config: { releaseRef: pin } } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.match(pin, /^[0-9a-f]{40}$/);
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  for (const releaseRef of [undefined, "a".repeat(40)]) {
    const sha = releaseRef ?? pin;
    const base = `https://raw.githubusercontent.com/harpreetchima/roam-omarchy-theme/${sha}/scripts`;
    const install = `curl -fsSL ${base}/install-bridge | ROAM_OMARCHY_REF=${sha} bash`;
    const uninstall = `curl -fsSL ${base}/uninstall-bridge | bash`;
    if (!releaseRef) {
      assert.ok(readme.includes(install));
      assert.ok(readme.includes(uninstall));
      assert.doesNotMatch(readme, /\/main\/scripts\//);
    }
    await withExtension({}, async (env, mod) => {
      const { component, panels, commands } = loadWithApi(mod);
      assert.equal(panels[0].tabTitle, "Omarchy Theme Sync");
      assert.equal(commands[0].label, "Omarchy Theme Sync: Toggle on this device");
      const { tree, unmount } = mount(component("omarchy-bridge-setup"));
      assert.equal(findAll(tree, (n) => n.type === "input")[0].props.value, install);
      const copied = [];
      const oldClipboard = navigator.clipboard;
      try {
        navigator.clipboard = { writeText: async (text) => copied.push(text) };
        await findAll(tree, (n) => n.type === "button" && textOf(n) === "Copy uninstall command")[0].props.onClick();
        assert.deepEqual(copied, [uninstall]);
      } finally {
        navigator.clipboard = oldClipboard;
        unmount();
      }
    }, { releaseRef });
  }
  const { validateReleaseRef } = await import(pathToFileURL(path.join(ROOT, "scripts", "render.mjs")).href);
  for (const bad of [undefined, "", "main", "v1.2.3", pin.slice(0, 10), "z".repeat(40), pin + " ", "a;b", "$(x)"]) {
    assert.throws(() => validateReleaseRef(bad), /Invalid release ref/);
  }
});

const DEVICE_KEYS = ["enabled", "port", "palette"].map((key) => `roam-omarchy-theme:${key}`);
const clearButton = (ui) => ui.panels[0].settings.find((s) => s.id === "omarchy-clear-local").action;

test("Repeated load and unload of one module leave no registration, listener, timer or style behind", async () => {
  const timers = trackTimers();
  try {
    await withExtension({}, async (env, mod) => {
      const ui = loadWithApi(mod);
      const again = loadWithApi(mod);
      assert.equal(again.commands.length + again.panels.length, 0);
      assert.equal(env.eventSources.length, 1);
      const source = env.eventSources[0];
      const { tree, unmount } = mount(ui.component("omarchy-bridge-setup"));
      await findAll(tree, (n) => n.type === "button" && textOf(n) === "Copy")[0].props.onClick();
      assert.equal(timers.pending.size, 1);
      source.emit("palette", JSON.stringify(DARK));
      const queuedError = source.onerror;
      mod.onunload();
      mod.onunload();
      queuedError();
      ui.commands[0].callback();
      source.emit("palette", JSON.stringify(LIGHT));
      await settle();
      assert.equal(timers.pending.size, 0);
      assert.equal(source.listeners.size, 0);
      assert.equal(source.onerror, null);
      assert.equal(env.eventSources.length, 1);
      assert.equal(openSources(env).length, 0);
      assert.equal(Object.hasOwn(globalThis, COPIES_KEY), false);
      assert.deepEqual(env.ids(), ["blueprint-css"]);
      assert.equal(env.localStorage.getItem(DEVICE_KEYS[0]), null);
      assert.equal(JSON.parse(env.localStorage.getItem(DEVICE_KEYS[2])).mode, "dark");
      unmount();
    });
  } finally {
    timers.restore();
  }
});

test("Unload never removes elements that another owner put under the same IDs", async () => {
  await withExtension({}, async (env, mod) => {
    loadWithApi(mod);
    env.eventSources[0].emit("palette", JSON.stringify(DARK));
    env.doc.getElementById(FALLBACK_ID).remove();
    const nodes = [FALLBACK_ID, UI_ID, MIRROR_ID].map((id) => env.addStyle(id, ".other {}"));
    mod.onunload();
    await settle();
    for (const node of nodes) assert.equal(env.doc.getElementById(node.id), node);
  });
});

test("A blocked bridge is recoverable and a failed start rolls back the partially loaded copy", async () => {
  await withExtension({}, async (env, mod) => {
    env.localStorage.setItem(DEVICE_KEYS[2], JSON.stringify(DARK));
    globalThis.EventSource = class { constructor() { throw Error("blocked"); } };
    const ui = loadWithApi(mod);
    assert.match(ui.status(), /using cached dark/);
    globalThis.EventSource = env.FakeEventSource;
    findAll(ui.component("omarchy-status")(), (n) => textOf(n) === "Retry" && n.type === "button")[0].props.onClick();
    assert.equal(openSources(env).length, 1);
    mod.onunload();

    const observe = env.FakeMutationObserver.prototype.observe;
    env.FakeMutationObserver.prototype.observe = function (target, options) {
      if (target === env.head) throw new Error("missing head");
      return observe.call(this, target, options);
    };
    assert.throws(() => loadWithApi(mod), /missing head/);
    assert.equal(Object.hasOwn(globalThis, COPIES_KEY), false);
    assert.deepEqual(env.ids(), ["blueprint-css"]);
    assert.equal(env.styles.size, 0);
    assert.equal(env.blueprintStyle.disabled, false);
    assert.ok(env.observers.every((o) => o.targets.length === 0));
  });
});

test("Ordinary reload preserves preferences, explicit cleanup removes only our keys and restores Roam Studio", async () => {
  await withExtension({}, async (env, mod) => {
    env.localStorage.setItem(DEVICE_KEYS[0], "false");
    env.localStorage.setItem(DEVICE_KEYS[1], "51015");
    env.localStorage.setItem(DEVICE_KEYS[2], JSON.stringify(DARK));
    env.localStorage.setItem("roam-omarchy-theme:unrelated", "keep");
    const theme = env.addStyle("roamstudio-theme", RS_THEME_A);
    const original = ":root { --rs-tag-color: light-dark(#123456, #654321); }";
    const settings = env.addStyle("roamstudio-settings", original);
    loadWithApi(mod);
    mod.onunload();
    const ui = loadWithApi(mod);
    assert.equal(ui.status(), "Paused on this device");
    ui.commands[0].callback();
    const source = env.eventSources[0];
    assert.equal(source.url, "http://127.0.0.1:51015/events");
    assert.equal(theme.disabled, true);
    assert.notEqual(settings.textContent, original);
    const late = source.listeners.get("palette")[0];
    assert.equal(clearButton(ui).content, "Clear local data");
    clearButton(ui).onClick();
    late({ currentTarget: source, data: JSON.stringify(LIGHT) });
    await settle();
    assert.match(ui.status(), /Local data cleared/);
    assert.equal(theme.disabled, false);
    assert.equal(settings.textContent, original);
    assert.deepEqual(env.ids(), ["blueprint-css", "roamstudio-theme", "roamstudio-settings"]);
    assert.equal(openSources(env).length, 0);
    assert.equal(env.localStorage.getItem("roam-omarchy-theme:unrelated"), "keep");
    for (const key of DEVICE_KEYS) assert.equal(env.localStorage.getItem(key), null);
    mod.onunload();
    loadWithApi(mod);
    assert.equal(openSources(env)[0].url, "http://127.0.0.1:47391/events");
    assert.equal(theme.disabled, false, "no palette to apply after reset");
  });
});

test("A cleanup error is visible, leaves sync paused and does not prevent removing the other keys", async () => {
  await withExtension({}, async (env, mod) => {
    const ui = loadWithApi(mod);
    env.eventSources[0].emit("palette", JSON.stringify(DARK));
    env.localStorage.setItem(DEVICE_KEYS[1], "51015");
    const remove = env.localStorage.removeItem;
    env.localStorage.removeItem = (key) => {
      if (key === DEVICE_KEYS[1]) throw new Error("denied");
      remove(key);
    };
    clearButton(ui).onClick();
    assert.match(ui.status(), /Could not clear/);
    assert.equal(env.localStorage.getItem(DEVICE_KEYS[2]), null);
    assert.equal(openSources(env).length, 0);
    env.localStorage.removeItem = remove;
    clearButton(ui).onClick();
    assert.match(ui.status(), /Local data cleared/);
    assert.equal(env.localStorage.getItem(DEVICE_KEYS[1]), null);
  });
});

test("Clearing from either copy stays paused through handoff and cancels reconnect", async () => {
  const env = createFakeEnv();
  const restore = installGlobals(env, { react: true });
  const copies = await loadTwoCopies();
  const timers = trackTimers();
  const warned = captureWarnings();
  try {
    const older = loadWithApi(copies.first.mod);
    loadWithApi(copies.second.mod);
    const source = openSources(env)[0];
    source.emit("palette", JSON.stringify(DARK));
    source.onerror();
    assert.equal(timers.pending.size, 1);
    clearButton(older).onClick();
    copies.second.mod.onunload();
    assert.equal(timers.pending.size, 0);
    assert.equal(openSources(env).length, 0);
    assert.match(older.status(), /Local data cleared/);
    assert.deepEqual(env.ids(), ["blueprint-css"]);
    copies.first.mod.onunload();
    assert.equal(Object.hasOwn(globalThis, COPIES_KEY), false);
  } finally {
    warned.restore();
    timers.restore();
    restore();
    copies.cleanup();
  }
});

test("Denied or late clipboard writes never start a success timer after uninstall", async () => {
  const timers = trackTimers();
  try {
    await withExtension({}, async (env, mod) => {
      const ui = loadWithApi(mod);
      const { tree, unmount } = mount(ui.component("omarchy-bridge-setup"));
      const copy = findAll(tree, (n) => n.type === "button" && textOf(n) === "Copy uninstall command")[0];
      env.navigator.clipboard.writeText = async () => { throw Error("denied"); };
      await copy.props.onClick();
      assert.equal(timers.pending.size, 0);
      let finish;
      env.navigator.clipboard.writeText = () => new Promise((resolve) => { finish = resolve; });
      const pending = copy.props.onClick();
      mod.onunload();
      finish();
      await pending;
      assert.equal(timers.pending.size, 0);
      unmount();
    });
  } finally {
    timers.restore();
  }
});

test("Only a reset in shared local storage pauses this tab, and unload unregisters the listener", async () => {
  const handlers = new Set();
  const previous = { addEventListener: globalThis.addEventListener, removeEventListener: globalThis.removeEventListener };
  globalThis.addEventListener = (type, handler) => { if (type === "storage") handlers.add(handler); };
  globalThis.removeEventListener = (type, handler) => { if (type === "storage") handlers.delete(handler); };
  try {
    await withExtension({}, async (env, mod) => {
      const ui = loadWithApi(mod);
      assert.equal(handlers.size, 1);
      const [storage] = handlers;
      const reset = { storageArea: env.localStorage, key: DEVICE_KEYS[2], newValue: null };
      storage({ ...reset, storageArea: {} });
      storage({ ...reset, key: "unrelated" });
      storage({ ...reset, newValue: JSON.stringify(DARK) });
      assert.equal(openSources(env).length, 1);
      storage(reset);
      assert.match(ui.status(), /Local data cleared/);
      assert.equal(openSources(env).length, 0);
      mod.onunload();
      assert.equal(handlers.size, 0);
    });
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});
