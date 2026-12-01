import corrections from '../../nvidia/data/presentation-text.json';

const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/**
 * Apply reviewed, exact-string editorial corrections to authored report prose.
 *
 * Never split words heuristically, interpolate HTML, rewrite a substring, or
 * walk arbitrary model-output objects. In particular, a serialized source JSON
 * document is not an exact narrative key and therefore remains byte-for-byte
 * unchanged when passed through this function.
 */
export function formatReportText(value) {
  if (typeof value !== 'string') return value;
  return owns(corrections.replacements, value) ? corrections.replacements[value] : value;
}

/** A separate, explicit display taxonomy; machine values remain in the source. */
export function formatSeverityLabel(value) {
  if (typeof value !== 'string') return value;
  return owns(corrections.labels, value) ? corrections.labels[value] : value;
}

export const narrativeCorrections = corrections.replacements;
export const severityLabels = corrections.labels;
