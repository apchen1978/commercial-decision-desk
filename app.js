import { mountOutcome } from "./outcome.js";
// app.js — Commercial Decision Workbench controller (Slice #1).
// Manual-first, human-led. No AI, no API key, no backend, no persistence.
// The decision engine makes no network calls; the only request is the optional,
// user-initiated reference exchange rate (fx-rate-source.js), a GET with a currency pair.
// Decision logic stays in decision-engine.js (unchanged); this file only wires
// business-facing input -> adapter -> engine -> result view -> human decision.
import { opportunity, dimensions, SYNTHETIC_LABEL } from "./fixtures.js";
import { DECISION_STATES, dedupePreserveOrder, evaluateDecision, buildBrief, paymentExposure } from "./decision-engine.js";
import { blankAssessmentDefaults, summarizeInput } from "./workbench-adapter.js";
import { localizeEvidenceText, presentReason as localizeReason, stateLabels, t } from "./i18n.js";
import { createDecisionPathExperiment } from "./decision-path.js";
import { buildFlipMap } from "./flip-map.js";
import { assessPaymentSecurity } from "./payment-security.js";
import { assessFx } from "./fx-exposure.js";
import { fetchReferenceRateGuarded } from "./fx-rate-source.js";
import { opportunityForAssessment } from "./assessment-source.js";
import { buildCommercialViewModel } from "./commercial-action-layer.js";
import { buildTradeDealViewModel } from "./trade-deal-structure.js";
import { buildEconomicsBridge, economicsEvidenceTrace, economicsReading } from "./economics-bridge.js";
import { buildCommercialMomentum, buildEvidenceCoverage, momentumPresentationBand } from "./commercial-momentum.js";
import { buildDealBriefViewModel, downloadDealBrief } from "./deal-brief.js";
import { downloadLedgerSnapshot } from "./workbench-ledger.js";
import { buildFinalDecisionSummaryState, ownerFollowUp } from "./final-decision-summary.js";
import { createImportPreview, reviewImportSignal, confirmImportContext, buildConfirmedInput } from "./intake-import.js";
import { buildBossThree } from "./boss-three.js";
import { payLine } from "./pay-line.js";
import { GUIDE_COPY, GUIDE_STATES } from "./guide-copy.js";

const $ = (id) => document.getElementById(id);

// --- mode -------------------------------------------------------------------
let mode = null; // "sample" | "blank"
let current = null; // current normalized opportunity
let fxReference = null; // reference rate for comparison only; never rewrites the declared rate
let fxFetchMessage = "";
let fxFetching = false;
let lastSecurity = null;
let lastFx = null;
let engine = null;
let humanDecision = null;
let humanNote = "";
// Language resolution priority: URL ?lang= → saved choice → browser language → default.
// English-friendly for international visitors; only the UI preference is remembered
// (localStorage) — all business/decision data stays in-session, never persisted.
let language = initialLanguage();
let selectedPathId = null;
let decisionPathExperiment = null;
let intakePreview = null;

const tx = (key) => t(key, language);
const stateLabel = (state) => stateLabels(language)[state] || state;
const pathText = (key, values = {}) => Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, value), tx(key));

function tagClass(s) {
  return { ESCALATE: "esc", PURSUE_NOW: "now", PURSUE_CONDITIONALLY: "cond", HOLD_FOR_EVIDENCE: "hold", DO_NOT_PURSUE: "drop" }[s] || "";
}

function structureLabel(value) {
  const labels = {
    INCOMPLETE: "structure.incomplete", CONFIRMED: "status.agreed", COMPARABLE: "structure.comparable",
    NOT_COMPARABLE: "structure.notComparable", NOT_ASSESSED: "structure.notAssessed", UNKNOWN: "structure.unknown",
    ABSENT: "structure.kycAbsent", KYC_INCOMPLETE: "structure.kycIncomplete", CLEAR: "structure.kycClear",
    SANCTIONS_VETO: "structure.kycVeto", BELOW_THRESHOLD: "structure.marginBelow", COST_SHIFT: "reason.marginShift",
  };
  return tx(labels[value] || "structure.unknown");
}

function structureFit(value) {
  return { HIGH: tx("status.strongSignal"), MEDIUM: tx("status.someSignal"), LOW: tx("status.weakSignal"), WEAK: tx("status.weakSignal"), UNKNOWN: tx("structure.unknown") }[value] || tx("structure.unknown");
}

function structureQuality(value) {
  return { HIGH: tx("status.highConfidence"), MEDIUM: tx("status.someConfidence"), LOW: tx("status.lowConfidence"), UNKNOWN: tx("structure.unknown") }[value] || tx("structure.unknown");
}

// Gate status short labels — presentation only. ABSENT (not yet assessed) is
// never presented as "clear"; it stays visibly "尚未評估 / not assessed".
function kycGateLabel(value) {
  return {
    ABSENT: tx("structure.kycAbsent"), CLEAR: tx("structure.kycClear"),
    KYC_INCOMPLETE: tx("structure.kycIncomplete"), SANCTIONS_VETO: tx("structure.kycVeto"),
  }[value] || tx("context.unknown");
}
function marginGateLabel(value) {
  return {
    ABSENT: tx("structure.marginAbsent"), CLEAR: tx("structure.marginClear"),
    BELOW_THRESHOLD: tx("structure.marginBelow"), COST_SHIFT: tx("structure.marginShift"),
  }[value] || tx("context.unknown");
}
// A gate that still blocks or needs action; ABSENT and CLEAR are not blocking.
function gateOpen(value) {
  return value === "SANCTIONS_VETO" || value === "KYC_INCOMPLETE" || value === "BELOW_THRESHOLD" || value === "COST_SHIFT";
}

// Acceptance/remedy system copy — localized by i18nKey (presentation only).
function remedyCondition(item) { return tx(`remedy.cond.${item.i18nKey}`); }
function remedyAction(item) { return tx(`remedy.action.${item.i18nKey}`); }
function remedyRerun(item) { return tx(item.i18nKey === "unknown" ? "remedy.rerun.unknown" : "remedy.rerun.evidence"); }
function remedyBoundary(item) { return tx(item.i18nKey === "unknown" ? "remedy.boundary.unknown" : "remedy.boundary"); }

function traceText(item) {
  const source = tx(`trace.${item.sourceType}`);
  const label = localizeEvidenceText(item.label, language);
  const generic = {
    KYC: tx("structure.kyc"), MARGIN: tx("structure.margin"), COMMERCIAL_TERMS: tx("structure.terms"),
    QUOTES: tx("structure.quotes"), QUOTE_COMPARABILITY: tx("structure.quotes"), EVIDENCE_QUALITY: tx("structure.evidence"), PAYMENT_EXPOSURE: tx("structure.payment"),
    "SANCTIONS": tx("structure.kyc"),
  }[item.label] || label;
  return `${source}: ${generic}`;
}

function actionTitle(action) { return tx(`action.${action.actionType}`); }
function actionWhy(action) { return tx(`action.why.${action.actionType}`); }

function displayEvidenceLabel(item) {
  const value = typeof item === "string" ? item : item?.label;
  const id = typeof item === "string" ? "" : item?.id;
  const label = localizeEvidenceText(String(value || ""), language)
    .replace(/\s*\((?:CTR|UNK)-\d+(?:\s*\/\s*(?:CTR|UNK)-\d+)*\)/g, "")
    .trim();
  return id ? `${label} (${id})` : label;
}

// Owner layer: retain the commercial meaning, without making the reader decode
// internal trace IDs. Evidence Room and Decision Path continue to use
// displayEvidenceLabel(), where both meaning and traceability belong together.
function ownerEvidenceLabel(item) {
  const value = typeof item === "string" ? item : item?.label;
  const ownerKey = {
    "Payment-terms contradiction": "exec.ownerControl.paymentConflict",
    "Released order volume": "exec.ownerControl.releasedOrderVolume",
    "Final payment terms": "exec.ownerControl.finalPaymentTerms",
  }[String(value || "")];
  return ownerKey
    ? tx(ownerKey)
    : localizeEvidenceText(String(value || ""), language)
      .replace(/\s*\((?:CTR|UNK)-\d+(?:\s*\/\s*(?:CTR|UNK)-\d+)*\)/g, "")
      .trim();
}

// Owner-facing localization of raw fixture strings that arrive in English.
// Fixture data is untouched; this only affects how the sample story reads.
// Precise commercial terms (CIF / USD / dates) are deliberately left as-is.
function localizeOwnerFact(text) {
  const v = String(text || "");
  if (language !== "zh-TW") return v;
  return v
    .replace(/First shipment target:/gi, "首批出貨目標：")
    .replace(/installation window:/gi, "安裝期：")
    .replace(/\((?:synthetic|demo)\)/gi, "")
    .replace(/metres?/gi, "公尺")
    .replace(/;/g, "；")
    .trim();
}

function tradeTermLabel(term) {
  return term === "UNKNOWN" || term === "notAssessed" ? tx("trade.notConfirmed") : term;
}

function tradeTraceText(item) {
  const source = tx("trade.trace." + item.sourceType);
  const label = item.sourceId === "DELIVERY_TERM"
    ? tx("trade.deliveryTerm")
    : item.sourceId === "CTR-1"
      ? tx("trade.paymentContradiction")
    : item.sourceId === "QUOTE_COMPARABILITY"
      ? tx("trade.quoteComparability")
      : item.sourceId === "PAYMENT"
        ? tx("trade.paymentIncomplete")
        : item.sourceId === "BUYER_AUTHORITY"
          ? tx("trade.authorityUnknown")
        : displayEvidenceLabel(item.label);
  return source + ": " + label;
}

function tradeTermCopyKey(term) {
  return term === "UNKNOWN" || term === "notAssessed" ? "UNKNOWN" : term;
}

function prepCopyKey(item, deliveryConfirmed) {
  return item.type === "DELIVERY" ? (deliveryConfirmed ? "DELIVERY_CONFIRMED" : "DELIVERY_UNKNOWN") : item.type;
}

function economicsValue(value, currency) {
  return value === null ? tx("economics.unknown") : value.toLocaleString() + " " + currency;
}

function renderEconomicsBridge(bridge, currency) {
  $("blank-economics-result").hidden = mode !== "blank";
  const rows = [
    ["economics.revenue", bridge.revenue],
    ["economics.directCost", bridge.directCost],
    ["economics.tradeCost", bridge.tradeCost],
    ["economics.dealSpecificCost", bridge.dealSpecificCost],
    ["economics.contingency", bridge.contingency],
  ];
  $("economics-bridge").innerHTML = [
    '<div class="economics-flow">',
    rows.map((row, index) => '<div class="economics-row"><span>' + tx(row[0]) + '</span><strong>' + economicsValue(row[1], currency) + '</strong>' + (index === 0 ? "" : '<small>−</small>') + '</div>').join(""),
    '<div class="economics-divider"></div>',
    '<div class="economics-row economics-result"><span>' + tx("economics.netContribution") + '</span><strong>' + (bridge.expectedNetContribution === null ? tx("economics.notCalculated") : economicsValue(bridge.expectedNetContribution, currency)) + '</strong></div>',
    bridge.adjustedContribution === null ? "" : [
      '<div class="economics-row"><span>' + tx("economics.fundingCost") + '</span><strong>' + economicsValue(bridge.fundingCost, currency) + '</strong><small>−</small></div>',
      '<div class="economics-divider"></div>',
      '<div class="economics-row economics-result"><span>' + tx("economics.adjustedContribution") + '</span><strong>' + economicsValue(bridge.adjustedContribution, currency) + '</strong></div>',
    ].join(""),
    '</div>',
    '<div class="economics-owner-input"><span>' + tx("economics.minimum") + '</span><strong>' + economicsValue(bridge.minimumNetContribution, currency) + '</strong></div>',
    '<p class="economics-gap"><strong>' + tx(bridge.gapBasis === "BEFORE_FUNDING" ? "economics.gapBeforeFunding" : "economics.gap") + '</strong> ' + (bridge.gap === null ? tx("economics.notCalculated") : economicsValue(bridge.gap, currency)) + '</p>',
    '<div class="economics-reading"><span>' + tx("economics.readingLabel") + '</span><strong>' + tx("economics.reading." + economicsReading(bridge)) + '</strong><p>' + tx("economics.interpretation." + economicsReading(bridge)) + '</p></div>',
    '<p class="economics-note">' + tx("economics.note") + '</p>',
  ].join("");
  $("economics-trace").innerHTML = economicsEvidenceTrace(bridge).length
    ? tx("economics.missing") + ": " + economicsEvidenceTrace(bridge).map((key) => tx("economics." + key)).join(" · ")
    : tx("economics.complete");
}

// The demo product name is fixture data in English; only its Chinese display is localized here.
function localizeProduct(value) {
  return language === "zh-TW" && value === "Hospitality interior products (demo)" ? "飯店室內產品（示範）" : value;
}

function contextDisplay(value) {
  return value === "" || value === undefined || value === null || value === "unknown" ? tx("context.unknown") : value;
}

// Quantity + unit presentation semantics (Commercial Context evidence only):
//   quantity + unit      -> "120 metres"
//   quantity, no unit    -> "120 (unit UNKNOWN)"
//   unit, no quantity    -> UNKNOWN
//   neither              -> UNKNOWN
// Never inferred into a value; never enters Decision Core.
function contextQuantityDisplay(qty, unit) {
  const hasQty = qty !== "" && qty !== undefined && qty !== null;
  const hasUnit = unit !== "" && unit !== undefined && unit !== null;
  const quantity = hasQty && Number.isFinite(Number(qty)) ? Number(qty).toLocaleString("en-US") : qty;
  const displayUnit = language === "zh-TW" && /^metres?$/i.test(String(unit)) ? "米" : unit;
  if (hasQty && hasUnit) return quantity + " " + displayUnit;
  if (hasQty) return quantity + " (" + tx("context.unitUnknown") + ")";
  return tx("context.unknown");
}

function contextStatus(value) {
  if (value === "yes") return tx("context.yes");
  if (value === "no") return tx("context.no");
  if (value === "new") return tx("context.newBuyer");
  if (value === "existing") return tx("context.existingBuyer");
  return tx("context.unknown");
}

function snapshotValue(value) {
  return esc(value === "" || value === undefined || value === null ? tx("context.unknown") : value);
}

function momentumDimensionLabel(id) { return tx(`momentum.dimension.${id}`); }

function momentumValueLabel(value) {
  const labels = {
    HIGH: "status.strongSignal", STRONG: "status.strongSignal", MEDIUM: "status.someSignal",
    CONDITIONAL: "momentum.conditional", LOW: "status.weakSignal", WEAK: "status.weakSignal",
    POSITIVE: "momentum.positiveEconomics", BREAK_EVEN: "momentum.breakEvenEconomics", NEGATIVE: "momentum.negativeEconomics",
  };
  return tx(labels[value] || "context.unknown");
}

function renderExecutiveSnapshot({ economics, tradeView, control, momentum, coverage, nextBestAction }) {
  const context = current.commercialContext || {};
  const reportReference = current.id || tx("report.noReference");
  const reportMarker = current.synthetic ? tx("report.synthetic") : tx("report.ownerEntered");
  const buyer = context.buyerCompany || current.buyers?.[0]?.label || tx("context.unknown");
  const currency = current.economics?.currency || "CNY";
  const revenue = economics.revenue === null ? tx("context.unknown") : economicsValue(economics.revenue, currency);
  const netContribution = economics.expectedNetContribution === null
    ? tx("snapshot.notCalculated")
    : economicsValue(economics.expectedNetContribution, currency);
  const reading = economicsReading(economics);
  const delivery = tradeTermLabel(tradeView.structure.delivery.declaredTerm);
  const fields = [
    ["snapshot.buyer", buyer],
    ["snapshot.market", context.market || tx("context.unknown")],
    ["snapshot.product", localizeProduct(context.product) || tx("context.unknown")],
    ["snapshot.quantity", contextQuantityDisplay(context.quantity, context.quantityUnit)],
    ["snapshot.dealValue", revenue],
    ["snapshot.delivery", delivery],
  ];
  $("executive-deal-snapshot").hidden = false;
  const momentumValue = momentum.score === null ? "—" : String(momentum.score);
  const momentumBand = momentumPresentationBand(momentum.score);
  const momentumStatus = momentum.status === "CALCULATED" ? tx("momentum.definition") : tx("momentum.notEnough");
  const positiveDrivers = momentum.drivers.filter((driver) => driver.direction === "UP").slice(0, 3);
  const limitingDrivers = momentum.drivers.filter((driver) => driver.direction !== "UP").slice(0, 2);
  const coverageGaps = momentum.unknownDimensions.slice(0, 2);
  const sampleGuide = current.synthetic === true
    ? current.sampleGuide?.[language === "zh-TW" ? "zh" : "en"]
    : null;
  const sampleGuideHtml = sampleGuide ? `
    <details class="sample-case-guide">
      <summary>${tx("sampleGuide.summary")}</summary>
      <p>${tx("sampleGuide.body")}</p>
      <div class="sample-guide-grid">
        ${Object.entries(sampleGuide).map(([key, value]) => `<div><span>${tx(`sampleGuide.${key}`)}</span><strong>${esc(value)}</strong></div>`).join("")}
      </div>
    </details>` : "";
  const driverLine = (driver) => {
    const symbol = driver.direction === "UP" ? "↑" : driver.direction === "DOWN" ? "↓" : "?";
    const value = driver.direction === "UNKNOWN" ? tx("status.unknown") : momentumValueLabel(driver.value);
    return `<li class="snapshot-driver ${driver.direction.toLowerCase()}"><b>${symbol}</b> ${momentumDimensionLabel(driver.id)}: ${value}</li>`;
  };
  $("executive-deal-snapshot").innerHTML = `
    <div class="snapshot-report-meta">
      <span>${tx("report.type")}</span>
      <span>${tx("report.reference")}: ${snapshotValue(reportReference)}</span>
      <strong>${reportMarker}</strong>
    </div>
    <div class="snapshot-heading-row">
      <div>
        <span class="snapshot-kicker">${tx("snapshot.heading")}</span>
        <h2>${snapshotValue(current.name || tx("context.unknown"))}</h2>
      </div>
    </div>
    <div class="snapshot-signals" aria-label="${tx("momentum.ariaLabel")}">
      <div class="snapshot-signal snapshot-momentum"><span>${tx("momentum.label")}</span><strong>${momentumValue}<small>/ 100</small></strong><em class="momentum-band ${momentumBand.toLowerCase()}">${tx(`momentum.band.${momentumBand}`)}</em><p>${momentumStatus}</p><details class="snapshot-method"><summary>${tx("momentum.methodSummary")}</summary><p>${tx("momentum.methodDetail")}</p></details></div>
      <div class="snapshot-signal snapshot-coverage"><span>${tx("coverage.label")}</span><strong>${coverage.score}<small>%</small></strong><div class="snapshot-coverage-track" aria-hidden="true"><i style="width:${coverage.score}%"></i></div><p>${tx("coverage.definition")}</p></div>
      <div class="snapshot-signal snapshot-position"><span>${tx("snapshot.decision")}</span><strong class="rec-tag ${tagClass(engine.recommended)}">${stateLabel(engine.recommended)}</strong><p>${tx("momentum.positionNote")}</p></div>
    </div>
    <p class="snapshot-story">${pathText(`momentum.story.${momentumBand}`, { position: stateLabel(engine.recommended) })}</p>
    <div class="snapshot-economics-reading"><span>${tx("economics.readingLabel")}</span><strong>${tx("economics.reading." + reading)}</strong><p>${tx("economics.interpretation." + reading)}</p></div>
    <div class="snapshot-next-action"><span>${tx("result.nextBestAction")}</span><strong>${esc(nextBestAction)}</strong></div>
    <div class="snapshot-drivers">
      <div><span>${tx("momentum.supports")}</span><ul>${positiveDrivers.map(driverLine).join("") || `<li>${tx("momentum.noKnownDrivers")}</li>`}</ul></div>
      <div><span>${tx("momentum.limits")}</span><ul>${limitingDrivers.map(driverLine).join("") || `<li>${tx("momentum.noKnownLimits")}</li>`}</ul>${coverageGaps.length ? `<p class="snapshot-coverage-gap"><b>${tx("coverage.gaps")}</b> ${coverageGaps.map((dimension) => momentumDimensionLabel(dimension.id)).join(" · ")}</p>` : ""}</div>
    </div>
    <div class="snapshot-grid">
      ${fields.map(([label, value]) => `<div class="snapshot-field"><span>${tx(label)}</span><strong>${snapshotValue(value)}</strong></div>`).join("")}
      <div class="snapshot-field snapshot-economics"><span>${tx("snapshot.netContribution")}</span><strong>${snapshotValue(netContribution)}</strong></div>
    </div>
    <div class="snapshot-control"><span>${tx("snapshot.control")}</span><strong>${snapshotValue(control)}</strong></div>
    ${sampleGuideHtml}
  `;
}

function renderBossThree(view, extras = {}) {
  const root = $("boss-three");
  if (!root) return;
  root.hidden = false;
  root.classList.toggle("sample-mode", mode === "sample");
  const fill = (template, args = {}) => Object.entries(args).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, esc(value)), tx(template));
  // L1 executive strip — the 30-second reading. All values come from data the
  // engine/view models already produced; nothing is invented here.
  const positionTone = tagClass(extras.recommended);
  const doNotCommit = extras.recommended && extras.recommended !== "PURSUE_NOW";
  // The sample deep link skips the introduction. Reuse its decision only while
  // the original payment conflict is still active, never for an entered deal.
  if (mode === "sample") {
    const sub = $("workbench-sub");
    if (doNotCommit && extras.sampleConflict) {
      sub.innerHTML = `<strong class="sample-call">${tx("answer.headline")}</strong>${tx("workbench.paymentRecords")} <br>${tx("workbench.confirmPayment")}`;
    } else {
      sub.textContent = tx("workbench.sampleSubtitle");
    }
  }
  const execEl = $("boss-executive");
  if (execEl) {
    execEl.hidden = false;
    const execFields = [
      [tx("exec.value"), extras.revenueDisplay || tx("context.unknown")],
      [tx("exec.net"), extras.netDisplay || tx("economics.notCalculated")],
      [tx("exec.controls"), extras.controlsText || tx("result.noBlockers")],
    ];
    execEl.innerHTML = `
      <div class="boss-exec-top">
        <span class="boss-exec-label">${tx("exec.sub")}</span>
        <span class="rec-tag ${positionTone}">${stateLabel(extras.recommended)}</span>
      </div>
      <div class="boss-exec-fields">
        ${execFields.map(([label, value]) => `<div class="boss-exec-field"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join("")}
        <div class="boss-exec-field boss-exec-next"><span>${tx("exec.next")}</span><strong>${esc(extras.nextBestAction || tx("next.nothingBlocks"))}</strong></div>
      </div>
      ${extras.sampleConflict ? `<p class="boss-raw-conflict"><strong>${tx("exec.sampleConflictLabel")}${language === "zh-TW" ? "：" : ": "}</strong>${esc(extras.sampleConflict)}</p>` : ""}
      ${doNotCommit ? `<p class="boss-exec-note">${tx("exec.doNotCommit")} · ${tx("exec.boundary")}</p>` : `<p class="boss-exec-note">${tx("exec.boundary")}</p>`}
    `;
  }
  // auxiliary context chips — momentum/coverage are descriptors, never controls
  const auxEl = $("boss-aux");
  if (auxEl) {
    const momentumScore = Number.isFinite(extras.momentumScore) ? `${extras.momentumScore}<small>/100</small>` : tx("status.unknown");
    const coverageScore = Number.isFinite(extras.coverageScore) ? `${extras.coverageScore}<small>%</small>` : tx("status.unknown");
    auxEl.hidden = false;
    auxEl.innerHTML = `
      <span class="boss-aux-chip">${tx("exec.momentum")} <strong>${momentumScore}</strong></span>
      <span class="boss-aux-chip">${tx("exec.coverage")} <strong>${coverageScore}</strong></span>
    `;
  }
  // 30-second lead sentence — assembled strictly from recorded evidence
  const leadEl = $("boss-lead-sentence");
  if (leadEl) {
    const parts = [];
    if (extras.controlsText && extras.controlsText !== tx("result.noBlockers")) {
      parts.push(fill(extras.hasValue ? "exec.lead.blocked" : "exec.lead.blocked", { controls: extras.controlsText }));
    }
    if (extras.nextBestAction) parts.push(fill("exec.lead.next", { next: extras.nextBestAction }));
    if (parts.length) {
      leadEl.hidden = false;
      leadEl.textContent = fill(extras.hasValue ? "exec.lead.withValue" : "exec.lead.noValue", {
        value: extras.revenueDisplay || tx("context.unknown"),
        nextLead: parts.join(" "),
      }) + " " + tx("exec.lead.boundary");
    } else {
      leadEl.hidden = true;
    }
  }
  $("boss-three-rows").innerHTML = view.rows.map((row) => `
    <div class="boss-row">
      <div class="boss-row-head">
        <p class="boss-row-question">${tx(row.questionKey)}</p>
        <span class="boss-chip ${esc(row.tone)}">${tx(row.chipKey)}</span>
      </div>
      <p class="boss-row-answer">${fill(row.answerKey, row.args)}</p>
      <p class="boss-row-trace">${tx(row.traceKey)}</p>
    </div>`).join("");
  const economicsEl = $("boss-three-economics");
  if (view.economicsLine && view.economicsLine.net !== null) {
    economicsEl.hidden = false;
    const line = view.economicsLine;
    economicsEl.textContent = fill(line.adjusted === null ? "boss.economicsBefore" : "boss.economics", {
      net: economicsValue(line.net, line.currency),
      funding: economicsValue(line.funding, line.currency),
      adjusted: economicsValue(line.adjusted, line.currency),
      min: economicsValue(line.min, line.currency),
    });
  } else {
    economicsEl.hidden = true;
  }
}

function renderCommitmentReview({ economics, exposure }) {
  const root = $("commitment-review");
  const content = $("commitment-review-content");
  if (!root || !content) return;
  root.hidden = mode !== "sample";
  if (mode !== "sample") {
    content.innerHTML = "";
    return;
  }
  const fill = (template, args = {}) => Object.entries(args).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, esc(value)), tx(template));
  const context = current.commercialContext || {};
  const quantity = context.quantity ? `${Number(context.quantity).toLocaleString("en-US")} ${localizeOwnerFact(context.quantityUnit || "")}`.trim() : tx("context.unknown");
  const timing = context.timing ? localizeOwnerFact(context.timing) : tx("context.unknown");
  const deliveryTerm = current.trade?.deliveryTerm;
  const delivery = deliveryTerm && deliveryTerm !== "UNKNOWN" && deliveryTerm !== "notAssessed"
    ? localizeOwnerFact(`${deliveryTerm}${current.trade.namedPlace ? ` ${current.trade.namedPlace}` : ""}`)
    : tx("trade.notConfirmed");
  const currency = current.economics?.currency || "CNY";
  const revenue = economics.revenue == null ? tx("economics.unknown") : economicsValue(economics.revenue, currency);
  const net = economics.expectedNetContribution == null ? tx("economics.unknown") : economicsValue(economics.expectedNetContribution, currency);
  const adjusted = economics.adjustedContribution == null ? tx("economics.unknown") : economicsValue(economics.adjustedContribution, currency);
  const committed = exposure?.computed ? economicsValue(exposure.totalCommittedCny, "CNY") : tx("economics.unknown");
  content.innerHTML = `
    <div class="commitment-review-head">
      <div><p class="commitment-review-kicker">${tx("commitment.kicker")}</p><h3 id="commitment-review-title">${tx("commitment.title")}</h3></div>
      <p>${tx("commitment.intro")}</p>
    </div>
    <div class="commitment-review-grid">
      <div class="commitment-review-block"><h4>${tx("commitment.upside")}</h4><p>${fill("commitment.upsideBody", { revenue, net, adjusted })}</p></div>
      <div class="commitment-review-block commitment"><h4>${tx("commitment.commitment")}</h4><p>${fill("commitment.commitmentBody", { quantity, timing, exposure: committed, delivery })}</p></div>
      <div class="commitment-review-block"><h4>${tx("commitment.notReady")}</h4><p>${tx("commitment.notReadyBody")}</p></div>
    </div>
    <div class="commitment-review-next"><h4>${tx("commitment.nextQuestion")}</h4><p>${tx("commitment.nextQuestionBody")}</p></div>
    <div class="commitment-review-owner"><div><h4>${tx("commitment.owner")}</h4><p>${tx("commitment.ownerBody")}</p></div><strong>${tx("commitment.ownerPrompt")}</strong></div>
  `;
}

// Room summary chips (Evidence Room) — short factual state per block. Only
// values the renderers already produced; a hidden room mirrors its content.
function setRoomStatus(id, text, tone = "") {
  const chip = $(id);
  if (!chip) return;
  chip.textContent = text || "";
  chip.className = "room-status" + (tone ? ` ${tone}` : "");
}
function roomStateChip(id, tone) {
  const chip = $(id);
  if (chip) chip.className = "room-status" + (tone ? ` ${tone}` : "");
}

function syncEvidenceRooms({ economics, commercialView, tradeView, momentum, coverage, nextBestAction, recommended, currency, g }) {
  const economicsInput = current?.economics || {};
  const revenueDisplay = economics.revenue == null ? null : economicsValue(economics.revenue, economicsInput.currency || "CNY");
  const netDisplay = economics.expectedNetContribution == null ? null : economicsValue(economics.expectedNetContribution, economicsInput.currency || "CNY");
  // 1. boss-three executive strip (rendered inside renderBossThree) is fed here.
  // 2. room chips:
  setRoomStatus("room-snapshot-status", coverage.score != null ? `${coverage.score}%` : "", coverage.score == null ? "unk" : "");
  setRoomStatus("room-decision-status", recommended ? stateLabel(recommended) : "", recommended ? (["ESCALATE", "DO_NOT_PURSUE"].includes(recommended) ? "warn" : recommended === "PURSUE_NOW" ? "ok" : "unk") : "unk");
  setRoomStatus("room-brief-status", revenueDisplay || "", revenueDisplay ? "ok" : "unk");
  setRoomStatus("room-economics-status", netDisplay || tx("economics.notCalculated"), economics.calculationStatus === "CALCULATED" ? "ok" : "unk");
  setRoomStatus("room-actions-status", `${commercialView.actions.length}`, commercialView.actions.length ? "" : "unk");
  setRoomStatus("room-negotiation-status", `${tradeView.negotiationPrep.length}`, tradeView.negotiationPrep.length ? "" : "unk");
  const openItems = (g.blockingUnknowns?.length || 0) + (g.materialContradictions?.length || 0);
  setRoomStatus("room-structure-status", `${openItems}`, openItems ? "warn" : "ok");
  setRoomStatus("room-trade-status", tradeView.structure.payment?.termsStatus === "COMPLETE" ? tx("trade.confirmed") : tx("trade.notConfirmed"), tradeView.structure.payment?.termsStatus === "COMPLETE" ? "ok" : "warn");
  const pathArea = $("decision-path-area");
  setRoomStatus("room-path-status", pathArea && !pathArea.hidden && decisionPathExperiment ? `${decisionPathExperiment.paths.length}` : "");
  setRoomStatus("room-flip-status", lastFlipMap ? (lastFlipMap.terminal.length ? "!" : lastFlipMap.route.steps.length ? `${lastFlipMap.route.steps.length}` : "") : "", lastFlipMap && lastFlipMap.terminal.length ? "warn" : "");
  { const attention = (lastSecurity?.needsAttention ? 1 : 0) + (lastFx?.needsAttention ? 1 : 0); setRoomStatus("room-security-status", attention ? `${attention}` : "", attention ? "warn" : ""); }
  setRoomStatus("room-export-status", "MD · TXT");
  // 3. room visibility mirrors its content section (mode-specific blocks)
  const econInner = $("blank-economics-result");
  const econRoom = $("room-economics");
  if (econRoom && econInner) econRoom.hidden = econInner.hidden;
  const pathRoom = $("room-path");
  if (pathRoom && pathArea) pathRoom.hidden = pathArea.hidden;
  const evidenceRoom = $("evidence-room");
  if (evidenceRoom) evidenceRoom.hidden = false;
  // 4. "More detail" counts only the blocks this mode actually shows.
  const more = $("room-more");
  if (more) {
    const shown = [...more.querySelectorAll(":scope > details.room")].filter((room) => !room.hidden).length;
    $("room-more-summary").textContent = tx("room.more").replace("{n}", String(shown));
  }
}

function renderCommercialContext(context = {}) {
  $("blank-context-result").hidden = mode !== "blank";
  if (mode !== "blank") return;
  $("blank-commercial-context").innerHTML = [
    '<div class="context-grid">',
    '<div><span>' + tx("context.product") + '</span><strong>' + contextDisplay(localizeProduct(context.product)) + '</strong></div>',
    '<div><span>' + tx("context.buyerCompany") + '</span><strong>' + contextDisplay(context.buyerCompany) + '</strong></div>',
    '<div><span>' + tx("context.market") + '</span><strong>' + contextDisplay(context.market) + '</strong></div>',
    '<div><span>' + tx("context.quantity") + '</span><strong>' + contextQuantityDisplay(context.quantity, context.quantityUnit) + '</strong></div>',
    '<div><span>' + tx("context.revenue") + '</span><strong>' + contextDisplay(context.revenue) + ' ' + contextDisplay(context.currency) + '</strong></div>',
    '<div><span>' + tx("context.timing") + '</span><strong>' + contextDisplay(context.timing) + '</strong></div>',
    '<div><span>' + tx("context.relationship") + '</span><strong>' + contextStatus(context.relationship) + '</strong></div>',
    '<div><span>' + tx("context.source") + '</span><strong>' + contextDisplay(context.source) + '</strong></div>',
    '</div>',
    '<details class="context-authority"><summary>' + tx("context.authoritySummary") + '</summary>',
    '<div class="context-grid authority-grid">',
    '<div><span>' + tx("context.contactRole") + '</span><strong>' + contextDisplay(context.contactRole) + '</strong></div>',
    '<div><span>' + tx("context.purchasingAuthority") + '</span><strong>' + contextStatus(context.purchasingAuthority) + '</strong></div>',
    '<div><span>' + tx("context.technicalAuthority") + '</span><strong>' + contextStatus(context.technicalAuthority) + '</strong></div>',
    '<div><span>' + tx("context.finalApprover") + '</span><strong>' + contextStatus(context.finalApprover) + '</strong></div>',
    '<div><span>' + tx("context.accessDecisionMaker") + '</span><strong>' + contextStatus(context.accessDecisionMaker) + '</strong></div>',
    '</div></details>',
  ].join("");
}

function renderTradeDeal(view) {
  const p = view.structure.payment;
  const d = view.structure.delivery;
  const exposure = p.exposure === null ? tx("trade.unknown") : p.exposure.toLocaleString() + " " + tx("trade.cny");
  const events = p.events.length ? p.events.map((event) => esc(event.label) + " · " + (event.status === "COMPLETE" ? tx("trade.confirmed") : tx("trade.unknown"))).join("<br>") : tx("trade.noPaymentEvents");
  const paymentEvidence = view.structure.paymentEvidence;
  const acceptanceRemedy = view.structure.acceptanceRemedy;
  const evidenceRows = paymentEvidence.items.length ? paymentEvidence.items.map((item) => `<div class="payment-evidence-item"><strong>${esc(item.label)}</strong><span>${tx("trade.paymentState." + item.state)}</span><small>${esc(item.source || tx("trade.unknown"))}${item.asOf ? " · " + esc(item.asOf) : ""}</small><small>${item.humanStatus === "CONFIRMED_BY_OWNER" ? tx("trade.ownerConfirmed") : tx("trade.pendingOwnerConfirmation")}${item.fragment ? " · " + esc(item.fragment) : ""}</small></div>`).join("") : `<p class="muted">${tx("trade.noPaymentEvidence")}</p>`;
  // 合成範例的基準說明在 zh 模式顯示譯文（fixture raw 保留給 export/engine）；
  // blank 模式是使用者自己輸入的原文，一律不翻譯。
  const isSampleTerms = mode === "sample" && language === "zh-TW" && p.termsDetail;
  const termsDetail = isSampleTerms ? tx("sample.termsDetail") : (p.termsDetail ? esc(p.termsDetail) : tx("trade.noTermsDetail"));
  const namedPlace = current?.trade?.namedPlace || tx("trade.notConfirmed");
  $("trade-deal-structure").innerHTML = [
    '<div class="trade-structure-brief"><span>' + tx("trade.workingBasis") + '</span><p>' + termsDetail + '</p></div>',
    '<div class="trade-grid">',
    '<div class="trade-block"><h3>' + tx("trade.paymentHeading") + '</h3><dl>',
    '<dt>' + tx("trade.paymentTerms") + '</dt><dd>' + (p.termsStatus === "COMPLETE" ? tx("trade.confirmed") : tx("trade.notConfirmed")) + '</dd>',
    '<dt>' + tx("trade.paymentEvents") + '</dt><dd>' + events + '</dd>',
    '<dt>' + tx("trade.exposure") + '</dt><dd>' + exposure + '</dd>',
    '</dl></div>',
    '<div class="trade-block"><h3>' + tx("trade.paymentEvidenceHeading") + '</h3>' + evidenceRows + '<p class="trade-boundary">' + tx("trade.paymentEvidenceBoundary") + '</p></div>',
    '<div class="trade-block"><h3>' + tx("trade.acceptanceRemedyHeading") + '</h3>' + (acceptanceRemedy.items.length ? acceptanceRemedy.items.map((item) => '<div class="acceptance-remedy-item"><strong>' + esc(remedyCondition(item)) + '</strong><small>' + esc(item.evidence) + '</small><small>' + esc(remedyBoundary(item)) + '</small></div>').join("") : '<p class="muted">' + tx("trade.acceptanceRemedyUnknown") + '</p>') + '</div>',
    '<div class="trade-block"><h3>' + tx("trade.deliveryHeading") + '</h3><dl>',
    '<dt>' + tx("trade.declaredTerm") + '</dt><dd>' + tradeTermLabel(d.declaredTerm) + '</dd>',
    '<dt>' + tx("trade.namedPlace") + '</dt><dd>' + esc(namedPlace) + '</dd>',
    '<dt>' + tx("trade.responsibility") + '</dt><dd>' + tx("trade.boundary." + tradeTermCopyKey(d.declaredTerm)) + '</dd>',
    '<dt>' + tx("trade.evidenceRequired") + '</dt><dd>' + tx("trade.evidence." + tradeTermCopyKey(d.declaredTerm)) + '</dd>',
    '</dl></div></div>',
    '<p class="trade-boundary">' + tx("trade.boundary") + '</p>',
  ].join("");
}

// 帶走什麼：以既有 Deal Brief view model 渲染第一層四問的可讀摘要
// （前移簡報預覽，讓客戶先看到能帶走的成果；不新增任何資料）。
function renderDealBriefPreview({ engine: g, economics, tradeView, nextBestAction }) {
  const area = $("brief-preview-area");
  const body = $("brief-preview-body");
  if (!area || !body) return;
  area.hidden = false;
  const blockers = g.materialContradictions.length || g.blockingUnknowns.length
    ? [
        ...g.materialContradictions.map((c) => esc(displayEvidenceLabel(c))),
        ...g.blockingUnknowns.map((u) => esc(displayEvidenceLabel(u))),
      ].join(" · ")
    : tx("result.noBlockers");
  const firstAsk = tradeView.negotiationPrep[0];
  const firstAskText = firstAsk
    ? (firstAsk.type === "ACCEPTANCE_REMEDY"
        ? tx("remedy.action." + (firstAsk.i18nKey || "unknown"))
        : tx("trade.prep.question." + prepCopyKey(firstAsk, tradeView.structure.delivery.confirmed)))
    : "";
  const firstObtainText = firstAsk
    ? (firstAsk.type === "ACCEPTANCE_REMEDY"
        ? (firstAsk.evidence || firstAsk.request || tx("brief.notRecorded"))
        : tx("trade.prep.request." + prepCopyKey(firstAsk, tradeView.structure.delivery.confirmed)))
    : tx("brief.noMeetingAgenda");
  const firstRerunText = firstAsk
    ? (firstAsk.type === "ACCEPTANCE_REMEDY"
        ? remedyRerun(firstAsk)
        : tx("trade.prep.rerun." + prepCopyKey(firstAsk, tradeView.structure.delivery.confirmed)))
    : tx("brief.noRerun");

  body.innerHTML = `
    <p class="brief-preview-intro">${tx("brief.previewIntro")}</p>
    <div class="brief-four">
      <div class="brief-row">
        <span class="brief-q">${tx("brief.previewQ1")}</span>
        <div class="brief-a"><strong>${esc(stateLabel(g.recommended))}</strong><span>${blockers}</span></div>
      </div>
      <div class="brief-row">
        <span class="brief-q">${tx("brief.previewQ2")}</span>
        <div class="brief-a"><strong>${esc(nextBestAction)}</strong>${firstAskText ? `<span>${esc(firstAskText)}</span>` : ""}</div>
      </div>
      <div class="brief-row">
        <span class="brief-q">${tx("brief.previewQ3")}</span>
        <div class="brief-a"><strong>${esc(firstObtainText)}</strong><span>${tx("brief.previewEvidenceNote")}</span></div>
      </div>
      <div class="brief-row brief-row-last">
        <span class="brief-q">${tx("brief.previewQ4")}</span>
        <div class="brief-a"><strong>${esc(firstRerunText)}</strong><span>${tx("brief.previewTakeaway")}</span></div>
      </div>
    </div>
  `;
}

function renderNegotiationPrep(view) {
  $("negotiation-prep").innerHTML = view.negotiationPrep.length
    ? view.negotiationPrep.map((item) => [
      '<article class="prep-item"><div class="action-topline"><span class="action-priority">0' + item.priority + '</span><h3>' + tx("trade.prep." + item.type) + '</h3></div>',
      '<p><strong>' + tx("trade.question") + '</strong> ' + (item.type === "ACCEPTANCE_REMEDY" ? esc(remedyAction(item)) : tx("trade.prep.question." + prepCopyKey(item, view.structure.delivery.confirmed))) + '</p>',
      '<p><strong>' + tx("trade.request") + '</strong> ' + (item.type === "ACCEPTANCE_REMEDY" ? esc(item.evidence || item.request) : tx("trade.prep.request." + prepCopyKey(item, view.structure.delivery.confirmed))) + '</p>',
      '<p><strong>' + tx("trade.doNotCommit") + '</strong> ' + (item.type === "ACCEPTANCE_REMEDY" ? esc(remedyBoundary(item)) : tx("trade.prep.avoid." + prepCopyKey(item, view.structure.delivery.confirmed))) + '</p>',
      '<p><strong>' + tx("trade.ownerInput") + '</strong> ' + (item.type === "ACCEPTANCE_REMEDY" ? tx("remedy.ownerInput") : tx("trade.prep.owner." + prepCopyKey(item, view.structure.delivery.confirmed))) + '</p>',
      '<p><strong>' + tx("trade.rerun") + '</strong> ' + (item.type === "ACCEPTANCE_REMEDY" ? esc(remedyRerun(item)) : tx("trade.prep.rerun." + prepCopyKey(item, view.structure.delivery.confirmed))) + '</p>',
      '<p class="trade-trace"><strong>' + tx("trade.trace") + '</strong> ' + item.evidenceTrace.map(tradeTraceText).join(" · ") + '</p></article>',
    ].join("")).join("")
    : '<p class="muted">' + tx("trade.noPrep") + '</p>';
}

function renderCommercialStructure(view) {
  const s = view.structure;
  const exposure = s.paymentExposure === null ? tx("structure.exposureUnknown") : `${s.paymentExposure.toLocaleString()} ${tx("structure.exposureUnit")}`;
  const acceptanceRemedy = s.acceptanceRemedy;
  $("commercial-structure").innerHTML = `
    <p class="muted structure-intro">${tx("structure.intro")}</p>
    <div class="structure-grid">
      <div class="structure-item"><span>${tx("structure.terms")}</span><strong>${structureLabel(s.terms)}</strong></div>
      <div class="structure-item"><span>${tx("structure.quotes")}</span><strong>${structureLabel(s.quoteComparability)}</strong><small>${s.quoteCount} ${tx("input.quotes")}</small></div>
      <div class="structure-item"><span>${tx("structure.payment")}</span><strong>${exposure}</strong><small>${s.paymentEventStatus === "UNKNOWN" ? tx("structure.notAssessed") : `${s.paymentEventStatus} ${tx("input.payments")}`}</small></div>
      <div class="structure-item"><span>${tx("structure.kyc")}</span><strong>${structureLabel(s.kyc)}</strong></div>
      <div class="structure-item"><span>${tx("structure.margin")}</span><strong>${structureLabel(s.margin)}</strong></div>
      <div class="structure-item"><span>${tx("structure.evidence")}</span><strong>${structureQuality(s.evidenceQuality)}</strong></div>
      <div class="structure-item"><span>${tx("structure.buyer")}</span><strong>${structureFit(s.buyerFit)}</strong></div>
      <div class="structure-item"><span>${tx("structure.category")}</span><strong>${structureFit(s.categoryFit)}</strong></div>
    </div>
    <p class="structure-open-items">${tx("structure.openItems")}: ${s.unknownCount} ${tx("structure.unknown")} · ${s.contradictionCount} ${tx("result.contradictions")}</p>
    <div class="structure-controls"><h3>${tx("structure.acceptanceRemedy")}</h3>${acceptanceRemedy?.items?.length ? acceptanceRemedy.items.map((item) => `<div class="control-item"><strong>${esc(remedyCondition(item))}</strong><small>${esc(remedyAction(item))}</small><small>${esc(remedyRerun(item))}</small></div>`).join("") : `<p class="muted">${tx("structure.acceptanceRemedyUnknown")}</p>`}</div>
  `;
}

function renderPriorityActions(view) {
  const actions = view.actions;
  const controls = view.structure.acceptanceRemedy?.items || [];
  const actionHtml = actions.length
    ? actions.map((item) => `
      <article class="action-item">
        <div class="action-topline"><span class="action-priority">0${item.priority}</span><h3>${actionTitle(item)}</h3></div>
        <p class="action-why"><strong>${tx("actions.why")}</strong> ${actionWhy(item)}</p>
        <p><strong>${tx("actions.trace")}</strong> ${item.evidenceTrace.map(traceText).join(" · ")}</p>
        <p><strong>${tx("actions.rerun")}</strong> ${tx(`action.rerun.${item.actionType}`)}</p>
        <p class="action-human"><strong>${tx("actions.human")}</strong> ${tx("action.humanBoundary")}</p>
      </article>`).join("")
    : `<p class="muted">${tx("result.noneRequired")}</p>`;
  const controlHtml = controls.map((item) => `<article class="action-item acceptance-remedy-control"><div class="action-topline"><span class="action-priority">G6</span><h3>${esc(remedyCondition(item))}</h3></div><p class="action-why"><strong>${tx("actions.why")}</strong> ${esc(item.evidence)}</p><p><strong>${tx("actions.rerun")}</strong> ${esc(remedyRerun(item))}</p><p class="action-human"><strong>${tx("actions.human")}</strong> ${esc(remedyBoundary(item))}</p></article>`).join("");
  $("priority-actions").innerHTML = actionHtml + controlHtml;
}

function currentDealBrief() {
  if (!current || !engine) return null;
  const commercialView = buildCommercialViewModel(current, engine, decisionPathExperiment);
  const tradeView = buildTradeDealViewModel(current, engine);
  const economicsBridge = buildEconomicsBridge(current.economics || {});
  return buildDealBriefViewModel({
    opportunity: current,
    engine,
    commercialView,
    tradeView,
    economicsBridge,
    decisionPathExperiment,
    humanDecision,
    humanNote,
    language,
  });
}

function exportCurrentDealBrief(format) {
  const brief = currentDealBrief();
  if (!brief) {
    $("export-status").textContent = tx("export.beforeRun");
    return;
  }
  const result = downloadDealBrief(brief, format, language);
  window.__lastDealBriefExport = { format, ...result, brief };
  $("export-status").textContent = tx("export.downloaded") + " " + result.filename;
}

// --- entry ------------------------------------------------------------------
function showModeScreen() {
  $("mode-screen").hidden = false;
  $("workbench").hidden = true;
  renderPreviewBand();
}
function showWorkbench() {
  $("mode-screen").hidden = true;
  $("workbench").hidden = false;
}

// --- RICHNESS: sample preview band on the entry screen -----------------------
// Renders REAL sample outputs (same view models as the result page) so a
// visitor sees the depth before clicking. Sample data only; never current.
function renderPreviewBand() {
  const grid = $("preview-grid");
  if (!grid || grid.dataset.rendered) return;
  grid.dataset.rendered = "1";
  const opp = opportunity;
  const eng = evaluateDecision(opp);
  const path = createDecisionPathExperiment(opp);
  const commercialView = buildCommercialViewModel(opp, eng, path);
  const tradeView = buildTradeDealViewModel(opp, eng);
  const econBridge = buildEconomicsBridge(opp.economics || {});
  const brief = buildDealBriefViewModel({ opportunity: opp, engine: eng, commercialView, tradeView, economicsBridge: econBridge, decisionPathExperiment: path, humanDecision: null, humanNote: "", language });

  const p = brief.position || {};
  const rec = p.recommendation || "UNKNOWN";
  const recLabel = stateLabel(rec);
  const recClass = { ESCALATE: "esc", PURSUE_NOW: "now", PURSUE_CONDITIONALLY: "cond", HOLD_FOR_EVIDENCE: "hold", DO_NOT_PURSUE: "drop" }[rec] || "unk";

  const econ = brief.economics || {};
  const trade = brief.trade || {};
  const cards = [
    {
      k: "1", title: tx("preview.cardDecision"), body: tx("preview.cardDecisionBody"),
      big: `<span class="tag ${recClass}">${recLabel}</span>`,
      kv: [
        [tx("preview.controls"), String(p.blockers?.length || 0)],
        [tx("preview.unknowns"), String(p.unknowns?.length || 0)],
        [tx("preview.contradictions"), String(p.contradictions?.length || 0)],
      ],
    },
    {
      k: "2", title: tx("preview.cardEconomics"), body: tx("preview.cardEconomicsBody"),
      big: econ.expectedNetContribution != null ? `${Number(econ.expectedNetContribution).toLocaleString("en-US")} ${econ.currency || "CNY"}` : tx("preview.notCalculated"),
      kv: [
        [tx("preview.revenue"), econ.revenue != null ? `${Number(econ.revenue).toLocaleString("en-US")} ${econ.currency || ""}`.trim() : tx("preview.unknown")],
        [tx("preview.reading"), tx(`economics.reading.${econ.reading || "unknown"}`)],
      ],
    },
    {
      k: "3", title: tx("preview.cardTrade"), body: tx("preview.cardTradeBody"),
      // Same words as the trade room chip, never the raw engine code (INCOMPLETE / COMPLETE).
      big: trade.payment?.termsStatus ? (trade.payment.termsStatus === "COMPLETE" ? tx("trade.confirmed") : tx("trade.notConfirmed")) : tx("preview.unknown"),
      kv: [
        [tx("preview.delivery"), trade.delivery?.declaredTerm || tx("preview.unknown")],
        [tx("preview.exposure"), trade.payment?.exposure != null ? `${Number(trade.payment.exposure).toLocaleString("en-US")} CNY` : tx("preview.unknown")],
      ],
    },
    {
      k: "4", title: tx("preview.cardPath"), body: tx("preview.cardPathBody"),
      big: brief.decisionPath?.available ? String(brief.decisionPath.paths.length) : "0",
      kv: [
        [tx("preview.pathCurrent"), brief.decisionPath?.current ? stateLabel(brief.decisionPath.current) : tx("preview.unknown")],
        [tx("preview.hypothetical"), tx("preview.pathTry")],
      ],
    },
    {
      k: "5", title: tx("preview.cardGates"), body: tx("preview.cardGatesBody"),
      // ABSENT (not yet assessed) is never summarized as "all clear".
      // Only when every gate is CLEAR may the card say 關卡全清.
      big: gateOpen(eng.kycGate) || gateOpen(eng.marginGate)
        ? (gateOpen(eng.kycGate) ? tx("structure.kyc") : "") + (gateOpen(eng.kycGate) && gateOpen(eng.marginGate) ? " + " : "") + (gateOpen(eng.marginGate) ? tx("structure.margin") : "")
        : eng.kycGate === "CLEAR" && eng.marginGate === "CLEAR"
          ? tx("preview.gatesClear")
          : tx("preview.gatesPartial"),
      kv: [
        [tx("preview.gate.kycLabel"), kycGateLabel(eng.kycGate || "ABSENT")],
        [tx("preview.gate.marginLabel"), marginGateLabel(eng.marginGate || "ABSENT")],
      ],
    },
    {
      k: "6", title: tx("preview.cardExport"), body: tx("preview.cardExportBody"),
      big: tx("preview.exports2"),
      kv: [
        [tx("preview.dealBrief"), "Markdown / TXT"],
      ],
    },
  ];

  grid.innerHTML = cards.map((c) => `
    <div class="preview-card" data-open-sample>
      <h4><span class="k">${c.k}</span>${c.title}</h4>
      <p>${c.body}</p>
      <div class="big">${c.big}</div>
      <div class="kv">${c.kv.map(([a, b]) => `<div><span>${a}</span><span>${b}</span></div>`).join("")}</div>
    </div>`).join("");

  grid.querySelectorAll("[data-open-sample]").forEach((el) => el.addEventListener("click", () => {
    document.getElementById("mode-sample").click();
  }));
}

function applyLanguage() {
  document.documentElement.lang = language === "zh-TW" ? "zh-Hant" : "en";
  document.title = tx("document.title");
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = tx(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-html]").forEach((el) => {
    el.innerHTML = `<b>${tx("result.humanBoundaryTitle")}</b>${tx("result.humanBoundary")}`;
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => { el.placeholder = tx(el.dataset.i18nPlaceholder); });
  document.querySelectorAll("[data-i18n-aria-label]").forEach((el) => { el.setAttribute("aria-label", tx(el.dataset.i18nAriaLabel)); });
  // The lead-discovery demo also honours ?lang=, so the previous link keeps the language.
  // #gulf-chain lands on the same Gulf hospitality buyer this desk's sample deal uses.
  $("nav-prev").href = "https://apchen1978.github.io/overseas-lead-discovery-demo/" + (language === "en" ? "?lang=en" : "") + "#gulf-chain";
  // The portfolio homepage reads ?lang=, so "back to portfolio" keeps the language and lands on this work's card.
  $("nav-back").href = "https://paulstradecraft.com/" + (language === "en" ? "?lang=en" : "") + "#commercial-decision-desk";
  $("nav-next").href = tradeProfitNavigatorUrl();
  $("lang-zh").classList.toggle("active", language === "zh-TW");
  $("lang-en").classList.toggle("active", language === "en");
  $("lang-zh").setAttribute("aria-pressed", String(language === "zh-TW"));
  $("lang-en").setAttribute("aria-pressed", String(language === "en"));
  if (mode === "sample") {
    $("workbench-title").textContent = tx("workbench.sampleTitle");
    $("workbench-sub").textContent = tx("workbench.sampleSubtitle");
  } else if (mode === "blank") {
    $("workbench-title").textContent = tx("workbench.blankTitle");
    $("workbench-sub").textContent = tx("workbench.blankSubtitle");
    rerenderLists();
  }
  renderGuide();
  // The sample preview cards are built once; rebuild them so they follow the language switch.
  const previewGrid = $("preview-grid");
  if (previewGrid?.dataset.rendered) { delete previewGrid.dataset.rendered; if (!$("mode-screen").hidden) renderPreviewBand(); }
  if (engine) renderResult();
  if (intakePreview) renderIntakePreview();
}

// --- first-visit guide: what this page answers and how to read it (guide-copy.js) ---
function renderGuide() {
  const g = GUIDE_COPY[language] || GUIDE_COPY.en;
  const labels = stateLabels(language);
  $("guide-open").textContent = g.open;
  $("guide-x").setAttribute("aria-label", g.closeLabel);
  $("guide-kicker").textContent = g.kicker;
  $("guide-title").textContent = g.title;
  $("guide-answer").textContent = g.answer;
  $("guide-steps-title").textContent = g.stepsTitle;
  $("guide-steps").innerHTML = g.steps.map((step) => `<li>${esc(step)}</li>`).join("");
  $("guide-labels-title").textContent = g.labelsTitle;
  $("guide-states").innerHTML = GUIDE_STATES.map((state) => `<li class="${state}"><b>${esc(labels[state])}</b><span>${esc(g.means[state])}</span></li>`).join("");
  $("guide-unknown").textContent = g.unknownNote;
  $("guide-demo").textContent = g.demo;
  $("guide-go").textContent = g.go;
  $("guide-stay").textContent = g.stay;
}

function initialLanguage() {
  const param = new URLSearchParams(window.location.search).get("lang");
  if (param === "en") return "en";
  if (param === "zh" || param === "zh-TW") return "zh-TW";
  try {
    const saved = window.localStorage.getItem("cdd-lang");
    if (saved === "en" || saved === "zh-TW") return saved;
  } catch (_) { /* storage unavailable */ }
  const nav = (navigator.language || "en").toLowerCase();
  return nav.startsWith("zh") ? "zh-TW" : "en";
}

function persistLanguage(nextLanguage) {
  try { window.localStorage.setItem("cdd-lang", nextLanguage); } catch (_) { /* ignore */ }
  const url = new URL(window.location.href);
  url.searchParams.set("lang", nextLanguage === "en" ? "en" : "zh");
  window.history.replaceState(null, "", url.toString());
}

function setLanguage(nextLanguage) {
  if (nextLanguage === language) return;
  language = nextLanguage;
  persistLanguage(nextLanguage);
  applyLanguage();
}

$("lang-zh").addEventListener("click", () => setLanguage("zh-TW"));
$("lang-en").addEventListener("click", () => setLanguage("en"));

$("choose-intake-proposal").addEventListener("click", () => $("intake-proposal-file").click());
$("intake-proposal-file").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    intakePreview = createImportPreview(JSON.parse(await file.text()));
  } catch (error) {
    intakePreview = { valid: false, errors: [error.message || "invalid JSON"] };
  }
  renderIntakePreview();
  event.target.value = "";
});

// Every "see how this deal gets negotiated" link opens the sample and lands on the reading.
// A plain #mode-sample link does nothing when the address already ends in #mode-sample
// (no hashchange), so the links are handled here instead of by the browser.
// Local rehearsal only. No response is sent and no evidence is resolved.
let replyChoice = null;
function renderReply() {
  const panel = $("first-reply");
  const zh = language === "zh-TW";
  const [rfp, referral] = tx("workbench.paymentRecords").split(/(?<=。)|(?<=\.) /);
  const options = zh ? [
    "可以，交貨後 90 天付款。",
    "請先書面確認付款時程，我們再回覆。",
    "我們就按預付 30% 安排。"
  ] : [
    "Agreed, payment is due 90 days after delivery.",
    "Please confirm the payment schedule in writing first.",
    "We’ll proceed on a 30% advance."
  ];
  const reasons = zh ? [
    "詢價文件只是提案，和轉介說法有衝突。",
    "先取得一份雙方能核對的書面版本。",
    "口頭提過預付，沒說清楚尾款何時到期。"
  ] : [
    "The request is a proposal and conflicts with the referral.",
    "Get one written version both sides can check.",
    "The verbal advance leaves the balance and its due date unresolved."
  ];
  // The picture slides from the last reply to this one, so it is drawn once as it was and then moved on.
  const revenue = buildEconomicsBridge(current.economics).revenue, currency = current.economics.currency;
  const picture = (choice) => payLine({ zh, total: revenue, currency, records: [rfp, referral], choice });
  const before = panel.querySelector(".pay")?.dataset.state;
  panel.innerHTML = `<div class="reply-ask"><small>${esc(tx("answer.kicker"))}</small>
    <h2 id="reply-title">${zh ? "客戶催你確認，你先回哪一句？" : "The buyer wants confirmation. What do you say first?"}</h2>
    ${options.map((text,i) => '<button type="button" data-reply="'+i+'" aria-pressed="'+(replyChoice===i)+'">'+esc(text)+'</button>').join("")}</div>
    <div id="reply-note" role="status"></div>
    ${picture(replyChoice)}
    <a href="#result-area">${zh ? "看完整證據與判斷 →" : "See the evidence and assessment →"}</a>`;
  const pay = panel.querySelector(".pay"), after = pay.dataset.state;
  if (before && before !== after) { pay.dataset.state = before; void pay.offsetWidth; pay.dataset.state = after; }
  if (replyChoice !== null) {
    $("reply-note").innerHTML = `<strong>${reasons[replyChoice]}</strong>
      <p>${esc(tx("workbench.confirmPayment"))} ${zh ? "尾款何時起算也要寫清楚，再交主管覆核。" : "Include the trigger for the final payment and send the schedule to your manager for review."}</p>
      <p>${zh ? "先不承諾接單或出貨。即使付款時程釐清，數量、交期與收款保障仍待核實。" : "Hold off on accepting the order or promising shipment. Quantity, delivery and payment security still need evidence."}</p>
      <button type="button" data-reply="reset">${zh ? "重選回覆" : "Try again"}</button>`;
  }
}
$("first-reply").addEventListener("click", event => {
  const choice = event.target.closest("[data-reply]")?.dataset.reply;
  if (choice == null) return;
  replyChoice = choice === "reset" ? null : Number(choice);
  renderReply();
  const panel = $("first-reply");
  const selected = panel.querySelector('[data-reply="' + (replyChoice ?? 0) + '"]');
  selected.focus({ preventScroll: true });
  // Keep the chosen reply and review instructions together on narrow screens.
  const anchor = replyChoice !== null && innerWidth <= 1020 ? selected : panel;
  anchor.scrollIntoView({ block: "start", behavior: "instant" });
  if (replyChoice !== null) $("reply-note").scrollIntoView({ block: "nearest", behavior: "instant" });
});

function openSampleReading() {
  if (mode !== "sample" || $("workbench").hidden) $("mode-sample").click();
  if (location.hash !== "#mode-sample") history.replaceState(null, "", location.pathname + location.search + "#mode-sample");
  const target = $("workbench");
  target.scrollIntoView({ behavior: "instant", block: "start" });
}
document.querySelectorAll('a[href="#mode-sample"]').forEach((link) => link.addEventListener("click", (event) => {
  event.preventDefault();
  openSampleReading();
}));

$("mode-sample").addEventListener("click", () => {
  mode = "sample";
  replyChoice = null;
  $("workbench-title").textContent = tx("workbench.sampleTitle");
  $("workbench-sub").textContent = tx("workbench.sampleSubtitle");
  // sample mode: reuse the existing synthetic opportunity exactly as-is
  current = JSON.parse(JSON.stringify(opportunity));
  $("intake-area").hidden = true;
  $("run-area").hidden = true;
  showWorkbench();
  runAssessment();
  $("workbench").scrollIntoView({ behavior: "instant", block: "start" });
});

$("mode-blank").addEventListener("click", () => {
  mode = "blank";
  $("first-reply").hidden = true;
  $("outcome-review").hidden = true;
  $("workbench-title").textContent = tx("workbench.blankTitle");
  $("workbench-sub").textContent = tx("workbench.blankSubtitle");
  current = null;
  engine = null;
  humanDecision = null;
  humanNote = "";
  selectedPathId = null;
  decisionPathExperiment = null;
  fillBlankIntake();
  $("intake-area").hidden = false;
  $("run-area").hidden = false;
  $("result-area").hidden = true;
  showWorkbench();
});

function importSignalLabel(signal) {
  return tx({ BUYER_FIT: "import.buyerFit", CATEGORY_FIT: "import.categoryFit", IMPORT_OPENNESS: "import.importOpenness" }[signal] || "import.preview");
}

function importStatusLabel(signal) {
  if (signal.reviewState === "CONFIRMED") return tx("import.confirmed");
  if (signal.reviewState === "REJECTED") return tx("import.rejected");
  if (signal.mappingStatus === "UNKNOWN") return tx("import.unknown");
  return signal.mappingStatus === "PROPOSED_UNMAPPED" ? tx("import.unmapped") : tx("import.proposed");
}

function renderIntakePreview() {
  const root = $("intake-preview");
  if (!root || !intakePreview) return;
  root.hidden = false;
  if (!intakePreview.valid) {
    root.innerHTML = `<p class="import-error"><strong>${tx("import.error")}</strong> ${esc((intakePreview.errors || []).join("; "))}</p>`;
    return;
  }
  const p = intakePreview;
  const signalRows = p.signals.map((signal) => {
    const canConfirm = signal.mappingStatus === "MAPPED";
    return `<div class="import-signal"><div class="import-signal-head"><strong>${esc(importSignalLabel(signal.signal))}</strong><span class="import-status">${esc(importStatusLabel(signal))}</span></div><p>${esc(signal.originalValue)} · ${esc(signal.mappingStatus === "MAPPED" ? tx("import.mapped") : signal.mappingStatus === "UNKNOWN" ? tx("import.unknown") : tx("import.unmapped"))}</p><div class="import-actions">${canConfirm ? `<button type="button" data-import-confirm="${esc(signal.signal)}">${tx("import.confirm")}</button>` : ""}<button type="button" class="secondary" data-import-propose="${esc(signal.signal)}">${tx("import.keepProposed")}</button><button type="button" class="secondary" data-import-reject="${esc(signal.signal)}">${tx("import.reject")}</button></div></div>`;
  }).join("");
  root.innerHTML = `<h3>${tx("import.preview")} · ${esc(p.sourceRecordId)}</h3><div class="import-disclosure"><strong>${tx("import.synthetic")}</strong><br>${esc(p.sourceDisclosure.note)}</div><div class="import-meta"><div><span>${tx("snapshot.buyer")}</span><strong>${esc(p.context.buyerName)}</strong></div><div><span>${tx("snapshot.market")}</span><strong>${esc(p.context.marketCategory)}</strong></div><div><span>${tx("import.sourceTiers")}</span><strong>${esc(p.context.sourceTiers.join(" · ") || tx("import.unknown"))}</strong></div></div><label class="field"><input type="checkbox" id="import-context-confirm" ${p.context.confirmed ? "checked" : ""}> ${tx("import.confirmContext")}</label><h4>${tx("import.preview")}</h4>${signalRows}<h4>${tx("import.rationale")}</h4><ul class="import-list">${p.context.rationale.map((item) => `<li>${esc(item)}</li>`).join("") || `<li>${tx("import.unknown")}</li>`}</ul><h4>${tx("import.unknowns")}</h4><ul class="import-list">${p.unknowns.map((item) => `<li>${esc(item)}</li>`).join("") || `<li>${tx("import.unknown")}</li>`}</ul><h4>${tx("import.tensions")}</h4><ul class="import-list">${p.potentialTensions.map((item) => `<li>${esc(item.note)}</li>`).join("") || `<li>${tx("import.unknown")}</li>`}</ul><p class="import-boundary">${tx("import.applyNote")}</p><button type="button" id="apply-intake-proposal" ${p.signals.some((s) => s.reviewState === "CONFIRMED") || p.context.confirmed ? "" : "disabled"}>${tx("import.apply")}</button>`;
  $("import-context-confirm")?.addEventListener("change", (event) => { intakePreview = confirmImportContext(intakePreview, event.target.checked); renderIntakePreview(); });
  root.querySelectorAll("[data-import-confirm]").forEach((button) => button.addEventListener("click", () => { intakePreview = reviewImportSignal(intakePreview, button.dataset.importConfirm, "CONFIRMED"); renderIntakePreview(); }));
  root.querySelectorAll("[data-import-propose]").forEach((button) => button.addEventListener("click", () => { intakePreview = reviewImportSignal(intakePreview, button.dataset.importPropose, "PROPOSED"); renderIntakePreview(); }));
  root.querySelectorAll("[data-import-reject]").forEach((button) => button.addEventListener("click", () => { intakePreview = reviewImportSignal(intakePreview, button.dataset.importReject, "REJECTED"); renderIntakePreview(); }));
  $("apply-intake-proposal")?.addEventListener("click", () => {
    const result = buildConfirmedInput(intakePreview);
    if (!result.input) return;
    mode = "blank";
    current = null;
    engine = null;
    humanDecision = null;
    humanNote = "";
    fillBlankIntake();
    if (result.input.name) $("in-name").value = result.input.name;
    if (result.input.buyerFit) $("in-buyer").value = result.input.buyerFit;
    if (result.input.categoryFit) $("in-category").value = result.input.categoryFit;
    if (result.input.note) $("in-note").value = result.input.note;
    $("workbench-title").textContent = tx("workbench.blankTitle");
    $("workbench-sub").textContent = tx("workbench.blankSubtitle");
    $("intake-area").hidden = false;
    $("run-area").hidden = false;
    $("result-area").hidden = true;
    showWorkbench();
    intakePreview = null;
    root.hidden = true;
  });
}

// --- blank intake form -------------------------------------------------------
// Locale decides the INITIAL default currency for a new blank assessment only
// (ZH -> TWD, else USD). Language switching never touches the user's choice,
// and Sample data keeps its own currency.
function defaultCurrency() {
  return language === "zh-TW" ? "TWD" : "USD";
}

function fillBlankIntake() {
  const d = blankAssessmentDefaults();
  $("in-name").value = d.name;
  $("in-product").value = "";
  $("in-buyer-company").value = "";
  $("in-market").value = "";
  $("in-quantity").value = "";
  $("in-quantity-unit").value = "";
  $("in-revenue").value = "";
  $("in-currency").value = defaultCurrency();
  $("in-timing").value = "";
  $("in-relationship").value = "unknown";
  $("in-source").value = "";
  $("in-contact-role").value = "";
  $("in-purchasing-authority").value = "unknown";
  $("in-technical-authority").value = "unknown";
  $("in-final-approver").value = "unknown";
  $("in-access-decision-maker").value = "unknown";
  $("in-direct-cost").value = "";
  $("in-trade-cost").value = "";
  $("in-deal-cost").value = "";
  $("in-contingency").value = "";
  $("in-min-net").value = "";
  $("in-funding-cost").value = "";
  $("in-buyer").value = d.buyerFit;
  $("in-category").value = d.categoryFit;
  $("in-evidence").value = d.evidenceQuality;
  $("in-terms").value = d.termsStatus;
  $("in-delivery-term").value = d.deliveryTerm || "notAssessed";
  $("in-terms-detail").value = d.termsDetail;
  $("in-kyc").value = d.kycStatus;
  $("in-margin-status").value = d.marginStatus;
  $("in-margin-bps").value = d.marginBps;
  $("in-margin-thr").value = d.marginThresholdBps;
  $("in-sec-advance").value = d.secAdvancePct;
  $("in-lc-status").value = d.lcStatus;
  $("in-lc-confirmed").value = d.lcConfirmed;
  $("in-lc-coverage").value = d.lcCoveragePct;
  $("in-ins-status").value = d.insStatus;
  $("in-ins-coverage").value = d.insCoveragePct;
  $("in-sec-accept").checked = d.secAccept === true;
  $("in-fx-currency").value = d.fxCostCurrency;
  $("in-fx-share").value = d.fxCostSharePct;
  $("in-fx-hedge").value = d.fxHedge;
  $("in-fx-hedged").value = d.fxHedgedPct;
  $("in-fx-rate").value = d.fxRate;
  $("in-fx-asof").value = d.fxAsOf;
  $("in-fx-source").value = d.fxSource;
  $("in-quotes-comp").value = d.quotesComparable;
  $("in-why").value = "";
  $("in-whynot").value = "";
  $("in-note").value = d.note;
  // dynamic lists
  window.__contradictions = [];
  window.__unknowns = [];
  window.__payments = [];
  window.__paymentEvidence = [];
  window.__quotes = [];
  renderContradictionList();
  renderUnknownList();
  renderPaymentList();
  renderQuoteList();
}

function collectBlankInput() {
  return {
    name: $("in-name").value.trim() || tx("input.untitled"),
    commercialContext: {
      product: $("in-product").value.trim(),
      buyerCompany: $("in-buyer-company").value.trim(),
      market: $("in-market").value.trim(),
      quantity: $("in-quantity").value,
      quantityUnit: $("in-quantity-unit").value.trim(),
      timing: $("in-timing").value.trim(),
      relationship: $("in-relationship").value,
      source: $("in-source").value.trim(),
      contactRole: $("in-contact-role").value.trim(),
      purchasingAuthority: $("in-purchasing-authority").value,
      technicalAuthority: $("in-technical-authority").value,
      finalApprover: $("in-final-approver").value,
      accessDecisionMaker: $("in-access-decision-maker").value,
    },
    economics: {
      revenue: $("in-revenue").value,
      currency: $("in-currency").value,
      directCost: $("in-direct-cost").value,
      tradeCost: $("in-trade-cost").value,
      dealSpecificCost: $("in-deal-cost").value,
      contingency: $("in-contingency").value,
      minimumNetContribution: $("in-min-net").value,
      fundingCost: $("in-funding-cost").value,
    },
    buyerFit: $("in-buyer").value,
    categoryFit: $("in-category").value,
    evidenceQuality: $("in-evidence").value,
    termsStatus: $("in-terms").value,
    deliveryTerm: $("in-delivery-term").value,
    termsDetail: $("in-terms-detail").value.trim(),
    kycStatus: $("in-kyc").value,
    marginStatus: $("in-margin-status").value,
    marginBps: $("in-margin-bps").value,
    marginThresholdBps: $("in-margin-thr").value,
    secAdvancePct: $("in-sec-advance").value,
    lcStatus: $("in-lc-status").value,
    lcConfirmed: $("in-lc-confirmed").value,
    lcCoveragePct: $("in-lc-coverage").value,
    insStatus: $("in-ins-status").value,
    insCoveragePct: $("in-ins-coverage").value,
    secAccept: $("in-sec-accept").checked,
    fxCostCurrency: $("in-fx-currency").value,
    fxCostSharePct: $("in-fx-share").value,
    fxHedge: $("in-fx-hedge").value,
    fxHedgedPct: $("in-fx-hedged").value,
    fxRate: $("in-fx-rate").value,
    fxAsOf: $("in-fx-asof").value,
    fxSource: $("in-fx-source").value,
    quotesComparable: $("in-quotes-comp").value,
    contradictions: window.__contradictions || [],
    unknowns: window.__unknowns || [],
    paymentEvents: window.__payments || [],
    paymentEvidence: window.__paymentEvidence || [],
    quotes: window.__quotes || [],
    why: ($("in-why").value.split("\n") || []).map((s) => s.trim()).filter(Boolean),
    whyNot: ($("in-whynot").value.split("\n") || []).map((s) => s.trim()).filter(Boolean),
    note: $("in-note").value.trim(),
  };
}

// --- dynamic list helpers (contradictions / unknowns / payments / quotes) ---
function listTemplate(title, rows, addLabel, addId) {
  return `
    <div class="card">
      <h3>${title}</h3>
      <div id="${addId}-rows"></div>
      <div style="margin-top:10px"><button type="button" class="secondary" data-add="${addId}">+ ${addLabel}</button></div>
    </div>`;
}

function renderContradictionList() {
  const rows = (window.__contradictions || []).map((c, i) => `
    <div class="list-row">
      <input placeholder="${tx("input.whatContradicts")}" value="${esc(c.label)}" data-c-label="${i}">
      <input placeholder="${tx("input.detail")}" value="${esc(c.detail)}" data-c-detail="${i}">
      <label><input type="checkbox" data-c-material="${i}" ${c.material ? "checked" : ""}> ${tx("input.material")}</label>
      <label><input type="checkbox" data-c-resolved="${i}" ${c.resolved ? "checked" : ""}> ${tx("input.resolved")}</label>
      <button type="button" class="x" data-c-del="${i}" aria-label="${tx("input.delete")}">✕</button>
    </div>`).join("");
  $("contradiction-rows").innerHTML = rows;
  wireList("c", ["label", "detail", "material", "resolved", "del"]);
}

function renderUnknownList() {
  const rows = (window.__unknowns || []).map((u, i) => `
    <div class="list-row">
      <input placeholder="${tx("input.whatUnknown")}" value="${esc(u.label)}" data-u-label="${i}">
      <input placeholder="${tx("input.detail")}" value="${esc(u.detail)}" data-u-detail="${i}">
      <label><input type="checkbox" data-u-blocks="${i}" ${u.blocks ? "checked" : ""}> ${tx("input.blocks")}</label>
      <button type="button" class="x" data-u-del="${i}" aria-label="${tx("input.delete")}">✕</button>
    </div>`).join("");
  $("unknown-rows").innerHTML = rows;
  wireList("u", ["label", "detail", "blocks", "del"]);
}

function renderPaymentList() {
  const rows = (window.__payments || []).map((p, i) => `
    <div class="list-row">
      <input placeholder="${tx("input.paymentLabel")}" value="${esc(p.label)}" data-p-label="${i}">
      <input placeholder="${tx("input.amount")}" type="number" value="${p.amountCny ?? ""}" data-p-amount="${i}">
      <input placeholder="${tx("input.days")}" type="number" value="${p.daysFromSign ?? ""}" data-p-days="${i}">
      <label><input type="checkbox" data-p-complete="${i}" ${p.complete ? "checked" : ""}> ${tx("input.committed")}</label>
      <button type="button" class="x" data-p-del="${i}" aria-label="${tx("input.delete")}">✕</button>
    </div>`).join("");
  $("payment-rows").innerHTML = rows;
  wireList("p", ["label", "amount", "days", "complete", "del"]);
  const evidenceRows = (window.__paymentEvidence || []).map((e, i) => `
    <div class="list-row">
      <input placeholder="${tx("input.paymentEvidenceLabel")}" value="${esc(e.label)}" data-pe-label="${i}">
      <select data-pe-state="${i}">${["UNKNOWN", "MENTIONED", "PROPOSED", "NEGOTIATED", "CONFIRMED", "BINDING"].map((state) => `<option value="${state}" ${e.state === state ? "selected" : ""}>${tx("trade.paymentState." + state)}</option>`).join("")}</select>
      <input placeholder="${tx("input.paymentEvidenceSource")}" value="${esc(e.source)}" data-pe-source="${i}">
      <input placeholder="${tx("input.paymentEvidenceFragment")}" value="${esc(e.fragment)}" data-pe-fragment="${i}">
      <input placeholder="${tx("input.paymentEvidenceAsOf")}" value="${esc(e.asOf)}" data-pe-asof="${i}">
      <label><input type="checkbox" data-pe-confirmed="${i}" ${e.humanStatus === "CONFIRMED_BY_OWNER" ? "checked" : ""}> ${tx("input.ownerConfirmed")}</label>
      <button type="button" class="x" data-pe-del="${i}" aria-label="${tx("input.delete")}">✕</button>
    </div>`).join("");
  $("payment-evidence-rows").innerHTML = evidenceRows;
  wirePaymentEvidenceList();
}

function wirePaymentEvidenceList() {
  document.querySelectorAll("[data-pe-state],[data-pe-label],[data-pe-source],[data-pe-fragment],[data-pe-asof],[data-pe-confirmed]").forEach((el) => el.addEventListener("change", (event) => {
    const key = Object.keys(event.target.dataset).find((item) => item.startsWith("pe"));
    const i = Number(event.target.dataset[key]);
    const item = window.__paymentEvidence[i];
    if (!item) return;
    const field = key.replace(/^pe/, "").replace(/^./, (char) => char.toLowerCase());
    if (field === "state") item.state = event.target.value;
    else if (["label", "source", "fragment", "asof"].includes(field)) item[field === "asof" ? "asOf" : field] = event.target.value;
    else if (field === "confirmed") item.humanStatus = event.target.checked ? "CONFIRMED_BY_OWNER" : "PENDING_REVIEW";
  }));
  document.querySelectorAll("[data-pe-del]").forEach((el) => el.addEventListener("click", (event) => { const i = Number(event.target.dataset.peDel); window.__paymentEvidence.splice(i, 1); rerenderLists(); }));
  const add = document.querySelector('[data-add="pe"]');
  if (add) add.addEventListener("click", () => { window.__paymentEvidence.push({ label: "", state: "UNKNOWN", source: "", fragment: "", humanStatus: "PENDING_REVIEW" }); rerenderLists(); });
}

function renderQuoteList() {
  const rows = (window.__quotes || []).map((q, i) => `
    <div class="list-row">
      <input placeholder="${tx("input.quoteBasis")}" value="${esc(q.basis)}" data-q-basis="${i}">
      <label><input type="checkbox" data-q-complete="${i}" ${q.complete ? "checked" : ""}> ${tx("input.complete")}</label>
      <button type="button" class="x" data-q-del="${i}" aria-label="${tx("input.delete")}">✕</button>
    </div>`).join("");
  $("quote-rows").innerHTML = rows;
  wireList("q", ["basis", "complete", "del"]);
}

function wireList(prefix, fields) {
  fields.forEach((f) => {
    document.querySelectorAll(`[data-${prefix}-${f}]`).forEach((el) => {
      el.addEventListener("change", (ev) => {
        const i = Number(ev.target.dataset[`${prefix}${f[0].toUpperCase()}${f.slice(1)}`] ?? ev.target.dataset[`${prefix}${f}`]);
        const arr = { c: window.__contradictions, u: window.__unknowns, p: window.__payments, q: window.__quotes }[prefix];
        if (!arr || arr[i] == null) return;
        if (f === "label" || f === "detail" || f === "basis") arr[i][f] = ev.target.value;
        else if (f === "amount" || f === "days") arr[i][f === "amount" ? "amountCny" : "daysFromSign"] = ev.target.value === "" ? "" : Number(ev.target.value);
        else if (f === "complete" || f === "material" || f === "resolved" || f === "blocks") arr[i][f] = ev.target.checked;
        else if (f === "del") { arr.splice(i, 1); rerenderLists(); }
      });
    });
  });
  document.querySelectorAll(`[data-add="${prefix}"]`).forEach((el) => {
    el.addEventListener("click", () => {
      const arr = { c: window.__contradictions, u: window.__unknowns, p: window.__payments, q: window.__quotes }[prefix];
      arr.push(prefix === "q" ? { basis: "", complete: false } : prefix === "p" ? { label: "", amountCny: "", daysFromSign: "", complete: false } : { label: "", detail: "", ...(prefix === "c" ? { material: false, resolved: false } : { blocks: false }) });
      rerenderLists();
    });
  });
}
function rerenderLists() {
  renderContradictionList();
  renderUnknownList();
  renderPaymentList();
  renderQuoteList();
}

function esc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// --- run ---------------------------------------------------------------------
$("btn-run").addEventListener("click", () => {
  const input = mode === "sample" ? null : collectBlankInput();
  current = opportunityForAssessment(mode, current, input);
  fxReference = null;
  fxFetchMessage = "";
  window.__lastInput = input;
  runAssessment();
  scrollToResult();
});

function runAssessment() {
  engine = evaluateDecision(current);
  humanDecision = null;
  humanNote = "";
  selectedPathId = null;
  decisionPathExperiment = current?.id === "OPP-2026-008" ? createDecisionPathExperiment(current) : null;
  renderResult();
}

function scrollToResult() {
  const el = $("result-area");
  if (el && !el.hidden) el.scrollIntoView({ behavior: "smooth", block: "start" });
  else $("workbench").scrollIntoView({ behavior: "smooth", block: "start" });
}

// --- result view -------------------------------------------------------------
function renderResult() {
  $("result-area").hidden = false;
  const g = engine;
  const next = dedupePreserveOrder([
    ...g.materialContradictions.map((c) => c.resolveWith),
    ...g.blockingUnknowns.map((u) => u.resolveWith),
    ...(g.termsIncomplete && current.commercialTerms.resolveWith ? [current.commercialTerms.resolveWith] : []),
    ...(g.weakEvidence ? [tx("next.evidence")] : []),
    ...(current.quoteComparabilityAssessed === false ? [tx("next.compareQuotes")] : []),
  ].filter(Boolean));

  // what would change this decision — derived from blockers, business language
  const wouldChange = [];
  if (g.materialContradictions.length) wouldChange.push(tx("next.pursueMayOpen"));
  if (g.blockingUnknowns.length) wouldChange.push(tx("next.resolveUnknown"));
  if (g.termsIncomplete) wouldChange.push(tx("next.resolveTerms"));
  if (g.weakEvidence || g.strongEvidence === false) wouldChange.push(tx("next.evidence"));
  if (g.kycGate === "SANCTIONS_VETO") wouldChange.push(tx("next.resolveKyc"));
  if (g.kycGate === "KYC_INCOMPLETE") wouldChange.push(tx("next.completeKyc"));
  if (g.marginGate === "BELOW_THRESHOLD") wouldChange.push(tx("next.recheckMargin"));
  if (!wouldChange.length && g.recommended === "HOLD_FOR_EVIDENCE") wouldChange.push(tx("next.missing"));
  if (!wouldChange.length) wouldChange.push(tx("next.nothingBlocks"));

  // memo-style status counts (presentation only — derived from existing engine output)
  // "Control items" is precise: contradictions / weak evidence / UNKNOWNs govern the
  // position but are not all vetoes — the term avoids implying every item blocks.
  const nControl = g.materialContradictions.length + (g.termsIncomplete ? 1 : 0) + g.blockingUnknowns.length + (g.weakEvidence || g.strongEvidence === false ? 1 : 0);
  const nUnknown = g.blockingUnknowns.length;
  const nextBestAction = next.length ? localizeEvidenceText(next[0], language) : tx("next.nothingBlocks");

  $("result-rec").innerHTML = `
    <div id="result-decision" class="dl-decision">
      <div class="glance-rec">
        <span class="muted dl-label">${tx("result.recommendation")}</span>
        <span class="rec-tag ${tagClass(g.recommended)}">${stateLabel(g.recommended)}</span>
        <span class="muted dl-deterministic">${tx("result.deterministic")}</span>
      </div>
      <div class="dl-counts"><b>${nControl}</b> ${tx("result.controlItems")} · <b>${nUnknown}</b> ${tx("status.unknown")}</div>
    </div>
    <div id="result-control" class="dl-grid">
      <div class="glance-col"><h4>${tx("result.why")}</h4><ul>${g.reasons.map((r) => `<li>${esc(localizeReason(r, language, current.quoteComparabilityAssessed !== false))}</li>`).join("")}</ul></div>
      <div class="glance-col"><h4>${tx("result.controlItems")}</h4>${g.materialContradictions.length || g.termsIncomplete || g.blockingUnknowns.length ? `<ul>${[
        ...g.materialContradictions.map((c) => `<li>${tx("result.materialContradiction")}: ${esc(displayEvidenceLabel(c))} (${tx("result.unresolved")})</li>`),
        ...(g.termsIncomplete ? [`<li>${tx("result.termsIncomplete")}</li>`] : []),
        ...g.blockingUnknowns.map((u) => `<li>${tx("result.blockingUnknown")}: ${esc(displayEvidenceLabel(u))}</li>`),
        ...(g.weakEvidence ? [`<li>${tx("result.evidenceLow")}</li>`] : []),
      ].join("")}</ul>` : `<span class="muted">${tx("result.noBlockers")}</span>`}</div>
    </div>
    <div class="dl-next-move">
      <span class="muted dl-label">${tx("result.nextBestAction")}</span>
      <strong>${esc(nextBestAction)}</strong>
    </div>
    <details class="dl-detail" ${mode === "blank" ? "" : ""}>
      <summary>${tx("result.detailToggle")}</summary>
      <div class="dl-detail-grid">
        <div class="dl-grid">
          <div class="glance-col"><h4>${tx("result.missing")}</h4><ul>${[
            ...g.blockingUnknowns.map((u) => `<li>${esc(displayEvidenceLabel(u))}</li>`),
            ...(g.weakEvidence || g.strongEvidence === false ? [`<li>${tx("result.evidenceNotStrong")}</li>`] : []),
            ...(g.kycGate === "ABSENT" && mode === "blank" ? [`<li>${tx("input.kyc")} — ${tx("result.notAssessed")}</li>`] : []),
            ...(g.marginGate === "ABSENT" && mode === "blank" ? [`<li>${tx("input.margin")} — ${tx("result.notAssessed")}</li>`] : []),
            ...(current.quoteComparabilityAssessed === false ? [`<li>${tx("input.quoteComparability")} — ${tx("result.notAssessed")}</li>`] : []),
          ].join("") || `<span class="muted">${tx("result.none")}</span>`}</ul></div>
          <div class="glance-col"><h4>${tx("result.contradictions")}</h4>${current.contradictions.length ? `<ul>${current.contradictions.map((c) => `<li>${esc(displayEvidenceLabel(c))}${c.material ? ` (${tx("input.material")})` : ""} — ${c.status === "RESOLVED" ? tx("input.resolved") : tx("result.unresolved")}</li>`).join("")}</ul>` : `<span class="muted">${tx("result.noneRecorded")}</span>`}</div>
        </div>
        <div class="dl-grid dl-next">
          <div class="glance-col"><h4>${tx("result.verifyNext")}</h4>${next.length ? `<ul>${next.map((n) => `<li>${esc(localizeEvidenceText(n, language))}</li>`).join("")}</ul>` : `<span class="muted">${tx("result.noFurtherEvidence")}</span>`}</div>
          <div class="glance-col"><h4>${tx("result.wouldChange")}</h4><ul>${wouldChange.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>
        </div>
      </div>
    </details>
    <p class="glance-note dl-note">${tx("boundary.note")}</p>
  `;

  const commercialView = buildCommercialViewModel(current, g, decisionPathExperiment);
  const tradeView = buildTradeDealViewModel(current, g);
  const economicsInput = current.economics || {};
  const economics = buildEconomicsBridge(economicsInput);
  const momentum = buildCommercialMomentum(current, economics);
  const coverage = buildEvidenceCoverage(current, economics);
  // Snapshot 控制原因：以實際矛盾／卡點標籤取代泛化句（僅由既有資料組裝，
  // 不新增任何判斷或數字；「把卡點講具體」）。
  // 聚焦真正的控制因素（矛盾與阻塞未知）；terms/evidence 屬衍生狀態，
  // 已在其專屬區塊呈現，不在此重複堆疊。
  const ownerControlFacts = [
    ...g.materialContradictions.map((c) => ownerEvidenceLabel(c)),
    ...g.blockingUnknowns.map((u) => ownerEvidenceLabel(u)),
  ];
  const traceControlFacts = [
    ...g.materialContradictions.map((c) => displayEvidenceLabel(c)),
    ...g.blockingUnknowns.map((u) => displayEvidenceLabel(u)),
  ];
  const currency = economicsInput.currency || "CNY";
  const revenueDisplay = economics.revenue == null ? null : economicsValue(economics.revenue, currency);
  const netDisplay = economics.expectedNetContribution == null ? null : economicsValue(economics.expectedNetContribution, currency);
  $("first-reply").hidden = mode !== "sample" || !g.materialContradictions.some(item => item.id === "CTR-1");
  if (!$("first-reply").hidden) renderReply();
  const review = $("outcome-review");
  review.hidden = $("first-reply").hidden;
  if (!review.hidden) mountOutcome(review, language === "zh-TW", stateLabel(g.recommended));
  renderBossThree(buildBossThree({
    paymentEvidence: tradeView.structure.paymentEvidence,
    delivery: tradeView.structure.delivery,
    timing: localizeOwnerFact(current.commercialContext?.timing || ""),
    recommended: g.recommended,
    controls: nControl,
    economics,
    currency,
  }), {
    recommended: g.recommended,
    revenueDisplay,
    netDisplay,
    hasValue: economics.revenue != null,
    controlsText: ownerControlFacts.length ? ownerControlFacts.join(" · ") : tx("result.noBlockers"),
    sampleConflict: mode === "sample" && g.materialContradictions.some(item => item.id === "CTR-1")
      ? current.sampleGuide?.[language === "zh-TW" ? "zh" : "en"]?.payment
      : null,
    nextBestAction,
    momentumScore: momentum.score,
    coverageScore: coverage.score,
  });
  renderCommitmentReview({ economics, exposure: g.exposure });
  renderExecutiveSnapshot({
    economics,
    tradeView,
    momentum,
    coverage,
    nextBestAction,
    control: traceControlFacts.length ? traceControlFacts.join(" · ") : tx("result.noBlockers"),
  });
  renderEconomicsBridge(economics, economicsInput.currency || "CNY");
  renderPriorityActions(commercialView);
  renderNegotiationPrep(tradeView);
  renderCommercialStructure(commercialView);
  renderCommercialContext({
    ...(current.commercialContext || {}),
    revenue: current.economics?.revenue,
    currency: current.economics?.currency,
  });
  renderTradeDeal(tradeView);
  renderDealBriefPreview({ engine: g, economics, tradeView, nextBestAction });
  // P1-2：sample 模式自動示範一次「補了證據，判斷會如何改變」——
  // 預設選取第一個會改變建議的假設（Decision Path 仍可手動切換）。
  if (decisionPathExperiment && mode === "sample" && !selectedPathId) {
    const firstChange = decisionPathExperiment.paths.find((p) => p.comparison?.decisionChanged);
    if (firstChange) selectedPathId = firstChange.id;
  }
  renderDecisionPath();
  renderFlipMap();
  renderSecurityFx();
  $("export-status").textContent = tx("export.ready") + " " + current.name;
  syncEvidenceRooms({ economics, commercialView, tradeView, momentum, coverage, nextBestAction, recommended: g.recommended, currency, g });

  // human decision — separate from the engine recommendation
  $("human-state-buttons").innerHTML = DECISION_STATES.map(
    (s) => `<button type="button" data-hstate="${s}" class="${humanDecision === s ? "sel" : ""}">${stateLabel(s)}</button>`,
  ).join("");
  $("human-state-buttons").querySelectorAll("button").forEach((b) => {
    b.addEventListener("click", () => {
      humanDecision = b.dataset.hstate;
      renderHumanDecision();
    });
  });
  $("human-note").value = humanNote;
  renderHumanDecision();
}

// Flip map: which confirmations move the recommendation, in the engine's own
// gate order, and which findings would move it the other way. Every state is a
// hypothetical run of evaluateDecision(); see flip-map.js.
const TRADE_PROFIT_NAVIGATOR_BASE = "https://apchen1978.github.io/trade-profit-navigator-demo/?case=gulf-001";
// The profit navigator is bilingual too and defaults to Chinese, so English links carry ?lang=en.
const tradeProfitNavigatorUrl = () => TRADE_PROFIT_NAVIGATOR_BASE + (language === "en" ? "&lang=en" : "");
let lastFlipMap = null;

function flipStateChip(state) {
  return `<span class="rec-tag ${tagClass(state)}">${stateLabel(state)}</span>`;
}

function flipStepTitle(step) {
  const label = esc(localizeEvidenceText(step.label || "", language));
  return pathText(`flip.step.${step.kind}`, { label });
}

function renderFlipMap() {
  const area = $("flip-map-area");
  if (!area) return;
  if (!current) { lastFlipMap = null; area.innerHTML = ""; return; }
  const map = buildFlipMap(current);
  lastFlipMap = map;

  const steps = map.route.steps.map((step, index) => {
    const effect = !step.simulable
      ? `<span class="flip-effect data">${tx("flip.needsRealData")}</span>`
      : step.flips
        ? `<span class="flip-effect">${pathText("flip.stepFlips", { state: flipStateChip(step.after) })}</span>`
        : `<span class="flip-effect quiet">${pathText("flip.stepHolds", { state: stateLabel(step.after) })}</span>`;
    const doc = step.resolveWith ? `<span class="flip-doc">${esc(localizeEvidenceText(step.resolveWith, language))}</span>` : "";
    const clearedName = (id) => {
      const known = (current.unknowns || []).find((u) => u.id === id);
      return known ? `${id} ${localizeEvidenceText(known.label, language)}` : id;
    };
    const also = step.clears && step.clears.length > 1
      ? `<span class="flip-doc">${pathText("flip.alsoClears", { ids: esc(step.clears.slice(1).map(clearedName).join(", ")) })}</span>` : "";
    return `<li class="flip-step ${step.flips ? "flips" : ""}"><span class="flip-no">${index + 1}</span><div><strong class="flip-step-title">${flipStepTitle(step)}</strong>${doc}${also}${effect}</div></li>`;
  }).join("");

  let routeEnd = "";
  if (map.terminal.length) {
    routeEnd = `<ul class="flip-terminal">${map.terminal.map((t) => `<li>${tx(`flip.terminal.${t.id}`)}</li>`).join("")}</ul><p class="flip-note">${tx("flip.stoppedTerminal")}</p>`;
  } else if (map.route.reachedPursueNow && map.route.steps.length) {
    routeEnd = `<p class="flip-note">${tx("flip.reached")}</p>`;
  } else if (map.route.stoppedBecause === "payment-events") {
    routeEnd = `<p class="flip-note">${tx("flip.stoppedData")}</p>`;
  } else if (!map.route.steps.length) {
    routeEnd = `<p class="flip-note">${tx("flip.noSteps")}</p>`;
  } else if (!map.route.reachedPursueNow) {
    routeEnd = `<p class="flip-note">${tx("flip.stoppedOther")}</p>`;
  }

  const flipping = map.singles.filter((s) => s.flips);
  const masked = map.singles.some((s) => !s.flips);
  const flipLabel = (s) => {
    const step = map.route.steps.find((x) => x.id === s.id);
    return step ? flipStepTitle(step) : s.id;
  };
  const mask = map.singles.length && masked
    ? `<div class="flip-block"><h4>${tx("flip.maskTitle")}</h4><p>${flipping.length ? pathText("flip.maskOne", { flipping: flipping.map(flipLabel).join(" / ") }) : tx("flip.maskNone")}</p></div>`
    : "";

  const adverse = map.adverse.map((a) => `<li class="${a.changes ? "" : "masked"}"><span>${tx(`flip.down.${a.id}`)}</span>${a.changes ? `<span class="flip-to">${flipStateChip(a.state)}</span>` : `<span class="flip-effect quiet">${tx("flip.downMasked")}</span>`}</li>`).join("");

  let economics = "";
  if (map.economics) {
    const e = map.economics;
    const money = (v) => economicsValue(v, e.currency || "CNY");
    const pct = (v) => (v == null ? "?" : (Math.round(v * 10) / 10).toString());
    economics = `<div class="flip-block"><h4>${tx("flip.econTitle")}</h4><p>${pathText(e.basis === "AFTER_FUNDING" ? "flip.econBody" : "flip.econBodyBefore", { net: money(e.net), before: money(e.beforeFunding), funding: money(e.fundingCost), min: money(e.minimum), gap: money(e.gap), pctRev: pct(e.gapPctOfRevenue), pctNet: pct(e.gapPctOfNet) })}</p>${e.gateActive ? `<p>${tx("flip.econGate")}</p>` : ""}${current.id === "OPP-2026-008" ? `<p>${tx("flip.econNext")} <a href="${tradeProfitNavigatorUrl()}" target="_blank" rel="noopener noreferrer">${tx("flip.econLink")}</a></p>` : ""}</div>`;
  }

  area.innerHTML = `
    <h2>${tx("flip.heading")}</h2>
    <p class="path-warning">${tx("flip.warning")}</p>
    <div class="flip-block">
      <h4>${tx("flip.upsideTitle")}</h4>
      <p class="flip-start"><span class="muted">${tx("flip.start")}</span> ${flipStateChip(map.current)}</p>
      ${steps ? `<ol class="flip-steps">${steps}</ol>` : ""}
      ${routeEnd}
    </div>
    ${mask}
    <div class="flip-block"><h4>${tx("flip.downTitle")}</h4><ul class="flip-adverse">${adverse}</ul></div>
    ${economics}
    <p class="flip-human">${tx("path.humanBoundary")}</p>
  `;
}

// Payment security (L/C, credit insurance) and currency exposure. Both are
// assessed from the opportunity's own fields; neither changes the decision
// engine. They reach it only as registered UNKNOWNs (see derived-unknowns.js).
// The reference exchange rate is fetched only when the user presses the button.

const todayIso = () => new Date().toISOString().slice(0, 10);
const round1 = (v) => (Math.round(v * 10) / 10).toString();

function renderSecurityFx() {
  const area = $("security-fx-area");
  if (!area) return;
  if (!current) { lastSecurity = null; lastFx = null; area.innerHTML = ""; return; }
  const currency = current.economics?.currency || "CNY";
  const money = (v) => economicsValue(v, currency);
  const sec = assessPaymentSecurity(current);
  const fx = assessFx(current, { today: todayIso(), reference: fxReference });
  lastSecurity = current.paymentSecurity ? sec : null;
  lastFx = fx;

  // ---- payment security
  let secHtml;
  if (!current.paymentSecurity) {
    secHtml = `<p class="muted">${tx("sec.notAssessed")}</p>`;
  } else {
    const statusText = (s) => tx(`sec.status.${s}`);
    const lcLine = `${statusText(sec.lc.status)}${sec.lc.status === "IN_PLACE" ? ` · ${tx(`sec.confirmed.${sec.lc.confirmed}`)}${sec.lc.coveragePct === null ? "" : ` · ${pathText("sec.coverage", { pct: sec.lc.coveragePct })}`}` : ""}`;
    const insLine = `${statusText(sec.insurance.status)}${sec.insurance.status === "IN_PLACE" && sec.insurance.coveragePct !== null ? ` · ${pathText("sec.coverage", { pct: sec.insurance.coveragePct })}` : ""}`;
    const costs = sec.costs.length
      ? sec.costs.map((c) => `${tx(c.id === "lc" ? "sec.lc" : "sec.insurance")}: ${c.amount === null ? tx("sec.costUnknown") : money(c.amount)}`).join(" · ")
      : "";
    const registered = current.unknowns?.find((u) => u.id === "UNK-SEC");
    secHtml = `
      <div class="sec-state ${sec.needsAttention ? "warn" : "ok"}">${tx(`sec.state.${sec.state}`)}</div>
      <dl class="sec-grid">
        <div><dt>${tx("sec.exposure")}</dt><dd>${sec.exposure === null ? tx("economics.notCalculated") : money(sec.exposure)}<small>${tx(sec.exposureKnown ? "sec.exposureKnown" : "sec.exposureUnknown")}</small></dd></div>
        <div><dt>${tx("sec.lc")}</dt><dd>${esc(lcLine)}</dd></div>
        <div><dt>${tx("sec.insurance")}</dt><dd>${esc(insLine)}</dd></div>
        <div><dt>${tx("sec.covered")}</dt><dd>${sec.secured === null ? "?" : money(sec.secured)}</dd></div>
        <div><dt>${tx("sec.residual")}</dt><dd>${sec.residual === null ? "?" : money(sec.residual)}</dd></div>
        ${costs ? `<div><dt>${tx("sec.cost")}</dt><dd>${esc(costs)}</dd></div>` : ""}
      </dl>
      <p class="sec-note">${tx("sec.note")}</p>
      ${registered ? `<p class="flip-note">${tx("sec.registered")} ${pathText("sec.howToClear", { how: esc(localizeEvidenceText(registered.resolveWith, language)) })}</p>` : ""}`;
  }

  // ---- currency
  let fxHtml;
  if (fx.state === "NOT_ASSESSED") fxHtml = `<p class="muted">${tx("fx.notAssessed")}</p>`;
  else if (fx.state === "NO_EXPOSURE") fxHtml = `<p>${tx("fx.noExposure")}</p>`;
  else if (fx.state === "UNKNOWN") fxHtml = `<p>${tx("fx.unknown")}</p>`;
  else {
    const info = fx.rateInfo;
    const rateLine = info.rate === null
      ? tx("fx.rateUnknown")
      : pathText("fx.rateLine", { rate: info.rate, cost: esc(fx.costCurrency), quote: esc(fx.quote ?? ""), asOf: info.asOf ? esc(info.asOf) : tx("fx.dateUnknown"), source: esc(info.source ? localizeEvidenceText(info.source, language) : tx("fx.sourceUnknown")) });
    const stale = info.stale ? ` <strong class="fx-stale">${pathText("fx.stale", { days: info.ageDays })}</strong>` : "";
    const moves = fx.moves.map((m) => `<li>${pathText("fx.moveRow", { pct: m.pct, impact: money(m.impact), used: m.headroomUsedPct === null ? "?" : Math.round(m.headroomUsedPct) })}</li>`).join("");
    const shift = fx.referenceShift;
    const shiftHtml = shift ? `
      <div class="fx-ref">
        <p>${pathText("fx.refResult", { rate: shift.referenceRate, asOf: esc(shift.asOf || ""), source: esc(shift.source || "") })}${fxReference?.attribution ? ` <a href="${esc(fxReference.attribution)}" target="_blank" rel="noopener noreferrer">${tx("fx.fetchAttrib")}</a>` : ""}</p>
        <p>${shift.changePct >= 0
          ? pathText("fx.refShift", { pct: round1(Math.abs(shift.changePct)), cost: esc(fx.costCurrency), quote: esc(fx.quote ?? ""), impact: money(Math.round(Math.abs(shift.impact))), used: shift.headroomUsedPct === null ? "?" : Math.round(shift.headroomUsedPct) })
          : pathText("fx.refShiftBelow", { pct: round1(Math.abs(shift.changePct)), cost: esc(fx.costCurrency), quote: esc(fx.quote ?? ""), impact: money(Math.round(Math.abs(shift.impact))) })}
          ${shift.exceedsHeadroom ? `<strong>${tx("fx.refExceeds")}</strong>` : ""} ${current.synthetic ? tx("fx.refSynthetic") : ""}</p>
        ${current.synthetic ? "" : `<button type="button" class="secondary" id="fx-use-rate">${tx("fx.useRate")}</button>`}
      </div>` : "";
    fxHtml = `
      <div class="sec-state ${fx.needsAttention ? "warn" : "ok"}">${tx(`fx.state.${fx.state}`)}${fx.hedgeUnknown ? ` · ${tx("fx.hedge.UNKNOWN")}` : ` · ${tx(`fx.hedge.${fx.hedge}`)}${fx.hedgedPct ? ` ${pathText("fx.hedgedPct", { pct: fx.hedgedPct })}` : ""}`}</div>
      <dl class="sec-grid">
        <div><dt>${pathText("fx.exposure", { cost: esc(fx.costCurrency) })}</dt><dd>${money(fx.exposed)}<small>${fx.costSharePct}%</small></dd></div>
        <div><dt>${tx("fx.unhedged")}</dt><dd>${money(fx.unhedged)}</dd></div>
        <div><dt>${tx("fx.rate")}</dt><dd>${rateLine}${stale}</dd></div>
        ${fx.breakEvenMovePct === null ? "" : `<div><dt>${tx("fx.headroom")}</dt><dd>${fx.headroom === null ? "?" : money(fx.headroom)}</dd></div>`}
      </dl>
      ${fx.breakEvenMovePct === null ? "" : `<p class="flip-note">${pathText("fx.breakEven", { pct: round1(fx.breakEvenMovePct), cost: esc(fx.costCurrency) })}</p>`}
      <h4>${tx("fx.movesTitle")}</h4>
      <ul class="fx-moves">${moves}</ul>
      ${shiftHtml}
      <div class="fx-fetch">
        <button type="button" class="secondary" id="fx-fetch-btn" ${fxFetching ? "disabled" : ""}>${tx(fxFetching ? "fx.fetching" : "fx.fetch")}</button>
        ${fxFetchMessage ? `<span class="fx-msg" role="status">${esc(fxFetchMessage)}</span>` : ""}
      </div>
      <p class="sec-note">${tx("fx.fetchNote")}</p>
      ${current.unknowns?.some((u) => u.id === "UNK-FX") ? `<p class="sec-note">${tx("fx.unknownRegistered")}</p>` : ""}`;
  }

  area.innerHTML = `
    <h2>${tx("sec.heading")}</h2>
    <p class="path-warning">${tx("sec.boundary")}</p>
    <div class="flip-block"><h4>${tx("sec.title")}</h4>${secHtml}</div>
    <div class="flip-block"><h4>${tx("fx.title")}</h4>${fxHtml}</div>
  `;
}

async function fetchFxReference() {
  const fx = current?.fx;
  if (!fx || fxFetching) return;
  fxFetching = true;
  fxFetchMessage = "";
  renderSecurityFx();
  const result = await fetchReferenceRateGuarded({ quote: fx.quoteCurrency, cost: fx.costCurrency });
  fxFetching = false;
  if (result.ok) {
    fxReference = { rate: result.rate, asOf: result.asOf, source: result.source, attribution: result.attribution };
    fxFetchMessage = "";
  } else if (result.reason === "COOLDOWN") {
    fxFetchMessage = pathText("fx.cooldown", { sec: Math.ceil(result.retryInMs / 1000) });
  } else {
    fxFetchMessage = pathText("fx.fetchFailed", { reason: result.reason === "ALL_PROVIDERS_FAILED" ? tx("fx.reason.unavailable") : result.reason });
  }
  renderSecurityFx();
}

// One delegated listener: the button is re-created on every render.
$("security-fx-area")?.addEventListener("click", (event) => {
  if (event.target.closest("#fx-fetch-btn")) fetchFxReference();
  if (event.target.closest("#fx-use-rate") && fxReference && current?.fx) {
    current.fx = { ...current.fx, rate: fxReference.rate, asOf: fxReference.asOf, source: fxReference.source };
    $("in-fx-rate").value = fxReference.rate;
    $("in-fx-asof").value = fxReference.asOf;
    $("in-fx-source").value = fxReference.source;
    fxReference = null;
    renderSecurityFx();
  }
});

const pathTitleKey = { "CP-1": "path.cp1", "CP-2": "path.cp2", "CP-3R": "path.cp3", "CP-4": "path.cp4" };
const pathSourceKey = { "CP-1": "path.cp1Source", "CP-2": "path.cp2Source", "CP-3R": "path.cp3Source", "CP-4": "path.cp4Source" };

function decisionPathControlItems(result) {
  return [
    ...result.materialContradictions.map((c) => pathText("path.control.contradiction", { label: localizeEvidenceText(c.label, language) })),
    ...result.blockingUnknowns.map((u) => pathText("path.control.unknown", { label: localizeEvidenceText(u.label, language) })),
    ...(result.termsIncomplete ? [tx("path.control.terms")] : []),
    ...(result.kycGate === "KYC_INCOMPLETE" ? [tx("path.control.kyc")] : []),
    ...(result.marginGate === "BELOW_THRESHOLD" ? [tx("path.control.margin")] : []),
    ...(!result.exposure.computed ? [tx("path.control.payment")] : []),
  ];
}

function pathChangeType(type) {
  return {
    quoteBasesComparable: "quote",
    materialContradictions: "contradiction",
    blockingUnknowns: "unknown",
    termsIncomplete: "terms",
    kycGate: "kyc",
    marginGate: "margin",
  }[type] || type;
}

function decisionPathChangeText(change, changed) {
  const key = `${changed ? "path.changed" : "path.unchanged"}.${pathChangeType(change.type)}`;
  return tx(key);
}

function pathBlockText(item) {
  const key = { terms: "path.control.terms", kyc: "path.control.kyc", kycVeto: "path.control.kycVeto", margin: "path.control.margin", payment: "path.control.payment" }[item.type];
  return key ? tx(key) : localizeEvidenceText(item.label, language);
}

function pathTraceFields(fields) {
  const labels = {
    "contradictions[CTR-1].status": "付款條件矛盾 (CTR-1)",
    "unknowns[UNK-1]": "已釋出的訂單數量 (UNK-1)",
    "unknowns[UNK-2]": "最終付款條件 (UNK-2)",
    "unknowns[UNK-3]": "安裝與進口責任 (UNK-3)",
    "commercialTerms.detail": "完整商務條件",
  };
  const english = {
    "contradictions[CTR-1].status": "Payment-terms contradiction (CTR-1)",
    "unknowns[UNK-1]": "Released order volume (UNK-1)",
    "unknowns[UNK-2]": "Final payment terms (UNK-2)",
    "unknowns[UNK-3]": "Installation and import liability (UNK-3)",
    "commercialTerms.detail": "Complete commercial terms",
  };
  const map = language === "zh-TW" ? labels : english;
  return fields.map((field) => map[field] || field.replace(/\[(?:CTR|UNK)-\d+\]/g, "")).join(" · ");
}

function renderDecisionPath() {
  const area = $("decision-path-area");
  if (!area) return;
  if (!decisionPathExperiment || !current || current.id !== "OPP-2026-008") {
    area.hidden = true;
    return;
  }
  area.hidden = false;
  const experiment = decisionPathExperiment;
  const controls = decisionPathControlItems(experiment.current);
  $("decision-path-current").innerHTML = `
    <div class="path-current"><span class="muted">${tx("path.currentDecision")}</span><span class="rec-tag ${tagClass(experiment.current.recommended)}">${stateLabel(experiment.current.recommended)}</span></div>
    <h4>${tx("path.currentControls")}</h4>
    ${controls.length ? `<ul class="path-list">${controls.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>` : `<p class="muted">${tx("path.noOpenGates")}</p>`}
  `;
  $("decision-path-options").innerHTML = experiment.paths.map((path) => `
    <button type="button" class="secondary ${selectedPathId === path.id ? "sel" : ""}" data-path-id="${path.id}">
      <span class="path-option-id">${tx("path.option")} ${experiment.paths.indexOf(path) + 1}</span>${tx(pathTitleKey[path.id])}
    </button>
  `).join("");
  $("decision-path-options").querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => {
      selectedPathId = button.dataset.pathId;
      renderDecisionPath();
    });
  });
  $("decision-path-empty").hidden = Boolean(selectedPathId);
  const selected = experiment.paths.find((path) => path.id === selectedPathId);
  const detail = $("decision-path-detail");
  if (!selected) {
    detail.hidden = true;
    return;
  }
  detail.hidden = false;
  const changed = selected.comparison.changed.map((item) => decisionPathChangeText(item, true));
  const unchanged = selected.comparison.unchanged.map((item) => decisionPathChangeText(item, false));
  const blocks = selected.stillBlocks.map(pathBlockText);
  detail.innerHTML = `
    <p class="path-warning">${tx("path.hypotheticalWarning")}</p>
    <h3>${tx("path.evidenceChange")}</h3>
    <p><strong>${tx(pathTitleKey[selected.id])}</strong><br>${tx(pathSourceKey[selected.id])}</p>
    <div class="path-columns">
      <div><h4>${tx("path.current")}</h4><p><span class="rec-tag ${tagClass(selected.current.recommended)}">${stateLabel(selected.current.recommended)}</span></p></div>
      <div><h4>${tx("path.hypothetical")}</h4><p><span class="rec-tag ${tagClass(selected.hypothetical.recommended)}">${stateLabel(selected.hypothetical.recommended)}</span></p></div>
    </div>
    <p><strong>${selected.comparison.decisionChanged ? tx("path.changed") : tx("path.unchanged")}</strong><br>${selected.comparison.decisionChanged ? pathText("path.recommendationChanged", { from: stateLabel(selected.current.recommended), to: stateLabel(selected.hypothetical.recommended) }) : pathText("path.recommendationUnchanged", { state: stateLabel(selected.current.recommended) })}</p>
    <div class="path-columns">
      <div><h4>${tx("path.whatChanged")}</h4><ul>${(changed.length ? changed : [tx("path.noFact")]).map((item) => `<li>${esc(item)}</li>`).join("")}</ul></div>
      <div><h4>${tx("path.whatDidNotChange")}</h4><ul>${unchanged.map((item) => `<li>${esc(item)}</li>`).join("")}</ul></div>
    </div>
    <div class="path-detail"><h4>${tx("path.stillBlocks")}</h4>${blocks.length ? `<ul>${blocks.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>` : `<p>${tx("path.noOpenGates")}</p>`}</div>
    <div class="path-detail"><h4>${tx("path.human")}</h4><p>${tx("path.humanBoundary")}</p></div>
    <details class="path-trace"><summary>${tx("path.trace")}</summary><p>${esc(selected.manifest.semanticNote)}</p><p>${esc(pathTraceFields(selected.manifest.fieldsAffected))}</p></details>
  `;
}

function renderHumanDecision() {
  const note = $("human-note").value;
  $("human-decision-status").innerHTML = humanDecision
    ? `<span class="${engine.available?.[humanDecision] === false ? "muted" : "ok-tag"}">${tx("result.humanDecision")}${stateLabel(humanDecision)}${note ? " — " + esc(note) : ""}</span>`
    : `<span class="muted">${tx("result.noHumanDecision")}</span>`;
  $("human-state-buttons").querySelectorAll("button").forEach((button) => {
    button.classList.toggle("sel", button.dataset.hstate === humanDecision);
  });
  const next = ownerFollowUp(humanDecision, engine, language, current);
  const summary = buildFinalDecisionSummaryState({
    humanDecision,
    humanNote: note,
    nextAction: next,
  });
  const summaryArea = $("final-decision-summary");
  summaryArea.hidden = !summary.active;
  $("decision-warning").hidden = !next?.warning;
  $("decision-warning").textContent = next?.warning || "";
  if (!summary.active) return;
  $("final-decision-value").textContent = stateLabel(summary.decision);
  $("final-decision-note").textContent = summary.note || tx("result.finalDecisionNoNote");
  const actionArea = $("final-decision-next-action");
  actionArea.hidden = !summary.nextAction;
  if (summary.nextAction) {
    $("final-decision-action-title").textContent = summary.nextAction.title;
    $("final-decision-action-why").textContent = summary.nextAction.why;
  }
}

$("human-note").addEventListener("input", (e) => { humanNote = e.target.value; renderHumanDecision(); });
$("btn-export-md").addEventListener("click", () => exportCurrentDealBrief("md"));
$("btn-export-txt").addEventListener("click", () => exportCurrentDealBrief("txt"));
$("btn-export-ledger").addEventListener("click", () => {
  const brief = currentDealBrief();
  if (!brief) {
    $("export-status").textContent = tx("export.beforeRun");
    return;
  }
  const result = downloadLedgerSnapshot(brief);
  $("export-status").textContent = tx("export.downloaded") + " " + result.filename;
});

// --- reset -------------------------------------------------------------------
$("btn-reset").addEventListener("click", () => {
  if (mode === "blank") {
    fillBlankIntake();
    current = null;
    engine = null;
    humanDecision = null;
    humanNote = "";
    $("result-area").hidden = true;
  } else {
    replyChoice = null;
    current = JSON.parse(JSON.stringify(opportunity));
    humanDecision = null;
    humanNote = "";
    runAssessment();
  }
});
$("btn-reset-2").addEventListener("click", () => $("btn-reset").click());

$("btn-home").addEventListener("click", () => {
  mode = null;
  if (window.location.hash) history.replaceState(null, "", window.location.pathname + window.location.search);
  showModeScreen();
});

// --- boot --------------------------------------------------------------------
applyLanguage();
showModeScreen();

// Deep-link support: #mode-sample / #mode-blank auto-open the chosen
// mode, so portfolio CTAs can take a first-time visitor straight into the
// completed example instead of asking them to start working immediately.
function bootFromHash() {
  const h = window.location.hash;
  if (h === "#mode-sample") $("mode-sample")?.click();
  else if (h === "#mode-blank") $("mode-blank")?.click();
}
window.addEventListener("hashchange", bootFromHash);
bootFromHash();

// Guide: opens once per visit for a first-time reader; ?guide=0 turns it off,
// and a link straight into the blank workbench skips it.
const guide = $("guide");
const openGuide = () => { if (!guide.open) guide.showModal(); };
const closeGuide = () => { if (guide.open) guide.close(); };
$("guide-open").addEventListener("click", openGuide);
$("guide-x").addEventListener("click", closeGuide);
$("guide-stay").addEventListener("click", closeGuide);
$("guide-go").addEventListener("click", () => { closeGuide(); openSampleReading(); });
guide.addEventListener("click", (event) => { if (event.target === guide) closeGuide(); }); // the dimmed backdrop
guide.addEventListener("close", () => {
  try { sessionStorage.setItem("cdd-guide-seen", "1"); } catch {}
  $("guide-open").focus({ preventScroll: true });
});
{
  let seen = false;
  try { seen = sessionStorage.getItem("cdd-guide-seen") === "1"; } catch {}
  const skip = new URLSearchParams(location.search).get("guide") === "0" || location.hash === "#mode-blank" || location.hash === "#mode-sample";
  if (!seen && !skip) openGuide();
}
