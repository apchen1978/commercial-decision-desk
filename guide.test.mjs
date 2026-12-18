import { readFileSync } from "node:fs";
// The first-visit guide: both languages say the same things, every recommendation is explained
// with the page's own words, and what a first-time visitor sees stays readable.
import { DECISION_STATES, evaluateDecision } from "./decision-engine.js";
import { opportunity } from "./fixtures.js";
import { stateLabels, t } from "./i18n.js";
import { GUIDE_COPY, GUIDE_STATES } from "./guide-copy.js";

let pass = 0;
const fails = [];
const check = (ok, name) => (ok ? pass++ : fails.push(name));

const keys = Object.keys(GUIDE_COPY["zh-TW"]).sort().join();
check(Object.keys(GUIDE_COPY.en).sort().join() === keys, "zh and en carry the same fields");
check([...GUIDE_STATES].sort().join() === [...DECISION_STATES].sort().join(), "the guide covers every recommendation the engine can give");
const sample = evaluateDecision(opportunity).recommended;
check(sample === "ESCALATE", "the demo deal still lands on ESCALATE, as the guide says");

for (const lang of ["zh-TW", "en"]) {
  const g = GUIDE_COPY[lang];
  const labels = stateLabels(lang);
  check(g.steps.length === 4, `${lang}: four reading steps`);
  check(GUIDE_STATES.every((s) => typeof g.means[s] === "string" && g.means[s].length > 0), `${lang}: every recommendation has a meaning`);
  check(GUIDE_STATES.every((s) => labels[s] && !/_/.test(labels[s])), `${lang}: the guide shows the page's state words, never engine codes`);
  check(g.means[sample].includes(lang === "en" ? "this demo" : "這筆示範"), `${lang}: the sample's recommendation is marked as this demo's`);
  check(g.go === t("answer.cta", lang), `${lang}: the guide's main button reads like the page's own button`);
  check(g.steps[1].includes(t("answer.cta", lang).replace(/\s*→$/, "")), `${lang}: step 2 names the button the reader will press`);
  const firstBlocks = [t("room.actionsTitle", lang), t("room.negotiationTitle", lang), t("room.flipTitle", lang)].map((x) => x.replace(/（.*$|\s*\(.*$/, "").toLowerCase());
  check(firstBlocks.every((name) => g.steps[2].toLowerCase().includes(name)), `${lang}: step 3 names the first evidence blocks as the page titles them`);
  check(lang === "en" ? /does not search the web/.test(g.demo) && /sends no email/.test(g.demo) : /不會上網查資料/.test(g.demo) && /不會寄出任何信/.test(g.demo), `${lang}: says the page does not search the web or send mail`);
  check(g.open.length <= 40, `${lang}: the reopen button stays short`);
  if (lang === "zh-TW") check(!/[A-Za-z]{3,}/.test([g.title, g.answer, ...g.steps, g.labelsTitle, ...Object.values(g.means), g.unknownNote, g.demo].join(" ").replace(/USD/g, "")), "zh: the guide itself has no English words");
}

// Same conclusion everywhere: the hero, the state chip and the guide say "not yet, the decision-maker decides".
check(t("answer.headline", "zh-TW").startsWith("先別承諾") && t("state.escalate", "zh-TW").startsWith("先別承諾"), "zh: hero and ESCALATE label use the same words");
check(t("state.escalate", "en").startsWith("Not yet"), "en: ESCALATE label starts with Not yet");
check(!/需要進一步判斷|先升級判斷|暫不承諾|先把判斷升級/.test(readFileSync(new URL("./i18n.js", import.meta.url), "utf8")), "zh: the old second wording for the same conclusion is gone");

// What a first-time visitor sees on the page.
const page = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");
check(/<dialog class="guide" id="guide"/.test(page) && /id="guide-open"/.test(page), "the page has the guide and its reopen button");
check(/sessionStorage\.setItem\("cdd-guide-seen"/.test(app) && /get\("guide"\) === "0"/.test(app), "the guide opens once per visit and ?guide=0 turns it off");
check(!page.includes("#three-questions") && !app.includes("#three-questions") && app.includes("#commercial-decision-desk"), "back link lands on this work's card on the portfolio");
check(/<div class="import-entry" hidden>/.test(page), "the developer-only proposal JSON import is not shown");
check(/id="btn-export-ledger"[^>]*hidden/.test(page) && !app.includes('"MD · TXT · JSON"'), "the JSON snapshot export is not offered");
check(/a\[href="#mode-sample"\]/.test(app) && /preventDefault/.test(app), "the 'see how this deal gets negotiated' links work even when the address already ends in #mode-sample");
const room = page.slice(page.indexOf('id="evidence-room"'), page.indexOf('id="room-more"'));
const firstRooms = [...room.matchAll(/<details class="room" id="(room-[a-z]+)"/g)].map((m) => m[1]);
check(firstRooms.join() === "room-actions,room-negotiation,room-flip,room-export", `the evidence room shows 4 blocks first (saw ${firstRooms.join()})`);
check(/html:lang\(zh-Hant\) #mode-screen \.mode-card\.mode-primary::before/.test(page), "zh: the start-card labels read in Chinese");

if (fails.length) { console.error("Guide test FAIL:\n- " + fails.join("\n- ")); process.exit(1); }
console.log(`Guide test: ${pass}/${pass} PASS`);
