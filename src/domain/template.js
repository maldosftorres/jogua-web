import { benefitTypes, rateBps } from './pricing.js';

export function label(value, field, limit = 120) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) {
    throw new Error('Revisá el campo «' + field + '» (1 a ' + limit + ' caracteres).');
  }
  return value.trim().replace(/\s+/g, ' ');
}

export const keyOf = value => value.trim().normalize('NFC').toLocaleLowerCase('es-PY');
export function usualQuantity(product) {
  if (product?.qtyText != null) return product.qtyText;
  // Las importaciones anteriores guardaban la corrección en usualQty/unit.
  if (product?.usualQty != null && Number.isFinite(product.usualQty)) {
    return [product.usualQty.toLocaleString('es-PY',{useGrouping:false,maximumFractionDigits:10}),product.unit].filter(v => v != null).join(' ');
  }
  return product?.originalQtyText ?? '';
}
export function quantity(text) {
  const match = /^(\d+(?:[.,]\d+)?|1\/2)\s*(kg|k|g|ml|l|tiras?|unidad(?:es)?|paquetes?)?$/i.exec(text.trim());
  if (!match) return { qty: null, unit: null };
  const qty = match[1] === '1/2' ? 0.5 : Number(match[1].replace(',', '.'));
  if (!Number.isFinite(qty)) return { qty: null, unit: null };
  const unit = match[2]?.toLowerCase() ?? null;
  return { qty, unit: unit === 'k' ? 'kg' : unit };
}

export function quantityWarning(text) {
  const { qty, unit } = quantity(text);
  if (qty === null) return 'Cantidad por definir';
  if (qty === 0) return 'Cantidad cero. Revisá si se incluye.';
  if ((unit === 'kg' && qty >= 100) || !unit) return 'Confirmá la unidad y la cantidad.';
  return '';
}

export function parseTemplate(raw) {
  if (raw?.format !== 'jogua-template' || raw.version !== 1) throw new Error('Se requiere una plantilla jogua-template versión 1.');
  if (!Array.isArray(raw.stores) || !raw.stores.length || raw.stores.length > 100) throw new Error('Revisá los comercios de la plantilla.');
  const stores = raw.stores.map(store => {
    const name = label(store?.name, 'Comercio');
    const rate = store.percent == null ? null : rateBps(store.percent);
    return { name, rateBps: rate, type: 'unverified' };
  });
  const storeKeys = new Set(stores.map(store => keyOf(store.name)));
  if (storeKeys.size !== stores.length) throw new Error('Hay comercios repetidos.');
  if (!Array.isArray(raw.lines) || !raw.lines.length || raw.lines.length > 2000) throw new Error('La plantilla debe tener entre 1 y 2.000 líneas.');
  const lines = raw.lines.map(line => {
    const store = label(line?.store, 'Comercio de la línea');
    if (!storeKeys.has(keyOf(store))) throw new Error('Comercio sin definir: ' + store);
    const original = line.quantity == null ? '' : String(line.quantity);
    const supported = line.quantity == null || ['number','string'].includes(typeof line.quantity);
    if (!supported || original.length > 80) throw new Error('Cantidad inválida.');
    return { name: label(line.name, 'Producto'), store, category: label(line.category ?? 'Sin categoría', 'Categoría'),
      originalQtyText: original, qtyText: original, included: true };
  });
  return { name: label(raw.name, 'Plantilla'), stores, lines };
}

export function validateReview(preview) {
  if (!preview.lines.some(line => line.included)) throw new Error('Incluí al menos un producto.');
  for (const store of preview.stores) {
    if (!benefitTypes.includes(store.type)) throw new Error('Revisá el tipo de beneficio.');
  }
  for (const line of preview.lines) {
    if (typeof line.qtyText !== 'string' || line.qtyText.length > 80) throw new Error('La cantidad es demasiado larga.');
  }
}
