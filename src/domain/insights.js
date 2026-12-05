import { quantity } from './template.js';
import { quote,compatiblePair } from './purchase.js';
import { distribute,limitKey } from './limits.js';
import { expectedCashback,refundTotal,confirmedCost } from './receipts.js';
import { maxGross } from './pricing.js';

export function normalizedQuantity(qty,unit) {
  if (!Number.isFinite(qty) || qty <= 0) return null;
  const units = {kg:['kg',1],k:['kg',1],g:['kg',1000],l:['l',1],ml:['l',1000],unidad:['unidad',1],unidades:['unidad',1],paquete:['paquete',1],paquetes:['paquete',1],tira:['tira',1],tiras:['tira',1]};
  const normalized = units[unit?.toLowerCase()];
  if (!normalized) return null;
  const [n,d] = decimal(qty);
  return {qty:qty/normalized[1],unit:normalized[0],ratio:[n,d*BigInt(normalized[1])]};
}
function decimal(value) {
  const [mantissa,exponent='0'] = String(value).split('e');
  const [whole,fraction=''] = mantissa.split('.');
  const scale = fraction.length-Number(exponent);
  return scale >= 0 ? [BigInt(whole+fraction),10n**BigInt(scale)] : [BigInt(whole+fraction)*10n**BigInt(-scale),1n];
}
function scaledPrice(gross,target,source) {
  const [tn,td] = target.ratio, [sn,sd] = source.ratio;
  const n = BigInt(gross)*tn*sd, d = td*sn;
  const value = Number((n*2n+d)/(2n*d));
  return Number.isSafeInteger(value) && value <= maxGross ? value : null;
}
export function historicPrice(item,storeId,prices,date) {
  const parsed = quantity(item.qtyText ?? '');
  const target = normalizedQuantity(parsed.qty,parsed.unit);
  if (!item.productId) return null;
  const matches = prices.filter(p => p.productId === item.productId && p.storeId === storeId && p.purchaseDate <= date)
    .sort((a,b) => b.purchaseDate.localeCompare(a.purchaseDate) || (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || b.id.localeCompare(a.id));
  for (const price of matches) {
    const source = normalizedQuantity(price.quantity,price.unit);
    const compatible = source && target && source.unit === target.unit;
    const sameUnknown = !price.unit && !parsed.unit && parsed.qty > 0 && price.quantity === parsed.qty;
    if (!compatible && !sameUnknown) continue;
    const grossPyg = compatible ? scaledPrice(price.grossPyg,target,source) : price.grossPyg;
    if (grossPyg == null) continue;
    return {grossPyg,date:price.purchaseDate,source:'Histórico',stale:(Date.parse(date)-Date.parse(price.purchaseDate))/86400000 > 30};
  }
  return null;
}
export function compareScenarios({items,stores,payments,rules,prices,ledger,date}) {
  const scenarios = [];
  for (const store of stores) {
    const priced = items.map(item => {
      const known = (item.storeId ?? null) === store.id && item.grossPyg !== null;
      const price = known ? {grossPyg:item.grossPyg,date:null,source:'Importe de la lista',stale:false} : historicPrice(item,store.id,prices,date);
      return {...item,storeId:store.id,grossPyg:price?.grossPyg ?? null,priceEvidence:price};
    });
    for (const payment of payments) {
      const candidates = [null,...rules.filter(rule => rule.active && !rule.archived && (!rule.storeIds.length || rule.storeIds.includes(store.id)) && (!rule.paymentMethodIds?.length || rule.paymentMethodIds.includes(payment.id)))];
      const configurations = candidates.map(rule => ({rule,secondary:null}));
      for (const rule of candidates) for (const secondary of candidates) if (compatiblePair(rule,secondary)) {
        if (rule.limitBasis === 'spend' && limitKey(rule,payment.id,date) && limitKey(rule,payment.id,date) === limitKey(secondary,payment.id,date)) continue;
        configurations.push({rule,secondary});
      }
      for (const {rule,secondary} of configurations) {
        const rows = priced.map(item => ({...item,paymentMethodId:payment.id,promotionId:rule?.id ?? null,secondaryPromotionId:secondary?.id ?? null,
          // Un precio histórico de línea no acredita precio por unidad para una oferta N×M.
          pricingMode:item.priceEvidence?.source === 'Histórico' ? 'line' : item.pricingMode}));
        const result = quote(rows,new Map([rule,secondary].filter(Boolean).map(r => [r.id,r])),date,ledger);
        const coverage = rows.filter(row => row.grossPyg !== null).length;
        scenarios.push({store,payment,rule,secondary,...result,coverage,count:items.length,complete:items.length > 0 && coverage === items.length && result.total.checkout !== null,
          stale:rows.some(row => row.priceEvidence?.stale),oldest:rows.map(row => row.priceEvidence?.date).filter(Boolean).sort()[0] ?? null});
      }
    }
  }
  return scenarios.sort((a,b) => Number(b.complete)-Number(a.complete) || (a.complete ? a.total.effective-b.total.effective : b.coverage-a.coverage) || a.store.name.localeCompare(b.store.name));
}
// Exact search for small baskets; a bounded beam for large baskets. Every plan is
// quoted jointly, so shared caps and operation minimums are not counted twice.
export function compareSplit({items,scenarios,rules,date,ledger,maxExact = 12000}) {
  if (!items.length) return null;
  const options = items.map(item => {
    const unique = new Map();
    for (const scenario of scenarios) {
      const line = scenario.lines.find(line => line.item.id === item.id);
      if (!line?.price || line.price.checkout == null) continue;
      const row = line.item;
      unique.set(JSON.stringify([row.storeId,row.paymentMethodId,row.promotionId,row.secondaryPromotionId]),row);
    }
    return [...unique.values()].sort((a,b) => a.grossPyg-b.grossPyg);
  });
  if (options.some(rows => !rows.length)) return {complete:false,coverage:options.filter(rows => rows.length).length,count:items.length};
  const map = new Map(rules.map(rule => [rule.id,rule]));
  const combinations = options.reduce((n,rows) => Math.min(maxExact+1,n*rows.length),1);
  let best = null, evaluated = 0;
  const compatible = (rows,item) => rows.every(row => row.storeId !== item.storeId ||
    JSON.stringify([row.paymentMethodId,row.promotionId,row.secondaryPromotionId]) === JSON.stringify([item.paymentMethodId,item.promotionId,item.secondaryPromotionId]));
  const consider = rows => {
    if (rows.some((row,i) => !compatible(rows.slice(0,i),row))) return null;
    const result = quote(rows,map,date,ledger); evaluated++;
    if (result.total.checkout == null) return null;
    if (rows.length === items.length && (!best || result.total.effective < best.total.effective)) best = result;
    return result;
  };
  // Always retain complete-store alternatives and a complete least-gross plan.
  for (const scenario of scenarios.filter(row => row.complete)) consider(scenario.lines.map(line => line.item));
  consider(options.map(rows => rows[0]));
  const exact = combinations <= maxExact && items.length <= 30;
  if (exact) {
    const visit = (index,rows) => {
      if (index === options.length) { consider(rows); return; }
      for (const row of options[index]) if (compatible(rows,row)) visit(index+1,[...rows,row]);
    };
    visit(0,[]);
  } else {
    let beam = [[]], budget = Math.min(4000,Math.max(100,Math.floor(100000/items.length)));
    for (let index = 0; index < options.length && budget > 0; index++) {
      const next = [];
      for (const prior of beam) for (const row of options[index]) {
        if (!compatible(prior,row)) continue;
        if (budget-- <= 0) break;
        const rows = [...prior,row], result = consider(rows);
        if (result) next.push({rows,cost:result.total.effective});
      }
      beam = next.sort((a,b) => a.cost-b.cost).slice(0,12).map(entry => entry.rows);
    }
    for (const rows of beam) {
      const completed = [...rows];
      for (const choices of options.slice(rows.length)) { const row = choices.find(row => compatible(completed,row)); if (!row) break; completed.push(row); }
      if (completed.length === items.length) consider(completed);
    }
  }
  return {...best,complete:Boolean(best),exact,evaluated,coverage:items.length,count:items.length};
}
export function statistics(receipts,month) {
  const selected = receipts.filter(row => !month || row.purchaseDate.startsWith(month));
  const total = {checkout:0,received:0,pending:0,direct:0,refunds:0,net:0};
  const maps = Object.fromEntries(['months','stores','categories','payments'].map(key => [key,new Map()]));
  const add = (key,name,value) => maps[key].set(name,(maps[key].get(name) ?? 0)+value);
  for (const receipt of receipts) add('months',receipt.purchaseDate.slice(0,7),confirmedCost(receipt));
  for (const row of selected) {
    const net = confirmedCost(row);
    total.checkout += row.checkoutPyg; total.received += row.receivedCashbackPyg; total.pending += expectedCashback(row)-row.receivedCashbackPyg; total.refunds += refundTotal(row);
    total.direct += row.directDiscountPyg; total.net += net;
    add('stores',row.storeName,net); add('payments',row.paymentName || 'Sin especificar',net);
    const received = distribute(row.receivedCashbackPyg,row.itemsSnapshot.map(i => i.price.cashback),row.itemsSnapshot.map(i => i.id));
    const refunds = distribute(refundTotal(row),row.itemsSnapshot.map((item,i) => item.price.checkout-received[i]),row.itemsSnapshot.map(item => item.id));
    row.itemsSnapshot.forEach((item,i) => add('categories',item.categoryName || 'Sin categoría',item.price.checkout-received[i]-refunds[i]));
  }
  for (const value of Object.values(total)) if (!Number.isSafeInteger(value)) throw new Error('Los acumulados superan el límite admitido.');
  for (const map of Object.values(maps)) for (const value of map.values()) if (!Number.isSafeInteger(value)) throw new Error('Los acumulados superan el límite admitido.');
  return {total,count:new Set(selected.map(row => row.listId)).size,...Object.fromEntries(Object.entries(maps).map(([key,map]) => [key,[...map].map(([name,value]) => ({name,value})).sort((a,b) => key === 'months' ? a.name.localeCompare(b.name) : b.value-a.value)]))};
}
