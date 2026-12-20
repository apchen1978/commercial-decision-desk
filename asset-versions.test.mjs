// GitHub Pages serves this checkout directly. Keep content versions in the HTML
// so a new page pins every local module, including imports of cached modules.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const root = new URL(".", import.meta.url);
const read = file => readFileSync(new URL(file, root), "utf8").replaceAll("\r\n", "\n");
const version = file => file + "?v=" + createHash("sha256").update(read(file)).digest("hex").slice(0, 12);

function pinAssets(html) {
  const imports = {};
  function visit(source) {
    // All module specifiers in these static pages are relative to the site root.
    for (const [, file] of source.matchAll(/(?:from\s+|import\s*\(?\s*|src=)["'](\.\/[\w./-]+\.js)(?:\?v=[\w.-]+)?["']/g)) {
      if (imports[file]) continue;
      imports[file] = version(file);
      visit(read(file));
    }
  }
  visit(html);
  const map = JSON.stringify({imports}, null, 2);
  return html.replace(/<script type="importmap">[^]*?<\/script>\s*/, "")
    .replace('</head>', '<script type="importmap">' + map + '</script>\n</head>')
    .replace(/(src|href)="((?:\.\/)?[\w-]+\.(?:css|js))(?:\?v=[\w.-]+)?"/g,
      (_, attr, file) => attr + '="' + version(file) + '"');
}

for (const file of readdirSync(root).filter(name => name.endsWith(".html"))) {
  const html = read(file);
  const expected = pinAssets(html);
  if (process.argv.includes("--write")) {
    if (expected !== html) writeFileSync(new URL(file, root), expected);
  } else {
    test(file + " pins current local asset versions", () => {
      assert.match(html, /<script type="importmap">/);
      assert.equal(html, expected, "Run node asset-versions.test.mjs --write");
    });
  }
}
