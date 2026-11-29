const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const os = require("node:os");

function createFakeEnv({ userAgent = "Mozilla/5.0 (X11; Linux x86_64)", platform = "Linux x86_64", withBlueprint = true } = {}) {
  const attrs = new Map();
  const classes = new Set(["bp3-light"]);
  const styles = new Map();
  const headChildren = [];
  const blueprintStyle = withBlueprint
    ? { id: "blueprint-css", disabled: false, isConnected: true }
    : null;
  if (blueprintStyle) headChildren.push(blueprintStyle);

  const documentElement = {
    getAttribute: (name) => (attrs.has(name) ? attrs.get(name) : null),
    setAttribute: (name, value) => attrs.set(name, String(value)),
    removeAttribute: (name) => attrs.delete(name),
    classList: {
      contains: (token) => classes.has(token),
      toggle: (token, force) => {
        if (force) classes.add(token);
        else classes.delete(token);
        return classes.has(token);
      },
    },
    style: {
      getPropertyValue: (name) => styles.get(name)?.value ?? "",
      getPropertyPriority: (name) => styles.get(name)?.priority ?? "",
      setProperty: (name, value, priority = "") => styles.set(name, { value: String(value), priority }),
      removeProperty: (name) => styles.delete(name),
    },
  };

  const head = {
    appendChild: (node) => {
      node.isConnected = true;
      headChildren.push(node);
      return node;
    },
    querySelector: (selector) => {
      if (selector === "style#blueprint-css") return headChildren.find((n) => n.id === "blueprint-css") || null;
      return null;
    },
  };

  const doc = {
    documentElement,
    head,
    createElement: (tag) => {
      const el = {
        tagName: tag.toUpperCase(),
        id: "",
        textContent: "",
        isConnected: false,
        remove() {
          el.isConnected = false;
          const idx = headChildren.indexOf(el);
          if (idx >= 0) headChildren.splice(idx, 1);
        },
      };
      return el;
    },
    getElementById: (id) => headChildren.find((n) => n.id === id) || null,
  };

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
    emit(type, data) {
      for (const fn of this.listeners.get(type) || []) fn({ data });
    }
    close() {
      this.closed = true;
    }
  }

  class FakeMutationObserver {
    observe() {}
    disconnect() {}
  }

  return {
    attrs,
    classes,
    styles,
    headChildren,
    blueprintStyle,
    doc,
    localStorage,
    eventSources,
    FakeEventSource,
    FakeMutationObserver,
    navigator: { userAgent, platform },
  };
}

async function loadFreshExtensionModule() {
  const tplPath = path.resolve(__dirname, "..", "src", "extension.js.tpl");
  const template = fs.readFileSync(tplPath, "utf8");
  const rendered = template.replace('/*__OMARCHY_THEME_CSS__*/ ""', JSON.stringify("html[data-omarchy-active='true'] { color: var(--omarchy-foreground); }"));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "roam-omarchy-depot-"));
  const modPath = path.join(tmpDir, "extension.mjs");
  fs.writeFileSync(modPath, rendered, "utf8");
  const mod = (await import(pathToFileURL(modPath).href)).default;
  return { mod, cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }) };
}

function installGlobals(env) {
  const prev = {
    document: globalThis.document,
    localStorage: globalThis.localStorage,
    EventSource: globalThis.EventSource,
    MutationObserver: globalThis.MutationObserver,
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
    roamAlphaAPI: globalThis.roamAlphaAPI,
  };
  globalThis.document = env.doc;
  globalThis.localStorage = env.localStorage;
  globalThis.EventSource = env.FakeEventSource;
  globalThis.MutationObserver = env.FakeMutationObserver;
  Object.defineProperty(globalThis, "navigator", { value: env.navigator, configurable: true });
  globalThis.roamAlphaAPI = { platform: { isDesktop: true, isMobileApp: false, isIOS: false } };
  return () => {
    globalThis.document = prev.document;
    globalThis.localStorage = prev.localStorage;
    globalThis.EventSource = prev.EventSource;
    globalThis.MutationObserver = prev.MutationObserver;
    if (prev.navigator) Object.defineProperty(globalThis, "navigator", prev.navigator);
    globalThis.roamAlphaAPI = prev.roamAlphaAPI;
  };
}

test("Stays completely inert on non-Linux platforms (macOS/Windows/mobile)", async () => {
  const env = createFakeEnv({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)", platform: "MacIntel" });
  const restore = installGlobals(env);
  const { mod, cleanup } = await loadFreshExtensionModule();
  try {
    mod.onload({ extensionAPI: { ui: { commandPalette: { addCommand() {} } }, settings: { panel: { create() {} } } } });
    assert.equal(env.eventSources.length, 0);
    assert.equal(env.doc.getElementById("roam-omarchy-theme-css"), null);
    assert.equal(env.attrs.has("data-omarchy-active"), false);
    assert.equal(env.blueprintStyle.disabled, false);
    mod.onunload();
  } finally {
    restore();
    cleanup();
  }
});

test("Connects to 127.0.0.1 SSE bridge on Linux, injects CSS & palette live, suppresses Blueprint, toggles, and cleans up on unload", async () => {
  const env = createFakeEnv();
  const restore = installGlobals(env);
  const { mod, cleanup } = await loadFreshExtensionModule();
  try {
    const commands = [];
    const panels = [];
    mod.onload({
      extensionAPI: {
        ui: { commandPalette: { addCommand: (c) => commands.push(c) } },
        settings: { panel: { create: (p) => panels.push(p) } },
      },
    });

    assert.equal(env.eventSources.length, 1);
    assert.equal(env.eventSources[0].url, "http://127.0.0.1:47391/events");
    // Before first palette arrives, zero CSS is injected.
    assert.equal(env.doc.getElementById("roam-omarchy-theme-css"), null);
    assert.equal(env.blueprintStyle.disabled, false);

    // Invalid payload is ignored.
    env.eventSources[0].emit("palette", JSON.stringify({ version: 1, mode: "dark", colors: { background: "red", foreground: "#ffffff" } }));
    assert.equal(env.doc.getElementById("roam-omarchy-theme-css"), null);

    // Valid dark palette activates immediately.
    env.eventSources[0].emit("palette", JSON.stringify({
      version: 1,
      mode: "dark",
      colors: { background: "#222222", foreground: "#c2c2b0", accent: "#78824b" },
    }));
    assert.ok(env.doc.getElementById("roam-omarchy-theme-css"));
    assert.equal(env.attrs.get("data-omarchy-active"), "true");
    assert.equal(env.attrs.get("data-omarchy-mode"), "dark");
    assert.equal(env.classes.has("bp3-dark"), true);
    assert.equal(env.classes.has("bp3-light"), false);
    assert.equal(env.styles.get("--omarchy-background").value, "#222222");
    assert.equal(env.blueprintStyle.disabled, true);
    assert.ok(env.localStorage.getItem("roam-omarchy-theme:palette"));

    // Live switch to light palette updates without reload.
    env.eventSources[0].emit("palette", JSON.stringify({
      version: 1,
      mode: "light",
      colors: { background: "#eff1f5", foreground: "#4c4f69" },
    }));
    assert.equal(env.attrs.get("data-omarchy-mode"), "light");
    assert.equal(env.classes.has("bp3-light"), true);
    assert.equal(env.classes.has("bp3-dark"), false);
    assert.equal(env.styles.get("--omarchy-background").value, "#eff1f5");
    assert.equal(env.styles.has("--omarchy-accent"), false);

    // Toggle off via Command Palette removes injected style & restores Blueprint.
    assert.equal(commands.length, 1);
    commands[0].callback();
    assert.equal(env.doc.getElementById("roam-omarchy-theme-css"), null);
    assert.equal(env.attrs.has("data-omarchy-active"), false);
    assert.equal(env.blueprintStyle.disabled, false);
    assert.equal(env.eventSources[0].closed, true);

    // Toggle back on reconnects & restores cached palette immediately.
    commands[0].callback();
    assert.equal(env.eventSources.length, 2);
    assert.ok(env.doc.getElementById("roam-omarchy-theme-css"));
    assert.equal(env.attrs.get("data-omarchy-mode"), "light");

    // Unload closes EventSource and completely restores DOM.
    mod.onunload();
    assert.equal(env.eventSources[1].closed, true);
    assert.equal(env.doc.getElementById("roam-omarchy-theme-css"), null);
    assert.equal(env.attrs.has("data-omarchy-active"), false);
    assert.equal(env.styles.size, 0);
    assert.equal(env.blueprintStyle.disabled, false);
    assert.equal(panels.length, 1);
  } finally {
    restore();
    cleanup();
  }
});
