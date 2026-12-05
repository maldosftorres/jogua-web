import { read,transaction } from './database.js';
import { grossAmount } from '../domain/pricing.js';
import { validDate } from '../domain/purchase.js';
import { label } from '../domain/template.js';
import { expectedCashback,refundTotal } from '../domain/receipts.js';

export function recordRefund(id,input,previousCount,operationId) {
  return transaction(['transactions'],'readwrite',async store => {
    const row = await read(store('transactions').get(id));
    if (!row) throw new Error('Compra inexistente.');
    const refunds = row.refunds ?? [];
    if (refunds.some(refund => refund.id === operationId)) return;
    if (refunds.length !== previousCount) throw new Error('Las devoluciones cambiaron. Actualizá la página.');
    const amountPyg = grossAmount(input.amountPyg), cancelledCashbackPyg = grossAmount(input.cancelledCashbackPyg ?? '') ?? 0;
    if (amountPyg == null || amountPyg <= 0) throw new Error('Ingresá una devolución mayor que cero.');
    if (!validDate(input.date) || input.date < row.purchaseDate) throw new Error('La fecha de devolución debe ser igual o posterior a la compra.');
    if (refundTotal(row)+amountPyg+row.receivedCashbackPyg > row.checkoutPyg) throw new Error('La devolución y el reintegro recibido superan el pago en caja. Si devolviste el reintegro al banco, corregí primero el total recibido.');
    if (cancelledCashbackPyg > expectedCashback(row)-row.receivedCashbackPyg) throw new Error('Solo podés cancelar reintegros todavía pendientes.');
    const note = label(input.note,'Motivo');
    if (typeof operationId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(operationId)) throw new Error('Identificador de devolución inválido.');
    row.refunds = [...refunds,{id:operationId,amountPyg,cancelledCashbackPyg,date:input.date,note,createdAt:new Date().toISOString()}];
    row.status = expectedCashback(row) === 0 ? 'not_applicable' : row.receivedCashbackPyg === expectedCashback(row) ? 'confirmed' : row.receivedCashbackPyg ? 'partial' : 'pending';
    await read(store('transactions').put(row));
  });
}
