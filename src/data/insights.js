import { read,transaction } from './database.js';
export const priceData = () => transaction(['priceHistory'],'readonly',store => read(store('priceHistory').getAll()));
