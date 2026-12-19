// Deal Economics Bridge — presentation-only owner view.
// Missing numeric evidence remains UNKNOWN; no accounting or decision rule is
// inferred here, and the result never enters evaluateDecision().

const numeric = (value) => {
  if (value === "" || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
};

export function buildEconomicsBridge(input = {}) {
  const values = {
    revenue: numeric(input.revenue),
    directCost: numeric(input.directCost),
    tradeCost: numeric(input.tradeCost),
    dealSpecificCost: numeric(input.dealSpecificCost),
    contingency: numeric(input.contingency),
    minimumNetContribution: numeric(input.minimumNetContribution),
    // Optional. Interest on the money tied up until the buyer pays. When it is
    // known, the minimum is compared with the contribution margin after it, the
    // same basis the Trade Profit Navigator uses. When it is blank it stays
    // UNKNOWN (never 0) and the comparison is labelled "before funding cost".
    fundingCost: numeric(input.fundingCost),
  };
  const required = ["revenue", "directCost", "tradeCost", "dealSpecificCost", "contingency"];
  const complete = required.every((key) => values[key] !== null);
  const totalKnownCosts = required.slice(1).every((key) => values[key] !== null)
    ? values.directCost + values.tradeCost + values.dealSpecificCost + values.contingency
    : null;
  const expectedNetContribution = complete ? values.revenue - totalKnownCosts : null;
  const adjustedContribution = expectedNetContribution !== null && values.fundingCost !== null
    ? expectedNetContribution - values.fundingCost
    : null;
  // The figure compared with the owner's minimum: after funding cost when known.
  const comparedContribution = adjustedContribution ?? expectedNetContribution;
  const gapBasis = comparedContribution === null ? null : adjustedContribution !== null ? "AFTER_FUNDING" : "BEFORE_FUNDING";
  const gap = comparedContribution !== null && values.minimumNetContribution !== null
    ? comparedContribution - values.minimumNetContribution
    : null;
  return {
    ...values,
    totalKnownCosts,
    expectedNetContribution,
    adjustedContribution,
    comparedContribution,
    gapBasis,
    gap,
    calculationStatus: complete ? "CALCULATED" : "NOT_CALCULATED",
  };
}

export function economicsEvidenceTrace(bridge) {
  return [
    bridge.revenue === null ? "revenue" : null,
    bridge.directCost === null ? "directCost" : null,
    bridge.tradeCost === null ? "tradeCost" : null,
    bridge.dealSpecificCost === null ? "dealSpecificCost" : null,
    bridge.contingency === null ? "contingency" : null,
  ].filter(Boolean);
}

// Presentation-only reading. This never enters evaluateDecision() and carries
// no threshold or approval meaning.
export function economicsReading(bridge = {}) {
  const value = Number.isFinite(bridge.comparedContribution) ? bridge.comparedContribution : bridge.expectedNetContribution;
  if (bridge.calculationStatus !== "CALCULATED" || !Number.isFinite(value)) return "UNKNOWN";
  if (value > 0) return "POSITIVE";
  if (value === 0) return "BREAK_EVEN";
  return "NEGATIVE";
}
