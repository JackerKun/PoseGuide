import { archiveStatus } from '../studies/masters.js';
import { archiveTypes } from '../studies/japanese-archive.js';
import { labelOf } from './pose-card.js';

function text(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

export function renderStudyGuide(practice) {
  const { collection, setting, shot } = practice;
  const { master, style, topic } = collection;
  const body = document.createElement('div');
  body.className = 'study-guide';
  const guide = document.createElement('dl');
  const fields = [
    ['穿搭', setting.wardrobe], ['动作', shot.direction],
    ...(topic ? [['专题练习', topic.approach]] : []),
    ['布光', style.light], ['拍摄', style.camera], ['颜色与后期', style.finish], ['选片要点', shot.check]
  ];
  for (const [label, value] of fields) guide.append(text('dt', label), text('dd', value));
  body.append(guide);

  if (topic) {
    const source = text('a', topic.source.label + ' ↗', 'study-source-link');
    source.href = topic.source.url;
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    body.append(text('p', `${master.name} · ${topic.format}${topic.period ? ' · ' + topic.period : ''}`, 'study-source'),
      text('p', `${archiveStatus[topic.status]} · ${topic.record}`), source);
  }
  return body;
}

export function renderStudyCard(entry, taxonomy) {
  const practice = entry.studyDraft;
  const { topic, style } = practice.collection;
  const card = document.createElement('details');
  card.className = 'study-case';
  card.dataset.id = entry.id;
  const summary = document.createElement('summary');
  summary.append(text('span', entry.title, 'study-case-title'),
    text('small', topic?.title || style.name, 'study-case-collection'),
    text('small', `${labelOf(taxonomy, 'peopleCount', entry.peopleCount)} · ${labelOf(taxonomy, 'shotType', entry.shotType)} · 待配图`, 'study-case-status'));
  card.append(summary);
  card.addEventListener('toggle', () => {
    if (card.open && card.children.length === 1) card.append(renderStudyGuide(practice));
  });
  return card;
}

export function renderArchiveCard(entry, { photos, onBrowse }) {
  const { master, topic } = entry.archive;
  const card = document.createElement('article');
  card.className = 'archive-card';
  card.dataset.id = entry.id;
  const caption = text('div', '', 'archive-caption');
  const source = text('a', `${topic.source.label} ↗`, 'study-source-link');
  source.href = topic.source.url;
  source.target = '_blank';
  source.rel = 'noopener noreferrer';
  source.setAttribute('aria-label', `查看${topic.title}的出处 · ${topic.source.label}`);
  const credit = text('p', topic.image ? `${topic.image.label} · ${topic.image.credit}` : '图文见出处', 'archive-credit');

  if (topic.image) {
    const browsable = photos.length && onBrowse;
    const preview = document.createElement(browsable ? 'button' : 'a');
    preview.className = 'archive-image';
    if (browsable) {
      preview.type = 'button';
      preview.addEventListener('click', onBrowse);
    } else {
      preview.href = topic.image.src;
      preview.target = '_blank';
      preview.rel = 'noopener noreferrer';
    }
    preview.setAttribute('aria-label', `${browsable ? '浏览本地照片' : '查看大图'} · ${topic.title} · ${topic.image.label}`);
    const image = document.createElement('img');
    image.src = topic.image.src;
    image.alt = `${master.name} · ${topic.title} · ${topic.image.label}`;
    image.width = topic.image.width;
    image.height = topic.image.height;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.addEventListener('error', () => {
      preview.remove();
      credit.textContent = '预览暂不可用，见出处';
    }, { once: true });
    preview.append(image);
    card.append(preview);
  }

  const meta = [master.name, archiveTypes[topic.type], topic.period].filter(Boolean).join(' · ');
  caption.append(text('p', meta, 'archive-meta'), text('h3', topic.title));
  if (topic.description) caption.append(text('p', topic.description, 'archive-description'));
  caption.append(credit);
  if (photos.length && onBrowse) {
    const originals = photos.filter(entry => entry.masterPhoto.kind === 'work').length;
    const browse = text('button', originals ? `浏览 ${originals} 张本地原作` : `浏览 ${photos.length} 张本地内页`, 'chip archive-local');
    browse.type = 'button';
    browse.addEventListener('click', onBrowse);
    caption.append(browse);
  } else if (!photos.length && topic.type !== 'work') caption.append(text('p', '暂无原作或内页入库', 'archive-credit'));
  caption.append(source);
  card.append(caption);
  return card;
}
