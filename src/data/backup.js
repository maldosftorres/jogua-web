import { read,transaction,storeNames } from './database.js';
import { validateBackup } from '../domain/backup.js';

async function snapshot(store) {
  const data = {};
  for (const name of storeNames) data[name] = await read(store(name).getAll());
  return data;
}
export async function exportBackup() {
  const data = await transaction(storeNames,'readonly',snapshot);
  return { format:'jogua-backup',schemaVersion:4,exportedAt:new Date().toISOString(),currency:'PYG',data };
}
export const inspectBackup = backup => validateBackup(backup,storeNames);
export function restoreBackup(backup,previous) {
  const data = inspectBackup(backup);
  return transaction(storeNames,'readwrite',async store => {
    const current = await snapshot(store);
    if (JSON.stringify(current) !== JSON.stringify(previous.data)) throw new Error('Los datos locales cambiaron. Descargá una nueva copia previa.');
    for (const name of storeNames) {
      await read(store(name).clear());
      for (const row of data[name]) await read(store(name).add(row));
    }
  });
}
