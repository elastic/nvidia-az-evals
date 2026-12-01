/* Direct workload comparison. No user-count, GPU-scaling or node-capacity extrapolation. */
export function workloadAssessment(profiles, demand, reservePercent = 20) {
  if (!Number.isFinite(demand) || demand < 0 || !Number.isFinite(reservePercent) || reservePercent < 0 || reservePercent > 50) return null;
  const rows = ['ultra8', 'ultra8batch'].map((id) => profiles.find((p) => p.id === id)).filter(Boolean).map((p) => ({
    ...p,
    observedPerHour: p.rate * 60,
    comparisonBudget: p.rate * 60 * (1 - reservePercent / 100),
    demandFraction: p.rate > 0 ? demand / (p.rate * 60) : null,
  }));
  const matching = rows.find((p) => demand <= p.comparisonBudget);
  return { demand, reservePercent, rows, matching, withinMeasuredEnvelope: Boolean(matching) };
}
