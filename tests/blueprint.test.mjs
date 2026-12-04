import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseStylesheet, tokenizeBlueprint } from "../src/blueprint.mjs";

const source = readFileSync(new URL("../src/themes/blueprint.css", import.meta.url), "utf8");
const palette = readFileSync(new URL("../src/palette.css", import.meta.url), "utf8");
const { css, report } = tokenizeBlueprint(source);
const rules = parseStylesheet(css);
const active = 'html[data-omarchy-active="true"]';
const gate = `:where(:not(${active}, ${active} *))`;
const darkMedia = "@media (prefers-color-scheme: dark)";
const media = rules.filter((node) => node.prelude === darkMedia);
const localDark = rules.filter((node) => node.prelude?.includes(active));

test("Blueprint source pin and reviewed palette inventory", () => {
  assert.throws(() => tokenizeBlueprint(source + "\n"), /Blueprint source changed/);
  const { roles, ...counts } = report;
  assert.deepEqual(counts, {
    replacements: 6684, preserved: 9, transparent: 298, filters: 14,
    variableReferences: 98, darkMedia: 193, darkRules: 1597, addedDarkRules: 1398,
  });
  const definedRoles = new Set([...palette.matchAll(/--omarchy-([\w-]+):/g)].map((match) => match[1]));
  for (const role of Object.keys(roles)) assert.ok(definedRoles.has(role), `Missing palette role ${role}`);
  assert.equal(definedRoles.has("content-filter"), true);
});

test("Blueprint recovers every original rule and declaration byte-for-byte", () => {
  let unwrapped = 0;
  function restore(list) {
    return list.map((node) => {
      if (node.raw !== undefined) return node.raw;
      if (localDark.includes(node)) return "";
      const prelude = node.prelude.replaceAll(gate, "");
      let body = node.children ? restore(node.children) : node.body;
      if (!node.children) {
        const fallback = /var\(--omarchy-[\w-]+, /g;
        let match;
        while ((match = fallback.exec(body))) {
          let depth = 1;
          const start = fallback.lastIndex;
          let end = start;
          while (depth && end < body.length) {
            if (body[end] === "(") depth++;
            if (body[end] === ")") depth--;
            end++;
          }
          assert.equal(depth, 0, `Unclosed fallback in ${node.prelude}`);
          body = body.slice(0, match.index) + body.slice(start, end - 1) + body.slice(end);
          fallback.lastIndex = match.index;
          unwrapped++;
        }
      }
      return `${node.before}${prelude}${node.after}{${body}}`;
    }).join("");
  }
  assert.equal(restore(rules) === source, true, "restored stylesheet differs from the vendor blob");
  assert.equal(unwrapped, report.replacements + report.filters + report.variableReferences);
});

test("Blueprint gates OS dark at zero specificity and restores auto-only rules for local dark", () => {
  const osRules = media.flatMap((node) => node.children.filter((child) => child.prelude));
  assert.equal(osRules.length, report.darkRules);
  for (const { prelude } of osRules) assert.ok(prelude.includes(gate), `Ungated rule ${prelude}`);
  assert.ok(osRules.some(({ prelude }) =>
    prelude === `:where(html:not(.bp3-light)) .rm-agent-picker-option${gate}::before, :where(html:not(.bp3-light)) .rm-agent-picker-item--group${gate}::before`));
  assert.equal(localDark.length, report.addedDarkRules);
  assert.ok(localDark.some(({ prelude }) => prelude === `:where(${active}.bp3-dark) .rm-agent-chat-tab.is-selected::after`));
  assert.ok(localDark.some(({ prelude }) => prelude === `:root:where(${active}.bp3-dark) .query-page-selections`));
  for (const selector of [".rm-agent-chat-progress[data-kind=error]", ".rm-agent-picker-menu.bp3-menu"]) {
    assert.ok(rules.some((node) => node.prelude === `.bp3-dark ${selector}`));
    assert.ok(!localDark.some((node) => node.prelude === `:where(${active}.bp3-dark) ${selector}`));
  }
  assert.ok(!localDark.some((node) => node.prelude === `html:where(${active}.bp3-dark)`
    && node.body.includes("--highlight-color:")), "html.bp3-dark covers the root highlight variables");
});

test("Blueprint maps agent controls, shadows, modal colors and Roam's dark references", () => {
  function declaration(selector, value, list = rules) {
    assert.ok(list.some((node) => node.prelude?.includes(selector) && node.body.includes(value)),
      `Expected ${value} in ${selector}`);
  }
  declaration(".bp3-dark .rm-agent-chat-send", "color: var(--omarchy-page, #ffffff)");
  declaration(".bp3-dark .rm-agent-chat-slot", "background-color: var(--omarchy-accent-fill, #106ba3)");
  declaration(".rm-agent-chat-history-search::placeholder",
    "light-dark(var(--omarchy-text-secondary, rgba(92, 112, 128, 0.6)), var(--omarchy-text-secondary, rgba(167, 182, 194, 0.6)))");
  declaration(".rm-agent-chat-history-list[data-more-below=true]::after",
    "linear-gradient(to bottom, transparent, light-dark(var(--omarchy-shadow, rgba(16, 22, 26, 0.14))");
  declaration(".rm-agent-run-card[data-state=failed]", "--rm-agent-run-glow: var(--omarchy-red-halo, rgba(219, 57, 57, 0.15))");
  declaration(".rm-agent-run-cards--topbar .rm-agent-run-card", "0 0 0 1px light-dark(var(--omarchy-border, rgba(16, 22, 26, 0.15)), var(--omarchy-border, rgba(16, 22, 26, 0.4)))");
  declaration(".rm-file-transfer", "--ft-icon: var(--omarchy-text-secondary, #a7b6c2)");
  declaration(".rm-import-modal", "--im-list-selected: var(--omarchy-active-surface, rgba(115, 134, 148, 0.3))");
  declaration(".rm-callout--example", "--_callout-bg: var(--omarchy-magenta-tint, rgba(189,173,255,0.1))", localDark);
  declaration(".roam-body .roam-app", "color: var(--omarchy-text, var(--dark-ff))", localDark);
  declaration(".rm-diagram-minimap", "filter: var(--omarchy-content-filter, invert(1) hue-rotate(-180deg))");
});
