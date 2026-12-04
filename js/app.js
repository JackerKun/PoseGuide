/**
 * 首页：图墙 + 检索 + 筛选 + 详情 + 收藏 + 随机。
 * 状态全部走 URL（router.js），UI 只是它的投影。
 */
import { loadIndex, loadTaxonomy, loadSynonyms, loadPresets } from './core/datasource.js';
import { local } from './core/localstore.js';
import * as router from './core/router.js';
import { createLayerHistory } from './core/layer-history.js';
import { galleryHref, gallerySnapshot, plainClick, saveGallerySnapshot, syncGalleryLinks } from './core/navigation.js';
import { createSearch } from './search/query.js';
import { GROUP_SIZE_FILTER } from './search/facets.js';
import { createGallery } from './features/gallery.js';
import { createFilter } from './features/filter.js';
import { createViewer } from './features/viewer.js';
import { createPhotoPreview } from './features/photo-preview.js';
import { bindSkeletonControl } from './ui/skeleton-view.js';
import { createToast } from './ui/toast.js';
import { archiveSelection, createStudySearch, hasStudyCriteria, portfolioOwner, studyLabel, studyLabels } from './studies/catalog.js';
import { archiveTypes } from './studies/japanese-archive.js';
import { countryForMaster } from './studies/master-countries.js';

const $ = (sel) => document.querySelector(sel);
const gallerySearch = state => {
  const query = router.toSearchParams({ ...state, pose: null }).toString();
  return query ? `?${query}` : '';
};
const newSeed = () => Math.floor(Math.random() * 2 ** 32);
history.scrollRestoration = 'manual';

async function main() {
  const toast = createToast();

  let index, taxonomy, synonyms, presets;
  try {
    [index, taxonomy, synonyms, presets] = await Promise.all([
      loadIndex(), loadTaxonomy(), loadSynonyms(), loadPresets()
    ]);
  } catch (e) {
    $('#meta-count').textContent = '数据加载失败';
    $('#empty').hidden = false;
    $('#empty').innerHTML = `<h3>数据加载失败</h3><p class="dim">${e.message}</p>
      <p class="dim">请通过 HTTP 打开（python -m http.server），不要直接双击 html 文件。</p>`;
    return;
  }

  const search = createSearch(index.poses, { taxonomy, synonyms });
  const studies = createStudySearch(search, { taxonomy, synonyms });
  const photoIds = index.poses.filter(p => p.aiGenerated).map(p => p.id);
  const photoButton = $('#btn-photo');
  photoButton.hidden = photoIds.length === 0 || photoIds.length === index.poses.length;
  photoButton.textContent = `仅看人像 ${photoIds.length}`;
  let state = router.parse();
  let shownSearch = gallerySearch(state);
  const reloaded = performance.getEntriesByType('navigation')[0]?.type === 'reload';
  const initialSnapshot = reloaded ? null : storedPosition();
  let shuffleSeed = initialSnapshot?.seed ?? newSeed();
  let favSet = new Set(local.favIds());
  let openPhotoKey = null;
  let restoreFocusTo = null;
  let savedBeforeLeaving = false;

  const gallery = createGallery({
    gridEl: $('#grid'),
    sentinelEl: $('#sentinel'),
    metaEl: $('#meta-count'),
    emptyEl: $('#empty'),
    taxonomy,
    photosForTopic: studies.photosForTopic,
    onAlbum: id => toggleStudyFacet('portfolio', id),
    studyTitle(key) {
      const reference = studies.practiceFor(key)?.collection;
      return reference?.topic?.title || reference?.style.name;
    },
    onOpen: (id, { fromImage, trigger }) => {
      const type = fromImage && $('#grid').classList.contains('grid-large') ? 'photo' : 'detail';
      openLayer(type, { id, ids: galleryPoseIds() }, trigger);
    }
  });
  const galleryPoseIds = () => gallery.ids.filter(id => search.byId.has(id));

  const sheetMedia = matchMedia('(max-width: 1049px)');
  const compactMedia = matchMedia('(max-width: 699px), (max-width: 1049px) and (max-height: 520px) and (orientation: landscape)');
  const detailMedia = matchMedia('(max-width: 760px) and (orientation: portrait), (max-width: 1049px) and (max-height: 520px) and (orientation: landscape), (max-width: 520px)');
  const mainTabs = $('.tabbar');
  const tabHome = mainTabs.nextElementSibling;
  const filterPanel = $('#filter-panel');
  const filterTriggers = [$('#btn-filter'), $('#btn-filter-bottom')];
  const displayPanel = $('#display-panel');
  const displayToggle = $('#btn-display');
  const displayRandom = $('#display-random');
  const backToTop = $('#back-to-top');
  const resultTools = $('.result-tools');
  const displayTools = $('#display-tools');
  const archivePanel = $('#photo-archive');
  const archiveDescription = $('#photo-archive-description');
  const archiveSource = $('#photo-archive-source');
  const archiveButtons = [['', '全部'], ...Object.entries(archiveTypes)].map(([key, label]) => {
    const button = document.createElement('button');
    button.className = 'chip';
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => toggleStudyFacet('archiveType', key));
    $('#photo-archive-types').append(button);
    return [key, button];
  });
  const behindSheet = [$('.app-header'), $('#chips'), $('.results'), mainTabs];
  let filterTrigger = null;

  function setFilterOpen(open, trigger = null) {
    const wasOpen = filterPanel.classList.contains('open');
    const sheet = sheetMedia.matches && open;
    filterPanel.classList.toggle('open', sheet);
    filterPanel.inert = sheetMedia.matches && !sheet;
    if (sheet) {
      filterPanel.setAttribute('role', 'dialog');
      filterPanel.setAttribute('aria-modal', 'true');
    } else {
      filterPanel.removeAttribute('role');
      filterPanel.removeAttribute('aria-modal');
    }
    $('#backdrop').classList.toggle('show', sheet);
    document.body.classList.toggle('filter-open', sheet);
    for (const el of behindSheet) el.inert = sheet || (!$('#photo-preview').hidden && el !== $('.tabbar'));
    for (const btn of filterTriggers) btn.setAttribute('aria-expanded', String(sheet));

    if (sheet && !wasOpen) {
      filterTrigger = trigger || document.activeElement;
      filterPanel.querySelector('[data-filter-close]').focus({ preventScroll: true });
    } else if (!sheet && wasOpen && sheetMedia.matches) {
      filterTrigger?.focus({ preventScroll: true });
    }
  }

  const filter = createFilter({
    root: $('#filter-panel'),
    taxonomy,
    presets,
    state: { criteria: state.criteria, counts: {}, view: state.view },
    onToggle: (facet, value) => toggleFacet(facet, value),
    onClearFacet: (facet) => { delete state.criteria[facet]; writeRoute(); },
    onStudyToggle: toggleStudyFacet,
    onReset: clearFilters,
    onPreset: (preset) => applyPreset(preset),
    onDisplay: e => openLayer('display', {}, e.currentTarget),
    onClose: () => layers.close()
  });
  filter.setMobile(sheetMedia.matches);

  const viewer = createViewer({
    dialog: $('#viewer'),
    taxonomy,
    search,
    practiceFor: studies.practiceFor,
    toast,
    onCoach(id) {
      saveForPageNavigation();
      location.href = `coach.html?pose=${encodeURIComponent(id)}`;
    },
    onRequestClose(notify) {
      if (notify) toast(layers.layers.at(-2)?.type === 'photo' ? '已返回大图' : '已返回图墙');
      layers.close();
    },
    onPoseChange(id, ids) {
      if (layers.top?.type === 'detail' && layers.top.id !== id) layers.update({ id, ids });
    },
    onFullscreen(id) {
      const parent = layers.layers.at(-2);
      if (parent?.type === 'photo') {
        layers.close({ after() {
          if (parent.id === id) return;
          layers.update({ id, ids: parent.ids.includes(id) ? parent.ids : [id, ...parent.ids] });
          renderLayers();
        } });
        return;
      }
      const ids = galleryPoseIds();
      openLayer('photo', { id, ids: ids.includes(id) ? ids : [id, ...ids] });
    }
  });

  const photoPreview = createPhotoPreview($('#photo-preview'), {
    getEntry: id => search.entries[search.byId.get(id)],
    toast,
    onVisibility(open) {
      document.body.classList.toggle('photo-preview-open', open);
      for (const el of [$('.app-header'), $('#chips'), $('.layout')]) el.inert = open;
    },
    onRequestClose: () => layers.close(),
    onPoseChange(id) { if (layers.top?.type === 'photo') layers.update({ id }); },
    onDetails(id, ids) {
      if (layers.layers.at(-2)?.type === 'detail') layers.close();
      else openLayer('detail', { id, ids });
    }
  });

  const layers = createLayerHistory((next, previous, popped) => {
    const from = previous.at(-1);
    const to = next.at(-1);
    if (popped) {
      const leftSettings = ['filter', 'display'].includes(from?.type) && !next.some(layer => layer.key === from.key);
      if (leftSettings && router.parse().view === state.view) {
        // 实时生效的筛选和排序要随用户一起回到上一层。
        router.write({ ...state, pose: null }, { replace: true, silent: true });
        saveGallery();
      } else {
        const route = router.parse();
        if (gallerySearch(route) !== shownSearch) {
          const snapshot = storedPosition(route);
          saveGallery({ historyEntry: false });
          showRoute(route, snapshot);
        }
      }
      if (from?.type === 'photo' && to?.type === 'detail' && previous.at(-2)?.key === to.key) {
        layers.update({ id: from.id, ids: from.ids });
      }
    }
    renderLayers();
    if (popped && !layers.top && restoreFocusTo?.isConnected) restoreFocusTo.focus({ preventScroll: true });
  });

  function syncBackToTop() {
    backToTop.hidden = Boolean(layers.top) || window.scrollY < 320;
  }
  window.addEventListener('scroll', syncBackToTop, { passive: true });
  backToTop.addEventListener('click', event => {
    if (!event.detail) $('.gallery-toolbar').focus({ preventScroll: true });
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
    window.scrollTo({ top: 0, behavior });
  });

  function openLayer(type, details = {}, trigger = null, url) {
    if (!layers.top) {
      saveGallery();
      restoreFocusTo = trigger || document.activeElement;
    }
    layers.open({ type, key: String(Math.random()), ...details }, url);
  }

  function renderLayers() {
    const top = layers.top;
    syncBackToTop();
    if ((top?.type === 'filter' && !sheetMedia.matches) ||
        (top?.type === 'display' && (!compactMedia.matches || !displayPanel))) {
      layers.close();
      return;
    }
    const photo = layers.layers.find(layer => layer.type === 'photo');
    if (viewer.isOpen && top?.type !== 'detail') {
      if (top?.type === 'photo' && layers.layers.at(-2)?.type === 'detail') viewer.suspend();
      else viewer.close();
    }
    if (photo && (openPhotoKey !== photo.key || photoPreview.currentId !== photo.id)) {
      photoPreview.close();
      photoPreview.open(photo.id, photo.ids, { fromDetails: layers.layers[0].type === 'detail' });
      openPhotoKey = photo.key;
    } else if (!photo && photoPreview.isOpen) {
      photoPreview.close();
      openPhotoKey = null;
    }
    if (top?.type === 'detail' && (!viewer.isOpen || viewer.currentId !== top.id)) {
      viewer.open(top.id, top.ids, { resume: true });
    }
    syncDetailNav();
    toast.mount(viewer.isOpen ? $('#viewer .viewer-inner') : photoPreview.isOpen ? $('#photo-preview .photo-controls') : document.body);
    const returningToFilter = top?.type === 'filter' && displayPanel?.open;
    const showDisplay = top?.type === 'display';
    if (!showDisplay && displayPanel?.open) displayPanel.close();
    setFilterOpen(top?.type === 'filter', filterTrigger);
    document.body.classList.toggle('display-open', showDisplay);
    if (showDisplay && !displayPanel.open) displayPanel.showModal();
    if (returningToFilter) filterPanel.querySelector('[data-filter-display]').focus({ preventScroll: true });
  }

  function syncDetailNav() {
    const host = viewer.isOpen && detailMedia.matches ? $('#viewer .viewer-inner') : null;
    if (host && mainTabs.parentElement !== host) host.append(mainTabs);
    else if (!host && mainTabs.parentElement !== tabHome.parentElement) tabHome.before(mainTabs);
  }
  detailMedia.addEventListener('change', syncDetailNav);

  function storedPosition(route = state) {
    const search = gallerySearch(route);
    const entry = history.state?.pgGallery;
    if (entry?.search === search) return entry;
    const saved = gallerySnapshot(route.view);
    return saved?.search === search ? saved : null;
  }

  function saveGallery({ historyEntry = true } = {}) {
    const saved = { search: shownSearch, seed: shuffleSeed, ...gallery.position() };
    saveGallerySnapshot(state.view, saved);
    if (historyEntry) history.replaceState({ ...history.state, pgGallery: saved }, '');
    syncGalleryLinks();
  }

  function saveForPageNavigation() {
    saveGallery();
    savedBeforeLeaving = true;
  }

  function showRoute(route, saved) {
    if (route.view !== state.view) shuffleSeed = saved?.seed ?? newSeed();
    else if (saved) shuffleSeed = saved.seed;
    state = route;
    shownSearch = gallerySearch(state);
    favSet = new Set(local.favIds());
    apply();
    gallery.restorePosition(saved);
    saveGallery();
  }

  function writeRoute(options = {}) {
    router.write({ ...state, pose: null }, { ...options, replace: !!layers.top || !!options.replace });
  }

  function selectGalleryTab(view) {
    clearTimeout(searchTimer);
    saveGallery();
    layers.close({ all: true, after() {
      if (view === state.view) return;
      const target = new URL(galleryHref(view), location.href);
      const route = router.parse(target.search);
      const saved = gallerySnapshot(view);
      router.write(route, { silent: true });
      showRoute(route, saved);
    } });
  }

  $('.tabbar').addEventListener('click', e => {
    const tab = e.target.closest('a[data-tab]');
    if (!tab || !plainClick(e)) return;
    if (!['all', 'fav'].includes(tab.dataset.tab)) {
      saveForPageNavigation();
      return;
    }
    e.preventDefault();
    selectGalleryTab(tab.dataset.tab);
  });

  const quickFacets = [
    ['peopleCount', '1'], ['peopleCount', '2'], ['peopleCount', '3'], ['peopleCount', GROUP_SIZE_FILTER],
    ['posture', 'standing'], ['posture', 'sitting'], ['posture', 'leaning'],
    ['posture', 'squatting'], ['posture', 'kneeling'], ['posture', 'lying'], ['posture', 'jumping']
  ].map(([key, value]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip quick-filter';
    const label = taxonomy[key].values[value]?.label;
    button.textContent = value === GROUP_SIZE_FILTER ? '多人' : label;
    button.addEventListener('click', () => toggleFacet(key, value));
    $('#quick-filters').append(button);
    return { key, value, button };
  });

  function currentFilters() {
    let onlyIds = state.view === 'fav' ? [...favSet] : null;
    if (state.extra.preview === 'photo') {
      onlyIds = onlyIds ? photoIds.filter(id => favSet.has(id)) : photoIds;
    }
    return {
      criteria: state.criteria,
      text: state.text,
      sort: state.sort,
      favSet,
      onlyIds,
      seed: shuffleSeed
    };
  }

  function emptyHtml(source, filters, label) {
    const sug = source.suggestions(filters.criteria, filters.text, filters.onlyIds);
    return `<h3>没有符合条件的${label}</h3>
      <p class="dim">试试减少一两个筛选条件${state.text ? '，或者换个关键词' : ''}。</p>
      ${sug.length ? `<ul class="dim" style="margin-top:12px;display:inline-block;text-align:left">${sug.map(s => `<li>· ${s.text}</li>`).join('')}</ul>` : ''}`;
  }

  function apply() {
    const { source, filters } = studies.search(currentFilters());
    const result = source.run(filters);
    const archive = archiveSelection(state.criteria);
    const albumId = state.criteria.portfolio?.[0];
    const albumPhotos = albumId ? studies.photosForTopic(albumId) : [];
    const archiveOnly = Boolean(archive) && !state.criteria.studyStyle?.length;
    archivePanel.hidden = !archive;
    document.body.classList.toggle('photo-archive-active', archiveOnly);
    $('#filter-title').textContent = archiveOnly ? '筛选摄影' : '筛选姿势';
    if (archive) {
      $('#photo-archive-title').textContent = albumId ? studyLabel('portfolio', albumId) || archive.name : archive.name;
      const total = albumPhotos.filter(entry => entry.masterPhoto.kind === 'work').length;
      archiveDescription.textContent = albumId ? `${total} 张本地原作${albumPhotos.length > total ? ` · ${albumPhotos.length - total} 张内页预览` : ''}` : archive.description || '';
      archiveDescription.hidden = !archiveDescription.textContent;
      archiveSource.hidden = !archive.archive;
      if (archive.archive) {
        archiveSource.href = archive.archive.url;
        archiveSource.textContent = `摄影师档案 · ${archive.archive.label} ↗`;
      }
      for (const [key, button] of archiveButtons) {
        button.setAttribute('aria-pressed', String(key === (state.criteria.archiveType?.[0] || '')));
      }
    }
    if (source !== search) {
      const originals = [], ready = [], pending = [];
      const entry = id => source.entries[source.byId.get(id)];
      for (const id of result.ids) (entry(id).archive ? originals : search.byId.has(id) ? ready : pending).push(id);
      if (state.sort === 'rel' && !state.text) originals.sort((a, b) => entry(a).archive.position - entry(b).archive.position);
      if (albumPhotos.length && state.sort === 'rel' && !state.text) {
        const order = new Map(albumPhotos.map((photo, index) => [photo.id, index]));
        ready.sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));
      }
      result.ids = archive ? [...ready, ...originals, ...pending] : [...originals, ...ready, ...pending];
    }
    const label = archive ? '摄影档案' : hasStudyCriteria(state.criteria) ? '案例' : source === search ? '姿势' : '结果';
    gallery.setResults(source.entries, result, { archiveView: Boolean(archive), label, albumId,
      emptyHtml: result.total ? '' : emptyHtml(source, filters, label) });
    const canPick = result.ids.some(id => search.entries[search.byId.get(id)]?.feat);
    $('#btn-random').disabled = !canPick;
    if (displayRandom) displayRandom.disabled = !canPick;
    filter.refresh({ criteria: state.criteria, counts: result.counts, total: result.total, canReset: hasFilters() });
    for (const { key, value, button } of quickFacets) {
      const selected = state.criteria[key]?.includes(value) || false;
      button.setAttribute('aria-pressed', String(selected));
      button.disabled = result.counts[key]?.[value] === 0 && !selected;
    }
    renderChips();
    syncControls();
  }

  function renderChips() {
    const chips = $('#chips');
    chips.textContent = '';
    const compact = compactMedia.matches;
    const filtered = hasFilters();
    $('#btn-clear-results').hidden = !filtered;
    if (filtered && !compact) {
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'chip clear-filters';
      reset.textContent = '清空筛选';
      reset.addEventListener('click', () => {
        clearFilters();
        $('#q').focus({ preventScroll: true });
      });
      chips.append(reset);
    }

    const addChip = (label, onRemove) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.setAttribute('aria-pressed', 'true');
      chip.append(document.createTextNode(label));
      const x = document.createElement('span');
      x.className = 'x';
      x.textContent = '✕';
      chip.appendChild(x);
      chip.addEventListener('click', onRemove);
      chips.appendChild(chip);
    };

    if (state.text && !compact) {
      addChip(`关键词：${state.text}`, () => {
        state = { ...state, text: '' };
        $('#q').value = '';
        writeRoute();
      });
    }

    if (state.view === 'fav' && !compact) {
      addChip('只看收藏', () => selectGalleryTab('all'));
    }
    if (state.extra.preview === 'photo') addChip('仅看人像', togglePhotoFilter);

    for (const [facet, values] of Object.entries(state.criteria)) {
      const study = studyLabels[facet];
      const label = study || taxonomy?.[facet]?.label || facet;
      for (const v of values) {
        const text = (study ? studyLabel(facet, v) : taxonomy?.[facet]?.values?.[v]?.label) || v;
        addChip(`${label}：${text}`, () => toggleFacet(facet, v));
      }
    }

  }

  function syncControls() {
    $('#sort').value = state.sort;
    photoButton.setAttribute('aria-pressed', String(state.extra.preview === 'photo'));
    const active = Object.values(state.criteria).reduce((count, values) => count + values.length, 0);
    $('#filter-label').textContent = active ? `筛选 ${active}` : '筛选';
    $('#btn-filter').classList.toggle('active', active > 0);
    $('#q').value = state.text;
    document.querySelectorAll('.tabbar a').forEach(a => {
      const isFav = a.dataset.tab === 'fav';
      const isAll = a.dataset.tab === 'all';
      if ((isFav && state.view === 'fav') || (isAll && state.view !== 'fav')) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  // ── 交互 ──
  $('#btn-clear-results').addEventListener('click', () => {
    clearFilters();
    $('#q').focus({ preventScroll: true });
  });

  function hasFilters() {
    return Boolean(state.text || state.extra.preview === 'photo' ||
      Object.values(state.criteria).some(values => values.length));
  }

  function clearFilters() {
    clearTimeout(searchTimer);
    const extra = { ...state.extra };
    delete extra.preview;
    state = { ...state, criteria: {}, text: '', extra };
    $('#q').value = '';
    writeRoute();
  }

  function toggleFacet(facet, value) {
    const set = new Set(state.criteria[facet] || []);
    if (set.has(value)) set.delete(value); else set.add(value);
    const criteria = { ...state.criteria };
    if (set.size) criteria[facet] = [...set]; else delete criteria[facet];
    if (facet === 'master' && criteria.portfolio) {
      const portfolios = criteria.portfolio.filter(id => portfolioOwner(id) !== value);
      if (portfolios.length) criteria.portfolio = portfolios;
      else delete criteria.portfolio;
    }
    state = { ...state, criteria };
    writeRoute();
  }

  function toggleStudyFacet(facet, value) {
    const criteria = { ...state.criteria };
    const inferredMaster = portfolioOwner(criteria.portfolio?.[0]);
    const selected = criteria[facet]?.includes(value) ||
      (facet === 'master' && !criteria.master?.length && inferredMaster === value);
    if (value && !selected) criteria[facet] = [value];
    else delete criteria[facet];
    if (facet === 'masterCountry') delete criteria.master;
    if (facet === 'master' || facet === 'masterCountry') {
      delete criteria.portfolio;
      delete criteria.archiveType;
    }
    if (facet === 'master' && value && !selected && criteria.masterCountry?.length &&
        !criteria.masterCountry.includes(countryForMaster.get(value))) delete criteria.masterCountry;
    if (facet === 'portfolio') {
      const owner = portfolioOwner(value) || criteria.master?.[0] || inferredMaster;
      if (owner && !criteria.master?.includes(owner)) criteria.master = [owner];
      if (owner && criteria.masterCountry?.length && !criteria.masterCountry.includes(countryForMaster.get(owner))) delete criteria.masterCountry;
      if (value) delete criteria.archiveType;
    }
    if (facet === 'archiveType') {
      if (inferredMaster && !criteria.master?.length) criteria.master = [inferredMaster];
      if (!criteria.master?.length && !criteria.masterCountry?.length) criteria.masterCountry = ['jp'];
      delete criteria.portfolio;
    }
    if (archiveSelection(criteria)) {
      const extra = { ...state.extra };
      delete extra.preview;
      const entering = facet === 'master' || facet === 'masterCountry';
      state = { ...state, criteria, extra, sort: entering ? 'rel' : state.sort, view: 'all' };
    } else state = { ...state, criteria };
    writeRoute();
  }

  function applyPreset(preset) {
    const criteria = {};
    for (const [k, v] of Object.entries(preset.criteria || {})) {
      criteria[k] = [].concat(v).map(String);
    }
    state = { ...state, criteria, text: preset.text || '' };
    writeRoute();
    toast(`已应用：${preset.label}`);
    layers.close();
  }

  let searchTimer = null;
  $('#q').addEventListener('input', (e) => {
    const value = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state = { ...state, text: value };
      writeRoute({ replace: true });
    }, 140);
  });

  $('#search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state = { ...state, text: $('#q').value };
    clearTimeout(searchTimer);
    writeRoute();
  });

  $('#sort').addEventListener('change', (e) => {
    state = { ...state, sort: e.target.value };
    writeRoute();
  });

  const sizeButton = $('#btn-size');
  sizeButton.disabled = false;
  function syncGallerySize() {
    const large = local.prefs().gallerySize === 'large';
    $('#grid').classList.toggle('grid-large', large);
    sizeButton.setAttribute('aria-pressed', String(large));
  }
  sizeButton.addEventListener('click', () => {
    local.setPref('gallerySize', local.prefs().gallerySize === 'large' ? 'normal' : 'large');
    syncGallerySize();
  });
  syncGallerySize();

  bindSkeletonControl($('#btn-skel'));
  function togglePhotoFilter() {
    const extra = { ...state.extra };
    if (extra.preview === 'photo') delete extra.preview;
    else extra.preview = 'photo';
    state = { ...state, extra };
    writeRoute();
  }
  photoButton.addEventListener('click', togglePhotoFilter);

  function openRandom() {
    const ids = galleryPoseIds().filter(id => search.entries[search.byId.get(id)]?.feat);
    const id = search.random({ onlyIds: ids, favSet }, { exclude: viewer.currentId, seed: Date.now() });
    if (id) layers.close({ all: true, after() {
      openLayer('detail', { id, ids: [id, ...ids.filter(x => x !== id)] });
    } });
    else toast('当前条件下没有可用的姿势');
  }

  $('#btn-random').addEventListener('click', openRandom);
  displayRandom?.addEventListener('click', openRandom);
  if (displayToggle) {
    displayToggle.disabled = false;
    displayToggle.addEventListener('click', e => openLayer('display', {}, e.currentTarget));
  }
  $('#display-done')?.addEventListener('click', () => layers.close());
  displayPanel?.addEventListener('cancel', e => {
    e.preventDefault();
    layers.close();
  });
  displayPanel?.addEventListener('click', e => {
    if (e.target !== displayPanel) return;
    const { left, right, top } = displayPanel.getBoundingClientRect();
    if (e.clientY < top || e.clientX < left || e.clientX > right) layers.close();
  });

  function syncDisplayTools() {
    if (!displayTools) return;
    if (compactMedia.matches) displayTools.append(resultTools);
    else $('.result-actions').prepend(resultTools);
    renderChips();
    if (!compactMedia.matches && layers.top?.type === 'display') layers.close();
  }
  syncDisplayTools();
  compactMedia.addEventListener('change', syncDisplayTools);

  for (const trigger of filterTriggers) {
    trigger.addEventListener('click', () => {
      if (sheetMedia.matches) layers.close({ all: true, after() {
        filter.resetSections();
        filterTrigger = trigger;
        openLayer('filter', {}, trigger);
      } });
      else filterPanel.querySelector('.filter-content button:not([disabled])').focus();
    });
  }
  setFilterOpen(false);
  sheetMedia.addEventListener('change', () => {
    filter.setMobile(sheetMedia.matches);
    if (layers.top?.type === 'filter') layers.close();
  });
  $('#backdrop').addEventListener('click', () => { if (layers.top?.type === 'filter') layers.close(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ['photo', 'filter'].includes(layers.top?.type)) {
      e.preventDefault();
      layers.close();
      return;
    }
    if (!filterPanel.classList.contains('open')) return;
    if (e.key !== 'Tab') return;
    const controls = [...filterPanel.querySelectorAll('button:not(:disabled), select:not(:disabled), summary')]
      .filter(control => {
        const folded = control.closest('details:not([open])');
        return (!folded || folded.firstElementChild === control) && control.getClientRects().length;
      });
    const limit = e.shiftKey ? controls[0] : controls.at(-1);
    if (document.activeElement === limit) {
      e.preventDefault();
      (e.shiftKey ? controls.at(-1) : controls[0]).focus();
    }
  });

  window.addEventListener('pg:fav', () => {
    favSet = new Set(local.favIds());
    if (state.view === 'fav') {
      const saved = gallery.position();
      apply();
      gallery.restorePosition(saved);
    }
    else syncControls();
  });

  window.addEventListener('pg:urlchange', () => showRoute(router.parse()));
  window.addEventListener('pagehide', () => {
    if (!savedBeforeLeaving) saveGallery();
  });
  window.addEventListener('pageshow', event => {
    savedBeforeLeaving = false;
    syncGalleryLinks();
    if (!event.persisted) return;
    const saved = storedPosition() || gallery.position();
    favSet = new Set(local.favIds());
    apply();
    gallery.restorePosition(saved);
  });

  syncGalleryLinks();
  apply();
  gallery.restorePosition(initialSnapshot);
  if (reloaded) saveGallery();
  syncBackToTop();
  if (layers.top) renderLayers();
  else if (search.byId.has(state.pose)) {
    const { pose } = state;
    const shareLocation = location.href;
    state = { ...state, pose: null };
    router.write(state, { replace: true, silent: true });
    openLayer('detail', { id: pose, ids: galleryPoseIds() }, null, shareLocation);
  }

  if ('serviceWorker' in navigator) {
    const register = () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }
}

main();
