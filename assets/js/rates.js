(function () {
  'use strict';

  const root = document.getElementById('rates-app');
  if (!root || !window.OnestepRateEngine || !window.OnestepApi) return;
  const engine = window.OnestepRateEngine;
  const isZh = root.dataset.lang === 'zh';

  const state = {
    coreRates: [],
    allRates: [],
    airports: {},
    carriers: {},
    aliases: {},
    aliasIndex: new Map(),
    fuzzyIndex: null,
    fullPromise: null,
    fullStatus: 'idle',
    metadataLoaded: false,
    pageSize: 40,
    shownCount: 40,
    activeRates: [],
    groups: [],
    expandedGroups: new Set(),
    rowById: new Map(),
    rowIds: new WeakMap(),
    rowSequence: 0,
    selectedRow: null,
    lastFocused: null,
    modalSession: 0,
    generation: 0,
    loading: false,
    headerSort: null,
    filterSignature: '',
    pendingCarrier: '',
    initial: true,
    featuredView: true,
  };

  const els = {
    pol: document.getElementById('q-pol'),
    pod: document.getElementById('q-pod'),
    ddPol: document.getElementById('dd-pol'),
    ddPod: document.getElementById('dd-pod'),
    swap: document.getElementById('btn-swap'),
    search: document.getElementById('btn-search'),
    reset: document.getElementById('btn-reset'),
    moreBtn: document.getElementById('btn-more-filters'),
    morePanel: document.getElementById('more-filters-panel'),
    carrier: document.getElementById('q-carrier'),
    flightType: document.getElementById('q-flight-type'),
    maxPrice: document.getElementById('q-max-price'),
    sort: document.getElementById('q-sort'),
    tbody: document.getElementById('rates-tbody'),
    cards: document.getElementById('rates-cards'),
    pager: document.getElementById('rates-pager'),
    loadMore: document.getElementById('btn-load-more'),
    summary: document.getElementById('result-summary'),
    shardStatus: document.getElementById('shard-status'),
    retryBtn: document.getElementById('btn-retry-load'),
    caiNotice: document.getElementById('cai-notice'),
    updatedLine: document.getElementById('updated-line'),
    capBanner: document.getElementById('cap-banner-text'),
    stRoutes: document.getElementById('st-routes'),
    stLanes: document.getElementById('st-lanes'),
    stCarriers: document.getElementById('st-carriers'),
    stHubs: document.getElementById('st-hubs'),
    charterStrip: document.getElementById('charter-strip'),
    charterPills: document.getElementById('charter-pills'),
    modal: document.getElementById('inquiry-modal'),
    modalClose: document.getElementById('modal-close'),
    modalBadge: document.getElementById('modal-route-badge'),
    modalForm: document.getElementById('modal-inquiry-form'),
    modalStatus: document.getElementById('modal-status'),
    modalMailto: document.getElementById('modal-mailto-link'),
    modalCopy: document.getElementById('modal-copy-btn'),
    modalSubmit: document.getElementById('modal-submit-btn'),
  };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[char]));
  }

  function fmtPrice(value, onRequest) {
    const price = engine.numericPrice(value);
    if (price !== null) return '$' + price.toFixed(2);
    return onRequest ? (isZh ? '一单一议' : 'On Req') : '—';
  }

  function formatCount(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0
      ? value.toLocaleString()
      : '—';
  }

  function fetchJson(url, timeoutMs = 45000) {
    return fetch(url, {
      headers: { Accept: 'application/json' },
      signal: window.OnestepApi.timeoutSignal(timeoutMs),
    }).then((response) => {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.json();
    });
  }

  async function loadMetadata() {
    if (state.metadataLoaded) return;
    const core = await window.OnestepApi.getRateData('core', {
      timeoutMs: 45000,
      staticUrl: '/data/rates/core.json',
    });
    if (!core || !Array.isArray(core.rates)) throw new Error('Invalid core rate data');

    const aliases = await fetchJson('/data/city_aliases.json', 20000).catch(() => ({}));

    state.coreRates = core.rates;
    state.airports = core.airports || {};
    state.carriers = core.carriers || {};
    state.aliases = aliases && typeof aliases === 'object' ? aliases : {};
    state.aliasIndex = engine.buildAliasIndex(state.airports, state.aliases);
    state.metadataLoaded = true;

    const stats = engine.statsFromCore(core, null);
    if (els.stRoutes) els.stRoutes.textContent = formatCount(stats.records);
    if (els.stLanes) {
      const lanes = stats.lanePairs;
      const hasLanes = typeof lanes === 'number' && Number.isFinite(lanes);
      els.stLanes.textContent = hasLanes ? lanes.toLocaleString() : '…';
      els.stLanes.title = hasLanes ? '' : (isZh ? '全量报价加载后统计真实航线组合' : 'Lane pairs are counted after all rates load');
    }
    // 该卡片展示航司代码目录；全量报价加载后仅补充实际承运数提示，不混用口径。
    if (els.stCarriers) {
      els.stCarriers.textContent = formatCount(stats.carriers);
      els.stCarriers.title = isZh ? '航司代码目录；实际报价航司数在全量数据加载后显示' : 'Airline code directory; active quote carriers are counted after all rates load';
    }
    if (els.stHubs) els.stHubs.textContent = formatCount(stats.hubs);
    if (els.capBanner && stats.hubs !== null) {
      els.capBanner.textContent = isZh
        ? `运价数据已收录 ${stats.hubs} 个起运口岸（含香港等），其他机场也可询价 · 机场到机场参考运价，舱位与最终费用以订舱确认为准`
        : `${stats.hubs} origin gateways indexed, including Hong Kong; other airports on request · Reference rates, subject to booking confirmation`;
    }
    if (els.updatedLine && core.updated_at) {
      els.updatedLine.textContent = (isZh ? '数据日期：' : 'Data date: ') + core.updated_at;
    }

    if (els.carrier && els.carrier.options.length <= 1) {
      Object.keys(state.carriers).sort().forEach((code) => {
        const option = document.createElement('option');
        option.value = code;
        const carrier = state.carriers[code];
        option.textContent = `${code} · ${typeof carrier === 'string' ? carrier : (carrier?.name || code)}`;
        els.carrier.appendChild(option);
      });
      if (state.pendingCarrier) els.carrier.value = state.pendingCarrier;
    }

    if (window.FuzzySearch) {
      const airportList = Object.entries(state.airports).map(([code, airport]) => ({
        code,
        ...(airport || {}),
        cn_name: airport?.city_cn || airport?.cn || '',
      }));
      state.fuzzyIndex = window.FuzzySearch.buildIndex(airportList, {});
    }

    const heroCard = core?.meta?.hero_card || {};
    const charterList = Array.isArray(heroCard.charters)
      ? heroCard.charters
      : (heroCard.charter ? [heroCard.charter] : []);
    if (charterList.length && els.charterStrip && els.charterPills) {
      els.charterStrip.classList.remove('hidden');
      els.charterPills.innerHTML = charterList.slice(0, 5).map((row) => `
        <button type="button" data-quick-pol="${esc(row.pol)}" data-quick-pod="${esc(row.pod)}"
          class="px-2.5 py-1 rounded-md bg-white/15 hover:bg-white/25 text-white cursor-pointer">
          ${esc(row.pol)}→${esc(row.pod)} (${esc(row.carrier || 'Charter')})
        </button>`).join('');
    }
  }

  function updateFullStats(rows, updatedAt) {
    if (!Array.isArray(rows) || !rows.length) return;
    const lanes = new Set();
    const carriers = new Set();
    const hubs = new Set();
    for (const row of rows) {
      if (row.pol && row.pod) lanes.add(`${row.pol}-${row.pod}`);
      if (row.carrier) carriers.add(row.carrier);
      if (row.pol) hubs.add(row.pol);
    }
    if (els.stRoutes) els.stRoutes.textContent = rows.length.toLocaleString();
    if (els.stLanes) els.stLanes.textContent = lanes.size.toLocaleString();
    if (els.stCarriers) {
      els.stCarriers.title = isZh
        ? `当前全量报价中有 ${carriers.size} 个实际承运航司`
        : `${carriers.size} carriers appear in the current full rate data`;
    }
    if (els.stHubs) els.stHubs.textContent = hubs.size.toLocaleString();
    if (els.capBanner) {
      els.capBanner.textContent = isZh
        ? `运价数据已收录 ${hubs.size} 个起运口岸（含香港等），其他机场也可询价 · 机场到机场参考运价，舱位与最终费用以订舱确认为准`
        : `${hubs.size} origin gateways indexed, including Hong Kong; other airports on request · Reference rates, subject to booking confirmation`;
    }
    if (els.updatedLine && updatedAt) {
      els.updatedLine.textContent = (isZh ? '数据日期：' : 'Data date: ') + updatedAt;
    }
  }

  function ensureFullRates() {
    if (state.fullStatus === 'ready') return Promise.resolve(state.allRates);
    if (state.fullPromise) return state.fullPromise;

    state.fullStatus = 'loading';
    if (els.stLanes) {
      els.stLanes.textContent = '…';
      els.stLanes.title = isZh ? '正在统计真实起运港 / 目的港组合' : 'Counting observed origin/destination pairs';
    }
    state.fullPromise = window.OnestepApi.getRateData('rates', {
      timeoutMs: 120000,
      staticUrl: '/data/rates/rates.json',
      staticTimeoutMs: 120000,
    })
      .then((data) => {
        if (!data || !Array.isArray(data.rates) || !data.rates.length) {
          throw new Error('Invalid full rate data');
        }
        state.allRates = data.rates;
        state.fullStatus = 'ready';
        updateFullStats(data.rates, data.updated_at);
        return data.rates;
      })
      .catch((error) => {
        state.fullStatus = 'error';
        state.fullPromise = null;
        throw error;
      });
    return state.fullPromise;
  }

  function startFullRates() {
    if (state.fullStatus === 'ready' || state.fullPromise) return;
    ensureFullRates()
      .then(() => {
        // 正在等待全量的查询由 runFilter 自己刷新，避免重复渲染。
        if (!state.loading && !state.featuredView) return runFilter(true);
        if (els.shardStatus && state.featuredView) {
          els.shardStatus.textContent = isZh ? '全量报价已就绪，可查询所有港口' : 'Full rate data ready for all ports';
        }
        els.retryBtn?.classList.add('hidden');
      })
      .catch(() => {
        if (els.stLanes) {
          els.stLanes.textContent = '—';
          els.stLanes.title = isZh ? '全量报价加载失败，真实航线组合暂不可用；可重试加载' : 'Full rates failed to load; observed lane pairs unavailable. Retry loading.';
        }
        if (state.loading) return;
        if (els.shardStatus) {
          els.shardStatus.textContent = isZh
            ? '全量报价暂未加载，当前精选内容可能不完整'
            : 'Full rates unavailable; current selection may be incomplete';
        }
        els.retryBtn?.classList.remove('hidden');
      });
  }

  function scheduleFullRates() {
    const kick = () => {
      ['pointerdown', 'focusin', 'scroll', 'touchstart'].forEach((eventName) => {
        document.removeEventListener(eventName, kick);
      });
      startFullRates();
    };
    setTimeout(startFullRates, 2500);
    ['pointerdown', 'focusin', 'scroll', 'touchstart'].forEach((eventName) => {
      document.addEventListener(eventName, kick, { passive: true });
    });
  }

  function setupAutocomplete(input, dropdown) {
    if (!input || !dropdown) return;
    input.addEventListener('input', () => {
      const query = input.value.trim();
      if (!query || !window.FuzzySearch || !state.fuzzyIndex) {
        dropdown.classList.add('hidden');
        return;
      }
      const hits = window.FuzzySearch.search(state.fuzzyIndex, query, 8);
      if (!hits.length) {
        dropdown.classList.add('hidden');
        return;
      }
      dropdown.innerHTML = hits.map((airport) => `
        <button type="button" data-code="${esc(airport.code)}"
          class="w-full text-left px-3.5 py-2 hover:bg-sky-50 flex items-center justify-between gap-2 text-xs border-b border-slate-100 last:border-0 cursor-pointer">
          <span class="font-extrabold text-[#0284c7]">${esc(airport.code)}</span>
          <span class="text-slate-600 truncate">${esc([airport.city, airport.cn_name, airport.country_name].filter(Boolean).join(' · '))}</span>
        </button>`).join('');
      dropdown.classList.remove('hidden');
      dropdown.querySelectorAll('button[data-code]').forEach((button) => {
        button.addEventListener('click', () => {
          input.value = button.dataset.code;
          dropdown.classList.add('hidden');
          runFilter(true);
        });
      });
    });
    document.addEventListener('click', (event) => {
      if (!dropdown.contains(event.target) && event.target !== input) dropdown.classList.add('hidden');
    });
  }

  function readCriteria() {
    const polRaw = els.pol.value.trim();
    const podRaw = els.pod.value.trim();
    const maxRaw = els.maxPrice.value;
    return {
      polRaw,
      podRaw,
      polCodes: engine.resolveCodes(polRaw, state.aliasIndex, state.airports),
      podCodes: engine.resolveCodes(podRaw, state.aliasIndex, state.airports),
      carrier: els.carrier.value,
      flightType: els.flightType.value,
      maxPrice: maxRaw,
      airports: state.airports,
    };
  }

  async function choosePool(criteria, forceAll) {
    const hasFilters = Boolean(criteria.polRaw || criteria.podRaw || criteria.carrier || criteria.flightType || criteria.maxPrice !== '');
    if (!hasFilters && !forceAll && state.initial) {
      if (els.shardStatus) {
        els.shardStatus.textContent = isZh ? '精选报价先览；查询任意港口将检索全部记录' : 'Featured preview; search any port for all records';
      }
      return engine.featuredRows(state.coreRates);
    }

    if (els.shardStatus) {
      els.shardStatus.textContent = state.fullStatus === 'loading'
        ? (isZh ? '正在加载全量报价（约 7 MB）…' : 'Loading full rate data (~7 MB)…')
        : '';
    }
    try {
      const rows = await ensureFullRates();
      if (els.shardStatus) {
        els.shardStatus.textContent = isZh ? '已加载全部实时报价' : 'All live rate records loaded';
      }
      els.retryBtn?.classList.add('hidden');
      return rows;
    } catch (error) {
      if (els.shardStatus) {
        els.shardStatus.textContent = isZh ? '全量报价加载失败，请重试' : 'Full rate data failed to load. Please retry.';
      }
      throw error;
    }
  }

  async function runFilter(forceAll = false) {
    if (!state.metadataLoaded) {
      try {
        await loadMetadata();
      } catch {
        els.summary.textContent = isZh ? '运价数据加载失败，请点击重试。' : 'Failed to load rate data. Please retry.';
        [els.stRoutes, els.stLanes, els.stCarriers, els.stHubs].forEach((stat) => {
          if (stat) {
            stat.textContent = '—';
            stat.title = isZh ? '运价统计暂不可用，请点击重试' : 'Rate statistics unavailable. Please retry.';
          }
        });
        els.retryBtn.classList.remove('hidden');
        return;
      }
    }

    const generation = ++state.generation;
    const criteria = readCriteria();
    const filterSignature = JSON.stringify([
      criteria.polRaw,
      criteria.podRaw,
      criteria.carrier,
      criteria.flightType,
      criteria.maxPrice,
    ]);
    if (state.filterSignature && filterSignature !== state.filterSignature) state.headerSort = null;
    state.filterSignature = filterSignature;
    const initialView = state.initial && !forceAll
      && !criteria.polRaw && !criteria.podRaw && !criteria.carrier
      && !criteria.flightType && criteria.maxPrice === '';
    state.loading = true;
    els.retryBtn.classList.add('hidden');
    if (!initialView) els.shardStatus.textContent = '';
    els.summary.textContent = isZh ? '正在检索报价…' : 'Searching rates…';

    try {
      const pool = await choosePool(criteria, forceAll);
      if (generation !== state.generation) return;

      const filtered = engine.filterRows(pool, criteria);

      state.activeRates = filtered;
      state.groups = engine.groupRows(engine.sortRows(filtered, els.sort.value, state.headerSort));
      state.rowById.clear();
      for (const row of filtered) {
        const id = identifyRow(row);
        state.rowById.set(id, row);
      }
      state.shownCount = state.pageSize;
      state.expandedGroups.clear();
      state.featuredView = initialView;
      state.initial = false;

      if (els.caiNotice) {
        els.caiNotice.classList.toggle('hidden', !criteria.podCodes.includes('CAI') && criteria.podRaw.toUpperCase() !== 'CAI');
      }

      const url = new URL(window.location.href);
      if (criteria.polRaw) url.searchParams.set('pol', criteria.polRaw); else url.searchParams.delete('pol');
      if (criteria.podRaw) url.searchParams.set('pod', criteria.podRaw); else url.searchParams.delete('pod');
      if (criteria.carrier) url.searchParams.set('carrier', criteria.carrier); else url.searchParams.delete('carrier');
      if (criteria.flightType) url.searchParams.set('flight', criteria.flightType); else url.searchParams.delete('flight');
      if (els.sort.value !== 'default') url.searchParams.set('sort', els.sort.value); else url.searchParams.delete('sort');
      if (criteria.maxPrice !== '') url.searchParams.set('max', criteria.maxPrice); else url.searchParams.delete('max');
      if (state.headerSort) {
        url.searchParams.set('hsort', state.headerSort.key);
        url.searchParams.set('hdir', state.headerSort.direction);
      } else {
        url.searchParams.delete('hsort');
        url.searchParams.delete('hdir');
      }
      window.history.replaceState({}, '', url.toString());
      renderResults();
    } catch {
      if (generation !== state.generation) return;
      els.summary.textContent = isZh
        ? '暂时无法检索全量报价，请点击“重试加载”；已显示的旧结果未被当作完整结果。'
        : 'Full rates are temporarily unavailable. Click Retry; previous results are not treated as complete.';
      els.retryBtn.classList.remove('hidden');
    } finally {
      if (generation === state.generation) state.loading = false;
    }
  }

  function updateSortHeaders() {
    document.querySelectorAll('button[data-sort]').forEach((button) => {
      const arrow = button.querySelector('.sort-arrow');
      const header = button.closest('th');
      if (!arrow || !header) return;
      const active = state.headerSort && state.headerSort.key === button.dataset.sort;
      arrow.textContent = active ? (state.headerSort.direction === 'desc' ? ' ↓' : ' ↑') : '';
      header.setAttribute('aria-sort', active ? (state.headerSort.direction === 'desc' ? 'descending' : 'ascending') : 'none');
    });
  }

  function persistHeaderSort() {
    const url = new URL(window.location.href);
    if (state.headerSort) {
      url.searchParams.set('hsort', state.headerSort.key);
      url.searchParams.set('hdir', state.headerSort.direction);
    } else {
      url.searchParams.delete('hsort');
      url.searchParams.delete('hdir');
    }
    window.history.replaceState({}, '', url.toString());
  }

  function identifyRow(row) {
    if (!row || typeof row !== 'object') return '';
    if (!state.rowIds.has(row)) state.rowIds.set(row, `r${++state.rowSequence}`);
    return state.rowIds.get(row);
  }

  function rowRouting(row) {
    return row.routing || row.via || (engine.isDirectRow(row)
      ? (isZh ? '直飞' : 'Direct')
      : (isZh ? '中转' : 'Transfer'));
  }

  // 常驻五档与参考站一致，不展示未提供的第六档。
  const visibleWeights = [45, 100, 300, 500, 1000];

  function rateLabel(row) {
    const weights = [100, 45, 300, 500, 1000];
    for (const weight of weights) {
      const price = engine.numericPrice(row[`p${weight}`]);
      if (price !== null) return `+${weight}kg ${fmtPrice(price)}/kg`;
    }
    return isZh ? '一单一议' : 'On Request';
  }

  function displayField(value) {
    if (value === undefined || value === null || String(value).trim() === '') return '—';
    return String(value).trim();
  }

  function quoteDetails(row) {
    const fields = [
      [isZh ? '航线' : 'Routing', row.routing || row.via],
      [isZh ? '班期' : 'Frequency', row.freq],
      [isZh ? '参考时效' : 'Transit', row.tt],
      [isZh ? '泡重比' : 'Ratio', row.ratio],
      [isZh ? '包装' : 'Package', row.pkg],
      [isZh ? '最低计费重' : 'Minimum Weight', row.min_weight],
      [isZh ? '有效期至' : 'Valid Until', row.valid_until],
      [isZh ? '报价更新' : 'Updated', row.updated],
      [isZh ? '技术经停' : 'Tech Stop', row.tech_stop],
      [isZh ? '服务说明' : 'Service', row.service],
      [isZh ? '货物/订舱要求' : 'Requirements', row.req_desc],
      [isZh ? '报价标签' : 'Label', row.label],
      [isZh ? '备注' : 'Remarks', row.remarks],
    ];
    return fields
      .map(([label, value]) => `${label}: ${displayField(value)}`)
      .join('\n');
  }

  function quoteText(row) {
    const weights = [...visibleWeights];
    const prices = weights
      .map((weight) => `+${weight}kg ${fmtPrice(row[`p${weight}`], Boolean(row.on_request))}`)
      .join(' | ');
    return `ONESTEP GLOBAL — Air Freight Reference Quote\n`
      + `${row.pol} -> ${row.pod} | ${row.carrier || '—'}\n`
      + `${prices}\n${quoteDetails(row)}\n`
      + `Subject to airline and booking confirmation. Final rate, capacity and transit time are not guaranteed until confirmed.`;
  }

  function priceCells(row, extraClass) {
    const onRequest = Boolean(row.on_request && !engine.hasPrice(row));
    return visibleWeights.map((weight) => `
      <td class="py-2.5 px-2.5 text-right tabular-nums ${weight === 100 ? 'font-extrabold text-[#0284c7] bg-sky-50/60' : ''} ${extraClass}">
        ${fmtPrice(row[`p${weight}`], onRequest)}
      </td>`).join('');
  }

  function detailMeta(row) {
    const items = [
      [isZh ? '航线' : 'Routing', row.routing || row.via],
      [isZh ? '班期' : 'Freq', row.freq],
      [isZh ? '参考时效' : 'Transit', row.tt],
      [isZh ? '最低计费重' : 'Min Weight', row.min_weight],
      [isZh ? '有效期至' : 'Valid Until', row.valid_until],
      [isZh ? '报价更新' : 'Updated', row.updated],
      [isZh ? '技术经停' : 'Tech Stop', row.tech_stop],
      [isZh ? '服务说明' : 'Service', row.service],
      [isZh ? '货物/订舱要求' : 'Requirements', row.req_desc],
      [isZh ? '报价标签' : 'Label', row.label],
      [isZh ? '备注' : 'Remarks', row.remarks],
    ];
    return `<dl class="rate-detail-meta">${items.map(([label, value]) => `
      <div><dt>${esc(label)}</dt><dd>${esc(displayField(value))}</dd></div>`).join('')}</dl>`;
  }

  function toggleButton(group, index, mobile) {
    const count = group.rows.length;
    const open = state.expandedGroups.has(group.key);
    const label = count === 1
      ? (open ? (isZh ? '收起详情' : 'Hide details') : (isZh ? '完整详情' : 'Full details'))
      : (open ? (isZh ? '收起报价' : 'Hide quotes') : (isZh ? `全部 ${count} 条报价` : `${count} quotes`));
    const detailId = `rate-detail-${mobile ? 'mobile' : 'desktop'}-${index}`;
    return `<button type="button" data-toggle-group="${index}" data-mobile="${mobile ? 'true' : 'false'}"
      aria-expanded="${open}" aria-controls="${detailId}"
      class="rate-toggle ${mobile ? 'rate-toggle-mobile' : ''}" title="${isZh ? '展开或收起全部比重与备注' : 'Show or hide all ratios and remarks'}">
      <span class="rate-chevron" aria-hidden="true">${open ? '▾' : '▸'}</span>
      <span>${label}</span>
    </button>`;
  }

  function rowActions(row) {
    const id = identifyRow(row);
    return `<div class="rate-row-actions">
      <button type="button" data-quote-id="${id}" class="rate-quote-btn">${isZh ? '询价' : 'Quote'}</button>
      <button type="button" data-copy-id="${id}" class="rate-copy-btn" title="${isZh ? '复制此条完整报价' : 'Copy this exact quote'}">${isZh ? '复制' : 'Copy'}</button>
    </div>`;
  }

  function variantTable(group, mobile = false) {
    return `<div class="rate-variant-list">${group.rows.map((row) => `
      <div class="rate-variant-row">
        <div class="rate-variant-main">
          <div><strong>${esc(row.ratio || '—')}</strong> · ${esc(row.pkg || '—')}</div>
          <div class="rate-variant-prices">${visibleWeights
            .map((weight) => `<span><b>+${weight}kg</b> ${fmtPrice(row[`p${weight}`], Boolean(row.on_request))}</span>`).join('')}</div>
          ${detailMeta(row)}
          ${mobile ? `<div class="rate-variant-mobile-actions">${rowActions(row)}</div>` : ''}
        </div>
        ${mobile ? '' : rowActions(row)}
      </div>`).join('')}</div>`;
  }

  function renderResults() {
    const groups = state.groups;
    const slice = groups.slice(0, state.shownCount);
    const loadedRowCount = slice.reduce((sum, group) => sum + group.rows.length, 0);

    els.summary.textContent = state.featuredView
      ? (isZh
        ? `精选 ${state.activeRates.length} 条报价、${groups.length} 个方案；输入港口可检索全部记录`
        : `${state.activeRates.length} featured records in ${groups.length} plans; enter a port to search all records`)
      : (isZh
        ? `匹配 ${state.activeRates.length.toLocaleString()} 条原始报价 · ${groups.length.toLocaleString()} 个航线方案；当前加载 ${slice.length} 组 / ${loadedRowCount} 条报价`
        : `${state.activeRates.length.toLocaleString()} rate records · ${groups.length.toLocaleString()} routing plans; loaded ${slice.length} groups / ${loadedRowCount} quotes`);

    if (!slice.length) {
      const emptyMessage = isZh
        ? '未找到匹配报价，请尝试清空筛选、使用城市名或联系业务团队定制报价。'
        : 'No matching rate records. Reset filters, try a city name, or request a custom quote.';
      els.tbody.innerHTML = `<tr><td colspan="13" class="py-12 text-center text-slate-500">${emptyMessage}</td></tr>`;
      els.cards.innerHTML = `<div class="p-6 text-center bg-white rounded-xl border border-slate-200 text-sm text-slate-500">${emptyMessage}</div>`;
      els.pager.classList.add('hidden');
      return;
    }

    els.tbody.innerHTML = slice.map((group, index) => {
      const row = group.lead;
      const open = state.expandedGroups.has(group.key);
      return `
      <tr class="rate-group-row hover:bg-[#f4f9fe] transition-colors">
        <td class="py-3 px-3 font-extrabold text-[#071a33]">${esc(row.pol)}${toggleButton(group, index, false)}</td>
        <td class="py-3 px-3 font-extrabold text-[#071a33]">${esc(row.pod)}</td>
        <td class="py-3 px-3 font-bold text-[#0284c7]">${esc(row.carrier)}</td>
        <td class="py-3 px-3 text-slate-600">${esc(rowRouting(row))}</td>
        <td class="py-3 px-3 text-slate-600">${esc(row.tt || '—')}</td>
        <td class="py-3 px-3 text-slate-600">${esc(row.freq || '—')}</td>
        <td class="py-3 px-3 text-slate-600">${esc(row.ratio || '—')} · ${esc(row.pkg || '—')}${group.rows.length > 1 ? `<span class="block text-[10px] text-sky-700">${isZh ? `含 ${group.rows.length} 条比重/有效期报价` : `${group.rows.length} ratio/validity records`}</span>` : ''}</td>
        ${priceCells(row)}
        <td class="py-3 px-3 text-right">${rowActions(row)}</td>
      </tr>
      <tr id="rate-detail-desktop-${index}" data-group-detail="${index}" class="rate-detail-row ${open ? '' : 'hidden'}">
        <td colspan="13" class="p-0"><div class="rate-detail-shell">
          <div class="rate-detail-title">${esc(row.pol)} → ${esc(row.pod)} · ${esc(row.carrier)} · ${esc(rowRouting(row))}</div>
          ${variantTable(group, false)}
        </div></td>
      </tr>`;
    }).join('');

    els.cards.innerHTML = slice.map((group, index) => {
      const row = group.lead;
      const open = state.expandedGroups.has(group.key);
      const prices = [45, 100, 300, 500, 1000]
        .map((weight) => `
        <div class="bg-slate-50 rounded-lg py-1.5 ${weight === 100 ? '!bg-sky-50' : ''}">
          <div class="text-slate-400">+${weight}</div>
          <div class="font-bold tabular-nums ${weight === 100 ? 'text-[#0284c7]' : ''}">${fmtPrice(row[`p${weight}`], row.on_request && !engine.hasPrice(row))}</div>
        </div>`).join('');
      return `
      <div class="rate-mobile-group bg-white rounded-xl border border-[#cfe2f5] p-4 shadow-2xs">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="text-base font-extrabold text-[#071a33]">${esc(row.pol)} → ${esc(row.pod)} <span class="text-[#0284c7] ml-1">${esc(row.carrier)}</span></div>
            <div class="text-xs text-slate-500 mt-0.5">${esc(row.tt || '—')} · ${esc(row.ratio || '—')} · ${esc(row.pkg || '—')}</div>
          </div>
          ${rowActions(row)}
        </div>
        <div class="mt-3 grid grid-cols-3 gap-1.5 text-center text-[11px] rates-mobile-prices">${prices}</div>
        <div class="mt-2 flex items-center justify-between gap-2">
          ${toggleButton(group, index, true)}
          <span class="text-[10px] text-slate-400">${esc(rowRouting(row))}</span>
        </div>
        <div id="rate-detail-mobile-${index}" data-group-detail="${index}" class="${open ? '' : 'hidden'}">${variantTable(group, true)}</div>
      </div>`;
    }).join('');

    els.pager.classList.toggle('hidden', slice.length >= groups.length);
    const loadButton = document.getElementById('btn-load-more');
    if (loadButton) {
      const remaining = groups.length - slice.length;
      loadButton.textContent = isZh ? `加载更多方案（剩余 ${remaining.toLocaleString()}）` : `Load more plans (${remaining.toLocaleString()} remaining)`;
    }
    updateSortHeaders();
  }

  function setModalStatus(message, tone) {
    if (!els.modalStatus) return;
    els.modalStatus.textContent = message;
    els.modalStatus.className = 'text-xs font-semibold' + (tone === 'success'
      ? ' text-emerald-600'
      : tone === 'error'
        ? ' text-rose-600'
        : tone === 'pending' ? ' text-sky-600' : ' text-slate-500');
  }

  async function copyText(text) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(textarea);
      textarea.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch { copied = false; }
      textarea.remove();
      return copied;
    }
  }

  async function copyQuote(row, button) {
    if (!row) return;
    const copied = await copyText(quoteText(row));
    if (button) {
      const original = button.textContent;
      button.textContent = copied ? (isZh ? '已复制' : 'Copied') : (isZh ? '复制失败' : 'Copy failed');
      window.setTimeout(() => { button.textContent = original; }, 2200);
    }
    if (!copied) {
      els.shardStatus.textContent = isZh
        ? '浏览器未允许复制，请打开该条询价后使用邮件发送完整报价。'
        : 'Copy was blocked. Open this quote and use Email for the full details.';
    } else {
      els.shardStatus.textContent = isZh ? '已复制该条完整报价（含备注与有效期）' : 'Full quote copied (including remarks and validity)';
    }
  }

  function updateMailto(row) {
    if (!row || !els.modalMailto) return;
    const formData = new FormData(els.modalForm);
    const requirement = [
      `${isZh ? '重量' : 'Weight'}: ${String(formData.get('weight') || '').trim() || '—'}`,
      `${isZh ? '货物' : 'Cargo'}: ${String(formData.get('cargo') || '').trim() || '—'}`,
      `${isZh ? '补充说明' : 'Notes'}: ${String(formData.get('message') || '').trim() || '—'}`,
    ].join('\n');
    const subject = encodeURIComponent(`Air Freight Quote: ${row.pol} -> ${row.pod} (${row.carrier})`);
    const body = encodeURIComponent(`Hello ONESTEP GLOBAL team,\n\nPlease confirm schedule and final availability for this exact rate:\n\n${quoteText(row)}\n\n${requirement}\n`);
    els.modalMailto.href = `mailto:manager@onestepgsc.com?subject=${subject}&body=${body}`;
  }

  function openModal(row, trigger) {
    if (!row || !els.modal) return;
    state.modalSession += 1;
    state.selectedRow = row;
    state.lastFocused = trigger || document.activeElement;
    const summary = `${row.pol} → ${row.pod} · ${row.carrier || '—'} · ${rateLabel(row)} · ${isZh ? '泡重比' : 'Ratio'} ${row.ratio || '—'}`;
    els.modalBadge.textContent = summary;
    const preview = document.getElementById('modal-quote-preview');
    if (preview) preview.textContent = quoteText(row);
    updateMailto(row);
    setModalStatus('', 'neutral');
    if (els.modalSubmit) els.modalSubmit.disabled = false;
    els.modal.classList.remove('hidden');
    document.body.classList.add('rates-modal-open');
    window.setTimeout(() => els.modalForm?.querySelector('input[name="name"]')?.focus(), 30);
  }

  function closeModal() {
    if (!els.modal || els.modal.classList.contains('hidden')) return;
    state.modalSession += 1;
    els.modal.classList.add('hidden');
    document.body.classList.remove('rates-modal-open');
    const target = state.lastFocused;
    if (target && typeof target.focus === 'function' && document.contains(target)) target.focus();
  }

  function handleModalTab(event) {
    if (event.key !== 'Tab' || !els.modal || els.modal.classList.contains('hidden')) return;
    const focusables = [...els.modal.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]')]
      .filter((element) => element.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function resetFilters() {
    els.pol.value = '';
    els.pod.value = '';
    els.carrier.value = '';
    els.flightType.value = '';
    els.maxPrice.value = '';
    els.sort.value = 'default';
    state.headerSort = null;
    state.pendingCarrier = '';
    state.initial = true;
    runFilter(false);
  }

  if (els.retryBtn) {
    els.retryBtn.addEventListener('click', async () => {
      if (!state.metadataLoaded) {
        await runFilter(false);
      } else {
        await runFilter(true);
      }
    });
  }
  if (els.search) els.search.addEventListener('click', () => runFilter(true));
  if (els.reset) els.reset.addEventListener('click', resetFilters);
  if (els.swap) els.swap.addEventListener('click', () => {
    const origin = els.pol.value;
    els.pol.value = els.pod.value;
    els.pod.value = origin;
    runFilter(true);
  });
  if (els.moreBtn && els.morePanel) {
    els.moreBtn.addEventListener('click', () => els.morePanel.classList.toggle('hidden'));
  }
  if (els.loadMore) {
    els.loadMore.addEventListener('click', () => {
      state.shownCount += state.pageSize;
      renderResults();
    });
  }
  [els.carrier, els.flightType, els.sort].forEach((element) => {
    if (!element) return;
    element.addEventListener('change', () => {
      state.headerSort = null;
      runFilter(true);
    });
  });
  els.maxPrice?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') runFilter(true);
  });
  [els.pol, els.pod].forEach((element) => element?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') runFilter(true);
  }));

  document.querySelectorAll('button[data-sort]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.sort;
      if (state.headerSort?.key === key) {
        state.headerSort.direction = state.headerSort.direction === 'asc' ? 'desc' : 'asc';
      } else {
        state.headerSort = { key, direction: 'asc' };
      }
      state.activeRates = engine.sortRows(state.activeRates, els.sort.value, state.headerSort);
      state.groups = engine.groupRows(state.activeRates);
      state.shownCount = state.pageSize;
      persistHeaderSort();
      renderResults();
    });
  });

  document.addEventListener('click', (event) => {
    const quoteButton = event.target.closest('[data-quote-id]');
    if (quoteButton && root.contains(quoteButton)) {
      openModal(state.rowById.get(quoteButton.dataset.quoteId), quoteButton);
      return;
    }
    const copyButton = event.target.closest('[data-copy-id]');
    if (copyButton && root.contains(copyButton)) {
      copyQuote(state.rowById.get(copyButton.dataset.copyId), copyButton);
      return;
    }
    const toggle = event.target.closest('[data-toggle-group]');
    if (toggle && root.contains(toggle)) {
      const index = Number(toggle.dataset.toggleGroup);
      const group = state.groups[index];
      if (!group) return;
      if (state.expandedGroups.has(group.key)) state.expandedGroups.delete(group.key);
      else state.expandedGroups.add(group.key);
      const wasMobile = toggle.dataset.mobile === 'true';
      renderResults();
      const replacement = root.querySelector(`[data-toggle-group="${index}"][data-mobile="${wasMobile}"]`);
      replacement?.focus();
      return;
    }
    const pill = event.target.closest('[data-quick-pol]');
    if (!pill) return;
    els.pol.value = pill.dataset.quickPol || '';
    els.pod.value = pill.dataset.quickPod || '';
    runFilter(true);
  });

  els.modalClose?.addEventListener('click', closeModal);
  els.modal?.addEventListener('click', (event) => {
    if (event.target === els.modal) closeModal();
  });
  els.modalForm?.addEventListener('input', (event) => {
    if (event.target?.id === 'inquiry-contact') event.target.setCustomValidity('');
    if (state.selectedRow) updateMailto(state.selectedRow);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeModal();
    handleModalTab(event);
  });

  els.modalCopy?.addEventListener('click', async () => {
    if (!state.selectedRow) return;
    const copied = await copyText(quoteText(state.selectedRow));
    setModalStatus(
      copied
        ? (isZh ? '已复制该条完整报价（含全部价格、备注和有效期）' : 'Full quote copied, including prices, remarks and validity')
        : (isZh ? '浏览器未允许复制，请使用邮件发送完整报价。' : 'Copy was blocked. Please use Email for the full quote.'),
      copied ? 'success' : 'error'
    );
  });

  els.modalForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (els.modalSubmit?.disabled) return;
    const formData = new FormData(els.modalForm);
    const row = state.selectedRow || {};
    const contact = String(formData.get('contact') || '').trim();
    const emailLike = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);
    const phoneLike = /^[+()\-\s.\d]{6,}$/.test(contact) && (contact.match(/\d/g) || []).length >= 6;
    const contactInput = document.getElementById('inquiry-contact');
    if (!emailLike && !phoneLike) {
      contactInput?.setCustomValidity(isZh ? '请输入有效邮箱，或至少 6 位数字的联系电话。' : 'Enter a valid email or a phone number with at least 6 digits.');
      contactInput?.reportValidity();
      return;
    }
    contactInput?.setCustomValidity('');
    const payload = {
      name: String(formData.get('name') || '').trim(),
      company: String(formData.get('company') || '').trim(),
      email: contact.includes('@') ? contact : '',
      contact,
      route: row.pol && row.pod ? `${row.pol}-${row.pod}` : '',
      pol: row.pol || '',
      pod: row.pod || '',
      carrier: row.carrier || '',
      ratio: row.ratio || '',
      pkg: row.pkg || '',
      routing: rowRouting(row),
      flight_type: row.service || '',
      freq: row.freq || '',
      transit_time: row.tt || '',
      min_weight: row.min_weight || '',
      valid_until: row.valid_until || '',
      updated: row.updated || '',
      remarks: row.remarks || '',
      rate_details: quoteText(row),
      prices: Object.fromEntries(visibleWeights.map((weight) => [`p${weight}`, row[`p${weight}`] ?? null])),
      weight: String(formData.get('weight') || '').trim(),
      cargo: String(formData.get('cargo') || '').trim(),
      message: String(formData.get('message') || '').trim(),
      source: 'onestepgsc.com/rates',
    };

    els.modalSubmit.disabled = true;
    els.modalStatus.textContent = isZh ? '正在提交…' : 'Submitting…';
    els.modalStatus.className = 'text-xs font-semibold text-sky-600';
    const session = state.modalSession;
    const isCurrentSession = () => session === state.modalSession
      && els.modal && !els.modal.classList.contains('hidden');
    let response = null;
    try {
      const result = await window.OnestepApi.postLead(payload, { timeoutMs: 20000 });
      response = result.response;
      const { data } = result;
      const confirmed = response?.ok && data && (data.ok === true || data.success === true);
      if (!confirmed) throw new Error(data?.error || ('HTTP ' + (response?.status || 'network')));
      if (!isCurrentSession()) return;
      els.modalStatus.textContent = isZh
        ? '询价已提交，业务团队会在工作时间联系您。'
        : 'Inquiry submitted. Our team will contact you during business hours.';
      els.modalStatus.className = 'text-xs font-semibold text-emerald-600';
      els.modalForm.reset();
      updateMailto(row);
    } catch (error) {
      if (!isCurrentSession()) return;
      const uncertain = window.OnestepApi.isUncertainLeadFailure(error, response);
      els.modalStatus.textContent = uncertain
        ? (isZh
          ? '提交结果未确认，服务器可能已收到。请勿重复提交；请改用邮件或复制报价，并注明提交时间。'
          : 'Submission is unconfirmed; the server may have received it. Do not resend. Use Email or Copy Quote and note the submission time.')
        : (isZh
          ? '在线提交未获受理，请点击“邮件发送”或“复制报价文本”。'
          : 'Submission was not accepted. Please use Email or Copy Quote.');
      els.modalStatus.className = 'text-xs font-semibold text-rose-600';
    } finally {
      if (isCurrentSession()) els.modalSubmit.disabled = false;
    }
  });

  setupAutocomplete(els.pol, els.ddPol);
  setupAutocomplete(els.pod, els.ddPod);

  const surcharges = document.getElementById('rates-surcharges');
  const surchargesLabel = document.getElementById('rates-surcharges-label');
  surcharges?.addEventListener('toggle', () => {
    if (!surchargesLabel) return;
    surchargesLabel.textContent = surcharges.open
      ? (isZh ? '运价包含项与起运港本地费用参考（点击收起）' : 'What’s Included & Origin Local Charges (Click to collapse)')
      : (isZh ? '运价包含项与起运港本地费用参考（点击展开）' : 'What’s Included & Origin Local Charges (Click to expand)');
  });

  // URL 中的查询条件在元数据就绪后回填，并自动执行一次完整检索。
  const params = new URLSearchParams(window.location.search);
  if (params.get('pol')) els.pol.value = params.get('pol');
  if (params.get('pod')) els.pod.value = params.get('pod');
  if (params.get('carrier')) state.pendingCarrier = params.get('carrier');
  if (state.pendingCarrier && els.carrier.options.length > 1) els.carrier.value = state.pendingCarrier;
  if (params.get('flight')) els.flightType.value = params.get('flight');
  if (params.get('sort')) els.sort.value = params.get('sort');
  if (params.get('max')) els.maxPrice.value = params.get('max');
  const headerSortKeys = new Set(['pol', 'pod', 'carrier', 'p45', 'p100', 'p300', 'p500', 'p1000']);
  if (headerSortKeys.has(params.get('hsort'))) {
    state.headerSort = {
      key: params.get('hsort'),
      direction: params.get('hdir') === 'desc' ? 'desc' : 'asc',
    };
  }
  const hasInitialFilters = Boolean(els.pol.value || els.pod.value || state.pendingCarrier || els.flightType.value || els.maxPrice.value);
  if (hasInitialFilters) state.initial = false;
  scheduleFullRates();
  runFilter(hasInitialFilters);
})();
