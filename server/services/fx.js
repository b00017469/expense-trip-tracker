import { sql } from '../../db/client.js';
import { CURRENCIES } from '../../shared/index.js';

export async function resolveRateToGbp(currency, expenseDate) {
  if (currency === CURRENCIES.GBP) {
    return 1;
  }

  const [row] = await sql`
    SELECT rate_to_gbp
    FROM exchange_rates
    WHERE currency = ${currency}
      AND effective_date <= ${expenseDate}
    ORDER BY effective_date DESC
    LIMIT 1
  `;

  if (!row) {
    return null;
  }

  return Number(row.rate_to_gbp);
}

export function computeAmountGbp(amount, rate) {
  return Math.round(Number(amount) * Number(rate) * 100) / 100;
}
