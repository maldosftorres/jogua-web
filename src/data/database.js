import { normalizeRecord } from '../domain/text.js';

const schema = {
  categories: ['nameKey'], products: ['categoryId', 'preferredStoreId'], stores: ['nameKey'],
  paymentMethods: ['bankName'], promotions: ['validTo'], templates: ['sourceHash'],
  shoppingLists: ['status','plannedDate'], shoppingListItems: ['listId','productId'],
  transactions: ['listId','purchaseDate'], benefitLedger: ['transactionId'],
  priceHistory: ['productId','purchaseDate'], settings: []
};
export const storeNames = Object.keys(schema);
let connection;
export function openDatabase() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open('jogua-db', 2);
    request.onblocked = () => window.dispatchEvent(new Event('jogua-db-blocked'));
    request.onerror = () => { connection = undefined; reject(request.error); };
    request.onupgradeneeded = event => {
      if (event.oldVersion < 1) {
        for (const [name, indexes] of Object.entries(schema)) {
          const store = request.result.createObjectStore(name, { keyPath: name === 'settings' ? 'key' : 'id' });
          for (const index of indexes) store.createIndex(index, index, { unique: ['nameKey','sourceHash'].includes(index) });
        }
      }
      if (event.oldVersion < 2) {
        for (const name of storeNames) {
          const cursor = request.transaction.objectStore(name).openCursor();
          cursor.onsuccess = () => {
            if (!cursor.result) return;
            cursor.result.update(normalizeRecord(cursor.result.value,name));
            cursor.result.continue();
          };
        }
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = undefined; window.dispatchEvent(new Event('jogua-db-blocked')); };
      resolve(db);
    };
  });
  return connection;
}
export const read = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

// El cuerpo solo espera solicitudes de esta transacción de IndexedDB.
export async function transaction(names, mode, action) {
  const db = await openDatabase();
  const tx = db.transaction(names, mode);
  const finished = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error ?? new Error('No se pudo completar el guardado.'));
  });
  finished.catch(() => {});
  try {
    const value = await action(name => {
      const target = tx.objectStore(name);
      return new Proxy(target,{get(store,key) {
        if (key === 'put' || key === 'add') return row => store[key](normalizeRecord(row,name));
        const member = store[key];
        return typeof member === 'function' ? member.bind(store) : member;
      }});
    });
    await finished;
    return value;
  } catch (error) {
    try { tx.abort(); } catch { /* La transacción ya terminó. */ }
    await finished.catch(() => {});
    throw error;
  }
}
