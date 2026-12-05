import { read,transaction } from './database.js';
import { keyOf } from '../domain/template.js';

export const defaultStores = ['STOCK','KINGO','EL PUEBLO','LUISITO','FERNANDITO','SUPER 6','FORTIS','BOX MAYORISTA'];
export const defaultProducts = {
  'ARROCES Y CEREALES':['ARROZ BLANCO','ARROZ INTEGRAL','ARROZ PARBOLIZADO'],
  'CARNES VACUNAS':['CARNE MOLIDA','PULPA','COSTILLA VACUNA','PECETO'],
  'POLLOS Y AVES':['POLLO ENTERO','PECHUGA DE POLLO','MUSLO DE POLLO','ALITAS DE POLLO']
};
export function initializeCatalog() {
  return transaction(['settings','stores','categories','products'],'readwrite',async store => {
    if ((await read(store('settings').get('catalogDefaults')))?.value === 1) return;
    async function named(table,name) {
      const existing = await read(store(table).index('nameKey').get(keyOf(name)));
      if (existing) return existing.id;
      const row = {id:crypto.randomUUID(),name,nameKey:keyOf(name),active:true};
      await read(store(table).add(row));
      return row.id;
    }
    for (const name of defaultStores) await named('stores',name);
    const products = await read(store('products').getAll());
    for (const [category,names] of Object.entries(defaultProducts)) {
      const categoryId = await named('categories',category);
      for (const name of names) {
        if (products.some(row => keyOf(row.name) === keyOf(name))) continue;
        await read(store('products').add({id:crypto.randomUUID(),name,categoryId,
          preferredStoreId:null,qtyText:'1 KG',active:true}));
      }
    }
    await read(store('settings').put({key:'catalogDefaults',value:1}));
  });
}
