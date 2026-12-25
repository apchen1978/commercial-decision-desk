import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { payLine } from "./pay-line.js";
import { opportunity } from "./fixtures.js";
import { buildEconomicsBridge } from "./economics-bridge.js";

const total = buildEconomicsBridge(opportunity.economics).revenue, currency = opportunity.economics.currency;
const draw = (choice, zh = true) => payLine({ zh, total, currency, records: ["A", "B <b>"], choice });

test("the payment picture uses the sample's own revenue, and 30% of it", () => {
  for (const zh of [true, false]) {
    assert.match(draw(null, zh), new RegExp(`${currency} ${total.toLocaleString("en-US")}`));
    assert.match(draw(2, zh), new RegExp(`${currency} ${(total * 0.3).toLocaleString("en-US")}`));
  }
});
test("each reply has its own state, and only the unanswered one says the papers clash", () => {
  assert.deepEqual([null, 0, 1, 2].map((c) => draw(c).match(/data-state="(\w+)"/)[1]), ["none", "late", "write", "part"]);
});
test("records are escaped", () => assert.ok(!draw(null).includes("B <b>")));
test("the stylesheet cannot bring back what the page hides, such as the sample question on the blank form", () => {
  assert.match(readFileSync(new URL("./desk.css", import.meta.url), "utf8"), /\[hidden\]\{display:none!important\}/);
});
