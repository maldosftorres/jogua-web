import { read, transaction } from './database.js';
import { keyOf, quantity, validateReview } from '../domain/template.js';
import { blankLine, draft } from './shopping.js';

export async function fingerprint(preview) {
  const bytes = new TextEncoder().encode(JSON.stringify(preview));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2,'0')).join('');
}
async function named(store, name) {
  const nameKey = keyOf(name);
  const existing = await read(store.index('nameKey').get(nameKey));
  if (existing) return existing.id;
  const id = crypto.randomUUID();
  await read(store.add({ id, name, nameKey, active: true }));
  return id;
}
export function importTemplate(preview, sourceHash) {
  validateReview(preview);
  const names = ['templates','stores','categories','products','promotions','shoppingLists','shoppingListItems'];
  return transaction(names, 'readwrite', async store => {
    if (await read(store('templates').index('sourceHash').getKey(sourceHash))) {
      throw new Error('Esta plantilla ya está importada. Podés crear otra lista desde Inicio.');
    }
    const templateId = crypto.randomUUID();
    const list = draft(preview.name, templateId);
    const shops = new Map();
    for (const shop of preview.stores) {
      const storeId = await named(store('stores'), shop.name);
      let promotionId = null;
      if (shop.rateBps !== null) {
        promotionId = crypto.randomUUID();
        await read(store('promotions').add({ id: promotionId, name: shop.name, storeIds: [storeId], rateBps: shop.rateBps,
          type: shop.type, paymentMethodIds: [], verificationStatus: 'unverified', active: true, sourceTemplateId: templateId }));
      }
      shops.set(keyOf(shop.name), { storeId, promotionId });
    }
    const lines = [];
    for (const line of preview.lines.filter(item => item.included)) {
      const shop = shops.get(keyOf(line.store));
      const categoryId = await named(store('categories'), line.category);
      const productId = crypto.randomUUID();
      const parsed = quantity(line.qtyText);
      await read(store('products').add({ id: productId, name: line.name, categoryId, preferredStoreId: shop.storeId,
        originalQtyText: line.originalQtyText, qtyText: line.qtyText, usualQty: parsed.qty, unit: parsed.unit, active: true }));
      const fields = { productId, categoryId, ...shop, nameSnapshot: line.name, originalQtyText: line.originalQtyText,
        qtyText: line.qtyText, ...parsed };
      await read(store('shoppingListItems').add(blankLine(list.id, fields, lines.length)));
      lines.push(fields);
    }
    await read(store('templates').add({ id: templateId, name: preview.name, sourceHash, lines, createdAt: list.createdAt }));
    await read(store('shoppingLists').add(list));
    return list.id;
  });
}
