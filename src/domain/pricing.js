const formatter = new Intl.NumberFormat('es-PY', { maximumFractionDigits: 0 });
export const pyg = value => value === null ? 'Pendiente' : 'Gs. ' + formatter.format(value);
export const maxGross = 999_999_999_999;
export const benefitTypes = ['unverified', 'direct', 'cashback'];

export function grossAmount(value) {
  if (value === null || String(value).trim() === '') return null;
  if (!/^\d+$/.test(String(value)) || Number(value) > maxGross) {
    throw new Error('Ingresá un importe entero entre 0 y ' + pyg(maxGross) + '.');
  }
  return Number(value);
}

export function rateBps(value) {
  const text = String(value).trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) throw new Error('Ingresá un porcentaje con hasta dos decimales.');
  const [whole, fraction = ''] = text.split('.');
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (bps > 10000) throw new Error('El porcentaje debe estar entre 0 y 100.');
  return bps;
}

export function priceLine(gross, rule) {
  const amount = grossAmount(gross);
  if (amount === null) return null;
  const rate = rule?.rateBps ?? 0;
  const type = rule?.type ?? 'direct';
  if (!Number.isInteger(rate) || rate < 0 || rate > 10000 || !benefitTypes.includes(type)) {
    throw new Error('La regla de beneficio es inválida.');
  }
  const saving = Number((BigInt(amount) * BigInt(rate) + 5000n) / 10000n);
  const unresolved = type === 'unverified' && saving > 0;
  return { gross: amount, saving, effective: amount - saving, unresolved,
    checkout: unresolved ? null : amount - (type === 'direct' ? saving : 0),
    cashback: unresolved ? null : type === 'cashback' ? saving : 0 };
}

export function totals(items, rules) {
  const result = { gross: 0, saving: 0, effective: 0, checkout: 0, cashback: 0, missing: 0, purchased: 0 };
  for (const item of items) {
    if (item.purchased) result.purchased++;
    const line = priceLine(item.grossPyg, rules.get(item.promotionId));
    if (!line) { result.missing++; continue; }
    for (const key of ['gross', 'saving', 'effective', 'checkout', 'cashback']) {
      if (line[key] === null || result[key] === null) result[key] = null;
      else {
        result[key] += line[key];
        if (!Number.isSafeInteger(result[key])) throw new Error('El total supera el límite admitido.');
      }
    }
  }
  return result;
}
