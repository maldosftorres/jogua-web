import { quantity } from './template.js';
import { grossAmount, priceLine } from './pricing.js';
import { distribute, limitKey, usedLimit } from './limits.js';

export function businessDate() {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const date = Object.fromEntries(parts.map(part => [part.type,part.value]));
  return [date.year,date.month,date.day].join('-');
}
export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T12:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0,10) === value;
}
export function reason(rule, item, date) {
  if (!rule) return '';
  if (!rule.active || rule.archived) return 'Regla inactiva';
  if (rule.storeIds?.length && !rule.storeIds.includes(item.storeId)) return 'Otro comercio';
  if (rule.paymentMethodIds?.length && !rule.paymentMethodIds.includes(item.paymentMethodId)) return 'Otro medio de pago';
  if (rule.categoryId && rule.categoryId !== item.categoryId) return 'Otra categoría';
  if (rule.productIds?.length && !rule.productIds.includes(item.productId)) return 'Otro producto';
  if (rule.excludedProductIds?.includes(item.productId)) return 'Producto excluido';
  if (rule.calculation === 'multibuy') {
    const parsed = quantity(item.qtyText ?? '');
    if (item.pricingMode !== 'unit' || item.unitPricePyg == null || !Number.isInteger(parsed.qty) || !/^(unidades?|paquetes?|tiras?)$/.test(parsed.unit ?? '')) return 'Esta oferta requiere cantidad entera con unidad y precio unitario';
  }
  if ((rule.validFrom && date < rule.validFrom) || (rule.validTo && date > rule.validTo)) return 'Fuera de vigencia';
  if (rule.weekdays?.length && !rule.weekdays.includes(new Date(date + 'T12:00:00Z').getUTCDay())) return 'Otro día de la semana';
  return '';
}
// Topes por operación. La distribución proporcional conserva el total entero.
function applyCap(lines, cap) {
  const sum = lines.reduce((total,line) => total + BigInt(line.price.saving),0n);
  if (cap == null || sum <= BigInt(cap)) return;
  const parts = lines.map(line => {
    const scaled = BigInt(line.price.saving) * BigInt(cap);
    return { line, value:Number(scaled / sum), remainder:scaled % sum };
  });
  let extra = cap - parts.reduce((total,part) => total + part.value,0);
  parts.sort((a,b) => a.remainder === b.remainder ? a.line.item.id.localeCompare(b.line.item.id) : a.remainder > b.remainder ? -1 : 1);
  for (const part of parts) {
    const saving = part.value + (extra-- > 0 ? 1 : 0);
    const { price, rule } = part.line;
    price.saving = saving;
    price.effective = price.gross - saving;
    price.checkout = rule.type === 'direct' ? price.effective : price.gross;
    price.cashback = rule.type === 'cashback' ? saving : 0;
  }
}
function setSaving(line,saving) {
  const {price,rule} = line;
  price.saving = saving; price.effective = price.gross-saving;
  price.checkout = rule.type === 'direct' ? price.effective : price.gross;
  price.cashback = rule.type === 'cashback' ? saving : 0;
}
function singleQuote(items, rules, date, ledger = []) {
  if (!validDate(date)) throw new Error('Ingresá una fecha de compra válida.');
  const lines = [], groups = new Map();
  for (const item of items) {
    const rule = rules.get(item.promotionId);
    const warning = reason(rule,item,date);
    const price = priceLine(item.grossPyg,warning || rule?.calculation && rule.calculation !== 'percent' ? null : rule);
    const line = { item, price, rule:warning ? null : rule, warning };
    lines.push(line);
    if (rule && !warning && price) {
      const key = JSON.stringify([item.storeId,item.paymentMethodId,rule.id]);
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(line);
    }
  }
  const sum = (group,key) => {
    const value = group.reduce((n,line) => n+line.price[key],0);
    if (!Number.isSafeInteger(value)) throw new Error('El total supera el límite admitido.');
    return value;
  };
  const eligible = [];
  for (const group of groups.values()) {
    const rule = group[0].rule;
    if (sum(group,'gross') < (rule.minimumPyg ?? 0)) {
      for (const line of group) { line.price = priceLine(line.item.grossPyg,null); line.rule = null; line.warning = 'No alcanza la compra mínima elegible'; }
      continue;
    }
    for (const line of group) line.eligiblePyg = line.price.gross;
    eligible.push(group);
  }
  const limits = new Map();
  for (const group of eligible) for (const line of group) {
    const key = limitKey(line.rule,line.item.paymentMethodId,date);
    if (!key) continue;
    if (!limits.has(key)) limits.set(key,[]);
    limits.get(key).push(line);
  }
  for (const [key,group] of limits) {
    if (group[0].rule.limitBasis !== 'spend') continue;
    const remaining = Math.max(0,Math.min(...group.map(line => line.rule.limitPyg))-usedLimit(ledger,key));
    const shares = distribute(Math.min(sum(group,'gross'),remaining),group.map(line => line.price.gross),group.map(line => line.item.id));
    group.forEach((line,i) => {
      line.eligiblePyg = shares[i];
      setSaving(line,priceLine(shares[i],line.rule).saving);
      if (shares[i] < line.price.gross) line.warning = 'Tope de consumo elegible aplicado';
    });
  }
  for (const group of eligible) {
    const rule = group[0].rule;
    if (rule.calculation === 'fixed') {
      const shares = distribute(Math.min(rule.fixedPyg,sum(group,'gross')),group.map(line => line.price.gross),group.map(line => line.item.id));
      group.forEach((line,i) => setSaving(line,shares[i]));
    }
    if (rule.calculation === 'multibuy') for (const line of group) {
      const qty = quantity(line.item.qtyText).qty;
      setSaving(line,Math.min(line.price.gross,Math.floor(qty/rule.buyQty)*(rule.buyQty-rule.payQty)*line.item.unitPricePyg));
    }
    applyCap(group,rule.capPyg);
  }
  for (const [key,group] of limits) {
    const available = Math.max(0,Math.min(...group.map(line => line.rule.limitPyg))-usedLimit(ledger,key));
    if (group[0].rule.limitBasis === 'benefit') {
      if (sum(group,'saving') > available) for (const line of group) line.warning = 'Tope de beneficio del período aplicado';
      applyCap(group,available);
    }
    for (const line of group) line.limitUsage = {key,ruleId:line.rule.id,paymentMethodId:line.item.paymentMethodId ?? null,date,
      amountPyg:line.rule.limitBasis === 'spend' ? line.eligiblePyg : line.price.saving,policy:line.rule};
  }
  const total = { gross:0,saving:0,checkout:0,cashback:0,effective:0,missing:0 };
  for (const {price} of lines) {
    if (!price) { total.missing++; continue; }
    for (const key of ['gross','saving','checkout','cashback','effective']) {
      if (total[key] === null || price[key] === null) total[key] = null;
      else {
        total[key] += price[key];
        if (!Number.isSafeInteger(total[key])) throw new Error('El total supera el límite admitido.');
      }
    }
  }
  return {lines,total};
}
export function compatiblePair(first,second) {
  return Boolean(first && second && first.id !== second.id && first.type === 'direct' && second.type === 'cashback' &&
    first.verificationStatus === 'user_verified' && second.verificationStatus === 'user_verified' &&
    first.stackingGroup?.trim() && first.stackingGroup.trim().toLowerCase() === second.stackingGroup?.trim().toLowerCase());
}
export function quote(items,rules,date,ledger = []) {
  for (const item of items) if (item.secondaryPromotionId) {
    const a = rules.get(item.promotionId), b = rules.get(item.secondaryPromotionId);
    if (!compatiblePair(a,b)) throw new Error('La combinación requiere descuento y reintegro verificados con el mismo grupo de acumulación.');
    if (a.limitBasis === 'spend' && limitKey(a,item.paymentMethodId,date) && limitKey(a,item.paymentMethodId,date) === limitKey(b,item.paymentMethodId,date)) throw new Error('Esta combinación comparte un tope de consumo. Usá una sola regla para ese consumo.');
  }
  const first = singleQuote(items,rules,date,ledger);
  const pending = first.lines.flatMap(line => line.limitUsage ? [line.limitUsage] : []);
  const secondItems = first.lines.filter(line => line.item.secondaryPromotionId).map(line => {
    const rule = rules.get(line.item.secondaryPromotionId);
    return {...line.item,promotionId:rule.id,secondaryPromotionId:null,
      grossPyg:!line.price ? null : rule.cashbackBase === 'gross' ? line.price.gross : line.price.checkout};
  });
  const second = singleQuote(secondItems,rules,date,[...ledger,...pending]);
  const extras = new Map(second.lines.map(line => [line.item.id,line]));
  for (const line of first.lines) {
    line.appliedRules = line.rule ? [line.rule] : [];
    line.limitUsages = line.limitUsage ? [line.limitUsage] : [];
    const extra = extras.get(line.item.id);
    if (!extra) continue;
    line.warning = [line.warning,extra.warning].filter(Boolean).join(' · ');
    if (extra.rule) line.appliedRules.push(extra.rule);
    if (line.price && extra.price) {
      const cashback = Math.min(line.price.checkout,extra.price.cashback);
      line.price.cashback += cashback;
      line.price.effective -= cashback; line.price.saving += cashback;
      if (extra.limitUsage) {
        const usage = {...extra.limitUsage};
        if (extra.rule.limitBasis === 'benefit') usage.amountPyg = cashback;
        line.limitUsages.push(usage);
      }
      if (cashback < extra.price.cashback) line.warning = [line.warning,'El reintegro se limita al pago en caja'].filter(Boolean).join(' · ');
    }
  }
  const total = {gross:0,saving:0,checkout:0,cashback:0,effective:0,missing:0};
  for (const {price} of first.lines) {
    if (!price) { total.missing++; continue; }
    for (const key of ['gross','saving','checkout','cashback','effective']) {
      total[key] = total[key] == null || price[key] == null ? null : total[key]+price[key];
      if (total[key] != null && !Number.isSafeInteger(total[key])) throw new Error('El total supera el límite admitido.');
    }
  }
  return {lines:first.lines,total};
}
export function checkout(items, rules, date, ledger = []) {
  const marked = items.filter(item => item.purchased);
  if (!marked.length) throw new Error('Marcá al menos un producto para finalizar.');
  const result = quote(marked,rules,date,ledger);
  if (result.total.missing) throw new Error('Cargá el importe de cada producto marcado antes de finalizar.');
  if (result.lines.some(line => line.rule?.type === 'unverified')) throw new Error('Clasificá el beneficio pendiente en Descuentos o quitá la promoción antes de finalizar.');
  return result;
}
export function receivedAmount(value, expected) {
  const amount = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(amount) || amount > expected) {
    throw new Error('El total recibido debe estar entre cero y el reintegro esperado.');
  }
  return amount;
}
export function amountFromUnit(qtyText,unitPrice) {
  const price = grossAmount(unitPrice);
  if (price === null) return null;
  if (quantity(qtyText).qty === null) throw new Error('Escribí una cantidad numérica para calcular el importe.');
  const token = qtyText.trim().match(/^(1\/2|\d+(?:[.,]\d+)?)/)[0];
  const [whole,fraction = ''] = (token === '1/2' ? '0.5' : token.replace(',','.')).split('.');
  const scale = 10n ** BigInt(fraction.length);
  const result = (BigInt(whole+fraction)*BigInt(price)*2n + scale) / (2n*scale);
  return grossAmount(result.toString());
}
