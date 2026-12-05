import { read,transaction } from './database.js';
import { validDate } from '../domain/purchase.js';
import { grossAmount } from '../domain/pricing.js';
import { label } from '../domain/template.js';
import { limitKey,usedLimit } from '../domain/limits.js';

export function limitsData() {
  return transaction(['benefitLedger','promotions','paymentMethods'],'readonly',async store => ({
    ledger:await read(store('benefitLedger').getAll()),rules:await read(store('promotions').getAll()),payments:await read(store('paymentMethods').getAll())
  }));
}
export function externalUsage(ruleId,paymentMethodId,date,value,note) {
  if (!validDate(date)) throw new Error('Fecha inválida.');
  const amountPyg = grossAmount(value); if (!amountPyg) throw new Error('Ingresá un consumo mayor que cero.');
  note = label(note,'Motivo',500);
  return transaction(['benefitLedger','promotions','paymentMethods'],'readwrite',async store => {
    const policy = await read(store('promotions').get(ruleId));
    if (!policy || policy.limitPyg == null) throw new Error('Elegí una regla con tope.');
    if (paymentMethodId && !await read(store('paymentMethods').get(paymentMethodId))) throw new Error('Medio de pago inexistente.');
    if (policy.paymentMethodIds?.length && !policy.paymentMethodIds.includes(paymentMethodId)) throw new Error('Elegí un medio compatible con la regla.');
    if (policy.limitPeriod === 'campaign' && (date < policy.validFrom || date > policy.validTo)) throw new Error('La fecha está fuera de la campaña.');
    const key = limitKey(policy,paymentMethodId,date);
    const ledger = await read(store('benefitLedger').getAll());
    if (!Number.isSafeInteger(usedLimit(ledger,key)+amountPyg)) throw new Error('El consumo supera el límite admitido.');
    await read(store('benefitLedger').add({id:crypto.randomUUID(),ruleId,paymentMethodId:paymentMethodId || null,date,key,amountPyg,policy,note,kind:'external',transactionId:null,createdAt:new Date().toISOString()}));
  });
}
export function releaseUsage(id,value,note,allowed) {
  const amount = grossAmount(value); if (!amount || !allowed) throw new Error('Indicá el importe y confirmá que las condiciones permiten liberar ese consumo.');
  note = label(note,'Motivo',500);
  return transaction(['benefitLedger'],'readwrite',async store => {
    const rows = await read(store('benefitLedger').getAll()), original = rows.find(row => row.id === id);
    if (!original || original.kind === 'adjustment') throw new Error('Movimiento inexistente.');
    const remaining = original.amountPyg+rows.filter(row => row.parentId === id).reduce((sum,row) => sum+row.amountPyg,0);
    if (amount > remaining) throw new Error('El ajuste supera el consumo que queda en este movimiento.');
    await read(store('benefitLedger').add({...original,id:crypto.randomUUID(),parentId:id,kind:'adjustment',amountPyg:-amount,note,createdAt:new Date().toISOString()}));
  });
}
