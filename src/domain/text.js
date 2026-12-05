// Only human-readable data is transformed. IDs, hashes, enum values and keys
// keep their exact spelling so existing references and calculations stay valid.
const textFields = new Set(['name','alias','bankName','nameSnapshot','listName','storeName',
  'paymentName','categoryName','qtyText','originalQtyText','unit','note','notes','warning',
  'limitGroup','limitScope','stackingGroup']);
export const uppercase = text => text.normalize('NFC').toLocaleUpperCase('es-PY');
export function normalizeRecord(value, table) {
  if (Array.isArray(value)) return value.map(row => normalizeRecord(row));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key,item]) => [key,
    typeof item === 'string' && (textFields.has(key) || table === 'paymentMethods' && key === 'type')
      ? uppercase(item) : normalizeRecord(item)]));
}
