/* 运价查询纯函数：浏览器与 Node 测试共用，不依赖 DOM。 */
(function (root) {
  'use strict';

  function text(value) {
    return String(value == null ? '' : value).trim();
  }

  function norm(value) {
    return text(value).toLowerCase();
  }

  function addAlias(map, term, code) {
    const key = norm(term);
    const value = text(code).toUpperCase();
    if (!key || !/^[A-Z0-9]{3}$/.test(value)) return;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(value);
  }

  function buildAliasIndex(airports, aliases) {
    const index = new Map();
    const cityCodes = new Map();
    const cityCodeMembers = new Map();

    for (const [codeRaw, airport] of Object.entries(airports || {})) {
      const code = text(codeRaw).toUpperCase();
      if (!/^[A-Z]{3}$/.test(code)) continue;
      const city = text(airport && airport.city);
      const cn = text(airport && (airport.city_cn || airport.cn));
      const cityCode = text(airport && airport.city_code).toUpperCase();

      for (const term of [city, code]) addAlias(index, term, code);
      if (cityCode) {
        if (!cityCodeMembers.has(cityCode)) cityCodeMembers.set(cityCode, new Set());
        cityCodeMembers.get(cityCode).add(code);
      }
      const cityKey = norm(city);
      if (cityKey) {
        if (!cityCodes.has(cityKey)) cityCodes.set(cityKey, new Set());
        cityCodes.get(cityKey).add(code);
      }
    }

    const aliasOwned = new Set();
    for (const [cityRaw, termsRaw] of Object.entries(aliases || {})) {
      const city = norm(cityRaw);
      const terms = Array.isArray(termsRaw) ? termsRaw : [];
      let codes = cityCodes.get(city);

      // 某些别名表直接把 NYC 等城市码放在键上，而机场表没有同名字段。
      if ((!codes || !codes.size) && cityCodeMembers.has(text(cityRaw).toUpperCase())) {
        codes = cityCodeMembers.get(text(cityRaw).toUpperCase());
      }

      for (const term of [cityRaw, ...terms]) {
        if (codes && codes.size) {
          const key = norm(term);
          // 别名词表优先于上游脏中文城市名（例如 GZT 被误标为“上海”）。
          if (!aliasOwned.has(key)) index.set(key, new Set());
          for (const code of codes) addAlias(index, term, code);
          aliasOwned.add(key);
        } else {
          const maybeCode = text(term).toUpperCase();
          if (/^[A-Z]{3}$/.test(maybeCode) && airports && airports[maybeCode]) {
            addAlias(index, term, maybeCode);
          }
        }
      }
    }

    // 仅对别名表未覆盖的中文城市名使用上游字段，避免错误译名覆盖明确别名。
    for (const [codeRaw, airport] of Object.entries(airports || {})) {
      const cn = text(airport && (airport.city_cn || airport.cn));
      if (cn && !aliasOwned.has(norm(cn))) addAlias(index, cn, codeRaw);
    }

    // 城市码本身也必须能展开到同城机场，例如 NYC -> JFK/LGA/EWR。
    for (const [cityCode, codes] of cityCodeMembers.entries()) {
      for (const code of codes) addAlias(index, cityCode, code);
    }
    return index;
  }

  function resolveCodes(query, aliasIndex, airports) {
    const raw = text(query);
    if (!raw) return [];
    const lower = norm(raw);
    const upper = raw.toUpperCase();
    const codes = new Set();

    if (aliasIndex && aliasIndex.has(lower)) {
      for (const code of aliasIndex.get(lower)) codes.add(code);
    }

    // 仅把完整的三字输入当作机场码，避免 Los Angeles 中的 LOS 等单词误命中其他机场。
    if (/^[A-Z]{3}$/.test(upper) && (!airports || airports[upper] || upper.length === 3)) codes.add(upper);
    return [...codes];
  }

  function rowMatchesQuery(row, rawQuery, codes, airports) {
    const raw = text(rawQuery);
    if (!raw) return true;
    const upper = raw.toUpperCase();
    const codeHit = (codes || []).some((code) => row.pol === code || row.pod === code);
    if (codeHit) return true;

    const airport = (airports && airports[row.pol || row.pod]) || {};
    const city = text(airport.city).toUpperCase();
    const cn = text(airport.city_cn || airport.cn).toUpperCase();
    return text(row.pol || row.pod).toUpperCase().includes(upper)
      || city.includes(upper)
      || cn.includes(upper);
  }

  function isDirectRow(row) {
    if (row.service === 'direct') return true;
    if (row.service === 'transfer') return false;
    const routing = text(row.routing || row.via).toUpperCase();
    if (routing.includes('VIA')) return false;
    const segments = routing.split('-').filter(Boolean);
    return segments.length <= 2;
  }

  function isCharterRow(row) {
    return row.charter === true || row.charter === 1 || row.charter === '1' || row.charter === 'true';
  }

  function numericPrice(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : null;
  }

  const PRICE_FIELDS = ['p45', 'p100', 'p300', 'p500', 'p1000'];

  function hasPrice(row) {
    return PRICE_FIELDS.some((field) => numericPrice(row[field]) !== null);
  }

  function featuredRows(rows) {
    return (rows || [])
      .filter((row) => Number(row.featured_rank) > 0)
      .sort((a, b) => Number(a.featured_rank) - Number(b.featured_rank));
  }

  function filterRows(rows, criteria) {
    const c = criteria || {};
    const polCodes = c.polCodes || [];
    const podCodes = c.podCodes || [];
    const maxPrice = c.maxPrice === '' || c.maxPrice === null || c.maxPrice === undefined
      ? null
      : Number(c.maxPrice);

    return (rows || []).filter((row) => {
      if (c.polRaw) {
        const codeHit = polCodes.includes(row.pol);
        const airport = (c.airports && c.airports[row.pol]) || {};
        const needle = text(c.polRaw).toUpperCase();
        const textHit = text(row.pol).toUpperCase().includes(needle)
          || text(airport.city).toUpperCase().includes(needle)
          || text(airport.city_cn || airport.cn).toUpperCase().includes(needle);
        if (!codeHit && !textHit) return false;
      }
      if (c.podRaw) {
        const codeHit = podCodes.includes(row.pod);
        const airport = (c.airports && c.airports[row.pod]) || {};
        const needle = text(c.podRaw).toUpperCase();
        const textHit = text(row.pod).toUpperCase().includes(needle)
          || text(airport.city).toUpperCase().includes(needle)
          || text(airport.city_cn || airport.cn).toUpperCase().includes(needle);
        if (!codeHit && !textHit) return false;
      }
      if (c.carrier && row.carrier !== c.carrier) return false;
      if (c.flightType === 'direct' && !isDirectRow(row)) return false;
      if (c.flightType === 'transfer' && isDirectRow(row)) return false;
      if (c.flightType === 'transit' && isDirectRow(row)) return false;
      if (c.flightType === 'charter' && !isCharterRow(row)) return false;
      if (maxPrice !== null && Number.isFinite(maxPrice) && numericPrice(row.p100) === null) return false;
      if (maxPrice !== null && Number.isFinite(maxPrice) && numericPrice(row.p100) > maxPrice) return false;
      return true;
    });
  }

  function compareNullable(a, b, direction, type) {
    const missingA = a === null || a === undefined || a === '';
    const missingB = b === null || b === undefined || b === '';
    if (missingA && missingB) return 0;
    if (missingA) return 1;
    if (missingB) return -1;
    let result;
    if (type === 'number') result = Number(a) - Number(b);
    else result = String(a).localeCompare(String(b), 'en', { numeric: true });
    return result * direction;
  }

  function sortRows(rows, sortMode, headerSort) {
    const list = [...(rows || [])];
    if (headerSort && headerSort.key) {
      const numeric = PRICE_FIELDS.includes(headerSort.key);
      const direction = headerSort.direction === 'desc' ? -1 : 1;
      return list.sort((a, b) => compareNullable(a[headerSort.key], b[headerSort.key], direction, numeric ? 'number' : 'text'));
    }
    if (sortMode === 'p100_asc' || sortMode === 'p45_asc' || sortMode === 'p500_asc') {
      const field = sortMode.split('_')[0];
      return list.sort((a, b) => compareNullable(numericPrice(a[field]), numericPrice(b[field]), 1, 'number'));
    }
    return list.sort((a, b) => Number(hasPrice(b)) - Number(hasPrice(a)));
  }

  // 同一 POL/POD/航司/Routing 只组成一个可展开方案；组内保留全部原始报价行。
  // rows/variants 均指向原始记录，不做最低价覆盖或字段丢失。
  function groupRows(rows) {
    const map = new Map();
    for (const row of rows || []) {
      const routing = text(row.routing || row.via || '');
      const key = `${text(row.pol).toUpperCase()}|${text(row.pod).toUpperCase()}|${text(row.carrier).toUpperCase()}|${routing}`;
      let group = map.get(key);
      if (!group) {
        group = { key, pol: row.pol, pod: row.pod, carrier: row.carrier, routing, rows: [] };
        group.variants = group.rows;
        map.set(key, group);
      }
      group.rows.push(row);
    }
    for (const group of map.values()) group.lead = group.rows[0];
    return [...map.values()];
  }

  function finiteCount(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : null;
  }

  function statsFromCore(core) {
    const stats = (core && core.meta && core.meta.stats) || {};
    const carrierDirectory = core && core.carriers && typeof core.carriers === 'object'
      ? Object.keys(core.carriers).length
      : null;
    const recordValue = stats.records ?? stats.routes ?? (core && core.meta && core.meta.total);
    const carrierValue = stats.carriers ?? carrierDirectory;
    const hubValue = stats.hubs ?? stats.origin_airports;
    return {
      records: finiteCount(recordValue),
      lanePairs: finiteCount(stats.lane_pairs ?? stats.lanePairs),
      carriers: finiteCount(carrierValue),
      // 机场目录数不等于实际起运口岸数；缺失时必须保持未知。
      hubs: finiteCount(hubValue),
    };
  }

  const api = {
    buildAliasIndex,
    resolveCodes,
    rowMatchesQuery,
    isDirectRow,
    isCharterRow,
    numericPrice,
    hasPrice,
    featuredRows,
    filterRows,
    sortRows,
    groupRows,
    statsFromCore,
  };
  root.OnestepRateEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
