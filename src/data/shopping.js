import { read, transaction } from './database.js';
import { label, quantity } from '../domain/template.js';
import { grossAmount } from '../domain/pricing.js';
import { normalizeRecord } from '../domain/text.js';

import { businessDate, validDate, amountFromUnit, compatiblePair } from '../domain/purchase.js';

function groupSelection(lines,storeId) {
  const peers = lines.filter(line => (line.storeId ?? null) === storeId);
  const selections = new Set(peers.map(line => JSON.stringify([line.paymentMethodId ?? null,line.promotionId ?? null,line.secondaryPromotionId ?? null])));
  if (selections.size > 1) throw new Error('El comercio tiene configuraciones diferentes. Aplicá su medio y promoción antes de agregar o mover productos.');
  return {paymentMethodId:peers[0]?.paymentMethodId ?? null,promotionId:peers[0]?.promotionId ?? null,secondaryPromotionId:peers[0]?.secondaryPromotionId ?? null};
}

export function draft(name, templateId = null) {
  const now = new Date();
  return { id: crypto.randomUUID(), name: label(name, 'Nombre'), templateId,
    plannedDate: businessDate(), status: 'draft', createdAt: now.toISOString(), updatedAt: now.toISOString() };
}
export function blankLine(listId, fields, position) {
  return { ...fields, id: crypto.randomUUID(), listId, position, purchased: false, pricingMode: 'line',
    grossPyg: null, priceSource: 'unknown' };
}
export function overview() {
  return transaction(['shoppingLists','templates'], 'readonly', async store => {
    const byStatus = store('shoppingLists').index('status');
    const lists = await read(byStatus.getAll('draft'));
    return { lists:lists.sort((a,b) => b.updatedAt.localeCompare(a.updatedAt)),
      archived:await read(byStatus.getAll('archived')), templates:await read(store('templates').getAll()) };
  });
}
export function loadList(id) {
  return transaction(['shoppingLists','shoppingListItems','promotions','stores','benefitLedger'], 'readonly', async store => ({
    list: await read(store('shoppingLists').get(id)),
    items: (await read(store('shoppingListItems').index('listId').getAll(id))).sort((a,b) => a.position - b.position || a.id.localeCompare(b.id)),
    rules: new Map((await read(store('promotions').getAll())).map(rule => [rule.id,rule])),
    stores: new Map((await read(store('stores').getAll())).map(shop => [shop.id,shop.name])),
    ledger:await read(store('benefitLedger').getAll())
  }));
}
export function createList(name, templateId = null) {
  return transaction(['shoppingLists','shoppingListItems','templates'], 'readwrite', async store => {
    const list = draft(name, templateId);
    let lines = [];
    if (templateId) {
      const template = await read(store('templates').get(templateId));
      if (!template) throw new Error('La plantilla ya no está disponible.');
      lines = template.lines;
    }
    await read(store('shoppingLists').add(list));
    for (const [index, fields] of lines.entries()) await read(store('shoppingListItems').add(blankLine(list.id, fields, index)));
    return list.id;
  });
}
async function modify(id, action, catalogs = []) {
  return transaction(['shoppingLists','shoppingListItems',...catalogs], 'readwrite', async store => {
    const list = await read(store('shoppingLists').get(id));
    if (!list || list.status !== 'draft') throw new Error('Esta lista ya no se puede editar.');
    const result = await action(store('shoppingListItems'),list,store);
    list.updatedAt = new Date().toISOString();
    await read(store('shoppingLists').put(list));
    return result;
  });
}
export function addLine(id, name, qtyText, selection = {}) {
  return modify(id, async (items,list,store) => {
    const fields = { nameSnapshot: label(name,'Producto'), originalQtyText: qtyText, qtyText, ...quantity(qtyText) };
    if (selection.productId) {
      const product = await read(store('products').get(selection.productId));
      if (!product?.active) throw new Error('El producto ya no está disponible.');
      fields.productId = product.id;
      fields.nameSnapshot = product.name;
      fields.categoryId = product.categoryId ?? null;
    }
    fields.storeId = selection.storeId || null;
    if (fields.storeId && !(await read(store('stores').get(fields.storeId)))?.active) throw new Error('El comercio ya no está disponible.');
    const existing = await read(items.index('listId').getAll(id));
    Object.assign(fields,groupSelection(existing,fields.storeId));
    const position = existing.reduce((next, line) => Math.max(next, line.position + 1), 0);
    await read(items.add(blankLine(id, fields, position)));
  }, ['products','stores']);
}
export function updateLine(id, itemId, change) {
  return modify(id, async items => {
    const row = await read(items.get(itemId));
    if (row?.listId !== id) throw new Error('No se encontró el producto.');
    if ('grossPyg' in change) {
      row.pricingMode = 'line'; row.unitPricePyg = null;
      row.grossPyg = grossAmount(change.grossPyg);
      row.priceSource = row.grossPyg === null ? 'unknown' : 'estimated';
    }
    if ('qtyText' in change) {
      row.qtyText = String(change.qtyText).trim().slice(0,80);
      Object.assign(row,quantity(row.qtyText));
    }
    if (change.pricingMode === 'unit') {
      row.pricingMode = 'unit';
      row.unitPricePyg = grossAmount(change.unitPricePyg);
    }
    if (row.pricingMode === 'unit') {
      row.grossPyg = amountFromUnit(row.qtyText,row.unitPricePyg);
      row.priceSource = row.grossPyg === null ? 'unknown' : 'estimated';
    }
    if ('purchased' in change) row.purchased = Boolean(change.purchased);
    await read(items.put(row));
    return normalizeRecord(row);
  });
}
export function configureGroup(id,storeId,paymentMethodId,promotionId,secondaryPromotionId = null) {
  return modify(id,async (items,list,store) => {
    if (paymentMethodId && !(await read(store('paymentMethods').get(paymentMethodId)))?.active) throw new Error('Medio de pago inactivo.');
    if (promotionId && !(await read(store('promotions').get(promotionId)))?.active) throw new Error('Promoción inactiva.');
    if (secondaryPromotionId && !compatiblePair(await read(store('promotions').get(promotionId)),await read(store('promotions').get(secondaryPromotionId)))) throw new Error('Elegí descuento y reintegro verificados con el mismo grupo de acumulación.');
    for (const item of await read(items.index('listId').getAll(id))) {
      if ((item.storeId ?? null) !== storeId) continue;
      Object.assign(item,{paymentMethodId,promotionId,secondaryPromotionId});
      await read(items.put(item));
    }
  },['paymentMethods','promotions']);
}
export function editList(id,name,date) {
  if (!validDate(date)) throw new Error('Fecha de compra inválida.');
  return modify(id,async (items,list) => { list.name = label(name,'Nombre'); list.plannedDate = date; });
}
export function archiveList(id) {
  return modify(id,async (items,list) => { list.status = 'archived'; });
}
export function saveSummaryScope(id,scope) {
  if (!['all','bought'].includes(scope)) throw new Error('Resumen inválido.');
  return modify(id,async (items,list) => { list.summaryScope = scope; });
}
export function moveLine(id,itemId,storeId) {
  return modify(id,async (items,list,store) => {
    if (storeId && !(await read(store('stores').get(storeId)))?.active) throw new Error('Comercio inactivo.');
    const row = await read(items.get(itemId));
    if (row?.listId !== id) throw new Error('El producto ya no está en la lista.');
    if ((row.storeId ?? null) === storeId) return;
    const peers = (await read(items.index('listId').getAll(id))).filter(item => item.id !== itemId);
    Object.assign(row,{storeId},groupSelection(peers,storeId));
    await read(items.put(row));
  },['stores']);
}
export function removeLine(id,itemId) {
  return modify(id,async items => {
    const row = await read(items.get(itemId));
    if (row?.listId !== id) throw new Error('No se encontró el producto.');
    await read(items.delete(itemId));
  });
}
export function reopenArchived(id) {
  return transaction(['shoppingLists'],'readwrite',async store => {
    const target = store('shoppingLists'), list = await read(target.get(id));
    if (list?.status !== 'archived') throw new Error('Esta lista ya no está archivada.');
    list.status = 'draft'; list.updatedAt = new Date().toISOString();
    await read(target.put(list));
  });
}
