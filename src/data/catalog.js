import { transaction, read } from './database.js';
import { label, keyOf } from '../domain/template.js';
import { grossAmount, rateBps, benefitTypes } from '../domain/pricing.js';
import { validDate } from '../domain/purchase.js';
import { validatePolicy,limitIdentity } from '../domain/limits.js';
import { normalizeRecord } from '../domain/text.js';

export const tables = ['categories','stores','paymentMethods','products','promotions'];
export function catalogs() {
  return transaction([...tables,'templates'],'readonly', async store => {
    const result = {};
    for (const name of tables) result[name] = await read(store(name).getAll());
    const corrected = new Map((await read(store('templates').getAll())).flatMap(template => template.lines.map(line => [line.productId,line.qtyText])));
    result.products = result.products.map(product => product.qtyText == null && corrected.has(product.id) ? {...product,qtyText:corrected.get(product.id)} : product);
    return result;
  });
}
export function catalogRecord(table, data) {
  if (!tables.includes(table)) throw new Error('Catálogo inválido.');
  const name = label(data.name,'Nombre');
  const row = { name, active:data.active !== false };
  if (['stores','categories'].includes(table)) row.nameKey = keyOf(name);
  if (table === 'products') Object.assign(row,{
    categoryId:data.categoryId || null, preferredStoreId:data.preferredStoreId || null,
    qtyText:String(data.qtyText ?? '').trim().slice(0,80)
  });
  if (table === 'paymentMethods') Object.assign(row,{alias:name,bankName:String(data.bankName ?? '').trim().slice(0,120),type:data.type || 'Otro'});
  if (table === 'promotions') {
    if (!benefitTypes.includes(data.type)) throw new Error('Elegí el tipo de beneficio.');
    for (const date of [data.validFrom,data.validTo]) if (date && !validDate(date)) throw new Error('Fecha inválida.');
    if (data.validFrom && data.validTo && data.validTo < data.validFrom) throw new Error('La vigencia termina antes de comenzar.');
    const weekdays = data.weekdays ?? [];
    if (!Array.isArray(weekdays) || weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) throw new Error('Día inválido.');
    const calculation = data.calculation || 'percent';
    Object.assign(row,{ type:data.type,calculation,rateBps:calculation === 'percent' ? rateBps(data.percent) : 0,storeIds:data.storeId ? [data.storeId] : [],
      paymentMethodIds:data.paymentMethodId ? [data.paymentMethodId] : [], categoryId:data.categoryId || null,
      verificationStatus:data.verified ? 'user_verified' : 'unverified',weekdays,validFrom:data.validFrom || null,validTo:data.validTo || null,capPyg:grossAmount(data.capPyg ?? null) });
    Object.assign(row,{fixedPyg:grossAmount(data.fixedPyg ?? null),buyQty:Number(data.buyQty || 2),payQty:Number(data.payQty || 1),
      minimumPyg:grossAmount(data.minimumPyg ?? null),limitPyg:grossAmount(data.limitPyg ?? null),
      limitPeriod:data.limitPeriod || 'month',limitBasis:data.limitBasis || 'benefit',
      limitGroup:String(data.limitGroup ?? '').trim().slice(0,120),limitScope:String(data.limitScope ?? '').trim().slice(0,120),
      productIds:data.productIds ?? [],excludedProductIds:data.excludedProductIds ?? [],
      stackingGroup:String(data.stackingGroup ?? '').trim().slice(0,120),cashbackBase:data.cashbackBase || 'checkout',
      notes:String(data.notes ?? '').trim().slice(0,500)});
    validatePolicy(row);
    if (row.type === 'unverified' && row.capPyg !== null) throw new Error('Clasificá la promoción antes de asignar un tope.');
  }
  return normalizeRecord(row,table);
}
export function saveRecord(table,id,data) {
  const fields = catalogRecord(table,data);
  return transaction([...tables,'benefitLedger'],'readwrite',async store => {
    const target = store(table);
    const old = id ? await read(target.get(id)) : null;
    if (id && !old) throw new Error('El registro ya no existe.');
    if (table === 'promotions') {
      for (const value of [...fields.productIds,...fields.excludedProductIds]) if (!await read(store('products').get(value))) throw new Error('Producto inexistente.');
      const structural = ['limitPeriod','limitBasis','limitGroup','limitScope'];
      const movements = await read(store('benefitLedger').getAll());
      if (old && movements.some(row => row.ruleId === id) && [...structural,...(old.limitPeriod === 'campaign' ? ['validFrom','validTo'] : [])].some(key => (old[key] ?? '') !== (fields[key] ?? ''))) throw new Error('Este tope ya tiene movimientos. Conservá su período, grupo y cuenta; creá otra regla para condiciones diferentes.');
      if (fields.limitPyg != null && fields.limitGroup) {
        const peers = (await read(store('promotions').getAll())).filter(row => row.id !== id && row.limitPyg != null && limitIdentity(row) === limitIdentity(fields));
        for (const peer of peers) {
          if (['limitPeriod','limitBasis','limitScope',...(fields.limitPeriod === 'campaign' ? ['validFrom','validTo'] : [])].some(key => (peer[key] ?? '') !== (fields[key] ?? ''))) throw new Error('Las reglas del grupo deben usar el mismo período, base, cuenta y fechas de campaña.');
          await read(store('promotions').put({...peer,limitPyg:fields.limitPyg}));
        }
      }
    }
    for (const [ref,value] of [['categories',fields.categoryId],['stores',fields.preferredStoreId ?? fields.storeIds?.[0]],['paymentMethods',fields.paymentMethodIds?.[0]]]) {
      if (value && !await read(store(ref).get(value))) throw new Error('La referencia seleccionada ya no existe.');
    }
    if (fields.nameKey) {
      const existing = await read(target.index('nameKey').getKey(fields.nameKey));
      if (existing && existing !== id) throw new Error('Ya existe un registro con ese nombre.');
    }
    await read(target.put({...old,...fields,id:id || crypto.randomUUID()}));
  });
}
export function setActive(table,id,active,archive = false) {
  if (!tables.includes(table)) throw new Error('Catálogo inválido.');
  return transaction([table],'readwrite',async store => {
    const row = await read(store(table).get(id));
    if (!row) throw new Error('El registro ya no existe.');
    row.active = active;
    if (archive || active) row.archived = archive;
    await read(store(table).put(row));
  });
}
