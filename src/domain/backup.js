import { validateAlerts } from './preferences.js';
import { expectedCashback,refundTotal } from './receipts.js';
import { benefitTypes, maxGross } from './pricing.js';
import { validDate,amountFromUnit } from './purchase.js';
import { keyOf } from './template.js';
import { validatePolicy,limitKey,usedLimit } from './limits.js';

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = v => typeof v === 'string' && v.trim().length > 0;
const id = v => typeof v === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v);
const money = v => Number.isSafeInteger(v) && v >= 0;
const stamp = v => text(v) && Number.isFinite(Date.parse(v));
function requireValue(ok, field) {
  if (!ok) throw new Error('Respaldo inválido. Revisá ' + field + '.');
}
export function validateBackup(backup,names) {
  requireValue(backup?.format === 'jogua-backup' && [1,2,3,4].includes(backup.schemaVersion) && backup.currency === 'PYG' && stamp(backup.exportedAt),'el formato y la versión');
  const data = backup.data;
  requireValue(object(data) && Object.keys(data).length === names.length,'las colecciones');
  const ids = {};
  for (const name of names) {
    requireValue(Array.isArray(data[name]),name);
    ids[name] = new Set();
    for (const row of data[name]) {
      requireValue(object(row),name);
      const key = name === 'settings' ? row.key : row.id;
      requireValue((name === 'settings' ? text(key) : id(key)) && !ids[name].has(key),name + ' (identificador)');
      ids[name].add(key);
    }
  }
  function ref(name,key,required = false) {
    requireValue((!required && key == null) || ids[name].has(key),'la referencia a ' + name);
  }
  function line(row) {
    requireValue(object(row) && text(row.nameSnapshot),'el producto de la línea');
    for (const [table,key] of [['products','productId'],['stores','storeId'],['categories','categoryId'],['promotions','promotionId'],['promotions','secondaryPromotionId'],['paymentMethods','paymentMethodId']]) ref(table,row[key]);
    requireValue(row.qty == null || Number.isFinite(row.qty) && row.qty >= 0,'la cantidad');
    for (const key of ['qtyText','originalQtyText','unit']) requireValue(row[key] == null || typeof row[key] === 'string',key);
  }
  for (const table of ['categories','stores','products','promotions','paymentMethods']) {
    for (const row of data[table]) requireValue(text(row.name) && typeof row.active === 'boolean',table);
  }
  for (const table of ['categories','stores']) {
    const keys = new Set();
    for (const row of data[table]) {
      requireValue(row.nameKey === keyOf(row.name) && !keys.has(row.nameKey),table);
      keys.add(row.nameKey);
    }
  }
  for (const row of data.products) {
    ref('categories',row.categoryId); ref('stores',row.preferredStoreId);
    for (const key of ['qtyText','originalQtyText','unit']) requireValue(row[key] == null || typeof row[key] === 'string','la cantidad del producto');
    requireValue(row.usualQty == null || Number.isFinite(row.usualQty) && row.usualQty >= 0,'la cantidad habitual');
  }
  function rule(row) {
    requireValue(object(row) && text(row.name) && benefitTypes.includes(row.type) && Number.isInteger(row.rateBps) && row.rateBps >= 0 && row.rateBps <= 10000,'la promoción');
    for (const [table,key] of [['stores','storeIds'],['paymentMethods','paymentMethodIds']]) {
      // Las plantillas de la fase 1 omitían el campo para beneficios sin restricción de pago.
      if (key === 'paymentMethodIds' && row[key] === undefined) continue;
      requireValue(Array.isArray(row[key]),key);
      row[key].forEach(value => ref(table,value,true));
    }
    ref('categories',row.categoryId);
    validatePolicy(row);
    for (const key of ['productIds','excludedProductIds']) for (const value of row[key] ?? []) ref('products',value,true);
    requireValue(row.capPyg == null || money(row.capPyg) && row.capPyg <= maxGross && row.type !== 'unverified','el tope');
    requireValue(!row.weekdays || Array.isArray(row.weekdays) && row.weekdays.every(v => Number.isInteger(v) && v >= 0 && v <= 6),'los días');
    requireValue((!row.validFrom || validDate(row.validFrom)) && (!row.validTo || validDate(row.validTo)) && !(row.validTo && row.validFrom > row.validTo),'la vigencia');
  }
  for (const row of data.promotions) { rule(row); ref('templates',row.sourceTemplateId); }
  const hashes = new Set();
  for (const row of data.templates) {
    requireValue(text(row.name) && Array.isArray(row.lines) && text(row.sourceHash) && !hashes.has(row.sourceHash),'la plantilla');
    hashes.add(row.sourceHash); row.lines.forEach(line);
  }
  for (const row of data.shoppingLists) {
    requireValue(text(row.name) && validDate(row.plannedDate) && stamp(row.updatedAt) && stamp(row.createdAt) &&
      ['draft','completed','archived'].includes(row.status),'la lista');
    ref('templates',row.templateId);
    requireValue(row.summaryScope == null || ['all','bought'].includes(row.summaryScope),'el resumen de la lista');
  }
  const listItems = new Map(data.shoppingListItems.map(row => [row.id,row]));
  const billed = new Set();
  for (const row of data.shoppingListItems) {
    line(row); ref('shoppingLists',row.listId,true);
    requireValue(row.pricingMode == null || ['line','unit'].includes(row.pricingMode),'el modo de precio');
    if (row.pricingMode === 'unit') requireValue((row.unitPricePyg === null || money(row.unitPricePyg)) &&
      row.grossPyg === amountFromUnit(row.qtyText,row.unitPricePyg),'el precio por unidad');
    requireValue(typeof row.purchased === 'boolean' && Number.isSafeInteger(row.position) && row.position >= 0 &&
      (row.grossPyg === null || money(row.grossPyg) && row.grossPyg <= maxGross),'la línea de compra');
  }
  const completed = new Set(data.shoppingLists.filter(row => row.status === 'completed').map(row => row.id));
  const withReceipts = new Set();
  for (const row of data.transactions) {
    ref('shoppingLists',row.listId,true); ref('stores',row.storeId); ref('paymentMethods',row.paymentMethodId);
    requireValue(completed.has(row.listId) && validDate(row.purchaseDate) && stamp(row.createdAt) && text(row.listName) && text(row.storeName) &&
      Array.isArray(row.itemsSnapshot) && row.itemsSnapshot.length && Array.isArray(row.rulesSnapshot),'el comprobante');
    requireValue(row.refunds == null || Array.isArray(row.refunds),'las devoluciones');
    const refundIds = new Set();
    for (const refund of row.refunds ?? []) {
      requireValue(object(refund) && id(refund.id) && !refundIds.has(refund.id) && money(refund.amountPyg) && refund.amountPyg > 0 &&
        money(refund.cancelledCashbackPyg) && validDate(refund.date) && refund.date >= row.purchaseDate && stamp(refund.createdAt) && text(refund.note),'la devolución');
      refundIds.add(refund.id);
    }
    requireValue(money(refundTotal(row)) && money(expectedCashback(row)) && row.receivedCashbackPyg <= expectedCashback(row) &&
      refundTotal(row)+row.receivedCashbackPyg <= row.checkoutPyg,'los ajustes del comprobante');
    withReceipts.add(row.listId); row.rulesSnapshot.forEach(rule);
    let gross = 0, cash = 0, cashback = 0;
    for (const item of row.itemsSnapshot) {
      line(item); ref('shoppingListItems',item.id,true);
      const source = listItems.get(item.id);
      requireValue(source.listId === row.listId && source.purchased && source.grossPyg === item.grossPyg &&
        !billed.has(item.id) && (item.storeId ?? null) === row.storeId && (item.paymentMethodId ?? null) === row.paymentMethodId,'el origen de la línea del comprobante');
      billed.add(item.id);
      const p = item.price;
      requireValue(item.listId === row.listId && item.purchased === true && object(p) && [p.gross,p.saving,p.checkout,p.cashback,p.effective].every(money) &&
        item.grossPyg === p.gross && p.checkout <= p.gross && p.effective === p.checkout-p.cashback && p.saving === p.gross-p.effective,'los importes del detalle');
      gross += p.gross; cash += p.checkout; cashback += p.cashback;
    }
    requireValue([gross,cash,cashback].every(money),'los importes acumulados');
    requireValue(row.grossPyg === gross && row.checkoutPyg === cash && row.directDiscountPyg === gross-cash &&
      row.expectedCashbackPyg === cashback && money(row.receivedCashbackPyg) && row.receivedCashbackPyg <= cashback,'los totales del comprobante');
  }
  requireValue(completed.size === withReceipts.size,'las compras cerradas');
  for (const row of data.shoppingListItems) {
    if (completed.has(row.listId) && row.purchased) requireValue(billed.has(row.id),'el detalle de la compra cerrada');
  }
  for (const row of data.priceHistory) {
    ref('products',row.productId,true); ref('transactions',row.transactionId,true); ref('stores',row.storeId);
    requireValue(validDate(row.purchaseDate) && money(row.grossPyg),'el historial de precios');
    requireValue((row.createdAt == null || stamp(row.createdAt)) && (row.quantity == null || Number.isFinite(row.quantity) && row.quantity >= 0) && (row.unit == null || typeof row.unit === 'string'),'la unidad del historial de precios');
  }
  const movements = new Map(data.benefitLedger.map(row => [row.id,row]));
  const receipts = new Map(data.transactions.map(row => [row.id,row]));
  const reservations = new Set();
  for (const row of data.benefitLedger) {
    ref('promotions',row.ruleId,true); ref('paymentMethods',row.paymentMethodId); ref('transactions',row.transactionId);
    rule(row.policy);
    requireValue(row.policy.id === row.ruleId && row.policy.limitPyg != null && validDate(row.date) && stamp(row.createdAt) && text(row.note) &&
      row.key === limitKey(row.policy,row.paymentMethodId,row.date) && Number.isSafeInteger(row.amountPyg) && row.amountPyg !== 0 &&
      ['reservation','external','adjustment'].includes(row.kind),'el movimiento de tope');
    if (row.policy.limitPeriod === 'campaign') requireValue(row.date >= row.policy.validFrom && row.date <= row.policy.validTo,'la campaña del movimiento');
    if (row.kind === 'adjustment') {
      const parent = movements.get(row.parentId);
      requireValue(parent && parent.kind !== 'adjustment' && row.amountPyg < 0 && row.key === parent.key && row.ruleId === parent.ruleId && row.transactionId === parent.transactionId,'el ajuste de tope');
    } else {
      requireValue(row.amountPyg > 0 && row.parentId == null,'el consumo del tope');
      const released = data.benefitLedger.filter(entry => entry.parentId === row.id).reduce((sum,entry) => sum+BigInt(entry.amountPyg),0n);
      requireValue(BigInt(row.amountPyg)+released >= 0n,'el consumo restante');
      if (row.kind === 'reservation') {
        const receipt = receipts.get(row.transactionId), key = JSON.stringify([row.transactionId,row.key,row.ruleId]);
        const usage = receipt?.limitUsage?.find(entry => entry.key === row.key && entry.ruleId === row.ruleId);
        requireValue(usage && usage.amountPyg === row.amountPyg && row.date === receipt.purchaseDate && row.paymentMethodId === receipt.paymentMethodId && !reservations.has(key),'la reserva del comprobante');
        reservations.add(key);
      } else requireValue(row.transactionId == null,'el consumo externo');
    }
  }
  for (const receipt of data.transactions) {
    requireValue(receipt.limitUsage == null || Array.isArray(receipt.limitUsage),'los topes del comprobante');
    const seen = new Set();
    for (const usage of receipt.limitUsage ?? []) {
      requireValue(object(usage),'la reserva'); rule(usage.policy); ref('promotions',usage.ruleId,true);
      const key = JSON.stringify([receipt.id,usage.key,usage.ruleId]);
      requireValue(money(usage.amountPyg) && usage.amountPyg > 0 && reservations.has(key) && !seen.has(key) && usage.policy.id === usage.ruleId &&
        usage.key === limitKey(usage.policy,receipt.paymentMethodId,receipt.purchaseDate),'el vínculo entre compra y tope');
      seen.add(key);
    }
  }
  for (const key of new Set(data.benefitLedger.map(row => row.key))) usedLimit(data.benefitLedger,key);
  for (const row of data.settings) {
    if (row.key === 'alerts') validateAlerts(row.value);
    else if (row.key === 'catalogDefaults') requireValue(row.value === 1,'el catálogo inicial');
    else requireValue(row.key === 'monthlyBudget' && (row.value === null || money(row.value) && row.value <= maxGross),'el presupuesto');
  }
  return data;
}
