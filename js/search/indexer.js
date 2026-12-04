/**
 * 倒排索引 + 中文分词 + 同义词扩展（纯函数，浏览器 / Node 共用）。
 * 汉字和假名保留整段、二元组和单字。连续短语用首个二元组找候选，再核对原文。
 */
const CJK_RUN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+/gu;
const LATIN = /[\p{Script=Latin}0-9][\p{Script=Latin}0-9._-]*/gu;
const QUERY_TERM = new RegExp(`${CJK_RUN.source}|${LATIN.source}`, 'gu');
const CJK_PHRASE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{3,}$/u;
const normalize = text => String(text ?? '').normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');

export function tokenize(text, { singleChars = false } = {}) {
  const source = normalize(text);
  const out = new Set(source.match(LATIN) || []);
  for (const run of source.match(CJK_RUN) || []) {
    const chars = [...run];
    out.add(run);
    for (let i = 0; i < chars.length - 1; i++) out.add(chars[i] + chars[i + 1]);
    if (singleChars) for (const char of chars) out.add(char);
  }
  return [...out];
}

/** 按完整词扩展别名，避免局部字组触发另一类姿势。 */
export function buildSynonymMap(synonyms) {
  const map = new Map();
  for (const group of synonyms?.groups ?? []) {
    const terms = [group.canonical, ...(group.aliases ?? [])].map(normalize).filter(Boolean);
    for (const term of terms) {
      if (!map.has(term)) map.set(term, new Set());
      for (const other of terms) if (other !== term) map.get(term).add(other);
    }
  }
  return map;
}

export function splitQuery(text, synonymMap) {
  const query = normalize(text);
  return synonymMap?.has(query) ? [query] : [...new Set(query.match(QUERY_TERM) || [])];
}

/** 查询扩展：返回 token → 权重（原名 1.0，同义词 0.75） */
export function expandQuery(text, synonymMap) {
  const out = new Map();
  for (const term of splitQuery(text, synonymMap)) {
    out.set(term, 1);
    for (const alias of synonymMap?.get(term) || []) if (!out.has(alias)) out.set(alias, 0.75);
  }
  return out;
}

/** 一条记录的检索文本与字段权重 */
export function buildDoc(pose, taxonomy = null) {
  const label = (facet, v) => taxonomy?.[facet]?.values?.[v]?.label || '';
  const tips = (pose.tips || []).map(t => (typeof t === 'string' ? t : t.text)).join(' ');
  const facetLabels = [
    ...(pose.scene || []).map(v => label('scene', v)),
    ...(pose.clothing || []).map(v => label('clothing', v)),
    ...(pose.composition || []).map(v => label('composition', v)),
    ...(pose.cast || []).map(person => person.outfit),
    ...(pose.style || []).map(v => label('style', v)),
    ...(pose.mood || []).map(v => label('mood', v)),
    ...(pose.props || []).flatMap(v => [v, label('props', v)]),
    ...(pose.bodyFocus || []).flatMap(v => [v, label('bodyFocus', v)]),
    ...(pose.lighting || []).flatMap(v => [v, label('lighting', v)]),
    pose.posture, label('posture', pose.posture),
    pose.shotType, label('shotType', pose.shotType),
    pose.orientation, label('orientation', pose.orientation),
    pose.cameraAngle, label('cameraAngle', pose.cameraAngle)
  ].filter(Boolean).join(' ');

  return {
    title: pose.title || '',
    keywords: (pose.keywords || []).join(' '),
    // 允许构建期把 summary + tips + 维度中文标签预先拼好（index.json 里存 stext）
    body: pose.stext || [pose.summary || '', tips, facetLabels].join(' ')
  };
}

const FIELD_WEIGHT = { title: 4, keywords: 3, body: 1 };

/**
 * 建索引。
 * @returns {{postings:Map<string, Map<number, number>>, n:number, docs:Array}}
 */
export function buildIndex(poses, { taxonomy = null, synth = null } = {}) {
  const postings = new Map();
  const docs = [];
  poses.forEach((pose, i) => {
    const doc = buildDoc(pose, taxonomy);
    for (const field of Object.keys(doc)) doc[field] = normalize(doc[field]);
    const count = taxonomy?.peopleCount?.values?.[pose.peopleCount]?.label;
    if (count) doc.body += ` ${count}`;
    docs.push(doc);
    for (const [field, w] of Object.entries(FIELD_WEIGHT)) {
      for (const token of tokenize(doc[field], { singleChars: true })) {
        let m = postings.get(token);
        if (!m) postings.set(token, m = new Map());
        m.set(i, Math.max(m.get(i) || 0, w));
      }
    }
    // 同义词归并：synthetic tokens（构建期注入的 canonical 词）
    if (synth) {
      for (const token of synth[i] || []) {
        let m = postings.get(token);
        if (!m) postings.set(token, m = new Map());
        m.set(i, Math.max(m.get(i) || 0, 2));
      }
    }
  });
  return { postings, n: poses.length, docs };
}

function matchesFor(index, term) {
  if (!CJK_PHRASE.test(term) && !term.includes(' ')) return index.postings.get(term);
  const firstPair = [...term].slice(0, 2).join('');
  const candidates = term.includes(' ') ? index.docs.keys() : index.postings.get(firstPair)?.keys() || [];
  const matches = new Map(index.postings.get(term));
  for (const i of candidates) {
    for (const [field, weight] of Object.entries(FIELD_WEIGHT)) {
      if (!index.docs[i][field].includes(term)) continue;
      matches.set(i, Math.max(matches.get(i) || 0, weight));
      break;
    }
  }
  return matches;
}

/** 单条打分：Σ idf(token) × 字段权重 */
export function search(index, queryTokens) {
  const { n } = index;
  const scores = new Map();
  for (const [token, qw] of queryTokens) {
    const m = matchesFor(index, token);
    if (!m?.size) continue;
    const df = m.size;
    const idf = Math.log(1 + n / df);
    for (const [i, w] of m) {
      scores.set(i, (scores.get(i) || 0) + idf * w * qw);
    }
  }
  // 归一化到 0~1，便于和收藏/新鲜度混合排序
  let max = 0;
  for (const v of scores.values()) if (v > max) max = v;
  if (max > 0) for (const [k, v] of scores) scores.set(k, v / max);
  return scores;
}

/** 返回命中原因（给卡片高亮用） */
export function explain(index, idx, queryTokens) {
  const doc = index.docs[idx];
  const hits = [];
  for (const token of queryTokens.keys()) {
    if (!token) continue;
    if (doc.title.toLowerCase().includes(token)) hits.push(token);
    else if (doc.keywords.toLowerCase().includes(token)) hits.push(token);
    else if (doc.body.toLowerCase().includes(token)) hits.push(token);
  }
  return [...new Set(hits)];
}
