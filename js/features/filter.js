/** 桌面筛选侧栏和触屏筛选面板共用选项与状态。 */
import { FACETS } from '../search/facets.js';
import { allMastersById, countryForMaster, masterCountries } from '../studies/master-countries.js';
import { japanArchiveId, archiveTypes } from '../studies/japanese-archive.js';
import { styles, styleGroups } from '../studies/styles.js';
import { portfolioOwner, studyLabels } from '../studies/catalog.js';

const PRIMARY = ['peopleCount', 'scene', 'clothing'];
const CAMERA = ['shotType', 'cameraAngle', 'composition'];
const FEATURED = {
  scene: ['indoor_studio', 'cafe', 'street', 'park', 'seaside', 'classicalGarden'],
  clothing: ['hanfu', 'qipao', 'dress', 'skirt', 'casual', 'evening']
};

function disclosure(label) {
  const element = document.createElement('details');
  element.className = 'filter-disclosure';
  element.open = true;
  const summary = document.createElement('summary');
  const title = document.createElement('span');
  title.textContent = label;
  const badge = document.createElement('span');
  badge.className = 'filter-badge';
  badge.hidden = true;
  summary.append(title, badge);
  element.append(summary);
  return { element, badge };
}

function showBadge(badge, count) {
  badge.hidden = count === 0;
  badge.textContent = count ? String(count) : '';
  badge.setAttribute('aria-label', `已选 ${count} 项`);
}

function studyTags(key, label, entries, onToggle) {
  const list = document.createElement('div');
  list.className = 'facet-values study-tags';
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', label);
  const buttons = entries.map(([value, name]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'facet-opt';
    button.dataset.studyFacet = key;
    button.dataset.value = value;
    button.textContent = name;
    button.addEventListener('click', () => onToggle(key, value));
    return button;
  });
  list.append(...buttons);
  return {
    list,
    buttons,
    refresh(selected = []) {
      for (const button of buttons) {
        button.setAttribute('aria-pressed', String(selected.includes(button.dataset.value)));
      }
    }
  };
}

export function createFilter({ root, taxonomy, presets, state, onToggle, onClearFacet, onStudyToggle, onReset, onPreset, onDisplay, onClose }) {
  root.innerHTML = `
    <header class="filter-heading">
      <h2 id="filter-title">筛选姿势</h2>
      <div class="filter-study-shortcuts" role="group" aria-label="跳到筛选分组">
        <button class="filter-study-jump" type="button" data-study-jump aria-controls="master-filters">摄影大师</button>
        <button class="filter-study-jump" type="button" data-study-jump aria-controls="portrait-style-filters">人像风格</button>
      </div>
      <button class="icon-btn" type="button" data-filter-close aria-label="关闭筛选">✕</button>
    </header>
    <div class="filter-content"></div>
    <div class="filter-actions">
      <button class="btn ghost" type="button" data-filter-display title="显示设置" aria-label="显示设置" aria-haspopup="dialog" aria-controls="display-panel">
        <span class="filter-display-icon" aria-hidden="true"></span>
      </button>
      <button class="btn ghost" type="button" data-filter-reset>清空筛选</button>
      <button class="btn primary" type="button" data-filter-done>
        <span>查看结果</span><span class="filter-total" aria-hidden="true" hidden></span>
      </button>
    </div>
    <span class="visually-hidden" role="status" data-filter-status></span>`;

  const content = root.querySelector('.filter-content');
  const reset = root.querySelector('[data-filter-reset]');
  const done = root.querySelector('[data-filter-done]');
  const total = root.querySelector('.filter-total');
  const status = root.querySelector('[data-filter-status]');
  root.querySelector('[data-filter-close]').addEventListener('click', onClose);
  reset.addEventListener('click', onReset);
  done.addEventListener('click', onClose);
  root.querySelector('[data-filter-display]').addEventListener('click', onDisplay);

  const presetRow = document.createElement('div');
  presetRow.className = 'preset-row';
  for (const preset of presets?.presets || []) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'preset';
    button.textContent = preset.label;
    button.title = preset.hint || '';
    button.addEventListener('click', () => onPreset(preset));
    presetRow.append(button);
  }

  const groups = new Map();
  const remaining = disclosure('更多筛选');
  const cameraGroups = new Map();
  const masterPanel = disclosure(studyLabels.master);
  masterPanel.element.id = 'master-filters';
  const stylePanel = disclosure(studyLabels.studyStyle);
  stylePanel.element.id = 'portrait-style-filters';
  const studyPanels = [masterPanel, stylePanel];
  for (const button of root.querySelectorAll('[data-study-jump]')) {
    button.addEventListener('click', () => {
      const section = document.getElementById(button.getAttribute('aria-controls'));
      section.open = true;
      content.scrollTop += section.getBoundingClientRect().top - content.getBoundingClientRect().top;
      section.firstElementChild.focus({ preventScroll: true });
    });
  }

  const masterBody = document.createElement('div');
  masterBody.className = 'study-filter-body';
  const countries = masterCountries.map(country => {
    const panel = document.createElement('details');
    panel.className = 'study-country';
    panel.dataset.country = country.id;
    const summary = document.createElement('summary');
    summary.textContent = `${country.name} · ${country.masters.length} 位`;
    const countryTags = studyTags('masterCountry', country.name, [[country.id, `全部${country.name}摄影师`]], onStudyToggle);
    const authors = studyTags('master', `${country.name}摄影师`, country.masters.map(item => [item.id, item.name]), onStudyToggle);
    panel.append(summary, countryTags.list, authors.list);
    return { country, panel, countryTags, authors };
  });
  const portfolioPanel = document.createElement('div');
  portfolioPanel.className = 'study-portfolios';
  portfolioPanel.id = 'study-portfolios';
  portfolioPanel.hidden = true;
  const portfolioTitle = document.createElement('p');
  portfolioTitle.className = 'facet-subtitle';
  portfolioTitle.textContent = studyLabels.portfolio;
  const authorButtons = countries.flatMap(group => group.authors.buttons);
  for (const button of authorButtons) button.setAttribute('aria-controls', portfolioPanel.id);
  masterBody.append(...countries.map(group => group.panel), portfolioPanel);
  masterPanel.element.append(masterBody);

  const styleBody = document.createElement('div');
  styleBody.className = 'study-filter-body';
  const styleTags = styleGroups.map(group => {
    const title = document.createElement('p');
    title.className = 'facet-subtitle';
    title.textContent = group.name;
    const entries = styles.filter(item => item.group === group.id).map(item => [item.id, item.name]);
    const tags = studyTags('studyStyle', group.name, entries, onStudyToggle);
    styleBody.append(title, tags.list);
    return tags;
  });
  stylePanel.element.append(styleBody);
  let portfolioMaster;
  let activeCountry;
  let portfolioTags;
  for (const { key } of FACETS) {
    const def = taxonomy?.[key];
    if (!def?.values) continue;
    const wrap = document.createElement('fieldset');
    wrap.className = 'facet';
    wrap.dataset.facet = key;
    const legend = document.createElement('legend');
    legend.className = 'facet-title';
    legend.textContent = def.label;
    const heading = document.createElement('div');
    heading.className = 'facet-mobile-heading';
    const label = document.createElement('span');
    label.textContent = def.label;
    label.setAttribute('aria-hidden', 'true');
    heading.append(label);
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'facet-clear';
    clear.textContent = '清除';
    clear.setAttribute('aria-label', '清除' + def.label);
    clear.addEventListener('click', () => onClearFacet(key));
    const body = document.createElement('div');
    body.className = 'facet-body';
    const featured = FEATURED[key];
    let setExpanded;
    if (featured) {
      wrap.classList.add('facet-featured');
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'facet-more';
      body.id = `filter-values-${key}`;
      more.setAttribute('aria-controls', body.id);
      setExpanded = expanded => {
        more.setAttribute('aria-expanded', String(expanded));
        more.textContent = expanded ? '收起' + def.label : '更多' + def.label;
        wrap.classList.toggle('expanded', expanded);
      };
      more.addEventListener('click', () => setExpanded(!wrap.classList.contains('expanded')));
      setExpanded(true);
      heading.append(more);
    }

    const lists = new Map();
    const options = Object.entries(def.values)
      .sort((a, b) => (a[1].order || 0) - (b[1].order || 0))
      .map(([value, meta]) => {
        if (!lists.has(meta.group)) {
          const list = document.createElement('div');
          list.className = 'facet-values';
          if (meta.group) {
            const subtitle = document.createElement('p');
            subtitle.className = 'facet-subtitle';
            subtitle.textContent = meta.group;
            list.setAttribute('role', 'group');
            list.setAttribute('aria-label', meta.group);
            body.append(subtitle);
          }
          lists.set(meta.group, list);
          body.append(list);
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'facet-opt';
        btn.dataset.value = value;
        if (featured?.includes(value)) btn.dataset.featured = '';
        btn.append(document.createTextNode(meta.label));
        const counter = document.createElement('span');
        counter.className = 'count';
        btn.append(counter);
        btn.addEventListener('click', () => onToggle(key, value));
        lists.get(meta.group).append(btn);
        return { value, btn, counter };
      });
    wrap.append(legend, heading, clear, body);
    groups.set(key, { wrap, heading, options, clear, setExpanded });
    if (CAMERA.includes(key)) {
      const panel = disclosure(def.label);
      panel.element.classList.add('filter-camera');
      cameraGroups.set(key, panel);
    }
  }

  function setMobile(mobile) {
    root.classList.toggle('filter-panel-mobile', mobile);
    for (const { wrap, heading, clear } of groups.values()) {
      if (mobile) heading.append(clear);
      else heading.after(clear);
    }

    const presets = presetRow.children.length ? [presetRow] : [];
    const panels = [...PRIMARY.flatMap(key => groups.has(key) ? [groups.get(key).wrap] : []), stylePanel.element];
    if (!mobile) {
      content.replaceChildren(...presets, ...panels,
        ...Array.from(groups).filter(([key]) => !PRIMARY.includes(key)).map(([, group]) => group.wrap),
        masterPanel.element);
      return;
    }

    for (const key of CAMERA) {
      const panel = cameraGroups.get(key);
      if (!panel) continue;
      panel.element.append(groups.get(key).wrap);
      panels.push(panel.element);
    }
    const other = Array.from(groups).filter(([key]) => !PRIMARY.includes(key) && !CAMERA.includes(key));
    remaining.element.append(...presets, ...other.map(([, group]) => group.wrap));
    content.replaceChildren(...panels, remaining.element, masterPanel.element);
  }

  function resetSections() {
    content.scrollTop = 0;
    for (const group of groups.values()) group.setExpanded?.(true);
    for (const panel of [...cameraGroups.values(), remaining, ...studyPanels]) panel.element.open = true;
  }

  function refresh(nextState) {
    let remainingCount = 0;
    for (const [key, { options, clear }] of groups) {
      const selected = nextState.criteria[key] || [];
      clear.hidden = selected.length === 0;
      const panel = cameraGroups.get(key);
      if (panel) showBadge(panel.badge, selected.length);
      else if (!PRIMARY.includes(key)) remainingCount += selected.length;
      for (const { value, btn, counter } of options) {
        const on = selected.includes(value);
        const count = nextState.counts?.[key]?.[value];
        btn.setAttribute('aria-pressed', String(on));
        btn.disabled = count === 0 && !on;
        counter.textContent = count ?? '';
      }
    }
    showBadge(remaining.badge, remainingCount);
    const { master, masterCountry, portfolio: pickedPortfolio, studyStyle } = nextState.criteria;
    const masterId = master?.[0] || portfolioOwner(pickedPortfolio?.[0]);
    const countryId = countryForMaster.get(masterId) || (masterId === japanArchiveId ? 'jp' : masterCountry?.[0]);
    const selectedCountry = countries.find(group => group.country.id === countryId);
    if (selectedCountry && activeCountry !== countryId) {
      for (const group of countries) group.panel.open = group === selectedCountry;
    }
    activeCountry = countryId;
    for (const group of countries) {
      group.countryTags.refresh(masterId && masterId !== japanArchiveId ? [] : [countryId]);
      group.authors.refresh(masterId ? [masterId] : []);
    }
    for (const button of authorButtons) {
      button.setAttribute('aria-expanded', String(button.dataset.value === masterId));
    }
    if (portfolioMaster !== masterId) {
      portfolioMaster = masterId;
      const owner = allMastersById.get(masterId);
      const archiveOwner = countryId === 'jp';
      portfolioPanel.hidden = !owner;
      if (owner && selectedCountry) selectedCountry.panel.append(portfolioPanel);
      else masterBody.append(portfolioPanel);
      if (owner) {
        const entries = owner.portfolios.map(topic => [`${owner.id}/${topic.id}`,
          archiveOwner ? `${topic.title} · ${archiveTypes[topic.type]}` : topic.title]);
        entries.unshift(['', '全部作品集']);
        portfolioTitle.textContent = owner.name;
        portfolioTags = studyTags('portfolio', `${owner.name}的作品与作品集`, entries, onStudyToggle);
        portfolioPanel.replaceChildren(portfolioTitle, portfolioTags.list);
      } else {
        portfolioTags = null;
        portfolioPanel.replaceChildren();
      }
    }
    portfolioTags?.refresh(pickedPortfolio ?? ['']);
    for (const tags of styleTags) tags.refresh(studyStyle);
    showBadge(masterPanel.badge, (master?.length || masterCountry?.length || 0) + (pickedPortfolio?.length || 0));
    showBadge(stylePanel.badge, studyStyle?.length || 0);
    total.hidden = nextState.total == null;
    total.textContent = nextState.total ?? '';
    const label = nextState.total == null ? '查看结果' : `查看 ${nextState.total} 个结果`;
    done.setAttribute('aria-label', label);
    // 仅在面板打开时播报，避免和图墙的结果播报重复。
    const announcement = root.classList.contains('open') && nextState.total != null ? `${nextState.total} 个结果` : '';
    if (status.textContent !== announcement) status.textContent = announcement;
    reset.disabled = !nextState.canReset;
  }

  setMobile(false);
  refresh(state);
  return { refresh, setMobile, resetSections };
}
