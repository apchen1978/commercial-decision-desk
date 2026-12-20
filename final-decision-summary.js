// Presentation-only state for the Human Decision summary.
// This deliberately does not create a new decision state or persist anything.
export function buildFinalDecisionSummaryState({ humanDecision = null, humanNote = "", nextAction = null } = {}) {
  if (!humanDecision) return { active: false, decision: null, note: "", nextAction: null };
  return {
    active: true,
    decision: humanDecision,
    note: String(humanNote || ""),
    nextAction: nextAction || null,
  };
}

// Owner follow-up is separate from the engine's original action list.
// It never changes the recommendation, gates, or evidence.
const followUps = {
  DO_NOT_PURSUE: {
    zh: ["停止投入，記錄重啟條件", "記下不投入的原因。暫停接洽與報價，等關鍵條件改變再交負責人重評。"],
    en: ["Stop work and record when to reconsider", "Document why you stopped. Pause outreach and quoting until a material change warrants review by the decision-maker."],
  },
  HOLD_FOR_EVIDENCE: {
    zh: ["先補齊缺件", "列出缺少的文件、提供人和期限。核實後再重評，暫不承諾。"],
    en: ["Collect missing evidence", "List the documents, who will provide them and by when. Reassess after verification before making commitments."],
  },
  ESCALATE: {
    zh: ["交負責人覆核", "整理衝突來源、未決條件與風險，列出需要負責人裁決的問題。"],
    en: ["Refer to the decision-maker", "Summarize conflicting sources, open terms and risks. Identify the decisions that need approval."],
  },
  PURSUE_CONDITIONALLY: {
    zh: ["列明推進的前置條件", "逐項列出書面條件、查核人和期限。條件未滿足前不對外承諾。"],
    en: ["Set conditions for proceeding", "Document prerequisites, reviewers and deadlines. Withhold commitments until the conditions are met."],
  },
  PURSUE_NOW: {
    zh: ["承諾前核對授權與條件", "逐項核對付款安排、收款保障、數量和交期，取得負責人授權後才能對外承諾。"],
    en: ["Check terms and authority before committing", "Verify payment terms, payment security, quantity and delivery. Obtain the decision-maker’s approval before committing externally."],
  },
};

export function ownerFollowUp(humanDecision, engine, language, opportunity) {
  if (!humanDecision) return null;
  const zh = language === "zh-TW";
  const [title, why] = followUps[humanDecision][zh ? "zh" : "en"];
  const differs = humanDecision !== engine.recommended;
  const advancing = ["PURSUE_NOW", "PURSUE_CONDITIONALLY"].includes(humanDecision);
  const blocked = engine.available?.[humanDecision] === false;
  const warning = [];
  if (differs) warning.push(zh ? "你的決定與工作台建議不同。" : "Your decision differs from the desk recommendation.");
  if (opportunity?.synthetic && opportunity.id === "OPP-2026-008" && engine.materialContradictions?.some(item => item.id === "CTR-1")) warning.push(zh ? "兩份付款說法仍有衝突，如要推進，須取得買方授權人的書面確認。" : "Payment terms still conflict. Any further progress requires written confirmation from an authorized buyer representative.");
  else if (engine.materialContradictions?.length) warning.push(zh ? "重大矛盾尚未解除。" : "Material conflicts remain unresolved.");
  if (advancing && blocked) warning.push(zh ? "先處理阻擋條件，未解除前請勿推進。" : "Resolve the blockers before proceeding.");
  if (warning.length) warning.push(zh ? "記錄決定不代表已核准對外承諾。" : "Recording a decision does not authorize external commitments.");
  return { title, why, warning: warning.join(zh ? "" : " ") };
}
