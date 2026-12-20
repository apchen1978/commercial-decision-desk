import assert from "node:assert/strict";
import { buildFinalDecisionSummaryState, ownerFollowUp } from "./final-decision-summary.js";
import { serializeLedgerSnapshot } from "./workbench-ledger.js";
import { buildDealBriefViewModel, serializeDealBriefMarkdown, serializeDealBriefText } from "./deal-brief.js";
import { opportunity } from "./fixtures.js";
import { evaluateDecision } from "./decision-engine.js";
import { buildCommercialViewModel } from "./commercial-action-layer.js";
import { buildTradeDealViewModel } from "./trade-deal-structure.js";
import { buildEconomicsBridge } from "./economics-bridge.js";

const states = ["PURSUE_NOW", "PURSUE_CONDITIONALLY", "HOLD_FOR_EVIDENCE", "ESCALATE", "DO_NOT_PURSUE"];
for (const decision of states) {
  const state = buildFinalDecisionSummaryState({ humanDecision: decision, humanNote: "Owner note", nextAction: { title: "Action", why: "Reason" } });
  assert.equal(state.active, true);
  assert.equal(state.decision, decision);
  assert.equal(state.note, "Owner note");
  assert.equal(state.nextAction.title, "Action");
}
assert.equal(buildFinalDecisionSummaryState().active, false);
assert.equal(buildFinalDecisionSummaryState({ humanDecision: "HOLD_FOR_EVIDENCE", humanNote: "" }).note, "");
assert.equal(buildFinalDecisionSummaryState({ humanDecision: "HOLD_FOR_EVIDENCE", humanNote: "changed" }).note, "changed");

const engine = evaluateDecision(opportunity);
const brief = buildDealBriefViewModel({ opportunity, engine, commercialView: buildCommercialViewModel(opportunity, engine, null), tradeView: buildTradeDealViewModel(opportunity, engine), economicsBridge: buildEconomicsBridge({}), decisionPathExperiment: null, humanDecision: "HOLD_FOR_EVIDENCE", humanNote: "Wait for acceptance evidence.", language: "en", generatedAt: "2026-08-26T00:00:00.000Z" });
assert.match(serializeDealBriefMarkdown(brief, "en"), /Human decision/);
assert.match(serializeDealBriefMarkdown(brief, "en"), /Wait for acceptance evidence/);
console.log("PASS final decision summary state + Deal Brief consistency");

for (const language of ["zh-TW", "en"]) {
  const zh = language === "zh-TW";
  const titles = new Set();
  for (const humanDecision of states) {
    const view = buildDealBriefViewModel({
      opportunity, engine, humanDecision, language,
      commercialView: buildCommercialViewModel(opportunity, engine, null),
      tradeView: buildTradeDealViewModel(opportunity, engine), economicsBridge: buildEconomicsBridge({}),
    });
    const follow = ownerFollowUp(humanDecision, engine, language, opportunity);
    assert.equal(view.position.recommendation, "ESCALATE");
    assert.equal(view.humanDecision, humanDecision);
    assert.deepEqual(serializeLedgerSnapshot(view).ownerFollowUp, follow);
    titles.add(follow.title);
    assert.match(follow.warning, zh ? /付款說法仍有衝突/ : /Payment terms still conflict/);
    if (humanDecision === "PURSUE_NOW") assert.match(follow.warning, zh ? /請勿推進/ : /Resolve the blockers/);
    for (const serialize of [serializeDealBriefText, serializeDealBriefMarkdown]) {
      const text = serialize(view, language);
      assert.ok(text.includes(follow.title) && text.includes(follow.warning));
      if (humanDecision === "DO_NOT_PURSUE") {
        assert.match(text, zh ? /停止投入/ : /Stop work/);
        assert.doesNotMatch(text, /01 (確認付款與商務條件|Confirm payment and commercial terms)/);
      }
    }
  }
  assert.equal(titles.size, 5);
  assert.equal(ownerFollowUp(null, engine, language, opportunity), null);
  const manual = ownerFollowUp("ESCALATE", engine, language, { synthetic:false });
  assert.doesNotMatch(manual.warning, /付款說法|Payment terms/);
}
