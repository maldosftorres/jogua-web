import { maxGross } from './pricing.js';
import { keyOf } from './template.js';

export const calculationNames = {percent:'Porcentaje',fixed:'Monto fijo por operación',multibuy:'Llevá N, pagá M'};
export const periodNames = {day:'Diario',month:'Mensual',campaign:'Campaña'};
export function validatePolicy(rule) {
  const money = value => Number.isSafeInteger(value) && value >= 0 && value <= maxGross;
  if (rule.stackingGroup != null && (typeof rule.stackingGroup !== 'string' || rule.stackingGroup.length > 120)) throw new Error('Grupo de acumulación inválido.');
  if (rule.cashbackBase != null && !['gross','checkout'].includes(rule.cashbackBase)) throw new Error('Base de reintegro inválida.');
  const calculation = rule.calculation ?? 'percent';
  if (!Object.hasOwn(calculationNames,calculation)) throw new Error('Modalidad de beneficio inválida.');
  if (calculation !== 'percent' && rule.type === 'unverified') throw new Error('Clasificá el beneficio antes de configurar esta modalidad.');
  if (calculation === 'fixed' && (!money(rule.fixedPyg) || !rule.fixedPyg)) throw new Error('Ingresá un monto fijo mayor que cero.');
  if (calculation === 'multibuy' && (!Number.isInteger(rule.buyQty) || !Number.isInteger(rule.payQty) || rule.buyQty < 2 || rule.buyQty > 99 || rule.payQty < 1 || rule.payQty >= rule.buyQty)) throw new Error('La cantidad a pagar debe ser menor que la cantidad llevada (entre 2 y 99).');
  if (rule.minimumPyg != null && !money(rule.minimumPyg)) throw new Error('Compra mínima inválida.');
  if (rule.limitPyg != null) {
    if (!money(rule.limitPyg) || rule.type === 'unverified' || !Object.hasOwn(periodNames,rule.limitPeriod) || !['benefit','spend'].includes(rule.limitBasis)) throw new Error('Revisá el tope por período.');
    if (rule.limitPeriod === 'campaign' && (!rule.validFrom || !rule.validTo)) throw new Error('El tope por campaña necesita fechas de inicio y fin.');
    if (rule.limitBasis === 'spend' && calculation !== 'percent') throw new Error('El tope de consumo elegible requiere una promoción porcentual.');
    for (const key of ['limitGroup','limitScope']) if (rule[key] != null && (typeof rule[key] !== 'string' || rule[key].length > 120)) throw new Error('Nombre de grupo o cuenta inválido.');
  }
  for (const key of ['productIds','excludedProductIds']) if (rule[key] != null && !Array.isArray(rule[key])) throw new Error('Selección de productos inválida.');
  return rule;
}
export function limitIdentity(rule) { return rule.limitGroup ? 'group:'+keyOf(rule.limitGroup) : 'rule:'+rule.id; }
export function limitKey(rule,paymentId,date) {
  if (rule.limitPyg == null) return null;
  const window = rule.limitPeriod === 'month' ? date.slice(0,7) : rule.limitPeriod === 'day' ? date : rule.validFrom+'/'+rule.validTo;
  return JSON.stringify([limitIdentity(rule),rule.limitScope ? 'account:'+keyOf(rule.limitScope) : paymentId ?? 'unspecified',rule.limitPeriod,window,rule.limitBasis]);
}
export function usedLimit(ledger,key) {
  const sum = ledger.filter(row => row.key === key).reduce((value,row) => value+BigInt(row.amountPyg),0n);
  if (sum < 0n || sum > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Los movimientos del tope no son válidos.');
  return Number(sum);
}
// Método de restos mayores: conserva guaraníes enteros y resuelve empates por ID.
export function distribute(amount,weights,ids) {
  const total = weights.reduce((sum,n) => sum+BigInt(n),0n);
  if (!total) return weights.map(() => 0);
  const rows = weights.map((n,i) => ({i,value:Number(BigInt(n)*BigInt(amount)/total),rest:BigInt(n)*BigInt(amount)%total}));
  let remaining = amount-rows.reduce((sum,row) => sum+row.value,0);
  for (const row of [...rows].sort((a,b) => a.rest === b.rest ? String(ids[a.i]).localeCompare(String(ids[b.i])) : a.rest > b.rest ? -1 : 1)) if (remaining-- > 0) row.value++;
  return rows.map(row => row.value);
}
