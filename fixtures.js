// fixtures.js — DEMO fixture for the Commercial Decision Desk prototype.
// EVERY record below is fabricated for demonstration. No real prospect,
// company, person, financial figure, or contact appears here. Do not treat
// any value as real commercial data.

export const SYNTHETIC_LABEL =
  "DEMO FIXTURE — every record is fabricated for demonstration. No real prospect, company, or financial figure.";

// Demo planning basis for supplier payments. The 30% deposit / 70% balance
// applies to PRODUCT COST (economics.directCost), never to the sale price: a
// factory is paid for the goods it makes, and the gap between price and cost is
// the deal's margin. Hypothetical FX, for demonstration only.
// Owner-approved synthetic teaching inputs; not a supplier quote.
import { GULF_BASELINE as baseline } from "./cases/gulf-hospitality-baseline.js";
const total = (unitCost) => Math.round(baseline.quantity * unitCost * 100) / 100;
export const GOODS_COST_USD = total(baseline.costsPerUnitUsd.goods);
export const PLANNING_FX_CNY_PER_USD = baseline.supplierPaymentFx.cnyPerUsd;
// Funding cost for the same case, taken from the Trade Profit Navigator (payment
// terms A, 8% a year on the money tied up until the buyer pays), rounded to whole
// USD. scripts/check-gulf-baseline.mjs recomputes it from the navigator.
export const FUNDING_COST_USD = 2856;

import { withDerivedUnknowns } from "./derived-unknowns.js";

const baseOpportunity = {
  id: "OPP-2026-008",
  caseBaseline: { id: baseline.id, version: baseline.version },
  synthetic: true,
  name: "Gulf Coast Hospitality — Interior Products Supply Inquiry",
  summary:
    "DEMO / HYPOTHETICAL: a Gulf-region hospitality procurement desk invites international suppliers to quote on a multi-property hotel interior-products rollout. The current commercial case is attractive, but the released volume and binding payment terms remain unresolved.",
  source: "Demo procurement notice + referral call note (both fabricated)",
  commercialContext: {
    product: "Hospitality interior products (demo)",
    buyerCompany: "Gulf Coast Hospitality Procurement (demo)",
    market: "UAE — Abu Dhabi hospitality projects (demo sample)",
    quantity: "12000",
    quantityUnit: "metres",
    timing: "First shipment target: 15 Sep 2026; installation window: Oct–Nov 2026 (demo)",
    relationship: "new",
    source: "Demo RFP + demo referral call note",
    contactRole: "Daniel Al-Mansoori — Regional Procurement Manager (demo contact)",
    purchasingAuthority: "yes",
    technicalAuthority: "yes",
    finalApprover: "unknown",
    accessDecisionMaker: "yes",
  },
  // Presentation-only teaching aid for the Sample path. It does not enter the
  // Decision Core, Momentum, Coverage, or a manual assessment.
  sampleGuide: {
    zh: {
      quantityPricing: "12,000 公尺為詢價文件的規劃基準（本案例的「公尺」指一公尺成品寬度，為成品供貨，不含現場安裝）；目標單價 USD 12／公尺（CIF），買方要求 5% 折讓。此數量尚非已承諾採購量。",
      payment: "詢價文件寫交付後 90 天付款；轉介紀錄僅提到 30% 預付款。其餘 70% 的觸發條件與日期仍為未知。",
      specification: "飯店室內產品；樣品／實樣 僅作規劃基準。飯店防焰與認證仍需以正式核准文件確認。",
      authority: "Daniel Al-Mansoori 為示範採購聯絡人；採購與技術路徑已知，但最終商務核准人仍為未知。",
      delivery: "示範基準報價為 CIF Khalifa Port；現場安裝、進口清關、關稅、保固與場地責任未被納入供貨範圍。",
      economics: "已填入收入、產品成本、貿易／物流、專案成本與風險準備金；邊際貢獻 USD 36,000，扣資金成本 USD 2,856 後的調整後邊際貢獻 USD 33,144，比底線 USD 28,800 多 USD 4,344，仍不是接受訂單的授權。每公尺 USD 6.60 的商品成本為示範假設，不代表任何供應商報價。",
    },
    en: {
      quantityPricing: "12,000 metres is the RFP planning basis (in this case, 'metre' means one metre of finished width, supplied as finished goods and excluding on-site installation); target price is USD 12/metre (CIF) with a requested 5% discount. It is not a committed purchase quantity.",
      payment: "The RFP says payment 90 days after delivery; a referral note only mentions 30% advance. No one has yet said when or on what trigger the remaining 70% is paid.",
      specification: "Hospitality interior products; the sample/mockup is planning-level only. Hospitality fire-rating and certification still need formal approval evidence.",
      authority: "Daniel Al-Mansoori is the demo procurement contact. Purchasing and technical paths are known; no one has yet named who gives final commercial approval.",
      delivery: "The demo baseline quote is CIF Khalifa Port. Site installation, import clearance, duty, warranty and site liability are outside the supply scope until confirmed.",
      economics: "Revenue, product cost, trade/logistics, deal-specific cost and contingency are recorded; contribution margin is USD 36,000, and USD 33,144 after USD 2,856 funding cost, USD 4,344 above the USD 28,800 minimum; this is not authority to accept the deal. The USD 6.60 per metre goods cost is a demo assumption, not a supplier quote.",
    },
  },
  economics: {
    currency: "USD",
    revenue: total(baseline.pricePerUnitUsd),
    directCost: GOODS_COST_USD,
    tradeCost: total(baseline.costsPerUnitUsd.tradeLogistics),
    dealSpecificCost: total(baseline.costsPerUnitUsd.dealSpecific),
    contingency: total(baseline.costsPerUnitUsd.contingency),
    minimumNetContribution: baseline.minimumNetContributionUsd,
    fundingCost: FUNDING_COST_USD,
  },
  trade: {
    deliveryTerm: "CIF",
    namedPlace: "Khalifa Port, Abu Dhabi (demo)",
  },
  dimensions: {
    buyerFit: {
      value: "HIGH",
      evidence: [
        { tier: "SUPPORTING", note: "Procurement notice names a dedicated buyer persona and states overseas sourcing is standard practice (demo)." },
        { tier: "SUPPORTING", note: "Referral call note records a scheduled follow-up with the procurement desk (demo)." },
      ],
    },
    categoryFit: {
      value: "HIGH",
      evidence: [
        { tier: "PRIMARY", note: "Product spec matches the core product category (demo spec doc)." },
      ],
    },
    evidenceQuality: {
      value: "MEDIUM",
      evidence: [
        { tier: "PRIMARY", note: "Demo product specification reviewed: agreed product scope; sample/mockup approval recorded for the planning basis." },
        { tier: "SUPPORTING", note: "Demo specification pack records drawing references, hospitality fire-rating requirements and certification review as part of the buyer's approval path; final acceptance evidence is not yet a released order condition." },
        { tier: "SUPPORTING", note: "Procurement notice + referral note (demo)." },
        { tier: "VERIFICATION_REQUIRED", note: "Indicative volume figures copied from a trade-aggregator summary; not yet confirmed against the buyer (demo)." },
      ],
    },
    importOpenness: {
      value: "HIGH",
      evidence: [
        { tier: "PRIMARY", note: "RFP text explicitly invites international suppliers and references an overseas delivery point (demo)." },
      ],
    },
    commercialFeasibility: {
      value: "CONDITIONAL",
      evidence: [
        { tier: "SUPPORTING", note: "The 12,000-metre MOQ baseline and Sep 2026 shipment window are feasible at current capacity (demo estimate)." },
        { tier: "SUPPORTING", note: "The baseline quote is CIF Khalifa Port; local delivery, installation, import clearance and duty remain outside the baseline supply scope unless separately confirmed (demo)." },
      ],
    },
  },
  contradictions: [
    {
      id: "CTR-1",
      label: "Payment-terms contradiction",
      detail:
        "The procurement notice states payment at 90 days after delivery. The referral call note records a verbal indication of a 30% advance. These cannot both be true as stated.",
      material: true,
      status: "UNRESOLVED",
      resolveWith: "Written confirmation of binding payment terms (resolves CTR-1 / UNK-2)",
    },
  ],
  unknowns: [
    { id: "UNK-1", label: "Released order volume", detail: "The 12,000-metre quantity is an indicative RFP planning baseline and the demo quote uses it as MOQ. The released purchase-order quantity, phased schedule and buyer commitment stay unknown until confirmed.", blocksPursue: true, resolveWith: "Buyer-issued purchase order or released quantity schedule confirming MOQ and phases" },
    { id: "UNK-2", label: "Final payment terms", detail: "Contradictory sources (CTR-1): 90 days after delivery versus a verbal 30% advance. The trigger, timing and binding treatment of the remaining 70% balance stay unknown until confirmed in writing.", blocksPursue: true, resolveWith: "Written confirmation of the buyer payment schedule, including the 30% / 70% triggers" },
    { id: "UNK-3", label: "Installation and importer liability", detail: "Local installation, import clearance, duty, warranty/site liability and the final commercial approver are still unknown. Hospitality specification acceptance is evidenced only at planning level, not as a released commitment.", blocksPursue: false, resolveWith: "Written responsibility matrix, certification/approval checklist and named final approver" },
  ],
  whyNot: [
    "Payment-terms contradiction (CTR-1) is unresolved — proceeding on assumed terms would turn an unknown into a fact.",
    "Installation + customs-liability scope is requested but outside the standard quoted scope.",
    "Indicative volume figures are unverified (VERIFICATION_REQUIRED tier).",
  ],
  why: [
    "Strong Buyer Fit: the demo procurement desk has a defined category, indicative volume baseline and meeting path through Daniel Al-Mansoori (demo contact).",
    "Strong Category Fit: the product scope matches the core category.",
    "Clear import openness: the demo RFP explicitly invites international suppliers for delivery to Abu Dhabi.",
    "The USD 33,144 adjusted contribution margin (USD 36,000 less USD 2,856 funding cost) is above the demo minimum of USD 28,800, before unresolved terms, scope and authority are accepted.",
  ],
  commercialTerms: {
    status: "INCOMPLETE",
    detail:
      "DEMO / HYPOTHETICAL planning basis: 12,000 metres (one metre = one metre of finished width, excluding on-site installation) at a target USD 12/metre (CIF) = USD 144,000 expected revenue; CIF Khalifa Port; 60-day quote validity; MOQ baseline 12,000 metres; sample/mockup-approved planning scope. The buyer's RFP states 90 days after delivery while a referral note suggests 30% advance; the trigger and treatment of the remaining 70% balance are still unknown, so binding payment terms are INCOMPLETE. A requested 5% discount and two competing supplier offers require scope-normalized comparison. The demo contact is a procurement path, not verified final authority.",
    resolveWith: "Binding commercial terms in writing (payment schedule, CIF named place and excluded installation/import scope)",
    paymentEvidence: [
      { id: "PEV-1", label: "Buyer RFP: 90 days after delivery", state: "PROPOSED", source: "Demo buyer RFP", fragment: "Payment at 90 days after delivery", asOf: "2026-06-18 (demo)", humanStatus: "PENDING_REVIEW" },
      { id: "PEV-2", label: "Referral note: 30% advance", state: "MENTIONED", source: "Demo referral call note", fragment: "Verbal indication of a 30% advance", asOf: "2026-06-20 (demo)", humanStatus: "PENDING_REVIEW" },
    ],
  },
  quotes: [
    {
      id: "Q-1",
      basis: "FOB Ningbo — goods, export clearance and on-board delivery only (demo competing quote)",
      status: "COMPLETE",
    },
    {
      id: "Q-2",
      basis: "CIF Khalifa Port — goods, ocean freight and cargo insurance; no installation or import duty (demo baseline quote)",
      status: "COMPLETE",
    },
    {
      id: "Q-3",
      basis: "DAP project warehouse — local delivery included; installation and duty assumptions require confirmation (demo alternative)",
      status: "COMPLETE",
    },
  ],
  quoteBasesComparable: false, // rule 4: non-comparable bases → never ranked
  paymentEvents: [
    { id: "PE-1", label: "Internal factory deposit — 30% of USD 79,200 product cost at demo planning FX 7.50 CNY/USD", amountCny: Math.round(GOODS_COST_USD * 0.3 * PLANNING_FX_CNY_PER_USD), daysFromSign: 0, status: "COMPLETE" },
    { id: "PE-2", label: "Internal factory balance — 70% of USD 79,200 product cost at demo planning FX 7.50 CNY/USD", amountCny: Math.round(GOODS_COST_USD * 0.7 * PLANNING_FX_CNY_PER_USD), daysFromSign: 45, status: "COMPLETE" },
  ],
  // Payment security for the open receivable (letter of credit / credit insurance).
  // Nothing has been discussed yet, so every instrument is UNKNOWN and the RFP's
  // 90-days-after-delivery term leaves the receivable uncovered.
  paymentSecurity: {
    advancePct: null, // UNKNOWN: the 30% advance is only a verbal indication (CTR-1)
    lc: { status: "UNKNOWN", confirmed: "UNKNOWN", coveragePct: null, feePct: null },
    insurance: { status: "UNKNOWN", coveragePct: null, premiumPct: null },
    ownerAcceptsUnsecured: false,
  },
  // Currency exposure: goods are paid in CNY while the quote is in USD. The rate is
  // the synthetic planning rate, not a market quote, and its date is UNKNOWN.
  fx: {
    quoteCurrency: "USD",
    costCurrency: "CNY",
    costSharePct: 100,
    rate: PLANNING_FX_CNY_PER_USD,
    asOf: null,
    source: "Demo planning rate (hypothetical, not a market quote)",
    hedge: "UNKNOWN",
    hedgedPct: null,
  },
  kyc: {
    status: "CLEAR",
    beneficialOwnerVerified: true,
    evidence: "Demo screening record: no adverse finding represented in this demo fixture.",
  },
  buyers: [{ id: "BUYER-1", label: "Gulf Coast Hospitality Procurement (demo)" }],
  paymentDisclosure:
    "DEMO planning note: payment exposure is calculated from complete internal supplier-commitment events only, using the stated hypothetical planning FX. It is NOT cash balance, liquidity, affordability, cash shortfall, credit capacity, or binding buyer payment terms.",
};

export const opportunity = withDerivedUnknowns(baseOpportunity);

export const dimensions = [
  { key: "buyerFit", label: "Buyer Fit" },
  { key: "categoryFit", label: "Category Fit" },
  { key: "evidenceQuality", label: "Evidence Quality" },
  { key: "importOpenness", label: "Import Openness / Sourcing" },
  { key: "commercialFeasibility", label: "Commercial Feasibility" },
];
