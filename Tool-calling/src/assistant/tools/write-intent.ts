export type WriteToolName = 'create_trip' | 'record_expense';

const writeVerbs = /(?:save|create|add|store|set up|record|log|enter|track)/i;

/**
 * A conservative server-side gate for clear, direct save/record requests in the
 * latest user message. The model cannot grant itself permission to write.
 */
export function explicitWriteIntent(
  message: string,
): Record<WriteToolName, number> {
  const allowed: Record<WriteToolName, number> = {
    create_trip: 0,
    record_expense: 0,
  };
  const text = message.toLowerCase().replace(/[’]/g, "'");

  if (
    /\b(?:hypothetical(?:ly)?|pretend|simulate|what if|example of|how to)\b/.test(
      text,
    ) ||
    /\b(?:don't|do not|never|without|avoid|not to)\s+(?:ever\s+)?(?:save|create|add|store|set up|record|log|enter|track)\b/.test(
      text,
    )
  ) {
    return allowed;
  }

  const clauses = text.split(
    /[!?;\n]+|\.(?=\s|$)|\b(?:and then|and also|and|then|also)\s+(?=(?:please\s+)?(?:save|create|add|store|set up|record|log|enter|track)\b)/,
  );
  for (const clause of clauses) {
    const command = clause
      .trim()
      .replace(
        /^(?:(?:please|yes|also|then)\b[,\s]*|(?:can|could|would|will) you\s+|(?:i want|i need|i'd like|i would like)\s+(?:you\s+)?to\s+)*/,
        '',
      );
    const action = command.match(
      /^(save|create|add|store|set up|record|log|enter|track)\b/,
    )?.[1];
    if (
      !action ||
      !writeVerbs.test(action) ||
      /\b(?:if|unless|pretend|example|hypothetical)\b/.test(command)
    )
      continue;

    const target = command.slice(action.length);
    const hasExpense =
      /\b(?:expense|expenses|spend(?:ing)?|purchase|payment|receipt|dinner|lunch|breakfast|meal|hotel|taxi|train|fare|paid|cost)\b|[¥$€£]|\b(?:usd|jpy|eur|gbp|cad|twd|hkd|aud|krw|cny|sgd)\b/.test(
        target,
      );
    const trip = /\b(?:trip|itinerary|travel plan|vacation)\b/.exec(target);
    const expense = /\b(?:expense|expenses|purchase|payment|receipt)\b/.exec(
      target,
    );
    const hasTrip = trip !== null;
    const tripTarget = trip && (!expense || trip.index < expense.index);
    const reference = /\b(?:this|it)\b/.test(target);

    if (
      tripTarget &&
      ['save', 'create', 'add', 'store', 'set up'].includes(action)
    ) {
      allowed.create_trip++;
    } else if (
      ['record', 'log', 'enter', 'track', 'add', 'save'].includes(action) &&
      (hasExpense ||
        (['record', 'log', 'enter'].includes(action) && reference && !hasTrip))
    ) {
      allowed.record_expense++;
    } else if (
      ['save', 'create', 'add', 'store', 'set up'].includes(action) &&
      (hasTrip || reference)
    ) {
      allowed.create_trip++;
    }
  }
  return allowed;
}
