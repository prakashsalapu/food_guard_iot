export function monitoringRisk(risk?: string | null) {
  if (risk === 'HOLD') return 'On hold - review required';
  if (risk === 'WARNING') return 'Warning - inspect conditions';
  if (risk === 'MONITORING') return 'Monitoring - no configured anomaly detected';
  return 'Reading unavailable';
}

export function monitoringSafety(cause: string) {
  const explanations: Record<string, string> = {
    EXPIRED: 'The declared use-by time has passed. Do not continue delivery; arrange safe review or disposal.',
    MONITORING_UNAVAILABLE: 'Monitoring is unavailable. Manually inspect the food and packaging.',
    MONITORING_STALE: 'Monitoring has stopped updating. Manually inspect the food and packaging.',
    MONITORING_DEGRADED: 'Monitoring is incomplete. Manually inspect the food and packaging.',
    MONITORING_UNREVIEWED: 'Monitoring is awaiting evaluation. Manually inspect the food and packaging.',
    SPOILAGE: 'Possible spoilage was reported. Stop transport and request a safety review.',
  };
  return explanations[cause] ?? cause.toLowerCase().replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());
}
