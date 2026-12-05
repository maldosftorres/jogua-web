import { read,transaction } from './database.js';
import { defaultAlerts,validateAlerts } from '../domain/preferences.js';
export const alertPreferences = () => transaction(['settings'],'readonly',async store =>
  (await read(store('settings').get('alerts')))?.value ?? {...defaultAlerts});
export const saveAlerts = value => {
  validateAlerts(value);
  return transaction(['settings'],'readwrite',store => read(store('settings').put({key:'alerts',value})));
};
