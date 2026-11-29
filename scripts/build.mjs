import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tokenizeBlueprint } from "../src/blueprint.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PLACEHOLDER = '/*__OMARCHY_THEME_CSS__*/ ""';

try {
  const [blueprint, paletteCss, template] = await Promise.all([
    readFile(join(root, "src", "themes", "blueprint.css"), "utf8"),
    readFile(join(root, "src", "palette.css"), "utf8"),
    readFile(join(root, "src", "extension.js.tpl"), "utf8"),
  ]);

  if (!template.includes(PLACEHOLDER)) {
    throw new Error("Missing CSS placeholder in src/extension.js.tpl");
  }

  const { css, report } = tokenizeBlueprint(blueprint);
  const combinedCss = `${css}\n\n/* Local Omarchy palette roles */\n${paletteCss}\n`;
  const renderedJs = template.replace(PLACEHOLDER, JSON.stringify(combinedCss));

  await writeFile(join(root, "extension.js"), renderedJs, "utf8");
  console.log(
    `Built extension.js (${report.replacements} color fallbacks, ${report.darkMedia} gated OS-dark branches).`,
  );
} catch (error) {
  console.error(`Build failed: ${error.message}`);
  process.exitCode = 1;
}
