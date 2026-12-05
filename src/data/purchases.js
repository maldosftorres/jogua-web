import { read,transaction } from './database.js';
import { blankLine,draft } from './shopping.js';
import { checkout, receivedAmount } from '../domain/purchase.js';
import { expectedCashback,refundTotal } from '../domain/receipts.js';
import { grossAmount } from '../domain/pricing.js';

const closeStores = ['shoppingLists','shoppingListItems','promotions','stores','paymentMethods','categories','transactions','priceHistory','benefitLedger'];
async function receipt(store,id,date) {
  const list = await read(store('shoppingLists').get(id));
  if (list?.status !== 'draft') throw new Error('Esta lista ya no está abierta.');
  const items = await read(store('shoppingListItems').index('listId').getAll(id));
  items.sort((a,b) => a.position - b.position || a.id.localeCompare(b.id));
  const rules = new Map((await read(store('promotions').getAll())).map(r => [r.id,r]));
  const {lines,total} = checkout(items,rules,date,await read(store('benefitLedger').getAll()));
  const groups = new Map();
  const categories = new Map((await read(store('categories').getAll())).map(c => [c.id,c.name]));
  for (const {item,rule,price,warning,limitUsages,appliedRules} of lines) {
    const key = JSON.stringify([item.storeId ?? null,item.paymentMethodId ?? null]);
    if (!groups.has(key)) {
      const shop = item.storeId && await read(store('stores').get(item.storeId));
      const payment = item.paymentMethodId && await read(store('paymentMethods').get(item.paymentMethodId));
      groups.set(key,{listId:id,listName:list.name,storeId:item.storeId ?? null,storeName:shop?.name ?? 'Sin comercio',
        paymentMethodId:item.paymentMethodId ?? null,paymentName:payment?.name ?? 'Sin especificar',purchaseDate:date,
        itemsSnapshot:[],rulesSnapshot:[],limitUsage:[],grossPyg:0,directDiscountPyg:0,checkoutPyg:0,expectedCashbackPyg:0,receivedCashbackPyg:0});
    }
    const group = groups.get(key);
    for (const limitUsage of limitUsages ?? []) if (limitUsage.amountPyg > 0) {
      const existing = group.limitUsage.find(row => row.key === limitUsage.key && row.ruleId === limitUsage.ruleId);
      if (existing) existing.amountPyg += limitUsage.amountPyg; else group.limitUsage.push({...limitUsage});
    }
    group.itemsSnapshot.push({...item,categoryName:categories.get(item.categoryId) ?? 'Sin categoría',priceSource:'actual',price,warning});
    for (const applied of appliedRules ?? (rule ? [rule] : [])) if (!group.rulesSnapshot.some(r => r.id === applied.id)) group.rulesSnapshot.push(applied);
    group.grossPyg += price.gross; group.checkoutPyg += price.checkout;
    group.directDiscountPyg += price.gross - price.checkout; group.expectedCashbackPyg += price.cashback;
  }
  return {groups:[...groups.values()],pending:items.length-lines.length,total,date};
}
export const previewCheckout = (id,date) => transaction(closeStores,'readonly',store => receipt(store,id,date));
export function finishPurchase(id,preview) {
  return transaction(closeStores,'readwrite',async store => {
    const list = await read(store('shoppingLists').get(id));
    if (list?.status === 'completed') return;
    const current = await receipt(store,id,preview.date);
    if (JSON.stringify(current) !== JSON.stringify(preview)) throw new Error('La compra cambió. Volvé a revisar el resumen de cierre.');
    for (const group of current.groups) {
      const entry = {...group,id:crypto.randomUUID(),createdAt:new Date().toISOString(),status:group.expectedCashbackPyg ? 'pending' : 'not_applicable'};
      await read(store('transactions').add(entry));
      for (const usage of group.limitUsage) await read(store('benefitLedger').add({...usage,id:crypto.randomUUID(),kind:'reservation',transactionId:entry.id,createdAt:entry.createdAt,note:'Compra confirmada'}));
      for (const item of group.itemsSnapshot) {
        if (item.productId) await read(store('priceHistory').add({id:crypto.randomUUID(),transactionId:entry.id,productId:item.productId,
          storeId:entry.storeId,purchaseDate:entry.purchaseDate,createdAt:entry.createdAt,grossPyg:item.grossPyg,quantity:item.qty ?? null,unit:item.unit ?? null}));
      }
    }
    list.status = 'completed'; list.updatedAt = new Date().toISOString();
    await read(store('shoppingLists').put(list));
  });
}
export function repeatList(id) {
  return transaction(['shoppingLists','shoppingListItems','transactions'],'readwrite',async store => {
    const original = await read(store('shoppingLists').get(id));
    if (!original) throw new Error('Lista inexistente.');
    let lines;
    if (original.status === 'completed') {
      const receipts = await read(store('transactions').index('listId').getAll(id));
      lines = receipts.flatMap(r => r.itemsSnapshot);
    } else lines = await read(store('shoppingListItems').index('listId').getAll(id));
    const list = draft(original.name,original.templateId);
    await read(store('shoppingLists').add(list));
    for (const [i,line] of lines.sort((a,b) => a.position-b.position).entries()) {
      const fields = {};
      for (const key of ['nameSnapshot','productId','categoryId','storeId','paymentMethodId','promotionId','secondaryPromotionId','qty','unit','qtyText','originalQtyText']) {
        if (key in line) fields[key] = line[key];
      }
      await read(store('shoppingListItems').add(blankLine(list.id,fields,i)));
    }
    return list.id;
  });
}
export function historyData(month = null) {
  return transaction(['transactions','settings'],'readonly',async store => ({
    receipts:(await read(month ? store('transactions').index('purchaseDate').getAll(IDBKeyRange.bound(month+'-01',month+'-31')) : store('transactions').getAll())).sort((a,b) => b.purchaseDate.localeCompare(a.purchaseDate) || b.createdAt.localeCompare(a.createdAt)),
    budget:(await read(store('settings').get('monthlyBudget')))?.value ?? null
  }));
}
export function saveBudget(value) {
  return transaction(['settings'],'readwrite',store => read(store('settings').put({key:'monthlyBudget',value:grossAmount(value)})));
}
export function recordCashback(id,value,previous) {
  return transaction(['transactions'],'readwrite',async store => {
    const row = await read(store('transactions').get(id));
    if (!row || row.receivedCashbackPyg !== previous) throw new Error('El reintegro cambió. Actualizá la página.');
    row.receivedCashbackPyg = receivedAmount(value,Math.min(expectedCashback(row),row.checkoutPyg-refundTotal(row)));
    row.status = row.receivedCashbackPyg === expectedCashback(row) ? 'confirmed' : row.receivedCashbackPyg ? 'partial' : 'pending';
    await read(store('transactions').put(row));
  });
}
export const budgetValue = () => transaction(['settings'],'readonly',async store => (await read(store('settings').get('monthlyBudget')))?.value ?? null);
export function productPrices(id) {
  return transaction(['priceHistory'],'readonly',async store => {
    const rows = await read(store('priceHistory').index('productId').getAll(id));
    return rows.sort((a,b) => b.purchaseDate.localeCompare(a.purchaseDate));
  });
}
