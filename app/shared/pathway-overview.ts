const purposes: Record<string, string> = {
  Study: 'studying',
  Work: 'working',
  Visit: 'visiting',
  'Digital nomad': 'remote workers',
  Residency: 'living abroad',
  Citizenship: 'citizenship',
};

export function pathwayOverview(
  country: string,
  category: string,
  facts: Record<string, string | number>,
) {
  const purpose = purposes[category] ?? category.toLowerCase();
  const months = Number(facts.stay_months);
  const stay =
    Number.isFinite(months) && months > 0
      ? 'Stay up to ' + months + (months === 1 ? ' month.' : ' months.')
      : 'Length of stay still to be confirmed.';
  const amount = Number(facts.fee_amount);
  const fee =
    facts.fee_amount !== undefined &&
    facts.fee_amount !== '' &&
    Number.isFinite(amount) &&
    amount >= 0 &&
    facts.fee_currency
      ? 'Listed application fee ' +
        facts.fee_currency +
        ' ' +
        amount.toLocaleString('en') +
        '.'
      : 'Application fee still to be confirmed.';
  return (
    'A pathway in ' +
    country +
    ' for ' +
    purpose +
    '. ' +
    stay +
    ' ' +
    fee +
    ' Total cost depends on your circumstances and is still to be confirmed.'
  );
}
