import { masters } from './masters.js';
import { allMastersById, countryForMaster, masterCountries } from './master-countries.js';
import { japaneseMasters, japanArchiveId, archiveTypes } from './japanese-archive.js';
import { styles, stylesById } from './styles.js';
import { buildCases } from './cases.js';
import { createSearch } from '../search/query.js';
import { splitQuery } from '../search/indexer.js';

export const studyLabels = {
  masterCountry: '国别', master: '摄影大师', portfolio: '作品集', studyStyle: '人像风格', archiveType: '档案类别'
};

function collection(id, style, master = null, topic = null) {
  const names = topic
    ? [master.name, master.nativeName, topic.title, topic.id.replace(/-/g, ' '), '摄影大师', '作品集']
    : [style.name, style.id.replace(/-/g, ' '), '人像风格'];
  return { id, style, master, topic, names };
}

export const portfolios = masters.flatMap(master => master.portfolios.map(topic =>
  collection(`${master.id}/${topic.id}`, stylesById.get(topic.style), master, topic)
));
const portfoliosById = new Map(portfolios.map(item => [item.id, item]));
const styleCollections = styles.map(style => collection(style.id, style));
const collections = [...portfolios, ...styleCollections];
const japaneseById = new Map(japaneseMasters.map(master => [master.id, master]));
const archiveCollections = japaneseMasters.flatMap((master, authorIndex) => master.portfolios.map((topic, index) => ({
  id: `${master.id}/${topic.id}`, master, topic, position: index * japaneseMasters.length + authorIndex,
  names: [master.name, master.nativeName, master.latinName, ...master.aliases, topic.title,
    ...(topic.aliases ?? []), '日本摄影', '日本摄影大师', archiveTypes[topic.type]]
})));
const archiveById = new Map(archiveCollections.map(item => [item.id, item]));

const compact = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const isCjk = term => /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(term);
const collectionTerms = new Map([...collections, ...archiveCollections].map(item => [item.id, {
  phrases: item.names.map(compact), words: new Set(item.names.flatMap(name => splitQuery(name)))
}]));

function matchesName(item, terms) {
  const { words, phrases } = collectionTerms.get(item.id);
  return terms.some(term => isCjk(term)
    ? term.length >= 2 && phrases.some(phrase => phrase.includes(term))
    : term.length >= 3 && words.has(term));
}

export function buildStudyLibrary() {
  let number = 10001;
  return new Map(collections.map(item => [item.id, buildCases(item.style, item.topic, item.master?.id)
    .flatMap(block => block.cases.map(practice => ({
      ...practice, collection: item, poseId: `pose_${number++}`
    })))]));
}

export function hasStudyCriteria(criteria) {
  return Object.keys(studyLabels).some(key => criteria[key]?.length);
}

function chosenCollections(criteria, text) {
  const { master, masterCountry, portfolio, studyStyle } = criteria;
  if (hasStudyCriteria(criteria)) {
    const authorMatches = master?.length || masterCountry?.length || portfolio?.length
      ? portfolios.filter(item => (!master?.length || master.includes(item.master.id)) &&
        (!masterCountry?.length || masterCountry.includes(countryForMaster.get(item.master.id))) &&
        (!portfolio?.length || portfolio.includes(item.id)))
      : [];
    const styleMatches = studyStyle?.length
      ? styleCollections.filter(item => studyStyle.includes(item.id))
      : [];
    return [...authorMatches, ...styleMatches];
  }
  const terms = splitQuery(text);
  if (!terms.length) return null;
  const matching = collections.filter(item => matchesName(item, terms));
  return matching.length ? matching : null;
}

export function studyLabel(key, value) {
  if (key === 'masterCountry') return masterCountries.find(country => country.id === value)?.name;
  if (key === 'master') return value === japanArchiveId ? '日本摄影' :
    allMastersById.get(value)?.name;
  if (key === 'portfolio') return (archiveById.get(value) || portfoliosById.get(value))?.topic.title;
  if (key === 'archiveType') return archiveTypes[value];
  return stylesById.get(value)?.name;
}

export function portfolioOwner(portfolio) {
  return (archiveById.get(portfolio) || portfoliosById.get(portfolio))?.master.id;
}

export function archiveSelection(criteria) {
  const id = criteria.master?.[0] ?? portfolioOwner(criteria.portfolio?.[0]);
  if (id === japanArchiveId || (!id && (criteria.masterCountry?.[0] === 'jp' || criteria.archiveType?.length))) return { name: '日本摄影' };
  return japaneseById.get(id);
}

function chosenArchive(criteria, text) {
  const { master, masterCountry, portfolio, archiveType } = criteria;
  if (hasStudyCriteria(criteria)) {
    if (!master?.length && !masterCountry?.length && !portfolio?.length && !archiveType?.length) return [];
    return archiveCollections.filter(item =>
      (!master?.length || master.includes(japanArchiveId) || master.includes(item.master.id)) &&
      (!masterCountry?.length || masterCountry.includes(countryForMaster.get(item.master.id))) &&
      (!portfolio?.length || portfolio.includes(item.id)) &&
      (!archiveType?.length || archiveType.includes(item.topic.type)));
  }
  const terms = splitQuery(text);
  return terms.length ? archiveCollections.filter(item => matchesName(item, terms)) : [];
}

const archiveEntries = archiveCollections.map(({ id, master, topic, names, position }) => ({
  id: `archive/${id}`, title: topic.title, keywords: names, summary: topic.description,
  archive: { master, topic, position }
}));

export function studyKeywords(practice) {
  const { names, style } = practice.collection;
  return [...new Set([...names, ...names.filter(name => /\p{Script=Han}/u.test(name)).map(compact),
    style.name])];
}

function draftEntry(practice) {
  const { id, title, peopleCount, setting, shot, collection } = practice;
  const { style, topic } = collection;
  return {
    id, title, peopleCount, shotType: shot.shotType, posture: shot.posture,
    scene: [setting.scene], clothing: [setting.clothing], difficulty: 2,
    style: style.traits.style || [], lighting: style.traits.lighting || [],
    summary: [setting.name, setting.wardrobe, shot.direction, topic?.approach ?? style.summary].join(' '),
    keywords: studyKeywords(practice), studyDraft: practice
  };
}

export function createStudySearch(poseSearch, options) {
  const poseIds = poseSearch.entries.filter(entry => !entry.masterPhoto || entry.feat).map(entry => entry.id);
  const photosByMaster = new Map();
  const photosByTopic = new Map();
  for (const entry of poseSearch.entries) {
    if (!entry.masterPhoto) continue;
    const { artist, albums } = entry.masterPhoto;
    if (!photosByMaster.has(artist)) photosByMaster.set(artist, []);
    photosByMaster.get(artist).push(entry);
    for (const id of albums) {
      if (!photosByTopic.has(id)) photosByTopic.set(id, []);
      photosByTopic.get(id).push(entry);
    }
  }
  const photoByCase = new Map(poseSearch.entries.filter(entry => entry.studyCase && entry.aiGenerated)
    .map(entry => [entry.studyCase, entry.id]));
  let library;
  let expandedSearch;
  let archiveSearch;

  function search(filters) {
    const { criteria, text, onlyIds } = filters;
    const physicalCriteria = Object.fromEntries(Object.entries(criteria).filter(([key]) => !Object.keys(studyLabels).includes(key)));
    const poseFilters = { ...filters, criteria: physicalCriteria };
    const scoped = hasStudyCriteria(criteria);
    const selected = scoped || onlyIds === null ? chosenCollections(criteria, text) : null;
    const archive = onlyIds === null ? chosenArchive(criteria, text) : [];
    const { master, masterCountry, portfolio, archiveType } = criteria;
    const showPhotos = !archiveType?.length || archiveType.includes('work');
    const chooseAuthors = master?.length || masterCountry?.includes('jp');
    let photos = [];
    if (onlyIds === null && showPhotos) {
      if (portfolio?.length) photos = portfolio.flatMap(id => photosByTopic.get(id) || []);
      else if (chooseAuthors) {
        const authors = !master?.length || master.includes(japanArchiveId) ? [...photosByMaster.keys()] : master;
        photos = authors.filter(id => !masterCountry?.length || masterCountry.includes(countryForMaster.get(id)))
          .flatMap(id => photosByMaster.get(id) || []);
      }
    }
    if (!selected && !archive.length && !photos.length) {
      return { source: poseSearch, filters: { ...poseFilters, onlyIds: onlyIds ?? (text ? null : poseIds) } };
    }

    const archiveIds = archive.filter(item => item.topic.type !== 'work' || !photosByTopic.has(item.id))
      .map(item => `archive/${item.id}`);
    const photoIds = [...new Set(photos.map(entry => entry.id))];
    if (scoped && !selected?.length && (archiveIds.length || photoIds.length)) {
      archiveSearch ??= createSearch([...archiveEntries, ...[...photosByMaster.values()].flat()], options);
      return { source: archiveSearch, filters: { ...poseFilters, onlyIds: [...archiveIds, ...photoIds] } };
    }

    if (selected?.length) library ??= buildStudyLibrary();
    const allowed = onlyIds && new Set(onlyIds);
    const caseIds = (selected ?? []).flatMap(item => library.get(item.id).map(practice =>
      photoByCase.get(practice.id) || practice.id)).filter(id => !allowed || allowed.has(id));
    const expanded = archive.length > 0 || caseIds.some(id => !poseSearch.byId.has(id));
    if (expanded && !expandedSearch) {
      library ??= buildStudyLibrary();
      const drafts = Array.from(library.values()).flat().filter(practice => !photoByCase.has(practice.id)).map(draftEntry);
      expandedSearch = createSearch([...poseSearch.entries, ...drafts, ...archiveEntries], options);
    }
    const ids = [...caseIds, ...archiveIds, ...photoIds];
    return {
      source: expanded ? expandedSearch : poseSearch,
      filters: { ...poseFilters, onlyIds: scoped ? ids : [...new Set([
        ...(text ? poseSearch.entries.map(entry => entry.id) : poseIds), ...ids
      ])] }
    };
  }

  function practiceFor(key) {
    if (!key) return null;
    library ??= buildStudyLibrary();
    return library.get(key.slice(0, key.lastIndexOf('/')))?.find(item => item.id === key) ?? null;
  }

  return { search, practiceFor, photosForTopic: id => photosByTopic.get(id) || [] };
}
