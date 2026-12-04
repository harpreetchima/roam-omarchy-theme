const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ROOT = path.resolve(__dirname, "..");
const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);

const DARK = {
  mode: "dark",
  colors: {
    background: "#1a1b26",
    foreground: "#a9b1d6",
    accent: "#7aa2f7",
    red: "#f7768e",
    green: "#9ece6a",
    blue: "#7aa2f7",
    bright_red: "#ff7a93",
    selection_background: "#33467c",
    selection_foreground: "#c0caf5",
  },
};
const LIGHT = { mode: "light", colors: { background: "#faf4ed", foreground: "#575279", accent: "#56949f", red: "#b4637a" } };

// A synthetic stylesheet shaped like a compiled Roam Studio theme.
const SHEET = `/* theme: "color: red" in a comment stays */
html:root { color-scheme: light dark !important; }
:root {
  --rs-main-background: light-dark(#ffffff, #202020);
  --rs-accent: light-dark(#2b67c6, #639af8);
  --rs-text-muted: light-dark(#8c959f, #6e7681);
  --rs-font-family: "Inter", Tan, sans-serif;
  --rs-shadow-rgb: 31, 35, 40;
  --rs-tint-hsl: 212, 92%, 45%;
  --rs-radius: 6px;
}
html.roamstudio-minimal-dark-black { --rs-main-background: light-dark(#ffffff, #000000); }
html[data-roam-color-theme="sepia"] { --rs-main-background: light-dark(#f4ecd8, #202020); }
body { color: light-dark(#1f2328, #e6edf3); background-color: var(--rs-main-background); }
.rm-title { color: red; font-family: Red Hat Display, Gold; grid-area: tan; content: "white #fff"; }
.chip { color: #ffffff; background: #6e7781; border-radius: 9999px; padding: 1px 6px; }
.rm-bullet__inner { background-color: var(--rs-accent); width: 5px; }
.hint { color: var(--rs-text-muted); }
.icon { background-image: url("data:image/svg+xml,%3Csvg fill='%23ff0000'%3E"), url(#mask); mask: url(#ffffff); }
.rm-block::selection { background: rgba(43, 103, 198, 0.3); color: #1f2328; }
@supports (backdrop-filter: blur(4px)) { .bp3-overlay { background: rgb(255 255 255 / 60%); } }
@media screen and (prefers-color-scheme: dark) { .rm-spacer { border-top: 1px solid hsl(0 0% 20%); } }
@media (prefers-color-scheme: light) { .rm-spacer { border-top: 1px solid #d0d7de; } }
@keyframes pulse { from { box-shadow: 0 0 0 0 rgba(43, 103, 198, 0.5); } to { box-shadow: 0 0 0 6px transparent; } }
@font-face { font-family: "Gray"; src: url(gray.woff2); }
`;

function skeleton(css) {
  return css
    .replace(/@media screen and \((?:prefers-color-scheme: (?:dark|light)|min-width: 0px|max-width: -1px)\)/g, "@media screen and Q")
    .replace(/@media (?:\(prefers-color-scheme: (?:dark|light)\)|not all|all)(?= \{)/g, "@media M")
    .replace(/#[0-9a-f]{3,8}\b|rgba?\([^()]*\)|hsl\([^()]*\)|\bred\b/gi, "C")
    .replace(/--rs-shadow-rgb: [^;]+;/, "--rs-shadow-rgb: T;")
    .replace(/--rs-tint-hsl: [^;]+;/, "--rs-tint-hsl: T;");
}

function render(rs, palette, { classes = [], attrs = {} } = {}) {
  const compiled = rs.compileStylesheet(SHEET);
  const state = rs.rootState(compiled, classes, (name) => attrs[name] ?? null);
  const anchors = rs.themeAnchors(compiled, { classes: state.classes, attrs: state.attrs });
  return { compiled, state, anchors, css: rs.renderStylesheet(compiled, { palette, anchors }) };
}

const grab = (css, re) => {
  const m = css.match(re);
  assert.ok(m, `missing ${re}`);
  return m[1].trim();
};

test("parses and serializes CSS colors", async () => {
  const rs = await load("src/roamstudio.mjs");
  const hex = (text) => rs.formatColor(rs.parseColor(text));
  assert.equal(hex("#abc"), "#aabbcc");
  assert.equal(hex("#AABBCC"), "#aabbcc");
  assert.equal(hex("rgb(255, 0, 0)"), "#ff0000");
  assert.equal(hex("rgb(255 0 0 / 50%)"), "rgba(255, 0, 0, 0.5)");
  assert.equal(hex("#ff000080"), "rgba(255, 0, 0, 0.502)");
  assert.equal(hex("hsl(120 100% 25%)"), "#008000");
  assert.equal(hex("rebeccapurple"), "#663399");
  assert.equal(hex("oklch(62.8% 0.2577 29.23)"), "#ff0000");
  assert.equal(rs.parseColor("var(--x)"), null);
  assert.equal(rs.parseColor("Inter"), null);
  assert.ok(Math.abs(rs.contrast(rs.parseColor("#fff"), rs.parseColor("#000")) - 21) < 1e-9);
});

test("changes only color values: selectors, !important, fonts, sizes, strings, urls and comments are byte-identical", async () => {
  const rs = await load("src/roamstudio.mjs");
  for (const palette of [DARK, LIGHT]) {
    const { css } = render(rs, palette);
    assert.equal(skeleton(css), skeleton(SHEET), `${palette.mode}: only colors differ`);
    for (const fragment of [
      '/* theme: "color: red" in a comment stays */',
      "html:root { color-scheme: light dark !important; }",
      '--rs-font-family: "Inter", Tan, sans-serif;',
      "--rs-radius: 6px;",
      "font-family: Red Hat Display, Gold; grid-area: tan; content: \"white #fff\";",
      "border-radius: 9999px; padding: 1px 6px;",
      `url("data:image/svg+xml,%3Csvg fill='%23ff0000'%3E"), url(#mask); mask: url(#ffffff);`,
      "@supports (backdrop-filter: blur(4px))",
      '@font-face { font-family: "Gray"; src: url(gray.woff2); }',
      "box-shadow: 0 0 0 6px transparent;",
      "background-color: var(--rs-accent); width: 5px;",
    ]) {
      assert.ok(css.includes(fragment), `${palette.mode}: keeps ${fragment}`);
    }
    // Named colors are recolored only where they are colors.
    assert.doesNotMatch(css, /\.rm-title \{ color: red;/);
    // Tuple tokens keep their tuple format.
    assert.match(css, /--rs-shadow-rgb: \d{1,3}, \d{1,3}, \d{1,3};/);
    assert.match(css, /--rs-tint-hsl: \d{1,3}, \d{1,3}%, \d{1,3}%;/);
  }
});

test("anchors the page background, body text and accent exactly on the Omarchy palette", async () => {
  const rs = await load("src/roamstudio.mjs");
  const dark = render(rs, DARK).css;
  assert.equal(grab(dark, /--rs-main-background: light-dark\([^,]+,([^)]+)\)/), "#1a1b26");
  assert.equal(grab(dark, /body \{ color: light-dark\([^,]+,([^)]+)\)/), "#a9b1d6");
  assert.equal(grab(dark, /--rs-accent: light-dark\([^,]+,([^)]+)\)/), "#7aa2f7");
  const light = render(rs, LIGHT).css;
  assert.equal(grab(light, /--rs-main-background: light-dark\(([^,]+),/), "#faf4ed");
  assert.equal(grab(light, /body \{ color: light-dark\(([^,]+),/), "#575279");
  assert.equal(grab(light, /--rs-accent: light-dark\(([^,]+),/), "#56949f");
  // ::selection uses the palette's selection colors.
  assert.match(dark, /::selection \{ background: rgba\(51, 70, 124, 0\.3\); color: #c0caf5;/);
});

test("follows the Omarchy mode, not the OS: prefers-color-scheme branches are switched", async () => {
  const rs = await load("src/roamstudio.mjs");
  const dark = render(rs, DARK).css;
  assert.match(dark, /@media screen and \(min-width: 0px\) \{ \.rm-spacer/);
  assert.match(dark, /@media not all \{ \.rm-spacer/);
  const light = render(rs, LIGHT).css;
  assert.match(light, /@media screen and \(max-width: -1px\) \{ \.rm-spacer/);
  assert.match(light, /@media all \{ \.rm-spacer/);
});

test("option classes and root attributes re-anchor the transfer; mode classes do not", async () => {
  const rs = await load("src/roamstudio.mjs");
  const compiled = rs.compileStylesheet(SHEET);
  const plain = rs.rootState(compiled, ["bp3-dark", "rm-unrelated"], () => null);
  const black = rs.rootState(compiled, ["bp3-light", "roamstudio-minimal-dark-black"], () => null);
  const sepia = rs.rootState(compiled, [], (name) => ({ "data-roam-color-theme": "sepia", style: "--x: 1", class: "a" })[name] ?? null);
  assert.deepEqual(plain.classes, []);
  assert.deepEqual(black.classes, ["roamstudio-minimal-dark-black"]);
  assert.deepEqual(sepia.attrs, { "data-roam-color-theme": "sepia" });
  assert.equal(new Set([plain.key, black.key, sepia.key]).size, 3);

  // With Minimal's "black" dark scheme, its #000000 background is the page background.
  const css = render(rs, DARK, { classes: ["roamstudio-minimal-dark-black"] }).css;
  assert.equal(grab(css, /roamstudio-minimal-dark-black \{ --rs-main-background: light-dark\([^,]+,([^)]+)\)/), "#1a1b26");
  const sepiaCss = render(rs, LIGHT, { attrs: { "data-roam-color-theme": "sepia" } }).css;
  assert.equal(grab(sepiaCss, /sepia"\] \{ --rs-main-background: light-dark\(([^,]+),/), "#faf4ed");
});

test("keeps text readable: page text and text/background pairs meet min(4.5, source, Omarchy) contrast", async () => {
  const rs = await load("src/roamstudio.mjs");
  for (const palette of [DARK, LIGHT]) {
    const { css } = render(rs, palette);
    const bg = rs.parseColor(palette.colors.background);
    const cap = rs.contrast(bg, rs.parseColor(palette.colors.foreground));
    const over = (c, b) => ({ r: c.r * c.a + b.r * (1 - c.a), g: c.g * c.a + b.g * (1 - c.a), b: c.b * c.a + b.b * (1 - c.a), a: 1 });
    const side = palette.mode === "dark" ? 1 : 0;

    // Muted text token (source contrast ~3:1 in light) never gets weaker than the source.
    const muted = rs.parseColor(grab(css, /--rs-text-muted: light-dark\(([^)]+)\)/).split(",")[side]);
    const srcMuted = rs.parseColor(["#8c959f", "#6e7681"][side]);
    const srcBg = rs.parseColor(["#ffffff", "#202020"][side]);
    const need = Math.min(4.5, rs.contrast(srcMuted, srcBg), cap);
    assert.ok(rs.contrast(over(muted, bg), bg) >= need - 0.02, `${palette.mode}: muted text`);

    // White text on a gray chip stays readable.
    const chip = css.match(/\.chip \{ color: ([^;]+); background: ([^;]+);/);
    const fill = over(rs.parseColor(chip[2]), bg);
    const chipNeed = Math.min(4.5, rs.contrast(rs.parseColor("#ffffff"), rs.parseColor("#6e7781")), cap);
    assert.ok(rs.contrast(over(rs.parseColor(chip[1]), fill), fill) >= chipNeed - 0.02, `${palette.mode}: chip text`);
  }
});

test("the build inlines the module as a private namespace and fills every placeholder", async () => {
  const { inlineModule, renderExtension, CSS_PLACEHOLDER, ROAMSTUDIO_PLACEHOLDER, REF_PLACEHOLDER } = await load("scripts/render.mjs");
  const ns = Function(`"use strict"; return ${inlineModule("const hidden = 2;\nexport function twice(x) { return x * hidden; }\nexport const NAME = 'x$&y';\n")};`)();
  assert.deepEqual(Object.keys(ns).sort(), ["NAME", "twice"]);
  assert.equal(ns.twice(4), 8);
  assert.equal(ns.NAME, "x$&y");
  assert.equal(Object.isFrozen(ns), true);
  assert.throws(() => inlineModule('import x from "y";\nexport const a = 1;\n'));

  const template = fs.readFileSync(path.join(ROOT, "src", "extension.js.tpl"), "utf8");
  const source = fs.readFileSync(path.join(ROOT, "src", "roamstudio.mjs"), "utf8");
  const out = renderExtension(template, { themeCss: "a { b: '$&' }", roamStudioSource: source });
  assert.equal(out.includes(CSS_PLACEHOLDER), false);
  assert.equal(out.includes(ROAMSTUDIO_PLACEHOLDER), false);
  assert.equal(out.includes(REF_PLACEHOLDER), false);
  assert.ok(out.includes('const RELEASE_REF = "main";'));
  assert.ok(renderExtension(template, { themeCss: "", roamStudioSource: source, releaseRef: "v2.0.1" }).includes('const RELEASE_REF = "v2.0.1";'));
  assert.ok(out.includes(JSON.stringify("a { b: '$&' }")));
  assert.throws(() => renderExtension("no placeholders", { themeCss: "", roamStudioSource: source }));
});

/* ------------------------------------------------------------ edge cases */

const renderOne = (rs, css, palette = DARK) => {
  const compiled = rs.compileStylesheet(css);
  return rs.renderStylesheet(compiled, { palette, anchors: rs.themeAnchors(compiled, {}) });
};

test("scanner: exact output for identifiers, escaped urls, comments and token consumers", async () => {
  const rs = await load("src/roamstudio.mjs");
  const cases = [
    // A font token named like a color stays a font; a color token named the same is a color.
    [
      ":root { --rs-font-family: Tan; --rs-accent: tan; }\nbody { font-family: var(--rs-font-family); color: var(--rs-accent); }",
      ":root { --rs-font-family: Tan; --rs-accent: #7aa2f7; }\nbody { font-family: var(--rs-font-family); color: var(--rs-accent); }",
    ],
    // Custom properties are classified by what consumes them.
    [
      ":root { --x-name: Gold; --x-ring: gold; --x-font: Gold; }\n.a { grid-area: var(--x-name); border-color: var(--x-ring); font: 12px var(--x-font); }",
      ":root { --x-name: Gold; --x-ring: #b4cdff; --x-font: Gold; }\n.a { grid-area: var(--x-name); border-color: var(--x-ring); font: 12px var(--x-font); }",
    ],
    // An unquoted url() with escapes is one opaque token.
    [
      ".icon { background: url(foo\\)bar\\#fff.svg) no-repeat; color: #ff0000; }",
      ".icon { background: url(foo\\)bar\\#fff.svg) no-repeat; color: #ff91a3; }",
    ],
    // A comment before @media keeps its terminator.
    [
      "/* @source */ @media (prefers-color-scheme: dark) { .a { color: #ff0000; } }",
      "/* @source */ @media all { .a { color: #ff91a3; } }",
    ],
    // A comma inside a comment is not an argument separator.
    [".a { color: light-dark(#111111 /* a, b */, #eeeeee); }", ".a { color: light-dark(#1a1b26 /* a, b */, #a9b1d6); }"],
    // Comments inside rgb() are ignored when parsing.
    [":root { --rs-text: rgb(255 /* r */ 0 0); }\n.a { color: var(--rs-text); }", ":root { --rs-text: #ff91a3; }\n.a { color: var(--rs-text); }"],
  ];
  for (const [input, expected] of cases) assert.equal(renderOne(rs, input), expected);
  assert.equal(renderOne(rs, ".a { color: #ff0000; }"), ".a { color: #ff91a3; }", "same color as the commented rgb()");
});

test("documented limits: calc() in color functions and rgba(var(--channels)) at the use site are left as is", async () => {
  const rs = await load("src/roamstudio.mjs");
  const out = renderOne(rs, ":root { --rs-shadow-rgb: 31, 35, 40; }\n.a { box-shadow: 0 0 2px rgba(var(--rs-shadow-rgb), 0.5); color: rgb(calc(10 + 20) 0 0); }");
  // The channel token itself is recolored; its uses and calc() colors are untouched.
  assert.match(out, /^:root \{ --rs-shadow-rgb: \d{1,3}, \d{1,3}, \d{1,3}; \}/);
  assert.ok(out.endsWith("\n.a { box-shadow: 0 0 2px rgba(var(--rs-shadow-rgb), 0.5); color: rgb(calc(10 + 20) 0 0); }"));
  assert.equal(rs.parseColor("rgb(calc(10 + 20) 0 0)"), null);
});

test("color syntax: hue units, color-mix() alpha and commented functions", async () => {
  const rs = await load("src/roamstudio.mjs");
  const hex = (text) => rs.formatColor(rs.parseColor(text));
  for (const hue of ["180", "180deg", "200grad", "3.14159265rad", "0.5turn"]) {
    assert.equal(hex(`hsl(${hue} 100% 50%)`), "#00ffff", hue);
  }
  assert.equal(hex("hsl(100grad 100% 50%)"), hex("hsl(90deg 100% 50%)"), "grad is not read as rad");
  assert.equal(hex("rgb(255 /* red */ 0 /* green */ 0)"), "#ff0000");
  assert.equal(hex("rgb(/* lead */ 255, 0, 0)"), "#ff0000");

  const mix = (text) => rs.resolveColor(text, "dark", new Map());
  const near = (actual, expected, label) => {
    for (const k of ["r", "g", "b", "a"]) assert.ok(Math.abs(actual[k] - expected[k]) < 1e-6, `${label}: ${k} ${actual[k]} vs ${expected[k]}`);
  };
  // CSS Color 5: premultiplied alpha, and weights summing under 100% scale alpha.
  near(mix("color-mix(in oklab, red 20%, transparent 20%)"), { r: 1, g: 0, b: 0, a: 0.2 }, "sub-100% weights");
  near(mix("color-mix(in srgb, red, transparent)"), { r: 1, g: 0, b: 0, a: 0.5 }, "transparent keeps the hue");
  near(mix("color-mix(in srgb, red 30%, blue)"), { r: 0.3, g: 0, b: 0.7, a: 1 }, "one weight given");
  near(mix("color-mix(in srgb, rgb(255 0 0 / 50%) 50%, rgb(0 0 255) 50%)"), { r: 1 / 3, g: 0, b: 2 / 3, a: 0.75 }, "premultiplied");
});

test("media queries: negation, lists and compound queries evaluate per Omarchy mode", async () => {
  const rs = await load("src/roamstudio.mjs");
  const cases = [
    ["not (prefers-color-scheme: dark)", true, false],
    ["(prefers-color-scheme: dark), print", false, true],
    ["screen and (prefers-color-scheme: light)", true, false],
    ["not screen and (prefers-color-scheme: dark)", true, false],
    ["print and (prefers-color-scheme: dark)", false, false],
    ["(min-width: 600px) and (prefers-color-scheme: dark)", false, null],
    ["(prefers-color-scheme: dark) or (min-width: 600px)", null, true],
  ];
  for (const [query, light, dark] of cases) {
    assert.equal(rs.evaluateMedia(query, "light"), light, `${query} (light)`);
    assert.equal(rs.evaluateMedia(query, "dark"), dark, `${query} (dark)`);
  }
  const css = "@media (min-width: 600px) and (prefers-color-scheme: dark) { .a { width: 1px; } }\n@media not (prefers-color-scheme: dark), print { .b { width: 2px; } }";
  const compiled = rs.compileStylesheet(css);
  const anchors = rs.themeAnchors(compiled, {});
  assert.equal(
    rs.renderStylesheet(compiled, { palette: DARK, anchors }),
    "@media (min-width: 600px) and (min-width: 0px) { .a { width: 1px; } }\n@media not (min-width: 0px), print { .b { width: 2px; } }",
  );
  assert.equal(
    rs.renderStylesheet(compiled, { palette: LIGHT, anchors }),
    "@media (min-width: 600px) and (max-width: -1px) { .a { width: 1px; } }\n@media not (max-width: -1px), print { .b { width: 2px; } }",
  );
});

test("root tokens: inactive @supports, @layer order, unlayered precedence and !important reversal", async () => {
  const rs = await load("src/roamstudio.mjs");
  const value = (css, options = {}) => rs.rootDeclarations(rs.compileStylesheet(css), { mode: "light", ...options }).vars.get("--a")?.value;
  const supports = ":root { --a: #ffffff; } @supports (display: nonsense) { :root { --a: #000000; } }";
  assert.equal(value(supports), "#ffffff", "unknown @supports is skipped");
  assert.equal(value(supports, { supports: () => false }), "#ffffff", "inactive @supports is skipped");
  assert.equal(value(supports, { supports: () => true }), "#000000", "confirmed @supports counts");
  assert.equal(value(":root { --a: #ffffff; } @layer base { :root { --a: #000000; } }"), "#ffffff", "unlayered beats layered");
  assert.equal(value("@layer a, b; @layer b { :root { --a: #111111; } } @layer a { :root { --a: #222222; } }"), "#111111", "later layer wins");
  assert.equal(value("@layer base { :root { --a: #000000 !important; } } :root { --a: #ffffff !important; }"), "#000000", "!important reverses layers");
  const media = "@media not (prefers-color-scheme: dark) { :root { --a: #eeeeee; } }";
  assert.equal(value(media), "#eeeeee");
  assert.equal(value(media, { mode: "dark" }), undefined);
  // Anchors honor the same rules: a lower-priority layer does not move the page background.
  const anchors = rs.themeAnchors(rs.compileStylesheet(":root { --rs-main-background: light-dark(#ffffff, #101010); } @layer x { :root { --rs-main-background: light-dark(#ff0000, #ff0000); } }"), {});
  assert.equal(rs.formatColor(rs.labToRgb(anchors.dark.bg)), "#101010");
});

// Shaped like Roam Studio's Minimal theme: tags and dates take their text and fill
// from tokens that Roam Studio's settings override.
const MINIMAL_SHAPE = `:root {
  --rs-main-background: light-dark(#ffffff, #191919);
  --rs-accent: light-dark(#2383e2, #529cca);
  --rs-tag-color: var(--rs-accent);
  --rs-tag-background: light-dark(#e9f2fc, #1f2a36);
  --rs-date-color: light-dark(#37352f, #d4d4d4);
  --rs-date-background: light-dark(#f1f1ef, #2f2f2f);
}
body { color: light-dark(#37352f, #d4d4d4); background: var(--rs-main-background); }
.rm-page-ref--tag { color: var(--rs-tag-color, var(--rs-accent)); background-color: var(--rs-tag-background, transparent); border-radius: 4px; }
.rm-date-chip { color: var(--rs-date-color); background-color: var(--rs-date-background); }
`;
// Tag and date: pink-900 text on a cyan-300 fill (light), pink-100 on cyan-700 (dark).
const PINK_CYAN = `:root:root {
  --rs-tag-color: light-dark(#831843, #fce7f3);
  --rs-tag-background: light-dark(#67e8f9, #0e7490);
  --rs-date-color: light-dark(#831843, #fce7f3);
  --rs-date-background: light-dark(#67e8f9, #0e7490);
  --rs-font-size: 17px;
}
`;
const TOKYO_NIGHT = {"mode":"dark","colors":{"accent":"#7aa2f7","background":"#1a1b26","blue":"#7aa2f7","bright_blue":"#7da6ff","bright_cyan":"#0db9d7","bright_foreground":"#c0caf5","bright_green":"#b9f27c","bright_magenta":"#bb9af7","bright_red":"#ff7a93","bright_yellow":"#ff9e64","brown":"#75493d","cyan":"#449dab","dark_background":"#13141c","dark_foreground":"#565f89","darker_background":"#0e0e14","foreground":"#a9b1d6","green":"#9ece6a","light_foreground":"#b4bee6","lighter_background":"#24283b","magenta":"#ad8ee6","muted":"#414868","orange":"#eb927b","red":"#f7768e","selection_background":"#292e42","selection_foreground":"#c0caf5","yellow":"#e0af68"}};
const LATTE = {"mode":"light","colors":{"accent":"#1e66f5","background":"#eff1f5","blue":"#1e66f5","bright_blue":"#1e66f5","bright_cyan":"#179299","bright_foreground":"#4c4f69","bright_green":"#40a02b","bright_magenta":"#ea76cb","bright_red":"#d20f39","bright_yellow":"#df8e1d","brown":"#6c2715","cyan":"#179299","dark_background":"#e3e4e8","dark_foreground":"#9ca0b0","darker_background":"#d7d8dc","foreground":"#4c4f69","green":"#40a02b","light_foreground":"#5c5f77","lighter_background":"#dce0e8","magenta":"#ea76cb","muted":"#acb0be","orange":"#d84e2b","red":"#d20f39","selection_background":"#ccd0da","selection_foreground":"#4c4f69","yellow":"#df8e1d"}};

test("custom tag and date colors from Roam Studio settings are guarded as text/fill pairs", async () => {
  const rs = await load("src/roamstudio.mjs");
  const sheets = [rs.compileStylesheet(MINIMAL_SHAPE), rs.compileStylesheet(PINK_CYAN)];
  const anchors = rs.themeAnchors(sheets, {});
  const pairOf = (compiled, mode, selector) => {
    const vars = rs.rootDeclarations(compiled, { mode }).vars;
    const rule = compiled[0].pairs.find((r) => r.selector.trim() === selector);
    assert.ok(rule, selector);
    const at = (d) => rs.resolveColor(compiled[0].source.slice(d.start, d.end), mode, vars);
    return rs.contrast(at(rule.fg), at(rule.bg));
  };
  // Roam Studio itself: 4.56:1 in dark mode, 6.66:1 in light mode.
  assert.equal(pairOf(sheets, "dark", ".rm-page-ref--tag").toFixed(2), "4.56");
  assert.equal(pairOf(sheets, "light", ".rm-page-ref--tag").toFixed(2), "6.66");

  for (const palette of [TOKYO_NIGHT, LATTE]) {
    const out = rs.renderSheets(sheets, { palette, anchors }).map((css) => rs.compileStylesheet(css));
    // Settings keep their non-color tokens.
    assert.match(out[1].source, /--rs-font-size: 17px;/);
    const cap = rs.contrast(rs.parseColor(palette.colors.background), rs.parseColor(palette.colors.foreground));
    for (const selector of [".rm-page-ref--tag", ".rm-date-chip"]) {
      const source = pairOf(sheets, palette.mode, selector);
      const got = pairOf(out, palette.mode, selector);
      const need = Math.min(4.5, source, cap);
      assert.ok(got >= need - 0.02, `${palette.mode} ${selector}: ${got.toFixed(2)} < ${need.toFixed(2)}`);
    }
  }
});
