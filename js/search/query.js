/**
 * 检索门面：位图筛选 + 倒排文本 + 排序 + 相似姿势，三个页面共用同一套逻辑。
 */
import { FacetIndex, FACETS } from './facets.js';
import { buildIndex, buildSynonymMap, splitQuery, expandQuery, search as runSearch, explain } from './indexer.js';
import { rank, pickOne } from './scorer.js';
import { cosine, FEATURE_WEIGHTS } from '../pose/features.js';
import { formationSimilarity } from '../pose/formation.js';

export function createSearch(entries, { taxonomy, synonyms } = {}) {
  const facets = new FacetIndex(entries);
  const inverted = buildIndex(entries, { taxonomy });
  const synonymMap = buildSynonymMap(synonyms);
  const byId = new Map(entries.map((e, i) => [e.id, i]));

  function indicesFor(ids) {
    return ids && ids.map(id => byId.get(id)).filter(i => i !== undefined);
  }

  function matchText(text) {
    const terms = splitQuery(text, synonymMap);
    const tokens = new Map();
    let scores = null;
    for (const term of terms) {
      const expanded = expandQuery(term, synonymMap);
      for (const [token, weight] of expanded) tokens.set(token, Math.max(tokens.get(token) || 0, weight));
      const matches = runSearch(inverted, expanded);
      if (!scores) scores = matches;
      else for (const [i, score] of scores) {
        if (matches.has(i)) scores.set(i, score + matches.get(i));
        else scores.delete(i);
      }
    }
    return { scores: scores || new Map(), tokens };
  }

  function run({ criteria = {}, text = '', sort = 'rel', onlyIds = null, favSet = null, seed = 1, exclude = null }) {
    const pos = facets.filter(criteria);            // null = 全集
    const posSet = pos === null ? null : new Set(pos);

    const { scores: textScores, tokens: queryTokens } = text?.trim() ? matchText(text) : {};

    let indices;
    if (posSet) indices = [...posSet];
    else indices = entries.map((_, i) => i);

    if (textScores) indices = indices.filter(i => textScores.has(i));
    const scope = indicesFor(onlyIds);
    const allow = scope && new Set(scope);
    if (allow) {
      indices = indices.filter(i => allow.has(i));
    }

    const list = indices.map(i => ({
      id: entries[i].id,
      rel: textScores ? (textScores.get(i) || 0) : 0.5,
      difficulty: entries[i].difficulty,
      updatedAt: entries[i].updatedAt,
      fav: favSet ? favSet.has(entries[i].id) : false
    }));

    const ids = rank(list, sort, { seed, exclude });
    return {
      ids,
      total: ids.length,
      counts: facets.counts(criteria, textScores
        ? [...textScores.keys()].filter(i => !allow || allow.has(i))
        : scope),
      queryTokens: queryTokens || null,
      hitOf(id) {
        const i = byId.get(id);
        return textScores && queryTokens && i != null ? explain(inverted, i, queryTokens) : [];
      }
    };
  }

  /** 单人用关节特征，合影用全组站位与间距；人数相同的优先。 */
  function similar(seedId, k = 9) {
    const i = byId.get(seedId);
    if (i == null) return [];
    const seed = entries[i];
    if (!seed.feat) return [];
    return entries
      .filter(e => e.id !== seedId && e.feat)
      .map(e => {
        const geometry = seed.peopleCount > 1 && e.peopleCount > 1
          ? formationSimilarity(seed.formation, e.formation) : null;
        return {
          id: e.id,
          countGap: Math.abs(e.peopleCount - seed.peopleCount),
          hasFormation: geometry != null,
          sim: geometry ?? cosine(seed.feat, e.feat, FEATURE_WEIGHTS)
        };
      })
      .sort((a, b) => {
        if (seed.peopleCount === 1) return Number(a.countGap > 0) - Number(b.countGap > 0) || b.sim - a.sim;
        return a.countGap - b.countGap || Number(b.hasFormation) - Number(a.hasFormation) || b.sim - a.sim;
      })
      .slice(0, k)
      .map(({ id, sim }) => ({ id, sim }));
  }

  /** 帮我挑一个：在当前筛选结果里加权随机，避开上一条 */
  function random(filters, { exclude = null, seed = Date.now() } = {}) {
    const res = run({ ...filters, sort: 'rel' });
    if (!res.ids.length) return null;
    const list = res.ids.map(id => {
      const e = entries[byId.get(id)];
      return { id, difficulty: e.difficulty, fav: filters.favSet ? filters.favSet.has(id) : false, rel: 0.5 };
    });
    return pickOne(list, { seed, exclude });
  }

  /** 空态时给出"放宽哪个条件就有结果"的建议 */
  function suggestions(criteria, text = '', onlyIds = null) {
    const out = [];
    const scope = indicesFor(onlyIds);
    const allowed = scope && new Set(scope);
    const countWithinScope = matches => matches === null
      ? (scope?.length ?? entries.length)
      : allowed ? matches.filter(i => allowed.has(i)).length : matches.length;
    const textMatches = text?.trim() ? matchText(text).scores : null;
    for (const facet of FACETS) {
      const values = criteria[facet.key];
      if (!values || !values.length) continue;
      const rest = { ...criteria };
      delete rest[facet.key];
      const matches = facets.filter(rest);
      const count = countWithinScope(textMatches
        ? (matches ?? [...textMatches.keys()]).filter(i => textMatches.has(i))
        : matches);
      if (count > 0) {
        const labels = values.map(v => taxonomy?.[facet.key]?.values?.[v]?.label || v).join('、');
        out.push({ facet: facet.key, label: facet.label, values, text: `去掉「${labels}」可以找到 ${count} 个` });
      }
    }
    if (!out.length && text) {
      const count = countWithinScope(facets.filter(criteria));
      if (count > 0) out.push({ facet: null, text: `清空关键词可以看到 ${count} 个` });
    }
    return out.sort((a, b) => b.text.localeCompare(a.text)).slice(0, 2);
  }

  return { run, similar, random, suggestions, entries, facets, byId };
}
