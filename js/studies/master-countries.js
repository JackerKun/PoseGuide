import { mastersById } from './masters.js';
import { japaneseMasters } from './japanese-archive.js';

const authors = ids => ids.map(id => mastersById.get(id));

export const masterCountries = [
  { id: 'us', name: '美国', masters: authors(['leibovitz', 'avedon', 'mccurry', 'sherman', 'goldin', 'man-ray', 'weston']) },
  { id: 'jp', name: '日本', masters: japaneseMasters },
  { id: 'de', name: '德国', masters: authors(['lindbergh']) },
  { id: 'au', name: '澳大利亚', masters: authors(['newton']) },
  { id: 'fr', name: '法国', masters: authors(['clergue']) }
];

export const countryForMaster = new Map(masterCountries.flatMap(country => country.masters.map(master => [master.id, country.id])));
export const allMastersById = new Map(masterCountries.flatMap(country => country.masters.map(master => [master.id, master])));
