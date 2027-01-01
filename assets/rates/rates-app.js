/* ============================================================
   ONESTEP GLOBAL — Rates App v6
   Smart fuzzy search + dropdown match + mobile 5-layer cards
   + price lock + URL sync + debounce + keyboard + skeleton
   + analytics + back-to-top + sticky inquiry + bottom sheet
   + data-driven stats / popular routes / hubs
   + one-tap mail & contactChannel contact (no forced forms)
   ============================================================ */
(function () {
  'use strict';

  var root = document.getElementById('rates-native-root');
  if (root) root.classList.remove('no-js');
  var isZh = !!(root && root.getAttribute('data-lang') === 'zh');
  function L(en, zh) { return isZh ? zh : en; }
  function fixCityText(text) {
    return String(text || '')
      .replace(/\bBelgrad\b/g, 'Belgrade')
      .replace(/\bLarnarca\b/g, 'Larnaca')
      .replace(/\bVenezia\b/g, 'Venice')
      .replace(/\bMalm[öo]\b/gi, 'Malmo');
  }
  function cityLabel(info) {
    if (!info) return '';
    return fixCityText((isZh && info.city_cn) ? info.city_cn : (info.city || ''));
  }
  function carrierLabel(info, code) {
    if (!info) return code || '';
    var cn = info.name_cn || '';
    if (isZh && cn && cn !== code) return cn;
    return (info.name && info.name !== code) ? info.name : (cn || code || '');
  }

  var CONTACT = { email: 'manager@onestepgsc.com' };
  
  var els = {
    body: document.getElementById('rates-body'),
    cardsView: document.getElementById('cards-view'),
    title: document.getElementById('title-text'),
    count: document.getElementById('result-count'),
    time: document.getElementById('update-time'),
    pol: document.getElementById('f-pol'),
    pod: document.getElementById('f-pod'),
    carrier: document.getElementById('f-carrier'),
    btnSearch: document.getElementById('btn-search'),
    btnReset: document.getElementById('btn-reset'),
    table: document.getElementById('rates-table'),
    modal: document.getElementById('inquiry-modal'),
    modalRoute: document.getElementById('modal-route'),
    modalClose: document.getElementById('modal-close'),
    contactCard: document.getElementById('contact-card'),
    fabContact: document.getElementById('fab-contact'),
    contactClose: document.getElementById('contact-close'),
    filtersContainer: document.getElementById('active-filters'),
    skeleton: document.getElementById('skeleton'),
    tableWrap: document.querySelector('.table-responsive'),
    backToTop: document.getElementById('back-to-top'),
    btnCta: document.getElementById('btn-cta-main'),
    ctacontactChannel: document.getElementById('cta-contactChannel'),
    stickyInquire: document.getElementById('sticky-inquire'),
    stickyInquireBtn: document.getElementById('sticky-inquire-btn'),
    stickycontactChannel: document.getElementById('sticky-inquire-wa'),
    footerInquire: document.getElementById('footer-inquire'),
    heroCard: document.getElementById('hero-card'),
    searchPopular: document.getElementById('search-popular'),
    statRoutes: document.getElementById('stat-routes'),
    statAirports: document.getElementById('stat-airports'),
    statCarriers: document.getElementById('stat-carriers'),
    statHubs: document.getElementById('stat-hubs'),
    statHubsLabel: document.getElementById('stat-hubs-label'),
    footerHubs: document.getElementById('footer-hubs'),
    whyHubsText: document.getElementById('why-hubs-text'),
    formcontactChannel: document.getElementById('form-contactChannel'),
    formCopy: document.getElementById('form-copy'),
    year: document.getElementById('year')
  };

  var DATA = null;
  var RATES = [];
  var AIRPORTS = {};
  var CARRIERS = {};
  var currentSort = { key: null, dir: 1 };
  var debounceTimer = null;
  var ANALYTICS_URL = ''; /* set to https://<worker>.workers.dev/api/track after deploy */
  var activeDropdown = null;
  var TIERS = ['45', '100', '300', '500', '1000'];
  var STALE = false; /* true when the fallback file was served */

  /* ---------- Data loading ---------- */
  /* ===== 爆仓提示横幅：常驻显示（非轮播），可关闭，关闭后 5 小时重现。
     是否显示由后端 meta.capacity_banner 控制（config.json data_policy 开关），
     策略恢复后无需改前端，横幅自动消失。 ===== */
  /* 官网不展示上游开屏广告。 */

  /* 手机/桌面可见页数不同：跨断点缩放时重算卡片。
     陷阱（20261117a）：iOS Safari 下滑时地址栏收起/展开也会触发 resize，
     但只有高度变——若无条件重渲染，数字会重播计数动画、背景图重建闪烁。
     因此只在宽度真正变化（跨断点）时才重算卡片。 */
  var _heroRsz = null, _heroW = window.innerWidth;
  window.addEventListener('resize', function () {
    if (window.innerWidth === _heroW) return; /* 仅高度变：地址栏收放，忽略 */
    clearTimeout(_heroRsz);
    _heroRsz = setTimeout(function () {
      if (window.innerWidth === _heroW) return;
      _heroW = window.innerWidth;
      HERO_SIG = '';
      renderHeroCard();
    }, 220);
  });

  function initCapacityBanner(data) {
    var bar = document.getElementById('cap-banner');
    if (!bar) return;
    var meta = (data && data.meta) || {};
    if (!meta.capacity_banner) return;
    var KEY = 'os_cap_banner_until';
    try {
      var until = parseInt(localStorage.getItem(KEY) || '0', 10);
      if (Date.now() < until) return;
    } catch (e) {}
    bar.hidden = false;
    var btn = document.getElementById('cap-close');
    if (btn) {
      btn.addEventListener('click', function () {
        bar.hidden = true;
        try {
          localStorage.setItem(KEY, String(Date.now() + 5 * 3600 * 1000));
        } catch (e) {}
      });
    }
  }

  /* ===== 顶部提醒横幅：静态文字 · 8s 首现 · 停留 10s · 90-150s 随机重现 · 可关闭（当天不再出现） ===== */
  function loadRates() {
    if (!els.body || els.body.children.length === 0) showSkeleton(true);
    var loadSegment = function (segment) {
      var staticUrl = '/data/rates/' + segment + '.json';
      if (window.OnestepApi && window.OnestepApi.getRateData) {
        return window.OnestepApi.getRateData(segment, {
          staticUrl: staticUrl,
          staticFirst: true,
          backgroundRefresh: false
        });
      }
      return fetch(staticUrl, { headers: { Accept: 'application/json' } })
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + staticUrl);
          return r.json();
        });
    };
    var done = function (data, stale) {
      DATA = data || {};
      RATES = normalizeRates(Array.isArray(data.rates) ? data.rates : []);
      AIRPORTS = data.airports || {};
      CARRIERS = data.carriers || {};
      STALE = !!stale;
      _liveCodes = {};
      renderTime(data.updated_at);
      renderStats();
      renderHeroCard();
      renderSearchPopular();
      renderFooterHubs();
      initDropdowns();
      restoreFromURL();
      render(defaultView());
      showSkeleton(false);
      var readyRoot = document.getElementById('rates-native-root');
      if (readyRoot) readyRoot.classList.add('ready');
      if (STALE) markStale();
      initCapacityBanner(data);
      renderCharterStrip();
      Analytics.pageview();
    };
    var showLoadError = function () {
      renderTime('');
      var title = document.getElementById('title-text');
      if (title) title.textContent = L('Live rates temporarily unavailable', '暂时无法获取运价');
      var contactHref = isZh ? '/zh/contact/' : '/contact/';
      var errCard = '<h5>' + L('Unable to load rates', '暂时无法获取运价') + '</h5><p>' +
        L('Please contact us directly for current quotations.', '请直接联系我们获取最新报价。') +
        '</p><a class="empty-btn primary" href="' + contactHref + '">' + L('Contact ONESTEP', '联系壹程') + '</a>';
      if (els.body) els.body.innerHTML = '<tr><td colspan="14" class="empty-state">' + errCard + '</td></tr>';
      if (els.cardsView) els.cardsView.innerHTML = '<div class="empty-state">' + errCard + '</div>';
      showSkeleton(false);
      var errorRoot = document.getElementById('rates-native-root');
      if (errorRoot) errorRoot.classList.add('ready');
    };
    var startFull = function () {
      if (_fullPromise) return;
      var hasActiveQuery = !!((els.pol && els.pol.value.trim()) || (els.pod && els.pod.value.trim()) || (els.carrier && els.carrier.value.trim()) || afActiveCount());
      if (hasActiveQuery) showSkeleton(true);
      _fullPromise = loadSegment('rates')
        .then(function (full) {
          if (!full || !Array.isArray(full.rates)) throw new Error('Invalid full rates payload');
          DATA = full;
          RATES = normalizeRates(full.rates);
          AIRPORTS = full.airports || AIRPORTS;
          CARRIERS = full.carriers || CARRIERS;
          _liveCodes = {};
          _fullReady = true;
          renderTime(full.updated_at);
          renderStats();
          renderHeroCard();
          renderSearchPopular();
          renderFooterHubs();
          initCapacityBanner(full);
          renderCharterStrip();
          showSkeleton(false);
          if ((els.pol && els.pol.value.trim()) || (els.pod && els.pod.value.trim()) || (els.carrier && els.carrier.value.trim()) || afActiveCount()) {
            doFilter();
          } else {
            render(defaultView());
          }
        })
        .catch(function (e) {
          console.warn('Full rates unavailable; core view remains:', e);
          _fullReady = true;
          showSkeleton(false);
        });
    };
    loadSegment('core')
      .then(function (core) {
        if (!core || !Array.isArray(core.rates) || !core.rates.length) throw new Error('Empty core payload');
        done(core, false);
        setTimeout(startFull, 1200);
        var kickFull = function () {
          ['pointerdown', 'focusin', 'scroll', 'touchstart'].forEach(function (ev) {
            document.removeEventListener(ev, kickFull);
          });
          startFull();
        };
        ['pointerdown', 'focusin', 'scroll', 'touchstart'].forEach(function (ev) {
          document.addEventListener(ev, kickFull, { passive: true });
        });
      })
      .catch(function (e) {
        console.warn('Core rates unavailable, trying full snapshot:', e);
        loadSegment('rates')
          .then(function (full) {
            if (!full || !Array.isArray(full.rates)) throw new Error('Invalid full rates payload');
            done(full, false);
            _fullReady = true;
          })
          .catch(function (e2) {
            console.error('All rate sources failed:', e2);
            showLoadError();
          });
      });
  }

  /* When the fallback file is served the prices may be out of date —
     flag it loudly so nobody books against stale numbers. */
  function markStale() {
    var badge = document.getElementById('update-badge');
    if (badge) {
      badge.classList.add('stale');
      badge.setAttribute('title', 'Live rate file unavailable — showing last known rates');
    }
    var warn = document.createElement('div');
    warn.className = 'stale-banner';
    warn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/></svg>' +
      '<span>Live rate file is temporarily unavailable &mdash; rates shown may be out of date. Please confirm before booking.</span>';
    var host = document.querySelector('.table-section .container');
    if (host && !host.querySelector('.stale-banner')) host.insertBefore(warn, host.children[2] || null);
  }

  function showSkeleton(on) {
    if (els.skeleton) els.skeleton.style.display = on ? 'flex' : 'none';
    if (els.tableWrap) els.tableWrap.style.opacity = on ? '0.25' : '1';
    if (els.cardsView) els.cardsView.style.opacity = on ? '0.25' : '1';
  }

  /* Show the update stamp exactly as the data file wrote it.
     The agent owns the timezone label, so we never re-interpret the value —
     a silent conversion would report a wrong time to the customer. */
  function renderTime(t) {
    if (!els.time) return;
    var s = (t === null || t === undefined || t === '') ? '' : String(t).trim();
    els.time.textContent = s || L('Updated time unavailable', '更新时间未知');
  }

  function renderStats() {
    if (!DATA) return;
    /* 两段式加载：核心包只含精选行，统计数字用构建时的全量口径（meta.stats），
       全量包加载后数值与实时计算一致 */
    var ms = (DATA.meta && DATA.meta.stats) || null;
    var routeCount = ms ? ms.routes : RATES.length;
    var apCount = ms ? ms.airports : Object.keys(AIRPORTS).length;
    var carrCount = ms ? ms.carriers : Object.keys(CARRIERS).length;
    var hubSet = {};
    for (var i = 0; i < RATES.length; i++) if (RATES[i] && RATES[i].pol) hubSet[RATES[i].pol] = true;
    var hubCount = ms ? ms.hubs : Object.keys(hubSet).length;

    if (els.statRoutes) els.statRoutes.textContent = Number(routeCount).toLocaleString('en-US');
    if (els.statAirports) els.statAirports.textContent = Number(apCount).toLocaleString('en-US');
    if (els.statCarriers) els.statCarriers.textContent = Number(carrCount).toLocaleString('en-US');
    if (els.statHubs) els.statHubs.textContent = Number(hubCount).toLocaleString('en-US');
    if (els.statHubsLabel) els.statHubsLabel.textContent = L('China Origin Gateways', '中国起运口岸');
    if (els.whyHubsText) {
      els.whyHubsText.textContent = isZh
        ? ('覆盖中国 ' + hubCount + ' 个起运口岸，可结合货物分布与航线情况安排卡车转运。')
        : (hubCount + ' origin gateways across China — review trucking options by cargo location.');
    }
    if (els.count && isFeaturedView()) {
      els.count.textContent = featuredCountText(Math.min(30, RATES.length), ms, routeCount);
    }
  }

  function featuredCountText(shownN, ms, totalRaw) {
    var totalNum = Number(totalRaw || 0);
    var totalTxt = totalNum.toLocaleString('en-US');
    var onReqNum = (ms && ms.on_request != null && Number.isFinite(Number(ms.on_request))) ? Number(ms.on_request) : null;
    var pricedNum = (ms && ms.priced != null && Number.isFinite(Number(ms.priced)))
      ? Number(ms.priced)
      : (onReqNum !== null ? Math.max(0, totalNum - onReqNum) : null);
    if (pricedNum !== null && onReqNum !== null) {
      var pTxt = pricedNum.toLocaleString('en-US');
      var oTxt = onReqNum.toLocaleString('en-US');
      return isZh
        ? ('精选 ' + shownN + ' 条 · 清洗后公开库 ' + totalTxt + ' 条（有价 ' + pTxt + ' + 待询价 ' + oTxt + '）')
        : ('Showing ' + shownN + ' featured · ' + totalTxt + ' filtered records (' + pTxt + ' priced + ' + oTxt + ' on-request)');
    }
    return isZh
      ? ('精选 ' + shownN + ' 条 · 清洗后公开库 ' + totalTxt + ' 条（含待询价）')
      : ('Showing ' + shownN + ' featured · ' + totalTxt + ' filtered records (incl. on-request)');
  }

  /* 行上是否存在任一可解析价格（2026-12-01 用户口径：首页只挂有真实价格的
     航线——询价制（on_request）行价格全 null，不得出现在任何首页展示位）。
     全站统一用这一个判定，数据侧撤价后前端自动跟随，无需人工干预。 */
  function hasAnyPrice(r) {
    if (!r) return false;
    for (var t = 0; t < TIERS.length; t++) {
      var p = parseFloat(r['p' + TIERS[t]]);
      if (!isNaN(p)) return true;
    }
    return false;
  }

  /* ===== 数据规范化（2026-12-01 用户口径 v2，挂在 core/全量两个入口） =====
     1) 同航线(pol|pod|carrier|ratio) + 同类型(pkg) 只保留最新一条快照
        —— 采集管线会反复追加历史报价行，旧快照一律淘汰；
     2) 组合类型（如 Loose/Pallet）覆盖其成分类型（Loose / Pallet），
        成分行直接淘汰，避免同一航线并排三行价（如 PVG→BEG JU 案例）；
     3) 存活行若报价日期距今超过 STALE_DAYS 天 → 整行转询价（清价格 +
        on_request=true）：过期价不再展示，hasAnyPrice 随之失效，自动退出
        首页各展示位，featured 补位算法自动顶上，全程无人工干预。 */
  var STALE_DAYS = 14;
  var _UPD_MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
    JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  function parseUpdated(s) {
    var m = /^(\d{1,2})\/([A-Z]{3})\/(\d{4})$/.exec(String(s || '').toUpperCase());
    if (!m || !_UPD_MONTHS[m[2]]) return null;
    return new Date(+m[3], _UPD_MONTHS[m[2]] - 1, +m[1]).getTime();
  }
  function normalizeRates(rows) {
    if (!Array.isArray(rows) || !rows.length) return rows;
    var lanes = {}, order = [], i, j;
    for (i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r) continue;
      var k = (r.pol || '') + '|' + (r.pod || '') + '|' + (r.carrier || '') + '|' + (r.ratio || '');
      if (!lanes[k]) { lanes[k] = []; order.push(k); }
      lanes[k].push(r);
    }
    var PRICE_KEYS = ['p45', 'p100', 'p300', 'p500', 'p1000'];
    var now = Date.now();
    var out = [];
    for (i = 0; i < order.length; i++) {
      var grp = lanes[order[i]];
      /* -- 1) 每类型只留最新快照 -- */
      var byPkg = {}, pkgs = [];
      for (j = 0; j < grp.length; j++) {
        var g = grp[j];
        var pk = String(g.pkg || '');
        if (!byPkg.hasOwnProperty(pk)) { byPkg[pk] = g; pkgs.push(pk); }
        else if ((parseUpdated(g.updated) || 0) > (parseUpdated(byPkg[pk].updated) || 0)) byPkg[pk] = g;
      }
      /* -- 2) 组合类型覆盖成分类型 -- */
      var hasCombo = false;
      for (j = 0; j < pkgs.length; j++) if (pkgs[j].indexOf('/') > -1) { hasCombo = true; break; }
      for (j = 0; j < pkgs.length; j++) {
        var row = byPkg[pkgs[j]];
        if (hasCombo && pkgs[j].indexOf('/') < 0) {
          var covered = false;
          for (var q = 0; q < pkgs.length; q++) {
            if (pkgs[q].indexOf('/') < 0) continue;
            if (pkgs[q].split('/').indexOf(pkgs[j]) > -1) { covered = true; break; }
          }
          if (covered) continue; /* 成分行被组合价覆盖，淘汰 */
        }
        /* -- 3) 过期转询价 -- */
        var t = parseUpdated(row.updated);
        if (t && (now - t) > STALE_DAYS * 864e5) {
          row.on_request = true;
          for (var p = 0; p < PRICE_KEYS.length; p++) row[PRICE_KEYS[p]] = null;
        }
        out.push(row);
      }
    }
    return out;
  }

  /* Default landing view: the routes flagged `featured` in the data file.
     If no route is flagged, fall back to the full table so the page is
     never empty just because the agent forgot a flag. */
  /* 2026-12-01 用户口径：featured 里再过一道 hasAnyPrice——特价过期被撤价
     的航线（如 MU PVG→EZE 11-30 到期转询价）自动退出首页。 */
  /* 2026-12-01 用户批准：有价 featured 少于 5 条时，从全库有价航线算法补位
     （目的地热度降序、每目的地取 p45 最低一条），首页永不冷清；补位行不带
     BEST 徽标，仅占位展示。 */
  /* 2026-12-08 修复+口径：补位判定按「航线组」（pol|pod|carrier|routing，与
     render 的折叠键一致）计数，不再按行数——同航线多比重/多类型快照合法并存
     （normalize 只按 ratio 去重），23 行可能只折出 3 组，行数虚增令补位永不
     触发，首页 Featured 只剩 3 条（12-08 用户报障）。目标组数提到 10。 */
  var FEATURED_MIN = 10;
  function laneGroupKey(r) {
    return r.pol + '|' + r.pod + '|' + r.carrier + '|' + (r.routing || '');
  }
  function isFreshRow(r, maxDays) {
    var ref = parseUpdated(DATA && DATA.updated_at) || Date.now();
    var t = parseUpdated(r && r.updated);
    if (!t) return false;
    return (ref - t) <= (maxDays || 7) * 864e5;
  }
  function isCliffOrInverted(r) {
    var p45 = parseFloat(r && r.p45), p100 = parseFloat(r && r.p100),
        p300 = parseFloat(r && r.p300), p500 = parseFloat(r && r.p500),
        p1000 = parseFloat(r && r.p1000);
    if (!isNaN(p1000) && !isNaN(p500) && p1000 > p500) return true;
    if (!isNaN(p500) && !isNaN(p300) && p500 > p300) return true;
    if (!isNaN(p300) && !isNaN(p100) && p300 > p100) return true;
    if (!isNaN(p100) && !isNaN(p45) && (p100 > p45 || p45 > p100 * 1.5)) return true;
    var vals = [p45, p100, p300, p500, p1000].filter(function (n) { return !isNaN(n) && n > 0; });
    if (vals.length && Math.min.apply(null, vals) < 1.0) return true;
    return false;
  }
  function defaultView() {
    var fresh = RATES.filter(function (r) { return r && hasAnyPrice(r) && isFreshRow(r, 7) && !isCliffOrInverted(r); });
    var f = fresh.filter(function (r) { return r.featured; });
    if (f.length) {
      var seen = {}, seenSig = {}, dedupF = [], groups = 0;
      for (var i = 0; i < f.length; i++) {
        var sig0 = rowPriceSig(f[i]);
        if (sig0 && sig0 !== '-|-|-|-|-') {
          if (seenSig[sig0]) continue;
          seenSig[sig0] = true;
        }
        dedupF.push(f[i]);
        var k = laneGroupKey(f[i]);
        if (!seen[k]) { seen[k] = true; groups++; }
      }
      f = dedupF;
      if (groups < FEATURED_MIN) f = topUpFreshRoutes(f.slice(), fresh, f.length + (FEATURED_MIN - groups));
    } else if (fresh.length) {
      f = topUpFreshRoutes([], fresh, 12);
    }
    return f.length ? f : RATES.filter(function (r) { return hasAnyPrice(r) && isFreshRow(r, 7); });
  }
  function rowPriceSig(r) {
    if (!r) return '';
    return ['p45', 'p100', 'p300', 'p500', 'p1000'].map(function (k) {
      var n = parseFloat(r[k]);
      return (isFinite(n) && n > 0) ? n.toFixed(2) : '-';
    }).join('|');
  }
  function topUpFreshRoutes(picked, pool, want) {
    var seen = {}, seenSig = {}, i;
    for (i = 0; i < picked.length; i++) {
      seen[picked[i].pol + '>' + picked[i].pod] = true;
      var s0 = rowPriceSig(picked[i]);
      if (s0 && s0 !== '-|-|-|-|-') seenSig[s0] = true;
    }
    var hubs = ['PEK', 'PVG', 'CAN', 'SZX', 'HKG'];
    var buckets = hubs.map(function (h) { return pool.filter(function (r) { return r.pol === h; }); });
    var added = true, round = 0;
    while (picked.length < want && added) {
      added = false;
      for (var b = 0; b < buckets.length && picked.length < want; b++) {
        var bk = buckets[b];
        for (i = round; i < bk.length; i++) {
          var key = bk[i].pol + '>' + bk[i].pod;
          var sig = rowPriceSig(bk[i]);
          if (seen[key] || (sig && seenSig[sig])) continue;
          seen[key] = true;
          if (sig && sig !== '-|-|-|-|-') seenSig[sig] = true;
          picked.push(bk[i]);
          added = true;
          break;
        }
      }
      round++;
    }
    for (i = 0; i < pool.length && picked.length < want; i++) {
      var k2 = pool[i].pol + '>' + pool[i].pod;
      var sg2 = rowPriceSig(pool[i]);
      if (seen[k2] || (sg2 && seenSig[sg2])) continue;
      seen[k2] = true;
      if (sg2 && sg2 !== '-|-|-|-|-') seenSig[sg2] = true;
      picked.push(pool[i]);
    }
    /* 若去重同价后仍不足目标条数，再按 POL>POD 唯一性兜底补齐 */
    for (i = 0; i < pool.length && picked.length < want; i++) {
      var k3 = pool[i].pol + '>' + pool[i].pod;
      if (seen[k3]) continue;
      seen[k3] = true;
      picked.push(pool[i]);
    }
    return picked;
  }

  /* ---------- Popular routes (derived from the live rate table) ----------
     1. take routes flagged `featured: true` in rates.json (in file order)
     2. if fewer than `want`, top up algorithmically:
        rank destinations by how many routes serve them, then pick the
        cheapest route (p45) for each — always a route that really exists. */
  /* 算法补位（共用）：按目的地航线数降序，每个目的地取 p45 最低的一条，
     跳过已选 POL>POD；只从有价行里挑（2026-12-01 首页口径） */
  function topUpRoutes(picked, want) {
    var seen = {}, i, j;
    for (i = 0; i < picked.length; i++) seen[picked[i].pol + '>' + picked[i].pod] = true;
    var destCount = {}, destBest = {};
    for (i = 0; i < RATES.length; i++) {
      var x = RATES[i];
      if (!x || !x.pod || !hasAnyPrice(x)) continue;
      destCount[x.pod] = (destCount[x.pod] || 0) + 1;
      var price = parseFloat(x.p45);
      if (isNaN(price)) price = Infinity;
      if (!destBest[x.pod] || price < destBest[x.pod]._p) destBest[x.pod] = { r: x, _p: price };
    }
    var dests = Object.keys(destCount).sort(function (a, b) {
      if (destCount[b] !== destCount[a]) return destCount[b] - destCount[a];
      return a < b ? -1 : 1;
    });
    for (i = 0; i < dests.length && picked.length < want; i++) {
      var cand = destBest[dests[i]].r;
      var dup = false;
      for (j = 0; j < picked.length; j++) if (picked[j].pol === cand.pol && picked[j].pod === cand.pod) dup = true;
      if (dup) continue;
      picked.push(cand);
    }
    return picked;
  }

  function popularRoutes() {
    var want = 4;
    var picked = [], seen = {}, i;

    for (i = 0; i < RATES.length && picked.length < want; i++) {
      var r = RATES[i];
      if (!r || !r.featured || !hasAnyPrice(r)) continue;
      var key = r.pol + '>' + r.pod;
      if (seen[key]) continue;
      seen[key] = true;
      picked.push(r);
    }
    if (picked.length >= want) return picked;

    return topUpRoutes(picked, want);
  }

  /* ---------- Hero quick tags ---------- */
  /* 独家包机置顶横条：hero 区开门见山，点击直达筛选结果 */
  function renderCharterStrip() {
    var el = document.getElementById('charter-strip');
    if (!el) return;
    var c = null;
    /* 20261118d：优先用 meta.hero_card.charters[0]（构建时已按 priority 排序）。
       首屏核心包里只有精选包机行，扫 RATES 会漏掉 priority 更高的推广航线
       （实测 PVG-EZE priority=1 却被 D4 压住）；无 meta 时退回扫 RATES。 */
    var hc = ((typeof DATA !== 'undefined' && DATA && DATA.meta) || {}).hero_card || {};
    var charts = (hc.charters && hc.charters.length) ? hc.charters
               : (hc.charter ? [hc.charter] : []);
    /* 2026-12-01 用户口径：首页只挂有价格的推广航线——meta 里被撤价
       （price_from 缺失/非数值）的包机自动出局；候选全灭则横条整体隐藏。 */
    charts = charts.filter(function (d) {
      return d && !isNaN(parseFloat(d.price_from));
    });
    if (charts.length) {
      var d = charts[0];
      c = { pol: d.pol, pod: d.pod, label: d.label, tech_stop: d.tech_stop,
            valid_until: d.valid_until, priority: 0,
            price_lo: d.price_from, price_hi: d.price_to, tier_count: d.tiers };
    } else {
      var bestPri = 1e9;
      for (var i = 0; i < RATES.length; i++) {
        var x = RATES[i];
        if (x && x.charter && !x.on_request && hasAnyPrice(x)) {
          var pri = (typeof x.priority === 'number') ? x.priority : 99;
          if (pri < bestPri) { bestPri = pri; c = x; }
        }
      }
    }
    if (!c) { el.hidden = true; return; }
    var rg = charterRange(c);
    el.hidden = false;
    el.innerHTML =
      '<span class="cs-badge">' + esc(c.label || L('Exclusive Charter', '专属包机')) + '</span>' +
      '<span class="cs-route">' + esc(c.pol) + '<span class="cs-arrow">&rarr;</span>' + esc(c.pod) + '</span>' +
      '<span class="cs-price">$' + esc(rg.lo != null ? rg.lo : '\u2013') + ' \u2013 ' + esc(rg.hi != null ? rg.hi : '\u2013') + '/kg</span>' +
      '<span class="cs-sub">' + (rg.n || 7) + L(' density tiers', ' 个密度档位') +
      (c.tech_stop ? ' \u00b7 ' + esc(c.tech_stop) + L(' tech stop', ' 技术经停') : '') +
      (c.valid_until ? ' \u00b7 ' + L('Valid to ', '有效期至 ') + esc(fmtValidDate(c.valid_until)) : '') + '</span>' +
      '<span class="cs-cta">' + L('View rates →', '查看运价 →') + '</span>';
    el.onclick = function () {
      els.pol.value = c.pol;
      els.pod.value = c.pod;
      updateURL();
      doFilter();
      var t = document.getElementById('search');
      if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  }

  /* ---------- 首屏 hero 卡片（L1 包机 / L2 最优直飞 / L3 热门航线） ----------
     静态主卡 + 手动圆点，不做自动轮播（2026-11-16 用户决定）：
     轮播会让主推信息在 2/3 时间里消失，还会与开屏广告叠加成"连续被推内容"。
     两处轻动效：背景海报极慢 Ken Burns + 价格数字入场计数（均尊重 reduced-motion）。
     数据全部来自 meta.hero_card（构建时算好），前端不做业务判断。 */
  var HERO_PAGE = 0, HERO_SIG = '';

  /* L2/L3 背景轮换池（20261116o）：12 张空运题材（Pexels 免费商用，无大块品牌涂装）。
     包机卡固定用水塔底图，11/26 到期随卡一起下架。
     每会话随机：sessionStorage 记一个随机种子，同一会话内背景稳定不跳变、
     下次来访自动换一张（新鲜感与稳定性兼顾）；L2 与 L3 取不同索引避免同屏同图。
     隐私模式无 sessionStorage 时退化为每次渲染随机，可接受。 */
  /* 20261201：池内 12 张图从未入库（历史遗留引用，线上全部 404），
     清空数组止损——每次访问不再发 2-3 个死请求；补图后把文件名加回即可，
     heroBgSeed/取模机制原样保留。 */
  /* 20261208：补齐 4 张（pool_01-04，AI 生成深蓝调货运机场景，已裁水印、
     webp 26-73KB），图池复活；后续加图只需丢进 assets/hero/ 并在此续名。 */
  var HERO_BG_POOL = ['/assets/about/route_deck.webp', '/assets/about/cap_load_side.webp', '/assets/about/rte_wing1.webp', '/assets/about/rte_wing2.webp'];
  function heroBgSeed() {
    try {
      var sv = sessionStorage.getItem('os_hero_bg_seed');
      if (sv == null) { sv = String(Math.floor(Math.random() * 997)); sessionStorage.setItem('os_hero_bg_seed', sv); }
      return parseInt(sv, 10) || 0;
    } catch (e) { return Math.floor(Math.random() * 997); }
  }
  function heroPoolBg(off) {
    if (!HERO_BG_POOL.length) return '';
    return HERO_BG_POOL[(heroBgSeed() + off) % HERO_BG_POOL.length];
  }
  function heroMoney(v) {
    var n = Number(v);
    return (v == null || v === '' || isNaN(n) || n <= 0) ? '\u2013' : n.toFixed(2);
  }
  function heroMob() { return window.matchMedia('(max-width: 720px)').matches; }
  function heroPages(hc) {
    /* 严格从与表格同源的 defaultView()（≤7 天、无断崖、修复拼写）派生，优先 1:167 标准比重，杜绝卡表价格不一致 */
    var dv = defaultView().filter(function (r) { return r && hasAnyPrice(r) && isFreshRow(r, 7) && !isCliffOrInverted(r); });
    var stdDv = dv.filter(function (r) { return !r.ratio || r.ratio === '1:167'; });
    var pool = stdDv.length ? stdDv : (dv.length ? dv : RATES.filter(function (r) { return r && hasAnyPrice(r) && isFreshRow(r, 7) && !isCliffOrInverted(r); }));
    var pages = [];
    var charts = (hc && hc.charters && hc.charters.length) ? hc.charters
               : (hc && hc.charter ? [hc.charter] : []);
    charts.forEach(function (c) {
      if (c && parseFloat(c.price_from) > 0) pages.push({ level: 'charter', data: Object.assign({}, c, { pol_city: fixCityText(c.pol_city), pod_city: fixCityText(c.pod_city) }) });
    });
    if (pool.length) {
      var sorted = pool.slice().sort(function (a, b) {
        var pa = parseFloat(a.p100 || a.p45) || 999;
        var pb = parseFloat(b.p100 || b.p45) || 999;
        return pa - pb;
      });
      var b = sorted[0];
      var cInfo = CARRIERS[b.carrier] || {};
      var bTierPrice = parseFloat(b.p100 || b.p45);
      var bTierLbl = !isNaN(parseFloat(b.p100)) ? '+100kg' : '+45kg';
      var ssrHb = window.__ONESTEP_HERO_BEST__;
      if (ssrHb && Number(ssrHb.price) > 0 && (!ssrHb.snapshot_updated_at || ssrHb.snapshot_updated_at === (DATA && DATA.updated_at))) {
        pages.push({
          level: 'best',
          data: {
            pol: ssrHb.pol,
            pod: ssrHb.pod,
            pol_city: fixCityText(ssrHb.pol_city || ssrHb.pol),
            pod_city: fixCityText(ssrHb.pod_city || ssrHb.pod),
            carrier: ssrHb.carrier,
            carrier_name: ssrHb.carrier_name || ssrHb.carrier,
            service: ssrHb.service || '',
            price: Number(ssrHb.price),
            tier: ssrHb.tier || '+100kg',
            ratio: ssrHb.ratio || '1:167',
            tt: ssrHb.tt || '',
            freq: ssrHb.freq || '',
            updated: ssrHb.updated || ''
          }
        });
      } else {
        pages.push({
          level: 'best',
          data: {
            pol: b.pol,
            pod: b.pod,
            pol_city: cityLabel(AIRPORTS[b.pol]) || fixCityText((AIRPORTS[b.pol] || {}).city || b.pol),
            pod_city: cityLabel(AIRPORTS[b.pod]) || fixCityText((AIRPORTS[b.pod] || {}).city || b.pod),
            carrier: b.carrier,
            carrier_name: carrierLabel(cInfo, b.carrier),
            service: b.service || '',
            price: bTierPrice,
            tier: bTierLbl,
            ratio: b.ratio || '1:167',
            tt: b.tt || '',
            freq: b.freq || '',
            updated: b.updated || ''
          }
        });
      }
      if (!heroMob()) {
        var pop = [], seen = {};
        var hubs = ['PEK', 'PVG', 'CAN', 'SZX', 'HKG'];
        for (var h = 0; h < hubs.length && pop.length < 4; h++) {
          var cand = sorted.find(function (x) { return x.pol === hubs[h] && !seen[x.pol + '>' + x.pod]; });
          if (cand) {
            seen[cand.pol + '>' + cand.pod] = true;
            pop.push({
              pol: cand.pol,
              pod: cand.pod,
              pol_city: cityLabel(AIRPORTS[cand.pol]) || fixCityText((AIRPORTS[cand.pol] || {}).city || cand.pol),
              pod_city: cityLabel(AIRPORTS[cand.pod]) || fixCityText((AIRPORTS[cand.pod] || {}).city || cand.pod),
              carrier: cand.carrier,
              price: parseFloat(cand.p100 || cand.p45),
              tt: cand.tt || ''
            });
          }
        }
        if (pop.length) pages.push({ level: 'popular', data: pop });
      }
    }
    return pages;
  }
  function heroCountUp(el) {
    /* 2026-12-30 R3-P1-02：禁用从 0 爬升的计数动画，直接显示最终真实运价，避免中途低价闪烁 */
    var val = parseFloat(el.getAttribute('data-val'));
    if (isNaN(val)) return;
    el.textContent = heroMoney(val);
  }
  function heroFill(pol, pod, scroll) {
    els.pol.value = pol; els.pod.value = pod; els.carrier.value = '';
    doFilter(); updateURL();
    /* 推广价/多比重航线：进入后仅定位到组头行，不自动展开。
       统一口径（20261119 用户修正）：所有入口（首页卡/搜索/chips/URL 直达）
       默认都只显示最佳比重价，点击组头才展开完整档位 */
    var chHead = els.body.querySelector('tr[data-gkey^="' + pol + '|' + pod + '|"]');
    if (chHead && chHead.scrollIntoView) {
      chHead.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    var t = document.getElementById('search');
    if (scroll && t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function heroShow(idx) {
    var host = els.heroCard;
    if (!host) return;
    var pages = host.querySelectorAll('.hc-page');
    var dots = host.querySelectorAll('.hc-dot');
    if (!pages.length) return;
    HERO_PAGE = Math.max(0, Math.min(idx, pages.length - 1));
    for (var i = 0; i < pages.length; i++) {
      var on = i === HERO_PAGE;
      pages[i].classList[on ? 'add' : 'remove']('is-active');
      pages[i].setAttribute('aria-hidden', on ? 'false' : 'true');
    }
    for (var j = 0; j < dots.length; j++) {
      dots[j].classList[j === HERO_PAGE ? 'add' : 'remove']('is-active');
      dots[j].setAttribute('aria-selected', j === HERO_PAGE ? 'true' : 'false');
    }
    var num = pages[HERO_PAGE].querySelector('.hc-num');
    if (num) heroCountUp(num);
  }
  function renderHeroCard() {
    var host = els.heroCard;
    if (!host) return;
    var meta = (DATA && DATA.meta) || {};
    var hc = meta.hero_card || {};
    var pages = heroPages(hc);
    if (!pages.length) { host.hidden = true; return; }
    var sig = (pages.length ? JSON.stringify(pages) : '') + '|' + (heroMob() ? 'm' : 'd');
    if (sig === HERO_SIG) return;   /* 全量包换入时数据相同，不重置用户已切换的页 */
    HERO_SIG = sig;
    host.hidden = false;
    var html = '<div class="hc-stack">';
    for (var i = 0; i < pages.length; i++) {
      var p = pages[i], d = p.data;
      html += '<div class="hc-page' + (i === HERO_PAGE ? ' is-active' : '') + '" data-idx="' + i + '" data-level="' + p.level + '"' +
        (i === HERO_PAGE ? '' : ' aria-hidden="true"') + '>';
      /* 每页背景：包机页优先按目的港用城市实景图（图源 Pexels，免费商用），
         未配置的航线回退水塔底图；L2/L3 从 12 张轮换池按会话随机取，off=0/1 错开 */
      var CHARTER_BG = {
        EZE: '/assets/about/cap_climb_clouds.webp',
        JED: '/assets/about/airport_szx.webp',
        DMM: '/assets/about/hero_sunset.webp'
      };
      /* hero_charter.webp 已随 11/26 水塔卡下架，未补图——清掉死引用，
         包机页无 CHARTER_BG 命中时与其它页一样走池逻辑（现池空 → 无图） */
      var HCBG = {};
      var bgSrc = (p.level === 'charter' && CHARTER_BG[d.pod]) || HCBG[p.level] ||
        heroPoolBg(p.level === 'best' ? 0 : 1);
      /* eager 加载（图都很小，13-90KB）：lazy 会让未显示页的背景在翻页瞬间才请求，造成闪烁；
         bgSrc 为空 = 无图可用（池缺货）→ 不输出 <img>，不发明 404 */
      html += bgSrc ? '<div class="hc-bg" aria-hidden="true"><img src="' + bgSrc + '" alt=""></div>' : '';
      html += '<div class="hc-body">';
      if (p.level === 'charter') {
        html += '<div class="hc-badges"><span class="hc-badge hc-badge-gold">' + esc(d.label || L('Exclusive Charter', '专属包机')) + '</span>' +
          (d.last_call ? '<span class="hc-lastcall">' + L('Last ', '剩余 ') + esc(String(d.days_left)) + L(' days', ' 天') + '</span>' : '') + '</div>';
        html += '<div class="hc-route">' + esc(d.pol) + '<span class="hc-arrow">&rarr;</span>' + esc(d.pod) + '</div>';
        html += '<div class="hc-sub">' + esc(d.pol_city) + ' \u2014 ' + esc(d.pod_city) +
          (d.tech_stop ? ' \u00b7 ' + esc(d.tech_stop) + L(' tech stop', ' 技术经停') : '') +
          (d.tt ? ' \u00b7 ' + esc(d.tt) : '') + '</div>';
        html += '<div class="hc-price"><span class="hc-from">' + L('From', '低至') + '</span><span class="hc-cur">$</span>' +
          '<span class="hc-num" data-val="' + esc(String(d.price_from)) + '">' + heroMoney(d.price_from) + '</span>' +
          '<span class="hc-unit">/kg</span></div>';
        html += '<div class="hc-meta">' + esc(String(d.tiers)) + L(' density tiers \u00b7 Min ', ' 个密度档位 \u00b7 起运 ') +
          esc(String(d.min_weight)) + 'kg' +
          (d.valid_until ? ' \u00b7 ' + L('Valid to ', '有效期至 ') + esc(fmtValidDate(d.valid_until)) : '') + '</div>';
        html += '<button class="hc-cta hc-cta-gold" type="button" data-pol="' + esc(d.pol) +
          '" data-pod="' + esc(d.pod) + '">' + (d.label && d.label !== 'Exclusive Charter' ? L('View Special Rates', '查看特价航线') : L('View Charter Rates', '查看包机运价')) + '</button>';
      } else if (p.level === 'best') {
        var svcLabel = d.service === 'direct' ? L('Direct', '直飞') : L('Transfer', '中转');
        html += '<div class="hc-badges"><span class="hc-badge">' + L('Featured Reference Rate', '精选参考运价') + '</span></div>';
        html += '<div class="hc-route">' + esc(d.pol) + '<span class="hc-arrow">&rarr;</span>' + esc(d.pod) + '</div>';
        html += '<div class="hc-sub">' + esc(d.carrier) + ' \u00b7 ' + esc(d.carrier_name || d.carrier) +
          (d.tt ? ' \u00b7 ' + esc(d.tt) : '') + '</div>';
        html += '<div class="hc-price"><span class="hc-from">' + esc(d.tier || '+100kg') + '</span><span class="hc-cur">$</span>' +
          '<span class="hc-num" data-val="' + esc(String(d.price)) + '">' + heroMoney(d.price) + '</span>' +
          '<span class="hc-unit">/kg</span></div>';
        html += '<div class="hc-meta">' + svcLabel + ' \u00b7 ' + esc(d.ratio || '\u2013') +
          (d.freq ? ' \u00b7 ' + esc(d.freq) : '') +
          (d.updated ? ' \u00b7 ' + L('Updated ', '更新 ') + esc(d.updated) : '') + '</div>';
        html += '<button class="hc-cta" type="button" data-pol="' + esc(d.pol) +
          '" data-pod="' + esc(d.pod) + '">' + L('View This Route', '查看该航线') + '</button>';
      } else {
        html += '<div class="hc-badges"><span class="hc-badge">' + L('Popular Lanes', '热门航线') + '</span></div>';
        html += '<div class="hc-route hc-route-sm">' + L('Top routes right now', '当前热门参考航线') + '</div>';
        html += '<ul class="hc-lanes">';
        for (var k = 0; k < d.length; k++) {
          var lane = d[k];
          html += '<li class="hc-lane" data-pol="' + esc(lane.pol) + '" data-pod="' + esc(lane.pod) + '" tabindex="0">' +
            '<span class="hc-lane-route">' + esc(lane.pol) + ' \u2192 ' + esc(lane.pod) + '</span>' +
            '<span class="hc-lane-meta">' + esc(lane.pod_city) + '</span>' +
            '<span class="hc-lane-price">$' + heroMoney(lane.price) +
            (lane.tt ? ' \u00b7 ' + esc(lane.tt) : '') + '</span></li>';
        }
        html += '</ul>';
      }
      html += '</div></div>';
    }
    html += '</div>';
    if (pages.length > 1) {
      html += '<div class="hc-dots" role="tablist" aria-label="' + L('Hero highlights', '精选轮播') + '">';
      for (var n = 0; n < pages.length; n++) {
        html += '<button class="hc-dot' + (n === 0 ? ' is-active' : '') + '" type="button" role="tab" ' +
          'aria-selected="' + (n === 0 ? 'true' : 'false') + '" aria-label="' + L('Highlight ', '精选 ') + (n + 1) + '"></button>';
      }
      html += '</div>';
    }
    host.innerHTML = html;

    /* 交互：CTA / 热门航线 → 填入搜索条件；圆点 → 手动切页（不自动轮播） */
    var acts = host.querySelectorAll('.hc-cta, .hc-lane');
    for (var a = 0; a < acts.length; a++) {
      acts[a].addEventListener('click', function () {
        heroFill(this.getAttribute('data-pol'), this.getAttribute('data-pod'), true);
      });
    }
    var ds = host.querySelectorAll('.hc-dot');
    for (var b = 0; b < ds.length; b++) {
      ds[b].addEventListener('click', (function (idx) {
        return function () { heroShow(idx); };
      })(b));
    }
    /* 点击卡片翻页 + 触摸滑动翻页，首尾循环（20261116n）
       规则：点击非交互元素（按钮/热门航线/圆点除外）→ 下一页；
       水平滑动 >40px → 上/下一页；滑动手势抑制紧随的合成 click，防止一次滑动翻两页 */
    var stack = host.querySelector('.hc-stack');
    if (stack) {
      var swiped = false;
      function heroStep(step) {
        var n = host.querySelectorAll('.hc-page').length;
        if (n > 1) heroShow((HERO_PAGE + step + n) % n);
      }
      stack.addEventListener('click', function (ev) {
        if (swiped) { swiped = false; return; }
        if (ev.target.closest('button, .hc-lane, .hc-dot, a')) return;
        heroStep(1);
      });
      stack.addEventListener('touchstart', function (ev) {
        stack._tx = ev.touches[0].clientX; stack._ty = ev.touches[0].clientY;
      }, { passive: true });
      stack.addEventListener('touchend', function (ev) {
        if (stack._tx == null) return;
        var dx = ev.changedTouches[0].clientX - stack._tx;
        var dy = ev.changedTouches[0].clientY - stack._ty;
        stack._tx = null;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
          swiped = true;
          setTimeout(function () { swiped = false; }, 400);
          heroStep(dx < 0 ? 1 : -1);
        }
      }, { passive: true });
    }
    var active = host.querySelector('.hc-page.is-active .hc-num');
    if (active) heroCountUp(active);
  }

  /* 热门航线 chips 并入搜索卡（原 Quick Rate Lookup 板块已删，能力保留） */
  function renderSearchPopular() {
    var host = els.searchPopular;
    if (!host) return;
    var meta = (DATA && DATA.meta) || {};
    var lanes = (meta.hero_card && meta.hero_card.popular) || [];
    if (!lanes.length) { host.hidden = true; return; }
    host.hidden = false;
    var html = '<span class="quick-label">' + L('Popular:', '热门：') + '</span>';
    for (var i = 0; i < lanes.length; i++) {
      html += '<button class="search-chip" type="button" data-pol="' + esc(lanes[i].pol) +
        '" data-pod="' + esc(lanes[i].pod) + '">' + esc(lanes[i].pol) + ' \u2192 ' + esc(lanes[i].pod) + '</button>';
    }
    host.innerHTML = html;
    var chips = host.querySelectorAll('.search-chip');
    for (var j = 0; j < chips.length; j++) {
      chips[j].addEventListener('click', function () {
        heroFill(this.getAttribute('data-pol'), this.getAttribute('data-pod'), false);
      });
    }
  }


  /* ---------- Footer hub tags (derived from live POL set) ---------- */
  function renderFooterHubs() {
    if (!els.footerHubs) return;
    var hubs = [], seen = {};
    for (var i = 0; i < RATES.length; i++) {
      var p = RATES[i] && RATES[i].pol;
      if (p && !seen[p]) { seen[p] = true; hubs.push(p); }
    }
    hubs.sort();
    var html = '<span class="hub-label">' + L('Hubs:', '起运港：') + '</span>';
    for (var j = 0; j < hubs.length; j++) {
      html += '<span class="hub-tag">' + esc(hubs[j]) + '</span>';
    }
    els.footerHubs.innerHTML = html;
  }

  /* ---------- Analytics ---------- */
  var Analytics = {
    pageview: function () { this.send({ type: 'pageview' }); },
    search: function (pol, pod, carrier) {
      var airports = [];
      (pol || '').split(/[\s,]+/).forEach(function (s) { if (s) airports.push(s); });
      (pod || '').split(/[\s,]+/).forEach(function (s) { if (s) airports.push(s); });
      this.send({ type: 'search', pol: pol || '', pod: pod || '', carrier: carrier || '', airports: airports });
    },
    reset: function () { this.send({ type: 'reset' }); },
    send: function (payload) {
      if (!ANALYTICS_URL) return;
      try {
        if (window.fetch) {
          window.fetch(ANALYTICS_URL, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload), keepalive: true
          }).catch(function () {});
        } else {
          var xhr = new XMLHttpRequest();
          xhr.open('POST', ANALYTICS_URL, true);
          xhr.setRequestHeader('Content-Type', 'application/json');
          xhr.send(JSON.stringify(payload));
        }
      } catch (e) {}
    }
  };

  /* ---------- Airport / Carrier helpers ---------- */
  function airportName(code) {
    var a = AIRPORTS[code.toUpperCase()];
    return a ? a.name : code;
  }
  function airportCity(code) {
    var a = AIRPORTS[code.toUpperCase()];
    return a ? a.city : '';
  }
  function airportRegion(code) {
    var a = AIRPORTS[code.toUpperCase()];
    return a ? (a.country + ' · ' + a.city) : '';
  }
  function carrierName(code) {
    var c = CARRIERS[code.toUpperCase()];
    return c ? c.name : code;
  }

  /* Codes that actually appear in the live rate table for a given field */
  var _liveCodes = {};
  /* 两段式加载状态：核心包先行渲染，全量包后台换入 */
  var _fullReady = false, _fullPromise = null;
  function liveCodes(field) {
    if (_liveCodes[field]) return _liveCodes[field];
    var seen = {}, arr = [];
    for (var i = 0; i < RATES.length; i++) {
      var c = RATES[i][field];
      if (c && !seen[c]) { seen[c] = true; arr.push(c); }
    }
    _liveCodes[field] = arr;
    return arr;
  }

  /* ---------- Smart Dropdown (3-layer match) ---------- */
  function initDropdowns() {
    buildSmartDropdown(els.pol, 'pol');
    buildSmartDropdown(els.pod, 'pod');
    buildSmartDropdown(els.carrier, 'carrier');
  }

  function matchAirports(query, type) {
    var q = (query || '').trim().toLowerCase();
    var live = liveCodes(type);
    var liveSet = {};
    for (var L = 0; L < live.length; L++) liveSet[live[L]] = true;

    if (!q) {
      // no filter — list every airport available for this field, alphabetically
      return live.slice().sort().map(function (c) { return { code: c, info: AIRPORTS[c] }; });
    }

    var matched = [], added = {}, codes = Object.keys(AIRPORTS);
    for (var j = 0; j < codes.length; j++) {
      var code = codes[j];
      var info = AIRPORTS[code];
      if (added[code]) continue;
      var isLive = !!liveSet[code];
      // Layer 1: code prefix
      if (code.toLowerCase().indexOf(q) === 0) {
        matched.push({ code: code, info: info, score: isLive ? 5 : 3 }); added[code] = true; continue;
      }
      // Layer 2: English city / airport name contains
      var city = (info.city || '').toLowerCase();
      var name = (info.name || '').toLowerCase();
      if (city.indexOf(q) !== -1 || name.indexOf(q) !== -1) {
        matched.push({ code: code, info: info, score: isLive ? 4 : 2 }); added[code] = true; continue;
      }
      // Layer 3: Chinese city name contains
      if (info.city_cn && info.city_cn.indexOf(query.trim()) !== -1) {
        matched.push({ code: code, info: info, score: isLive ? 4 : 2 }); added[code] = true; continue;
      }
    }
    // live airports first, then by score
    matched.sort(function (a, b) {
      var la = liveSet[a.code] ? 1 : 0, lb = liveSet[b.code] ? 1 : 0;
      if (la !== lb) return lb - la;
      if (b.score !== a.score) return b.score - a.score;
      return a.code < b.code ? -1 : 1;
    });
    return matched.map(function (m) { return { code: m.code, info: m.info }; });
  }

  function matchCarriers(query) {
    var q = (query || '').trim().toLowerCase();
    var live = liveCodes('carrier');
    if (!q) return live.slice().sort().map(function (c) { return { code: c, info: CARRIERS[c] }; });

    var matched = [], added = {};
    for (var j = 0; j < live.length; j++) {
      var code = live[j];
      var info = CARRIERS[code] || {};
      if (added[code]) continue;
      if (code.toLowerCase().indexOf(q) === 0) { matched.push({ code: code, info: info, score: 5 }); added[code] = true; continue; }
      var name = (info.name || '').toLowerCase();
      if (name.indexOf(q) !== -1) { matched.push({ code: code, info: info, score: 4 }); added[code] = true; continue; }
      if (info.name_cn && info.name_cn.indexOf(query.trim()) !== -1) { matched.push({ code: code, info: info, score: 4 }); added[code] = true; continue; }
    }
    matched.sort(function (a, b) { return b.score - a.score; });
    return matched.map(function (m) { return { code: m.code, info: m.info }; });
  }

  /* Remarks dropdown: capped result list + delegated clicks.
     Previously every keystroke rebuilt 500+ nodes with 500+ listeners,
     which froze mobile Safari. */
  var MAX_SUGGESTIONS = 12;

  function buildSmartDropdown(inputEl, type) {
    if (!inputEl) return;
    var wrapper = inputEl.parentElement;
    var oldMenu = wrapper.querySelector('.dropdown-menu');
    if (oldMenu) oldMenu.remove();
    var menu = document.createElement('div');
    menu.className = 'dropdown-menu';
    menu.setAttribute('role', 'listbox');
    wrapper.appendChild(menu);
    var items = [];
    var activeIdx = -1;
    var lastQuery = null;

    function getMatches(filter) {
      if (type === 'carrier') return matchCarriers(filter);
      return matchAirports(filter, type);
    }

    function makeHint(text) {
      var d = document.createElement('div');
      d.className = 'dropdown-item empty';
      d.textContent = text;
      return d;
    }

    function show() {
      menu.classList.add('open');
      inputEl.setAttribute('aria-expanded', 'true');
      activeDropdown = menu;
    }

    function openMenu(filter) {
      var q = (filter || '').trim();

      /* Empty input: never render the full list (500+ airports) */
      if (!q) {
        items = []; activeIdx = -1; lastQuery = '';
        menu.innerHTML = '';
        menu.appendChild(makeHint(type === 'carrier'
          ? 'Type a code or name — e.g. EK, Emirates'
          : 'Type a code or city — e.g. PVG, Shanghai'));
        show();
        return;
      }

      /* Same query as last render: reuse DOM, just reopen */
      if (q === lastQuery) { show(); return; }
      lastQuery = q;

      var matches = getMatches(q);
      var shown = matches.slice(0, MAX_SUGGESTIONS);
      items = shown;
      activeIdx = -1;
      menu.innerHTML = '';

      var frag = document.createDocumentFragment();
      if (!shown.length) {
        frag.appendChild(makeHint('No match — type your own value and press Enter'));
      } else {
        for (var i = 0; i < shown.length; i++) {
          var m = shown[i];
          var item = document.createElement('div');
          item.className = 'dropdown-item';
          item.setAttribute('role', 'option');
          item.setAttribute('data-code', m.code);

          var codeEl = document.createElement('span');
          codeEl.className = 'dropdown-item-code';
          codeEl.textContent = m.code;
          item.appendChild(codeEl);

          var nameEl = document.createElement('span');
          nameEl.className = 'dropdown-item-name';
          nameEl.textContent = (m.info && m.info.name) ? m.info.name : m.code;
          item.appendChild(nameEl);

          if (type !== 'carrier') {
            var regEl = document.createElement('span');
            regEl.className = 'dropdown-item-region';
            regEl.textContent = m.info ? (m.info.country + ' \u00b7 ' + m.info.city) : '';
            item.appendChild(regEl);
          }
          frag.appendChild(item);
        }
        if (matches.length > shown.length) {
          frag.appendChild(makeHint('\u2026and ' + (matches.length - shown.length) + ' more — keep typing'));
        }
      }
      menu.appendChild(frag);
      show();
    }

    function closeMenu() {
      menu.classList.remove('open');
      inputEl.setAttribute('aria-expanded', 'false');
      if (activeDropdown === menu) activeDropdown = null;
    }

    function selectItem(code) {
      inputEl.value = code;
      lastQuery = null;
      closeMenu();
      doFilter();
      updateURL();
    }

    function setActive(idx) {
      var itemEls = menu.querySelectorAll('.dropdown-item:not(.empty)');
      for (var i = 0; i < itemEls.length; i++) itemEls[i].classList.remove('active');
      if (idx >= 0 && idx < itemEls.length) {
        itemEls[idx].classList.add('active');
        itemEls[idx].scrollIntoView({ block: 'nearest' });
        activeIdx = idx;
      }
    }

    /* One delegated listener instead of one per row */
    menu.addEventListener('click', function (e) {
      var t = e.target;
      while (t && t !== menu && !t.getAttribute('data-code')) t = t.parentNode;
      if (t && t !== menu) selectItem(t.getAttribute('data-code'));
    });

    inputEl.addEventListener('focus', function () { openMenu(inputEl.value); });
    /* Typing only refreshes the suggestion list — the (expensive) table
       re-render is deferred until the choice is made or the field blurs. */
    inputEl.addEventListener('input', function () { openMenu(inputEl.value); });
    inputEl.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (!menu.classList.contains('open')) { openMenu(inputEl.value); return; }
        setActive(activeIdx + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive(activeIdx - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (activeIdx >= 0 && items[activeIdx]) selectItem(items[activeIdx].code);
        else { closeMenu(); doFilter(); }
      } else if (e.key === 'Escape') {
        closeMenu();
      }
    });
    inputEl.addEventListener('blur', function () {
      setTimeout(closeMenu, 160);
      if (inputEl.value.trim()) setTimeout(doFilter, 170);
    });
  }

  /* ---------- Render ---------- */
  /* Classify remarks for colour coding: direct / connection / transfer */
  function remarkClass(t) {
    var s = String(t || '');
    if (s.indexOf('Check case by case only') !== -1) return 'rm-transfer';
    if (s.indexOf('Direct service') !== -1) return 'rm-direct';
    if (s.indexOf('Connection service') !== -1) return 'rm-conn';
    return '';
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function isFeaturedView() {
    return !els.pol.value.trim() && !els.pod.value.trim() && !els.carrier.value.trim();
  }

  /* Desktop table row.
     groupPos: 'single' 正常行 | 'head' 比重组首行 | 'sub' 比重组子行（仅比重+价格）
     span: 组首行的 rowspan（组内行数），信息列合并成一格垂直居中
     pulse: 该行是否挂「直飞最低价」呼吸灯；alt: 组级斑马纹 */
  /* 20261118e：包机整档汇总行的展开状态（跨重渲染保留），键 = pol|pod|carrier|routing */
  var _charterOpen = {};
  function charterGkey(r) { return r.pol + '|' + r.pod + '|' + r.carrier + '|' + (r.routing || ''); }
  /* 组内最佳比重（20261119 用户口径：综合最低价——哪个比重在全重量段中
     出现过最低价就选哪个）。包机价数据层已算 best_ratio/best_price，优先用；
     非包机多比重分组现算。返回组内下标 */
  function groupBestIdx(vars) {
    var bi = -1, bp = Infinity;
    var declared = null;
    for (var i = 0; i < vars.length; i++) {
      /* 包机组每行都带组级 best_ratio，必须按 ratio 匹配，不能取首行 */
      if (vars[i].best_ratio && vars[i].ratio === vars[i].best_ratio) { declared = i; break; }
    }
    for (var j = 0; j < vars.length; j++) {
      var v = vars[j];
      for (var t = 0; t < TIERS.length; t++) {
        var p = parseFloat(v['p' + TIERS[t]]);
        if (!isNaN(p) && p < bp) { bp = p; bi = j; }
      }
    }
    /* 20261201 修复：询价制（on_request）多比重组全组无价 → bi 停留 -1，
       rows[-1] 为 undefined 直接 TypeError，整个 render 链崩掉、首屏全空
       （Featured Routes 消失事故根因）。无价时退回组首行做代表 */
    return declared !== null ? declared : (bi >= 0 ? bi : 0);
  }
  /* 比重区间文本："1:167–1:800"；only=传子集行时按子集算 */
  function ratioSpanTxt(rows) {
    var dens = [];
    for (var i = 0; i < rows.length; i++) {
      var n = parseInt(String(rows[i].ratio || '').split(':').pop(), 10);
      if (!isNaN(n)) dens.push(n);
    }
    if (!dens.length) return '';
    dens.sort(function (a, b) { return a - b; });
    return '1:' + dens[0] + '\u20131:' + dens[dens.length - 1];
  }
  /* 密度数字（排序用）：1:800 → 800；异常值排末尾 */
  function densNum(r) {
    var n = parseInt(String(r.ratio || '').split(':').pop(), 10);
    return isNaN(n) ? 1e9 : n;
  }
  /* 多比重组按密度升序（阅读秩序：1:80 → 1:1000） */
  function densSorted(rows) {
    return rows.slice().sort(function (a, b) { return densNum(a) - densNum(b); });
  }
  /* 多比重组渲染（收起/展开两态都由它生成，切换时整组替换）：
     收起 = 最佳比重行做组头（+N tiers ▾），其余比重行隐藏；
     展开 = 密度升序（阅读秩序），秩序首行做组头（▴），最佳比重归位到自然位置，
            挂 Best 徽标 + 金底高亮（20261119 用户确认） */
  var _grpData = {};
  function mrGroupHtml(gk, open) {
    var d = _grpData[gk];
    if (!d) return '';
    var rows = d.rows, n = rows.length;
    var best = groupBestIdx(rows);
    var bestRatio = rows[best].ratio;
    var out = '';
    if (!open) {
      out += rowHtml(rows[best], d.fv, 'mr-head', d.pulse, n, d.alt, bestRatio, false);
      for (var i = 0; i < n; i++) {
        if (i === best) continue;
        out += rowHtml(rows[i], d.fv, 'mr-sub', false, 1, d.alt, bestRatio, false);
      }
      return out;
    }
    var sorted = densSorted(rows);
    for (var j = 0; j < sorted.length; j++) {
      out += rowHtml(sorted[j], d.fv, j === 0 ? 'mr-head' : 'mr-sub',
        d.pulse && j === 0, n, d.alt, bestRatio, true);
    }
    return out;
  }
  /* 展开/收起一个多比重分组：整组行重渲染替换（信息列 rowspan 结构在两态
     不同，纯显示/隐藏做不出来）。点击价格格锁定态随重渲染丢失——已知取舍 */
  function toggleGroup(gk, force) {
    _charterOpen[gk] = (force !== undefined) ? !!force : !_charterOpen[gk];
    var open = _charterOpen[gk];
    if (_grpData[gk]) {
      var first = els.body.querySelector('tr[data-gkey="' + gk + '"]');
      if (!first) return;
      var old = [], n = first;
      while (n && n.getAttribute && n.getAttribute('data-gkey') === gk) {
        old.push(n); n = n.nextElementSibling;
      }
      var tmp = document.createElement('tbody');
      tmp.innerHTML = mrGroupHtml(gk, open);
      var parent = first.parentNode;
      while (tmp.firstChild) parent.insertBefore(tmp.firstChild, first);
      for (var i = 0; i < old.length; i++) old[i].remove();
      return;
    }
    /* 兼容：旧包机摘要行（已停用） */
    var htr = els.body.querySelector('tr.grp-charter-head[data-gkey="' + gk + '"]');
    if (htr) {
      var cs = htr.querySelector('td.charter-summary');
      if (cs) cs.classList.toggle('open', open);
      var spn = parseInt(htr.getAttribute('data-span') || '1', 10) || 1;
      var rsp = open ? spn : 1;
      for (var k = 0; k < htr.cells.length; k++) {
        if (htr.cells[k].hasAttribute('data-rs')) htr.cells[k].rowSpan = rsp;
      }
      els.body.querySelectorAll('tr.grp-detail[data-gkey="' + gk + '"]').forEach(function (m) {
        m.classList.toggle('grp-hidden', !open);
      });
    }
  }
  var toggleCharterGrp = toggleGroup;  /* 兼容旧调用名 */
  /* hero 卡/横条点击进入后自动展开该包机组（渲染完成后由 renderHeroAutoExpand 调用） */
  var _autoExpandGkey = null;

  function rowHtml(r, featuredView, groupPos, pulse, span, alt, bestRatio, open) {
    var featured = featuredView && r.featured;
    var isSub = groupPos === 'sub';
    var isChHead = groupPos === 'charter-head';
    var isChSub = groupPos === 'charter-sub';
    /* 多比重分组（20261119 统一）：收起态组头 = 最佳比重整行（+N tiers 提示）；
       展开态按密度秩序重渲染——组头 = 秩序首行（收起箭头），最佳比重归位自然位置，
       挂 Best 徽标 + 金底高亮（open 由调用方传入，收起/展开各自重渲染整组） */
    var isMrHead = groupPos === 'mr-head';
    var isMrSub = groupPos === 'mr-sub';
    var mrOpen = isMrHead ? !!open : false;
    var isBestTier = (isChSub || isMrHead || isMrSub) && bestRatio && r.ratio === bestRatio;
    var chGk = isChHead ? charterGkey(r) : null;
    var chOpen = isChHead ? !!_charterOpen[chGk] : mrOpen;
    var foldHead = isChHead || isMrHead;
    var foldSub = isChSub || isMrSub;
    /* 收起态 rowspan=1（display:none 行不占网格），展开态=完整跨度 */
    var rs = ((groupPos === 'head' || foldHead) && span > 1)
      ? ' rowspan="' + (foldHead ? (chOpen ? span : 1) : span) + '"'
      : '';
    var polInfo = AIRPORTS[r.pol] || {};
    var podInfo = AIRPORTS[r.pod] || {};
    var carrInfo = CARRIERS[r.carrier] || {};

    /* Unified carrier display: 2-char code first, full name upper-cased in brackets */
    var carrFull = (isZh && carrInfo.name_cn) ? carrInfo.name_cn : (carrInfo.name || carrierName(r.carrier)).toUpperCase();
    var polCity = cityLabel(polInfo);
    var podCity = cityLabel(podInfo);
    var carrierHtml = '<span class="carrier-badge ' + badgeCls(r.carrier) + '">' + esc(r.carrier) +
      (pulse ? '<span class="live-dot" title="' + L('Promoted direct route — best rate', '直飞优选参考价') + '"></span>' : '') +
      '</span>' +
      '<span class="carrier-cell"><span class="carrier-name" title="' + esc(carrFull) + '">(' + esc(carrFull) + ')</span></span>';

    var tds = '';
    if (!isSub && !foldSub) {
      tds = '<td' + rs + '>' +
          '<span class="code-pol">' + esc(r.pol) + '</span>' +
          (polCity ? '<span class="city-sub">' + esc(polCity) + '</span>' : '') +
        '</td>' +
        '<td' + rs + '>' +
          '<span class="code-pod">' + esc(r.pod) + '</span>' +
          (podCity ? '<span class="city-sub">' + esc(podCity) + '</span>' : '') +
        '</td>' +
        '<td' + rs + '>' + (featured ? '<span class="badge-best">BEST</span>' : '') + carrierHtml + '</td>';
    }
    var ratioTxt = (r.ratio || '\u2013');
    if (isChHead && r.ratio_span) ratioTxt = r.ratio_span;   /* 汇总行显示比重区间 */
    tds += '<td class="col-ratio"><span class="ratio">' + esc(ratioTxt) + '</span>' +
      (isBestTier ? '<span class="tier-best-pill">Best</span>' : '') +
      (isMrHead && span > 1 && !mrOpen ? '<span class="mr-hint">+' + (span - 1) + ' tiers</span>' : '') +
      (isMrHead ? '<svg class="cs-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>' : '') +
      (r.pkg ? '<span class="pkg-sub">' + esc(r.pkg) + '</span>' : '') + '</td>';

    if (isChHead) {
      /* 摘要行：默认展示最优价（最低档单价 + 所属比重），点击展开完整表价 */
      var gk = chGk, open = chOpen;
      var bp = (r.best_price != null ? r.best_price : r.price_lo);
      tds += '<td class="charter-summary' + (open ? ' open' : '') + '" data-gkey="' + esc(gk) +
        '" colspan="' + TIERS.length + '">' +
        '<span class="cs-best">$' + esc(bp != null ? bp : '\u2013') + '<span class="cs-best-unit">/kg</span></span>' +
        (r.best_ratio ? '<span class="cs-ratio">@ ' + esc(r.best_ratio) + '</span>' : '') +
        '<span class="cs-by">' + esc(String(r.tier_count || span)) + ' tiers \u00b7 tap to expand</span>' +
        '<svg class="cs-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></td>';
    } else if (r.on_request) {
      /* 无公开运价：五档价格合并成一枚不可点击的 On Request 标签 */
      tds += '<td class="col-price onreq-cell" colspan="' + TIERS.length + '"' +
        (r.req_desc ? ' title="' + esc(r.req_desc) + '"' : '') + '>' +
        '<span class="onreq-pill">' + L('On Request', '单询') + '</span></td>';
    } else {
      var minTier = null, minVal = Infinity;
      for (var mt = 0; mt < TIERS.length; mt++) {
        var mv = parseFloat(r['p' + TIERS[mt]]);
        if (!isNaN(mv) && mv > 0 && mv <= minVal) { minVal = mv; minTier = TIERS[mt]; }
      }
      for (var i = 0; i < TIERS.length; i++) {
        var v = r['p' + TIERS[i]];
        var isLowest = (v != null && v !== '' && TIERS[i] === minTier);
        tds += '<td class="col-price"><span class="price' + (v != null && v !== '' ? '' : ' empty') + (isLowest ? ' is-lowest' : '') + '" data-tier="' + TIERS[i] + '"' +
          (v != null && v !== '' ? ' title="Reference tier USD/kg"' : '') + '>' +
          (v != null && v !== '' ? esc(v) : '\u2013') + '</span></td>';
      }
    }

    if (!isSub && !foldSub) {
      tds +=         '<td' + rs + '>' + fmtRouting(r) + '</td>' +
        '<td class="col-freq"' + rs + '>' + esc(r.freq || '\u2013') + '</td>' +
        '<td' + rs + '>' + esc(r.tt || '\u2013') + '</td>' +
        '<td class="col-remarks"' + rs + '><span class="svc-badges">' + svcBadgesHtml(r) + '</span></td>';
    }

    var trCls = (featured ? 'featured' : '') +
      (groupPos === 'head' ? ' grp-head' : '') + (isSub || foldSub ? ' grp-sub' : '') +
      (isChHead ? ' grp-charter-head' : '') +
      (isMrHead ? ' grp-mr-head' + (mrOpen ? ' open' : '') +
        (mrOpen && isBestTier ? ' best-tier-open' : '') : '') +
      (foldSub ? ' grp-detail' + (isMrSub ? ' grp-mr-sub' : '') +
        (isMrSub ? (open ? '' : ' grp-hidden') : (_charterOpen[charterGkey(r)] ? '' : ' grp-hidden')) +
        (isBestTier ? ' best-tier' : '') : '') +
      (alt && !foldSub ? ' grp-alt' : '') + (r.on_request ? ' onreq-row' : '');
    return '<tr' + (foldHead || foldSub ? ' data-gkey="' + esc(charterGkey(r)) + '"' : '') +
      (foldHead ? ' data-span="' + span + '"' : '') +
      ' class="' + trCls + '" data-route="' + esc(r.pol + ' \u2192 ' + r.pod + ' | ' + r.carrier + ' ' + carrierName(r.carrier)) + '"' +
      (r.req_desc ? ' title="' + esc(r.req_desc) + '"' : '') + '>' + tds + '</tr>';
  }

  /* "Check case by case only" 在表格里显示为紧凑短标签 */
  function remarkDisplay(t) {
    var s = String(t || '');
    if (s.indexOf('Check case by case only') !== -1) return 'Case by case';
    return s;
  }

  /* ROUTING 路径：首尾醒目、中转段灰显缩小；列宽不够时在连字符处自然换行，不撑破表格。
     两点式中转（数据源无中转点）：占位显示 PVG-Transfer-SYD，明确标识而非误导 */
  function fmtRouting(r) {
    var s = String(r.routing || '');
    if (!s) return '<span class="routing">\u2013</span>';
    var parts = s.split('-');
    /* 技术经停（KHG-TBS-DMM）：同机续飞不换机，中间点标 tech stop 而非 Transfer */
    if (r.tech_stop && parts.length === 3 && parts[1] === r.tech_stop) {
      return '<span class="routing">' + esc(parts[0]) +
        '<span class="rt-sep">-</span><span class="rt-stop">' + esc(parts[1]) +
        '<em>tech stop</em></span>' +
        '<span class="rt-sep">-</span>' + esc(parts[2]) + '</span>';
    }
    if (parts.length === 2 && r.service === 'transfer') {
      return '<span class="routing">' + esc(parts[0]) +
        '<span class="rt-sep">-</span><span class="rt-trf">Transfer</span>' +
        '<span class="rt-sep">-</span>' + esc(parts[1]) + '</span>';
    }
    if (parts.length < 3) return '<span class="routing">' + esc(s) + '</span>';
    var html = '<span class="routing">' + esc(parts[0]);
    for (var i = 1; i < parts.length - 1; i++) {
      html += '<span class="rt-sep">-</span><span class="rt-via">' + esc(parts[i]) + '</span>';
    }
    html += '<span class="rt-sep">-</span>' + esc(parts[parts.length - 1]) + '</span>';
    return html;
  }

  /* 服务类型 pill（Direct 绿实心 / Transfer 蓝灰描边）+ Case by case 黄 pill 并存
     单询航线（on_request）没有直飞/中转信息时，该格只保留 Updated 小字 */
  /* 价格日期 + 未变天数：Updated 显示的是"这个价格是什么时候的"，
     旁边附上多少天没变了（价格没变后端就不动这个日期），给用户参考 */
  function priceAgeDays(r) {
    var m = String(r.updated || '').match(/^(\d{1,2})\/([A-Z]{3})\/(\d{4})$/);
    if (!m) return -1;
    var MM = {JAN:0,FEB:1,MAR:2,APR:3,MAY:4,JUN:5,JUL:6,AUG:7,SEP:8,OCT:9,NOV:10,DEC:11};
    var d = new Date(+m[3], MM[m[2]], +m[1]);
    if (isNaN(d)) return -1;
    var n = Math.floor((Date.now() - d.getTime()) / 86400000);
    return n >= 0 ? n : -1;
  }
  function updAgeHtml(r) {
    var n = priceAgeDays(r);
    if (n < 0) return '';
    return ' <span class="upd-age">' + (n === 0 ? 'today' : n + 'd') + '</span>';
  }
  function svcBadgesHtml(r) {
    var html = '';
    if (r.service === 'direct') html = '<span class="svc-pill svc-direct">' + L('Direct', '直飞') + '</span>';
    else if (r.service === 'transfer') html = '<span class="svc-pill svc-transfer">' + L('Transfer', '中转') + '</span>';
    /* 独家包机/推广价（D4 KHG-DMM、MU PVG-EZE）：金色徽章 + 有效期，与爆仓红标/黄标并列展示 */
    if (r.charter) {
      html += '<span class="svc-pill svc-charter">' + esc(r.label || 'Exclusive Charter') + '</span>';
      if (r.valid_until) html += '<span class="chart-valid">Valid to ' + esc(fmtValidDate(r.valid_until)) + '</span>';
    }
    var s = String(r.remarks || '');
    /* 爆仓期：口岸保留价格的条目显示红色「Capacity tight」，
       它已经是「需确认」的更强表达，不再叠加黄色 Case by case（避免客户看到三重标记） */
    if (r.capacity_tight) {
      html += '<span class="svc-pill svc-tight">Capacity tight</span>';
    } else if (r.quote_only || s.indexOf('Check case by case only') !== -1) {
      html += '<span class="svc-pill svc-cbc">Case by case</span>';
    } else if (s && s.indexOf('Direct service') === -1 && s.indexOf('Connection service') === -1) {
      html += '<span class="remarks-note">' + esc(s) + '</span>';
    }
    if (r.updated) html += '<span class="upd">Updated ' + esc(r.updated) + updAgeHtml(r) + '</span>';
    if (isEgypt(r)) html += '<span class="cx-pill">ACID</span>';
    return html;
  }

  /* 埃及航线：ACID + CargoX 强制，需要额外提示 */
  function isEgypt(r) {
    return String(r.pod || '').toUpperCase() === 'CAI';
  }

  /* 独家包机：同航线多密度档共享一个价格区间（首页/卡片展示 From–To） */
  function charterSiblings(r) {
    return RATES.filter(function (x) {
      return x && x.charter && !x.on_request &&
        x.pol === r.pol && x.pod === r.pod && x.carrier === r.carrier;
    });
  }
  function charterRange(r) {
    /* 构建时已把全档区间写进行内（price_lo/price_hi/tier_count）——
       首屏核心包只有 1 条包机行，现算 siblings 会得出错误区间 */
    if (r.price_lo != null) {
      return { lo: parseFloat(r.price_lo), hi: parseFloat(r.price_hi), n: r.tier_count || 7 };
    }
    var lo = null, hi = null, n = 0;
    charterSiblings(r).forEach(function (x) {
      n++;
      [x.p1000, x.p500, x.p300, x.p100].forEach(function (v) {
        if (v == null || v === '') return;
        var f = parseFloat(v);
        if (isNaN(f)) return;
        if (lo === null || f < lo) lo = f;
        if (hi === null || f > hi) hi = f;
      });
    });
    return { lo: lo, hi: hi, n: n };
  }
  function fmtValidDate(v) {
    var m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return String(v || '');
    var MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return parseInt(m[3], 10) + ' ' + MO[parseInt(m[2], 10) - 1];
  }

  /* CargoX 结果条：仅当「用户主动搜索」且结果含埃及(CAI)时出现；
     首页默认推荐列表不展示；关闭后当天不再打扰 */
  var CX_KEY = 'os_cx_off';
  var _cxSearched = false; /* doFilter() 置 true、doReset() 置 false */
  function cxDayKey() {
    var t = new Date();
    return t.getFullYear() + '-' + (t.getMonth() + 1) + '-' + t.getDate();
  }
  function cxDismissed() {
    try { return localStorage.getItem(CX_KEY) === cxDayKey(); } catch (e) { return false; }
  }
  function updateCxNotice(list) {
    var el = document.getElementById('cx-notice');
    var svc = document.getElementById('cx-service');
    if (!el && !svc) return;
    var podQ = ((els.pod && els.pod.value) || '').trim().toUpperCase();
    var viaQ = (AF.via || '').trim().toUpperCase();
    var explicitEgypt = /CAI|EGYPT|埃及/.test(podQ) || /CAI/.test(viaQ);
    var has = false;
    if (explicitEgypt && _cxSearched) {
      for (var i = 0; i < list.length; i++) {
        if (isEgypt(list[i])) { has = true; break; }
      }
    }
    if (el) el.hidden = !(has && !cxDismissed());
    if (svc) svc.hidden = !has;
  }
  function bindAdvFilters() {
    var tgl = document.getElementById('af-toggle');
    var panel = document.getElementById('af-panel');
    if (!tgl || !panel) return;
    tgl.addEventListener('click', function () {
      var open = panel.hidden;
      panel.hidden = !open;
      tgl.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    var cnt = document.getElementById('af-count');
    var mp = document.getElementById('af-maxprice');
    var viaEl = document.getElementById('af-via');
    function updateCount() {
      var n = afActiveCount();
      if (cnt) { cnt.textContent = n; cnt.hidden = !n; }
    }
    function bindSeg(id, key) {
      var box = document.getElementById(id);
      if (!box) return;
      box.addEventListener('click', function (e) {
        var btn = e.target.closest('.af-seg-btn');
        if (!btn) return;
        var all = box.querySelectorAll('.af-seg-btn');
        for (var i = 0; i < all.length; i++) all[i].classList.remove('active');
        btn.classList.add('active');
        AF[key] = btn.getAttribute('data-' + key) || '';
        updateCount();
        doFilter();
      });
    }
    bindSeg('af-service', 'service');
    bindSeg('af-transit', 'transit');
    bindSeg('af-tier', 'tier');
    if (mp) mp.addEventListener('input', function () {
      AF.maxPrice = mp.value.trim();
      updateCount();
      debouncedFilter();
    });
    if (viaEl) viaEl.addEventListener('input', function () {
      AF.via = viaEl.value.trim().toUpperCase();
      updateCount();
      debouncedFilter();
    });
    var clr = document.getElementById('af-clear');
    if (clr) clr.addEventListener('click', function () {
      AF.service = AF.transit = AF.tier = AF.via = '';
      AF.maxPrice = '';
      var segs = document.querySelectorAll('.af-seg');
      for (var i = 0; i < segs.length; i++) {
        var all = segs[i].querySelectorAll('.af-seg-btn');
        for (var k = 0; k < all.length; k++) all[k].classList.toggle('active', k === 0);
      }
      if (mp) mp.value = '';
      if (viaEl) viaEl.value = '';
      updateCount();
      doFilter();
    });
    updateCount();
  }

  function bindCxNotice() {
    var el = document.getElementById('cx-notice');
    if (!el) return;
    var cl = document.getElementById('cx-close');
    var ask = document.getElementById('cx-ask');
    if (cl) cl.addEventListener('click', function () {
      el.hidden = true;
      try { localStorage.setItem(CX_KEY, cxDayKey()); } catch (e) {}
    });
    if (ask) ask.addEventListener('click', function () {
      window.location.href = '#cx-service';
    });
  }

  /* 行的最优参考价（可用档位中最低） */
  function bestPrice(r) {
    var m = Infinity;
    for (var i = 0; i < TIERS.length; i++) {
      var v = parseFloat(r['p' + TIERS[i]]);
      if (!isNaN(v) && v < m) m = v;
    }
    return m;
  }

  /* 方案 B 呼吸灯：每条航线（同 POL→POD）中「直飞且最低价」的行；
     单询航线与小机场（非四大主力口岸）不参与，避免给订不出的价格引流 */
  var PULSE_POLS = { PVG: 1, CAN: 1, SZX: 1, HKG: 1 };
  function computePulseKeys(list) {
    var best = {};
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (r.service !== 'direct' || r.quote_only || !PULSE_POLS[r.pol]) continue;
      var k = r.pol + '>' + r.pod, p = bestPrice(r);
      if (p === Infinity) continue;
      if (!(k in best) || p < best[k].p) best[k] = { p: p, key: rowKey(r) };
    }
    var keys = {};
    for (var k2 in best) keys[best[k2].key] = true;
    return keys;
  }
  function rowKey(r) {
    return [r.pol, r.pod, r.carrier, r.ratio || '', r.routing || '',
            r.p45 || '', r.p100 || ''].join('|');
  }

  /* 航司徽章配色：二字码确定性哈希 → 10 套渐变色，稳定且视觉可区分 */
  var BADGE_CLS_N = 10;
  function badgeCls(code) {
    var s = String(code || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return 'cb-' + (h % BADGE_CLS_N);
  }

  /* 比重组内的价格矩阵块：一条比重/包装 = 一块（标签行 + 五档网格） */
  function variantBlockHtml(rv, single) {
    var minTier = null, minVal = Infinity;
    for (var i = 0; i < TIERS.length; i++) {
      var v = rv['p' + TIERS[i]];
      if (v != null && v !== '' && parseFloat(v) < minVal) { minVal = parseFloat(v); minTier = TIERS[i]; }
    }
    var html = '';
    if (!single) {
      html += '<div class="rc-var-label"><span class="rc-var-ratio">' + esc(rv.ratio || '\u2013') + '</span>' +
        (rv.pkg ? '<span class="rc-var-tag">' + esc(rv.pkg) + '</span>' : '') + '</div>';
    }
    html += '<div class="rc-price-grid">';
    for (var j = 0; j < TIERS.length; j++) {
      var t = TIERS[j];
      var pv = rv['p' + t];
      var cellCls = 'rc-price-cell';
      if (pv == null || pv === '') cellCls += ' empty';
      else if (t === minTier) cellCls += ' best';
      html += '<div class="' + cellCls + '" data-tier="' + t + '">' +
        '<div class="rcp-tier">+' + esc(t) + 'kg</div>' +
        '<div class="rcp-val">' + (pv != null && pv !== '' ? esc(pv) : '\u2013') + '</div>' +
        (pv != null && pv !== '' ? '<div class="rcp-unit">USD</div>' : '') +
      '</div>';
    }
    html += '</div>';
    return html;
  }

  /* 单比重块（标签行 + 五档网格）；isBest 时挂 Best 徽标 */
  function varBlockHtml(v, isBest) {
    return '<div class="rc-var' + (isBest ? ' is-best' : '') + '">' +
      '<div class="rc-var-label"><span class="rc-var-ratio">' + esc(v.ratio || '\u2013') +
      (isBest ? '<span class="tier-best-pill">Best</span>' : '') + '</span>' +
      (v.pkg ? '<span class="rc-var-tag">' + esc(v.pkg) + '</span>' : '') + '</div>' +
      variantBlockHtml(v, true) + '</div>';
  }

  /* 卡片价格区（Layer 2）可重渲染：收起态=最佳比重块置顶 + 折叠条；
     展开态=按密度阅读秩序铺开全部比重块，最佳比重归位到自然位置并挂 Best 标签
     （20261119 用户确认）。open 状态存 _charterOpen[gkey]，卡片数据存 _cardData */
  var _cardData = {};
  function priceSectionHtml(r, variants, open) {
    var vars = (variants && variants.length > 1) ? variants : null;
    if (r.on_request) {
      return '<div class="rc-prices onreq">' +
        '<div class="rc-prices-title">Price per KG (USD)</div>' +
        '<div class="rc-onreq-box"><span class="onreq-pill">On Request</span>' +
        '<span class="rc-onreq-hint">No published rate · capacity confirmed per enquiry</span></div></div>';
    }
    var html = '<div class="rc-prices">';
    if (!vars) {
      html += '<div class="rc-prices-title">Price per KG (USD) · All-in incl. FSC &amp; SSC · Ratio ' +
        esc(r.ratio || '\u2013') + (r.pkg ? ' · ' + esc(r.pkg) : '') + '</div>';
      html += variantBlockHtml(r, true);
      if (r.charter) {
        var crg = charterRange(r);
        html += '<div class="rc-charter-note">' + (crg.n || 7) + ' density tiers ' +
          esc(r.ratio_span || '1:60\u20131:167') + ' \u00b7 ' +
          (crg.lo != null ? esc(crg.lo) + '\u2013' + esc(crg.hi) : '') + ' USD \u00b7 Min ' +
          esc(r.min_weight || 100) + 'kg</div>';
      }
    } else {
      var gk = charterGkey(r);
      var best = groupBestIdx(vars);
      var bestRatio = vars[best].ratio;
      _cardData[gk] = { r: r, vars: vars };
      html += '<div class="rc-prices-title">Price per KG (USD) · All-in incl. FSC &amp; SSC · ' +
        esc(r.ratio_span || ratioSpanTxt(vars)) + ' · ' + vars.length + ' tiers</div>';
      var chev = '<svg class="cs-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
      if (!open) {
        html += varBlockHtml(vars[best], true);
        var others = [];
        for (var oi = 0; oi < vars.length; oi++) { if (oi !== best) others.push(vars[oi]); }
        if (others.length) {
          html += '<div class="rc-more-sum" data-gkey="' + esc(gk) + '" role="button" aria-expanded="false" tabindex="0">' +
            '<span class="cs-by">Other ratios ' + esc(ratioSpanTxt(others)) + ' · ' + others.length + ' tiers · tap to expand</span>' +
            chev + '</div>';
          html += '<div class="rc-more-tiers grp-hidden">';
          var os = densSorted(others);
          for (var mi = 0; mi < os.length; mi++) html += varBlockHtml(os[mi], false);
          html += '</div>';
        }
      } else {
        html += '<div class="rc-more-sum open" data-gkey="' + esc(gk) + '" role="button" aria-expanded="true" tabindex="0">' +
          '<span class="cs-by">' + vars.length + ' tiers · tap to collapse</span>' + chev + '</div>';
        html += '<div class="rc-more-tiers">';
        var ss = densSorted(vars);
        for (var si = 0; si < ss.length; si++) {
          html += varBlockHtml(ss[si], ss[si].ratio === bestRatio);
        }
        html += '</div>';
      }
    }
    html += '</div>';
    return html;
  }

  /* Mobile card — five-layer architecture.
     variants: 比重组全量行（首行 + 其余比重）。>1 时价格区合并展示，
     每个比重一块并排叠放，不再渲染独立"小尾巴"子卡 */
  function cardHtml(r, featuredView, groupPos, pulse, variants) {
    var featured = featuredView && r.featured;
    var polInfo = AIRPORTS[r.pol] || {};
    var podInfo = AIRPORTS[r.pod] || {};
    var carrInfo = CARRIERS[r.carrier] || {};

    // Layer 1: head
    var html = '<div class="rate-card' + (featured ? ' featured' : '') + '" data-route="' + esc(r.pol + ' \u2192 ' + r.pod + ' | ' + r.carrier + ' ' + carrierName(r.carrier)) + '">';
    html += '<div class="rc-head' + (featured ? ' featured' : '') + '">';
    html += '<div class="rc-route">';
    html += '<div class="rc-ap"><span class="rc-ap-code">' + esc(r.pol) + '</span>' + (polInfo.city ? '<span class="rc-ap-city">' + esc(fixCityText(polInfo.city)) + '</span>' : '') + '</div>';
    html += '<svg class="rc-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>';
    html += '<div class="rc-ap"><span class="rc-ap-code">' + esc(r.pod) + '</span>' + (podInfo.city ? '<span class="rc-ap-city">' + esc(fixCityText(podInfo.city)) + '</span>' : '') + '</div>';
    html += '</div>';
    html += '<div class="rc-carrier-badge">';
    if (isEgypt(r)) html += '<span class="cx-pill">ACID</span>';
    if (featured) html += '<span class="rc-best-tag">BEST</span>';
    html += '<span class="carrier-badge ' + badgeCls(r.carrier) + '">' + esc(r.carrier) +
      (pulse ? '<span class="live-dot"></span>' : '') + '</span>';
    html += '</div>';
    html += '</div>';

    // Layer 2: price matrix — 比重组多比重时合并为同卡多块并排展示
    html += priceSectionHtml(r, variants, false);

    // Layer 3: slim summary bar — 左侧点开明细，右侧轻量 Inquire 文字链
    // （原「Inquire This Route」大按钮已移除：底部常驻 Quick Inquiry 已覆盖该入口，
    //   每卡一个按钮纯冗余，且占 60px 高度）
    var svcShort = r.on_request ? 'On request' : (r.service === 'direct' ? 'Direct' : 'Transfer');
    // 摘要行要纯文本：fmtRouting 返回的是带样式的 HTML，去掉标签再用
    var routeTxt = fmtRouting(r).replace(/<[^>]*>/g, '');
    html += '<div class="rc-summary">';
    html += '<button class="rc-summary-toggle" type="button" aria-expanded="false">' +
      '<span class="rc-summary-txt">' + esc(svcShort) + ' \u00b7 ' + esc(routeTxt) +
      ' \u00b7 ' + esc(r.tt || '\u2013') + '</span>' +
      '<svg class="rc-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></button>';
    html += '<a class="rc-inquire-link" href="' + (isZh ? '/zh/contact/' : '/contact/') + '">' + L('Contact', '公司信息') +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg></a>';
    html += '</div>';

    // Layer 4: collapsible body — 明细四宫格 + Remarks（默认收起）
    html += '<div class="rc-collapse"><div class="rc-collapse-inner">';
    html += '<div class="rc-details"><div class="rc-detail-grid">';
    html += '<div class="rc-detail"><span class="rc-detail-label">Service</span><span class="rc-detail-val">' +
      (r.on_request ? 'On request' : (r.service === 'direct' ? 'Direct' : 'Transfer')) + '</span></div>';
    html += '<div class="rc-detail"><span class="rc-detail-label">Routing</span><span class="rc-detail-val">' + fmtRouting(r) + '</span></div>';
    html += '<div class="rc-detail"><span class="rc-detail-label">Frequency</span><span class="rc-detail-val">' + esc(r.freq || '\u2013') + '</span></div>';
    html += '<div class="rc-detail"><span class="rc-detail-label">Transit Time</span><span class="rc-detail-val">' + esc(r.tt || '\u2013') + '</span></div>';
    if (r.updated) {
      html += '<div class="rc-detail"><span class="rc-detail-label">Updated</span><span class="rc-detail-val">' + esc(r.updated) + updAgeHtml(r) + '</span></div>';
    }
    html += '</div></div>';

    // Remarks（二级折叠，逻辑不变）
    var remText = r.remarks || (r.on_request ? (r.req_desc || '') : '');
    if (remText) {
      html += '<div class="rc-remarks">';
      html += '<button class="rc-remarks-toggle" type="button">Remarks' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></button>';
      html += '<div class="rc-remarks-text ' + remarkClass(remText) + '">' + esc(remarkDisplay(remText)) + '</div>';
      html += '</div>';
    }
    html += '</div></div>';

    html += '</div>';
    return html;
  }


  /* Sticky 表头：实测第一行表头高度写入 CSS 变量，供第二行钉住位置使用 */
  function syncStickyHead() {
    var rows = document.querySelectorAll('#rates-table thead tr');
    if (rows.length < 2) return;
    /* 两行 offsetTop 之差 = 第一行视觉高度（同一 offsetParent 坐标系，滚动无关） */
    var h = Math.round(rows[1].offsetTop - rows[0].offsetTop);
    if (h > 0 && h < 200) document.documentElement.style.setProperty('--sth1', h + 'px');
    /* 顶栏 sticky 高度，表头钉在其下方 */
    var hd = document.getElementById('osHeader') || document.querySelector('header.header');
    if (hd) {
      var hh = Math.round(hd.getBoundingClientRect().height);
      if (hh > 0 && hh < 200) document.documentElement.style.setProperty('--sth0', hh + 'px');
    }
  }
  window.addEventListener('resize', syncStickyHead);
  window.addEventListener('load', syncStickyHead);

  /* 空结果引导：热门起运口岸一键填入 */
  var HUB_CHIPS = ['PVG', 'CAN', 'SZX', 'HKG', 'TFU'].map(function (h) {
    return '<button class="empty-hub" type="button" data-hub="' + h + '">' + h + '</button>';
  }).join('');

  function renderEmptyState() {
    var tableHtml = '<tr><td colspan="14" class="empty-state">' +
      '<svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>' +
      '<h5>No routes match your search</h5>' +
      '<p>Try different keywords, a nearby gateway, or contact us for a custom quote on any route worldwide.</p>' +
      '<div class="empty-try"><span class="empty-try-label">Try popular gateways</span>' +
        HUB_CHIPS +
      '</div>' +
      '<div class="empty-state-actions">' +
        '<button class="empty-btn" id="empty-clear" type="button">' + L('Clear filters', '清除筛选') + '</button>' +
        '<a class="empty-btn primary" href="' + (isZh ? '/zh/contact/' : '/contact/') + '">' + L('Company Information', '公司信息') + '</a>' +
      '</div></td></tr>';
    els.body.innerHTML = tableHtml;

    var cardHtmlEmpty = '<div class="empty-state" style="background:var(--card);border:1px solid var(--line);border-radius:var(--radius-lg);">' +
      '<svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>' +
      '<h5>No routes match your search</h5>' +
      '<p>Try different keywords, a nearby gateway, or contact us via manager@onestepgsc.com.</p>' +
      '<div class="empty-try"><span class="empty-try-label">Try popular gateways</span>' +
        HUB_CHIPS +
      '</div>' +
      '<div class="empty-state-actions">' +
        '<button class="empty-btn" id="empty-clear-m" type="button">' + L('Clear filters', '清除筛选') + '</button>' +
        '<a class="empty-btn primary" href="' + (isZh ? '/zh/contact/' : '/contact/') + '">' + L('Company Information', '公司信息') + '</a>' +
      '</div></div>';
    if (els.cardsView) els.cardsView.innerHTML = cardHtmlEmpty;

    bindEmptyActions();
  }

  function bindEmptyActions() {
    var hubs = document.querySelectorAll('.empty-hub');
    for (var hi = 0; hi < hubs.length; hi++) {
      hubs[hi].addEventListener('click', function () {
        els.pol.value = this.getAttribute('data-hub');
        els.pod.value = '';
        els.carrier.value = '';
        updateURL();
        debouncedFilter();
        var sc = document.getElementById('search');
        if (sc) sc.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    var ec = document.getElementById('empty-clear');
    var ecm = document.getElementById('empty-clear-m');
    var ei = document.getElementById('empty-inquire');
    var eim = document.getElementById('empty-inquire-m');
    if (ec) ec.addEventListener('click', doReset);
    if (ecm) ecm.addEventListener('click', doReset);
    if (ei) ei.addEventListener('click', function () { openInquiry('Custom route inquiry'); });
    if (eim) eim.addEventListener('click', function () { openInquiry('Custom route inquiry'); });
  }

  function render(list) {
    var fv = isFeaturedView();
    if (!list.length) {
      _pendingGroups = null;
      renderEmptyState(); renderFilters(); updateCxNotice([]); return;
    }

    /* 比重分组：同「航线+航司+实际航程」的不同比重价格融合为一组，
       首行展示完整信息，其余比重只展示比重+价格（参考飞啊网的融合样式） */
    var grouped = [];
    var prevKey = null, prevWasGroup = false, gid = -1;
    for (var g = 0; g < list.length; g++) {
      var r = list[g];
      var key = r.pol + '|' + r.pod + '|' + r.carrier + '|' + (r.routing || '');
      var pos = 'single';
      if (key === prevKey && prevWasGroup) pos = 'sub';
      else if (key === prevKey) pos = 'head';
      else {
        /* 向前看一行：若下一行同键，则本行是组首 */
        if (g + 1 < list.length) {
          var nr = list[g + 1];
          var nkey = nr.pol + '|' + nr.pod + '|' + nr.carrier + '|' + (nr.routing || '');
          if (nkey === key) pos = 'head';
        }
      }
      if (pos !== 'sub') gid++;
      prevKey = key;
      prevWasGroup = (pos === 'head' || pos === 'sub');
      grouped.push([r, pos, gid]);
    }

    /* 分批渲染：首屏只渲染前 RENDER_BATCH 个组，滚动到底自动追加，
       4647 条数据首屏不再全量重建 DOM（移动端 4G 感知明显） */
    var pulseKeys = computePulseKeys(list);
    _pendingGroups = grouped;
    _pendingFV = fv;
    _pendingPulse = pulseKeys;
    _renderedGroups = 0;
    els.body.innerHTML = '';
    if (els.cardsView) els.cardsView.innerHTML = '';
    appendGroups();
    updateCxNotice(list);
    renderFilters();
  }

  var RENDER_BATCH = 40;
  var _pendingGroups = null, _pendingFV = false, _pendingPulse = null, _renderedGroups = 0;
  var _appending = false;

  function appendGroups(manual) {
    var grouped = _pendingGroups;
    if (!grouped || _renderedGroups >= grouped.length) { updateLoadMore(); return; }
    if (_appending) return;   /* 防连点/IO 与点击双触发重复追加 */
    _appending = true;
    /* 按钮反馈：点击瞬间变 Loading…（自动加载路径同样生效） */
    var btn = document.getElementById('load-more');
    if (btn && !btn.hidden) {
      btn.disabled = true;
      btn.classList.add('loading');
      btn.textContent = 'Loading more routes…';
    }
    var fv = _pendingFV, pulseKeys = _pendingPulse;
    var start = _renderedGroups;
    var end = Math.min(grouped.length, start + RENDER_BATCH);
    var tableHtml = '', cardStr = '', i = start, groupsDone = 0;
    var beforeRows = els.body ? els.body.children.length : 0;
    var existingCards = els.cardsView ? els.cardsView.querySelectorAll('.rate-card').length : 0;
    while (i < end && groupsDone < RENDER_BATCH) {
      var pos = grouped[i][1];
      if (pos === 'sub') { i++; continue; }
      var span = 1;
      if (pos === 'head') {
        while (i + span < grouped.length && grouped[i + span][1] === 'sub') span++;
      }
      var alt = (grouped[i][2] % 2 === 1) ? true : false;
      /* 20261119 统一口径（用户确认）：所有多比重组（包机/推广价/普通航线）
         一律默认折叠——组头行 = 最佳比重整行（综合最低价口径，BEST 徽标 +
         完整重量段价格），其余比重行隐藏，点击组头（航线栏/比重列）展开全部；
         价格格仍保留锁定行为。包机摘要行样式（$x/kg @ratio · N tiers）退役 */
      if (pos === 'head' && span > 1) {
        var grpRows = [];
        for (var gb = 0; gb < span; gb++) grpRows.push(grouped[i + gb][0]);
        var gk0 = charterGkey(grouped[i][0]);
        _grpData[gk0] = { rows: grpRows, fv: fv, alt: alt, pulse: pulseKeys[rowKey(grpRows[0])] };
        tableHtml += mrGroupHtml(gk0, !!_charterOpen[gk0]);
      } else {
        tableHtml += rowHtml(grouped[i][0], fv, pos,
                             pulseKeys[rowKey(grouped[i][0])] && pos !== 'sub',
                             span, alt);
      }
      if (els.cardsView) {
        var vars = [];
        for (var vb = 0; vb < span; vb++) vars.push(grouped[i + vb][0]);
        cardStr += cardHtml(grouped[i][0], fv, pos, pulseKeys[rowKey(grouped[i][0])], vars);
      }
      i += span;
      groupsDone++;
    }
    _renderedGroups = Math.max(i, end);
    els.body.insertAdjacentHTML('beforeend', tableHtml);
    if (els.cardsView && cardStr) {
      els.cardsView.insertAdjacentHTML('beforeend', cardStr);
      bindCardActions(existingCards);
    }
    updateLoadMore();
    _appending = false;
    /* 手动点击（兜底路径）：平滑滚到新内容开头 + 锚点高亮一闪。
       根因是"感知无效"——新行插在按钮上方，原视口看不到变化。
       自动加载（滚动接近 IO 触发）不滚屏，避免打断用户滚动惯性。 */
    if (manual) {
      var useCards = els.cardsView && cardStr && els.cardsView.offsetParent !== null;
      var anchor = useCards
        ? els.cardsView.children[existingCards]
        : els.body.children[beforeRows];
      if (anchor) {
        anchor.classList.add('grp-flash');
        if (anchor.scrollIntoView) anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }

  function updateLoadMore() {
    var el = document.getElementById('load-more');
    if (!el) return;
    el.disabled = false;
    el.classList.remove('loading');
    var remain = _pendingGroups ? (_pendingGroups.length - _renderedGroups) : 0;
    if (remain > 0) {
      el.hidden = false;
      var remainGroups = new Set(_pendingGroups.slice(_renderedGroups).map(function(x){ return x[2]; })).size; el.textContent = isZh ? ('加载更多航线（剩余 ' + remainGroups + ' 组）') : ('Load more routes (' + remainGroups + ' groups remaining)');
    } else {
      el.hidden = true;
      el.textContent = L('Load more routes', '加载更多航线');  /* 清掉 Loading 残留，防下次显示闪错文本 */
    }
  }

  function bindCardActions(fromIdx) {
    if (!els.cardsView) return;
    var from = fromIdx || 0;
    /* start the entrance animation only after the nodes are in the DOM,
       so freshly rendered cards are never stuck at opacity:0 */
    var cards = els.cardsView.querySelectorAll('.rate-card');
    for (var c = from; c < cards.length; c++) {
      (function (card, idx) {
        setTimeout(function () { card.classList.add('visible'); }, (idx - from) * 45);
      })(cards[c], c);
    }
    /* 卡片内部交互（remarks/价格锁定/明细折叠/Inquire）已全部改为
       cardsView 上的事件委托（见 bindPriceLock）——价格区随折叠切换
       整段重渲染后监听不丢，无需逐元素重绑 */
  }

  function applyTitle() {
    var ms = (DATA && DATA.meta && DATA.meta.stats) || null;
    var totalNum = ms ? Number(ms.records || ms.routes || RATES.length) : RATES.length;
    if (isFeaturedView()) {
      els.title.textContent = L('Featured Fresh Lanes (≤7 days)', '精选新鲜航线（≤7 天）');
      if (els.count) {
        els.count.textContent = featuredCountText(Math.min(30, RATES.length), ms, totalNum);
      }
    } else {
      els.title.textContent = L('Search Results', '搜索结果');
    }
  }

  /* ---------- Filter (fuzzy + multi-keyword + smart resolve) ---------- */
  function parseMultiKeyword(val) {
    if (!val) return [];
    return val.split(/[\s,]+/).filter(function (s) { return s.length > 0; });
  }

  /* Resolve a free-text keyword to candidate codes.
     Priority: exact code → prefix code → fuzzy (EN city / airport name / CN city).
     Only codes that exist in the live rate table for that field are returned. */
  function resolveAirportKeyword(kw, type) {
    var k = kw.toUpperCase();
    var live = liveCodes(type);
    var i, out;

    for (i = 0; i < live.length; i++) {
      if (live[i].toUpperCase() === k) return [live[i]];
    }
    out = [];
    for (i = 0; i < live.length; i++) {
      if (live[i].toUpperCase().indexOf(k) === 0) out.push(live[i]);
    }
    if (out.length) return out;
    var matches = matchAirports(kw, type);
    out = [];
    for (i = 0; i < matches.length; i++) out.push(matches[i].code);
    return out;
  }

  function resolveCarrierKeyword(kw) {
    var k = kw.toUpperCase();
    var live = liveCodes('carrier');
    var i, out;

    for (i = 0; i < live.length; i++) {
      if (live[i].toUpperCase() === k) return [live[i]];
    }
    out = [];
    for (i = 0; i < live.length; i++) {
      if (live[i].toUpperCase().indexOf(k) === 0) out.push(live[i]);
    }
    if (out.length) return out;
    var matches = matchCarriers(kw);
    out = [];
    for (i = 0; i < matches.length; i++) out.push(matches[i].code);
    return out;
  }

  /* True when `word` appears in `text` as a whole word (or as a prefix of
     one), so "CA" matches "CA Air China" but not "China Cargo Airlines". */
  function nameHasWord(text, word) {
    if (!text || !word) return false;
    var t = String(text).toUpperCase();
    var w = String(word).toUpperCase();
    var idx = t.indexOf(w);
    if (idx === -1) return false;
    /* Every occurrence must start a word. */
    while (idx !== -1) {
      var before = idx === 0 ? ' ' : t.charAt(idx - 1);
      var after = t.charAt(idx + w.length) || ' ';
      if (!/[A-Z0-9]/.test(before) && !/[A-Z0-9]/.test(after)) return true;
      idx = t.indexOf(w, idx + 1);
    }
    return false;
  }

  /* ---------- Advanced filters（More filters 面板） ---------- */
  var AF = { service: '', transit: '', maxPrice: '', tier: '', via: '' };

  function afActiveCount() {
    var n = 0;
    if (AF.service) n++;
    if (AF.transit) n++;
    if (AF.maxPrice !== '' && AF.maxPrice != null) n++;
    if (AF.tier) n++;
    if (AF.via) n++;
    return n;
  }

  /* "1D" / "2-3D" / "4-5D" → 上限天数；无数据返回 null（不过滤） */
  function ttMaxDays(tt) {
    var s = String(tt || '');
    var m = s.match(/(\d+)\s*-\s*(\d+)/);
    if (m) return parseInt(m[2], 10);
    var m2 = s.match(/(\d+)/);
    return m2 ? parseInt(m2[1], 10) : null;
  }

  function applyAdvanced(list) {
    if (!AF.service && !AF.transit && !AF.tier && !AF.via && (AF.maxPrice === '' || AF.maxPrice == null)) return list;
    var hasMax = AF.maxPrice !== '' && AF.maxPrice != null;
    var maxNum = hasMax ? parseFloat(AF.maxPrice) : NaN;
    var viaNeedle = (AF.via || '').trim().toUpperCase();
    return list.filter(function (r) {
      if (hasMax && !isNaN(maxNum) && r.on_request) return false;
      if (r.on_request && !viaNeedle) return !AF.service || r.service === AF.service;
      if (AF.service && r.service !== AF.service) return false;
      if (viaNeedle) {
        var parts = String(r.routing || '').toUpperCase().split('-').filter(Boolean);
        var mids = parts.length > 2 ? parts.slice(1, -1) : [];
        if (mids.indexOf(viaNeedle) === -1) return false;
      }
      if (AF.tier) {
        var tv = r['p' + AF.tier];
        if (tv == null || tv === '') return false;
      }
      if (hasMax && !isNaN(maxNum)) {
        var pv = parseFloat(r.p100);
        if (isNaN(pv) || pv > maxNum) return false;
      }
      if (AF.transit) {
        var d = ttMaxDays(r.tt);
        if (d != null && d > parseInt(AF.transit, 10)) return false;
      }
      return true;
    });
  }

  function runFilter() {
    var polKw = parseMultiKeyword(els.pol.value.trim());
    var podKw = parseMultiKeyword(els.pod.value.trim());
    var carrKw = parseMultiKeyword(els.carrier.value.trim());

    /* Each keyword resolves to a LIST of candidate codes.
       Semantics: keyword groups are AND-ed; codes inside one group are OR-ed.
       e.g. POL="SZX LA" -> (SZX OR LAX-ish candidates) AND ... */
    var polGroups = [], podGroups = [], carrGroups = [];
    var a, b, c, i, j;

    for (a = 0; a < polKw.length; a++) {
      var rc = resolveAirportKeyword(polKw[a], 'pol');
      polGroups.push(rc.length ? rc : [polKw[a].toUpperCase()]);
    }
    for (b = 0; b < podKw.length; b++) {
      var rp = resolveAirportKeyword(podKw[b], 'pod');
      podGroups.push(rp.length ? rp : [podKw[b].toUpperCase()]);
    }
    for (c = 0; c < carrKw.length; c++) {
      var rca = resolveCarrierKeyword(carrKw[c]);
      carrGroups.push(rca.length ? rca : [carrKw[c].toUpperCase()]);
    }

    /* Match one group against a record field — true if ANY candidate hits.
       Codes are compared exactly; a fuzzy airport keyword that resolved to a
       code must not match a different code by accident. */
    function matchGroup(field, group) {
      for (var k = 0; k < group.length; k++) {
        var needle = group[k];
        var val = (field || '').toUpperCase();
        if (val === needle) return true;
        /* Allow a partial code only when it is a genuine prefix of the value
           (so "SX" still finds "SZX"). */
        if (val.indexOf(needle) === 0) return true;
      }
      return false;
    }

    var result = RATES.filter(function (r) {
      /* POL: every keyword group must match (AND), any code inside a group works (OR) */
      for (i = 0; i < polGroups.length; i++) {
        if (!matchGroup(r.pol, polGroups[i])) return false;
      }
      /* POD */
      for (j = 0; j < podGroups.length; j++) {
        if (!matchGroup(r.pod, podGroups[j])) return false;
      }
      /* Carrier: match the code exactly, or the carrier name on a word
         boundary. A plain substring test would make "CA" also match
         "China Cargo Airlines" (the "CA" inside "Cargo"). */
      for (var m = 0; m < carrGroups.length; m++) {
        var hit = false;
        for (var n = 0; n < carrGroups[m].length; n++) {
          var cn = carrGroups[m][n];
          if ((r.carrier || '').toUpperCase() === cn) { hit = true; break; }
          var cinfo = CARRIERS[r.carrier];
          if (cinfo && nameHasWord(cinfo.name, cn) ) { hit = true; break; }
          if (cinfo && nameHasWord(cinfo.name_cn, cn)) { hit = true; break; }
        }
        if (!hit) return false;
      }
      return true;
    });

    result = applyAdvanced(result);

    if (currentSort.key) {
      result.sort(function (a, b) {
        var va = parseFloat((a[currentSort.key] || '').toString().replace(/[^0-9.]/g, '')) || Infinity;
        var vb = parseFloat((b[currentSort.key] || '').toString().replace(/[^0-9.]/g, '')) || Infinity;
        if (currentSort.key === 'pol' || currentSort.key === 'pod' || currentSort.key === 'carrier') {
          va = a[currentSort.key] || ''; vb = b[currentSort.key] || '';
          return va < vb ? -1 * currentSort.dir : va > vb ? 1 * currentSort.dir : 0;
        }
        return (va - vb) * currentSort.dir;
      });
    }

    /* 单询航线（无公开运价）：仅在按起运港/目的港筛选时出现，
       并且无论按哪一列排序，都固定排在结果最底部 */
    var hasRouteFilter = !!(els.pol.value.trim() || els.pod.value.trim());
    var priced = [], onreq = [];
    for (var q = 0; q < result.length; q++) {
      if (result[q].on_request) { if (hasRouteFilter) onreq.push(result[q]); }
      else priced.push(result[q]);
    }
    onreq.sort(function (a, b) {
      var ka = a.pol + '>' + a.pod + '>' + a.carrier;
      var kb = b.pol + '>' + b.pod + '>' + b.carrier;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    result = priced.concat(onreq);

    /* 推广价硬置顶（20261118f）：带 priority 的包机航线无论按哪列排序都排最前
       （业务要求：在推广的航线永远第一眼可见），组内保持密度序（构建侧已排序） */
    var promoRows = [], otherRows = [];
    for (var pi = 0; pi < result.length; pi++) {
      var pr = result[pi];
      if (pr && pr.charter && typeof pr.priority === 'number' && !pr.on_request) promoRows.push(pr);
      else otherRows.push(pr);
    }
    if (promoRows.length) result = promoRows.concat(otherRows);

    /* 重渲染前记住用户锁定的一档价格，渲染后恢复（搜索框 blur 触发的
       doFilter 会重建 tbody，否则用户刚点选的价格会被冲掉） */
    var lockInfo = getLockInfo();
    applyTitle();
    render(result.length ? result : []);
    applyLockInfo(lockInfo);
    var totalRows = priced.length + onreq.length;
    els.count.textContent = priced.length
      ? (isZh
          ? (priced.length + ' 条有价报价' + (onreq.length ? (' + ' + onreq.length + ' 条待询价（共 ' + totalRows + ' 行）') : ''))
          : (priced.length + ' priced quote' + (priced.length > 1 ? 's' : '') + (onreq.length ? (' + ' + onreq.length + ' on-request (' + totalRows + ' rows)') : '')))
      : (onreq.length
          ? (isZh ? (onreq.length + ' 条待询价（共 ' + totalRows + ' 行）') : (onreq.length + ' on-request (' + totalRows + ' rows)'))
          : '');

    /* 站点统计：搜索行为上报（js/stats.js 提供，未加载时静默跳过） */
    if (typeof window.onestepTrack === 'function') {
      window.onestepTrack('search', {
        p: (els.pol.value || '').trim().toUpperCase(),
        o: (els.pod.value || '').trim().toUpperCase(),
        c: (els.carrier.value || '').trim().toUpperCase(),
        n: priced.length
      });
    }
    return result;
  }

  function doFilter() {
    /* 只有带查询条件（POL/POD/航司/高级筛选）的过滤才算「主动搜索」，
       首页排序/翻页不触发 CargoX 提示 */
    var searching = els.pol.value.trim() || els.pod.value.trim() || els.carrier.value.trim() || afActiveCount();
    if (searching) {
      _cxSearched = true;
    }
    var result = runFilter();
    /* 全量数据还在后台加载：先出的结果是精选子集，提示用户并等全量到齐自动重过滤 */
    if (searching && !_fullReady && els.count && els.count.textContent) {
      els.count.textContent += ' · loading full table…';
    }
    if (result && result.length) {
      Analytics.search(els.pol.value.trim(), els.pod.value.trim(), els.carrier.value.trim());
    }
  }

  function debouncedFilter() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () { doFilter(); }, 280);
  }

  function doReset() {
    _cxSearched = false;
    els.pol.value = ''; els.pod.value = ''; els.carrier.value = '';
    var afClr = document.getElementById('af-clear');
    if (afClr) afClr.click();
    var afPanel = document.getElementById('af-panel');
    var afToggle = document.getElementById('af-toggle');
    if (afPanel) afPanel.hidden = true;
    if (afToggle) afToggle.setAttribute('aria-expanded', 'false');
    if (typeof HERO_PAGE !== 'undefined') { HERO_PAGE = 0; if (typeof renderHeroCard === 'function') renderHeroCard(); }
    currentSort = { key: null, dir: 1 };
    updateSortArrows();
    applyTitle();
    render(defaultView());
    els.count.textContent = '';
    updateURL();
    Analytics.reset();
  }

  /* ---------- Filter tags ---------- */
  function renderFilters() {
    if (!els.filtersContainer) return;
    var tags = [];
    if (els.pol.value.trim()) tags.push({ label: 'POL: ' + els.pol.value.trim(), clear: function () { els.pol.value = ''; debouncedFilter(); updateURL(); } });
    if (els.pod.value.trim()) tags.push({ label: 'POD: ' + els.pod.value.trim(), clear: function () { els.pod.value = ''; debouncedFilter(); updateURL(); } });
    if (els.carrier.value.trim()) tags.push({ label: 'Carrier: ' + els.carrier.value.trim(), clear: function () { els.carrier.value = ''; debouncedFilter(); updateURL(); } });
    if (currentSort.key) tags.push({ label: 'Sort: ' + (currentSort.key.charAt(0) === 'p' ? '+' + currentSort.key.slice(1) + 'KG' : currentSort.key) + ' ' + (currentSort.dir > 0 ? '\u2191' : '\u2193'), clear: function () { currentSort = { key: null, dir: 1 }; updateSortArrows(); debouncedFilter(); updateURL(); } });

    if (tags.length === 0) { els.filtersContainer.innerHTML = ''; return; }
    var html = '';
    for (var i = 0; i < tags.length; i++) {
      html += '<span class="filter-tag">' + esc(tags[i].label) + '<span class="remove" data-i="' + i + '" role="button" aria-label="Remove filter">&times;</span></span>';
    }
    els.filtersContainer.innerHTML = html;
    var removes = els.filtersContainer.querySelectorAll('.remove');
    for (var j = 0; j < removes.length; j++) {
      (function (idx) {
        removes[j].addEventListener('click', function () { tags[idx].clear(); renderFilters(); });
      })(j);
    }
  }

  /* ---------- Sort arrows ---------- */
  function updateSortArrows() {
    if (!els.table) return;
    var headers = els.table.querySelectorAll('th[data-sort]');
    for (var i = 0; i < headers.length; i++) {
      var key = headers[i].getAttribute('data-sort');
      var arrow = headers[i].querySelector('.sort-arrow');
      if (arrow) arrow.remove();
      if (currentSort.key === key) {
        var span = document.createElement('span');
        span.className = 'sort-arrow';
        span.textContent = currentSort.dir > 0 ? ' \u25B2' : ' \u25BC';
        headers[i].appendChild(span);
      }
    }
  }

  /* ---------- URL sync ---------- */
  function updateURL() {
    try {
      var params = new URLSearchParams();
      if (els.pol.value.trim()) params.set('pol', els.pol.value.trim());
      if (els.pod.value.trim()) params.set('pod', els.pod.value.trim());
      if (els.carrier.value.trim()) params.set('carrier', els.carrier.value.trim());
      if (AF.via) params.set('via', AF.via);
      if (AF.tier) params.set('tier', AF.tier);
      if (currentSort.key) { params.set('sort', currentSort.key); params.set('dir', currentSort.dir); }
      var newURL = window.location.pathname + (params.toString() ? '?' + params.toString() : '');
      window.history.replaceState({}, '', newURL);
    } catch (e) {}
  }

  function restoreFromURL() {
    try {
      var params = new URLSearchParams(window.location.search);
      if (params.get('pol') && els.pol) els.pol.value = params.get('pol');
      if (params.get('pod') && els.pod) els.pod.value = params.get('pod');
      if (params.get('carrier') && els.carrier) els.carrier.value = params.get('carrier');
      if (params.get('sort')) {
        currentSort.key = params.get('sort');
        currentSort.dir = parseInt(params.get('dir')) || 1;
        updateSortArrows();
      }
      if (params.get('tier')) {
        AF.tier = params.get('tier');
        var tBtn = document.querySelector('#af-tier .af-seg-btn[data-tier="' + AF.tier + '"]');
        if (tBtn) {
          document.querySelectorAll('#af-tier .af-seg-btn').forEach(function (b) { b.classList.remove('active'); });
          tBtn.classList.add('active');
        }
      }
      if (params.get('via')) {
        AF.via = params.get('via').toUpperCase();
        var ve = document.getElementById('af-via');
        if (ve) ve.value = AF.via;
      }
      if (els.pol.value.trim() || els.pod.value.trim() || els.carrier.value.trim() || AF.tier || AF.via) {
        setTimeout(function () { doFilter(); }, 120);
      }
    } catch (e) {}
  }

  /* ---------- Column hover (desktop) ----------
     事件挂在整格 td.col-price 上：鼠标在格子任意位置（含空白边缘）都能触发，
     列高亮实时跟手，移开立刻清除 */
  function bindHover() {
    if (!els.body) return;
    els.body.addEventListener('mouseover', function (e) {
      var td = e.target.closest('td.col-price');
      if (!td || td.classList.contains('onreq-cell')) return;
      var span = td.querySelector('.price');
      var tier = span ? span.getAttribute('data-tier') : null;
      if (!tier) return;
      var cells = els.body.querySelectorAll('td.col-price .price[data-tier="' + tier + '"]');
      for (var i = 0; i < cells.length; i++) cells[i].closest('td').classList.add('col-hover');
      var th = els.table.querySelector('thead th.col-' + tier);
      if (th) th.classList.add('col-hover');
    });
    els.body.addEventListener('mouseout', function (e) {
      var td = e.target.closest('td.col-price');
      if (!td) return;
      els.body.querySelectorAll('td.col-price.col-hover').forEach(function (n) { n.classList.remove('col-hover'); });
      els.table.querySelectorAll('thead th.col-hover').forEach(function (n) { n.classList.remove('col-hover'); });
    });
  }

  /* ---------- Price lock (desktop click) ----------
     整格可点：点击 td.col-price 任意位置即锁定该档价格（空档除外）。
     locked 同时挂在 td（视觉：整格变橙）与 span（数据：data-tier/文本供询价上下文）上 */
  function getLockInfo() {
    var n = els.body.querySelector('td.col-price.locked .price');
    if (!n) return null;
    var tr = n.closest('tr');
    return { route: tr ? tr.getAttribute('data-route') : '', tier: n.getAttribute('data-tier') };
  }
  function applyLockInfo(info) {
    if (!info || !info.tier) return;
    var cells = els.body.querySelectorAll('.price[data-tier="' + info.tier + '"]');
    for (var i = 0; i < cells.length; i++) {
      var tr = cells[i].closest('tr');
      if (tr && tr.getAttribute('data-route') === info.route) {
        cells[i].classList.add('locked');
        var p = cells[i].closest('td');
        if (p) p.classList.add('locked');
        return;
      }
    }
  }
  /* ---------- 滚动手势守卫（20261119）----------
     航线栏/摘要条整条可点后，iOS Safari 在手指滑动页面时（位移极小）仍会
     合成 click，导致"滚到哪张卡哪张卡被误展开"。守卫：touchstart 记录起点，
     touchmove 位移超过 8px 判定为滚动，随后合成的 click 在本容器内一律忽略；
     静止点按（真实点击）不受影响。 */
  function bindScrollGuard(el) {
    var st = { x: 0, y: 0, moved: false };
    el.addEventListener('touchstart', function (e) {
      var t = e.touches && e.touches[0];
      if (!t) return;
      st.x = t.clientX; st.y = t.clientY; st.moved = false;
    }, { passive: true });
    el.addEventListener('touchmove', function (e) {
      var t = e.touches && e.touches[0];
      if (!t) return;
      if (Math.abs(t.clientX - st.x) > 8 || Math.abs(t.clientY - st.y) > 8) st.moved = true;
    }, { passive: true });
    return st;
  }

  function bindPriceLock() {
    if (!els.body) return;
    var bodyGuard = bindScrollGuard(els.body);
    els.body.addEventListener('click', function (e) {
      if (bodyGuard.moved) return;   /* 滚动后合成的 click，忽略 */
      /* 组头行：包机摘要行（点航线/价格/比重/箭头任意位置）与多比重组头
         （点航线栏/比重列展开；价格格保留锁定行为）都切换展开态 */
      var headTr = e.target.closest('tr.grp-charter-head, tr.grp-mr-head');
      if (headTr && headTr.dataset.gkey) {
        var isMr = headTr.classList.contains('grp-mr-head');
        if (!isMr || !e.target.closest('td.col-price')) {
          e.stopPropagation();
          toggleGroup(headTr.dataset.gkey);
          return;
        }
      }
      var td = e.target.closest('td.col-price');
      if (!td || td.classList.contains('onreq-cell')) return;
      var span = td.querySelector('.price');
      if (!span || span.classList.contains('empty')) return;
      e.stopPropagation();
      if (span.classList.contains('locked')) {
        span.classList.remove('locked');
        td.classList.remove('locked');
      } else {
        els.body.querySelectorAll('.price.locked').forEach(function (n) {
          n.classList.remove('locked');
          if (n.closest) { var p = n.closest('td'); if (p) p.classList.remove('locked'); }
        });
      span.classList.add('locked');
      td.classList.add('locked');
      var rowTr = td.closest('tr');
      var rInfo = rowTr ? (rowTr.getAttribute('data-route') || '') : '';
      var tier = span.getAttribute('data-tier') || '';
      var copyStr = (rInfo + (tier ? (' +' + tier + 'kg') : '') + ' ' + (span.textContent || '').trim()).trim();
      if (copyStr && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(copyStr).catch(function () {});
        var toast = document.getElementById('copy-toast');
        if (!toast) {
          toast = document.createElement('div');
          toast.id = 'copy-toast';
          toast.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:999;background:#0A2E5C;color:#fff;padding:8px 16px;border-radius:999px;font-size:12px;font-weight:700;box-shadow:0 8px 24px rgba(10,46,92,0.28);';
          document.body.appendChild(toast);
        }
        toast.textContent = L('Copied: ', '已复制：') + copyStr;
        toast.style.display = 'block';
        clearTimeout(toast._t);
        toast._t = setTimeout(function () { toast.style.display = 'none'; }, 2400);
      }
      }
    });

    /* 移动卡片：全部内部交互走事件委托（重渲染免疫）——
       明细折叠 / Inquire / remarks / 价格格锁定 / 多比重折叠 */
    if (els.cardsView) {
      var cardGuard = bindScrollGuard(els.cardsView);
      els.cardsView.addEventListener('click', function (e) {
        if (cardGuard.moved) return;   /* 滚动后合成的 click，忽略（防 iOS 滑动误展开） */
        var card = e.target.closest('.rate-card');
        if (!card) return;
        /* 明细折叠（Layer 4） */
        var stg = e.target.closest('.rc-summary-toggle');
        if (stg) {
          var box = card.querySelector('.rc-collapse');
          if (box) {
            var o = box.classList.toggle('open');
            stg.classList.toggle('open', o);
            stg.setAttribute('aria-expanded', o ? 'true' : 'false');
          }
          return;
        }
        /* Inquire 文字链 */
        if (e.target.closest('.rc-inquire-link')) {
          e.stopPropagation();
          openInquiry(card.getAttribute('data-route'));
          return;
        }
        /* remarks 二级折叠 */
        var rk = e.target.closest('.rc-remarks-toggle');
        if (rk) {
          rk.classList.toggle('open');
          var txt = rk.parentElement.querySelector('.rc-remarks-text');
          if (txt) txt.style.display = rk.classList.contains('open') ? 'block' : 'none';
          return;
        }
        /* 价格格锁定 */
        var pc = e.target.closest('.rc-price-cell');
        if (pc && !pc.classList.contains('empty')) {
          var lockedL = card.querySelectorAll('.rc-price-cell.locked');
          for (var k = 0; k < lockedL.length; k++) lockedL[k].classList.remove('locked');
          pc.classList.toggle('locked');
          return;
        }
        /* 多比重折叠：指示条或航线栏 → 整段重渲染价格区 */
        var sum = e.target.closest('.rc-more-sum');
        if (!sum) {
          if (!e.target.closest('.rc-head')) return;
          sum = card.querySelector('.rc-more-sum');
          if (!sum) return;
        }
        var gk = sum.getAttribute('data-gkey');
        var d = gk && _cardData[gk];
        if (!gk || !d) return;
        var open = !_charterOpen[gk];
        _charterOpen[gk] = open;
        var pbox = card.querySelector('.rc-prices');
        if (!pbox) return;
        pbox.outerHTML = priceSectionHtml(d.r, d.vars, open);
      });
    }
  }

  /* ---------- Direct Contact Card (No Form) ---------- */
  window.openInquiry = function (route) {
    if (typeof window.onestepTrack === 'function') window.onestepTrack('cta', { k: 'inquiry' });
    var rawRoute = (route || '').trim();
    var isGeneric = !rawRoute || rawRoute === 'General inquiry' || rawRoute === 'Quick inquiry' || rawRoute === 'General air freight inquiry';
    var routeText = isGeneric ? L('General air freight inquiry', '空运运价咨询') : rawRoute;
    var extra = contextSummary();
    var msgLines = ['Hi ONESTEP GSC, I would like to inquire about: ' + routeText];
    if (extra && extra.length) {
      msgLines.push('');
      for (var i = 0; i < extra.length; i++) msgLines.push('• ' + extra[i]);
    }
    var msg = msgLines.join('\n');

    var chip = document.getElementById('contact-route-chip');
    if (chip) {
      if (!isGeneric) {
        chip.textContent = rawRoute;
        chip.hidden = false;
      } else {
        chip.textContent = '';
        chip.hidden = true;
      }
    }

    if (els.contactCard) {
      els.contactCard.classList.add('open');
    }
    if (els.fabContact) els.fabContact.classList.add('active');
    hideFabBubble(true);
  };
  function closeInquiry() {
    if (els.contactCard) els.contactCard.classList.remove('open');
    if (els.fabContact) els.fabContact.classList.remove('active');
    document.body.style.overflow = '';
  }
  window.closeInquiry = closeInquiry;

  /* ---------- Contact helpers: email & contactChannel ---------- */

  /* Build a contactChannel deep link. `text` is prefilled in the chat box. */
  function waLink() { return '/contact/'; }

  /* Summarise the current on-screen context (filters + locked price) so the
     sales manager knows exactly what the customer is looking at. */
  /* Fallback route when the customer has not filtered anything yet.
     Without it the "Confirm Space Now" email would reach the manager with
     no route information at all, which makes the enquiry useless. */
  function currentRouteFallback() {
    var holder = document.querySelector('#rates-body tr[data-route]') ||
                 document.querySelector('#cards-view .rate-card[data-route]');
    if (holder) {
      var raw = holder.getAttribute('data-route') || '';
      var parts = raw.split('|');
      var route = parts[0].trim();
      var carrier = parts[1] ? parts[1].trim() : '';
      return { route: route, carrier: carrier };
    }
    return null;
  }

  function contextSummary() {
    var lines = [];
    var pol = els.pol ? els.pol.value.trim() : '';
    var pod = els.pod ? els.pod.value.trim() : '';
    var carrier = els.carrier ? els.carrier.value.trim() : '';
    if (pol) lines.push('Origin (POL): ' + pol);
    if (pod) lines.push('Destination (POD): ' + pod);
    if (carrier) lines.push('Carrier: ' + carrier);

    /* any locked price cell = the customer picked a specific tier */
    var locked = document.querySelectorAll('#rates-body .price.locked');
    for (var i = 0; i < locked.length; i++) {
      var tier = locked[i].getAttribute('data-tier');
      var txt = locked[i].textContent.replace(/\s+/g, ' ').trim();
      var tr = locked[i].closest('tr');
      var route = tr ? tr.getAttribute('data-route') : '';
      lines.push('Selected rate: ' + (route ? route + ' — ' : '') + '+' + tier + 'kg @ ' + txt);
    }

    /* Nothing selected and nothing filtered: fall back to the route the
       customer is currently looking at, so the enquiry still has context. */
    if (!lines.length) {
      var fb = currentRouteFallback();
      if (fb) {
        lines.push('Viewing route: ' + fb.route + (fb.carrier ? ' (' + fb.carrier + ')' : ''));
        lines.push('(No specific filters or price tier selected — please advise on the route above.)');
      }
    }
    return lines;
  }

  function mailToManager() {
    try { window.location.href = isZh ? '/zh/contact/' : '/contact/'; } catch (e) {}
  }
  window.mailToManager = mailToManager;

  /* "Confirm Space Now" — no form, straight to the manager's inbox.
     The body carries the full context of what the customer was looking at. */
  function sendSpaceRequest(origin) {
    var ctx = contextSummary();
    var subject = '[ONESTEP] Space Confirmation Request';
    /* Work out the route for the subject line: prefer a locked price cell,
       otherwise fall back to the current POL/POD filters. */
    var routeKey = '';
    for (var c = 0; c < ctx.length; c++) {
      var rm = ctx[c].match(/([A-Z]{3})\s*→\s*([A-Z]{3})/);
      if (rm) { routeKey = rm[1] + '→' + rm[2]; break; }
    }
    if (!routeKey) {
      var pol = els.pol ? els.pol.value.trim().toUpperCase() : '';
      var pod = els.pod ? els.pod.value.trim().toUpperCase() : '';
      if (pol && pod && /^[A-Z]{3}$/.test(pol) && /^[A-Z]{3}$/.test(pod)) routeKey = pol + '→' + pod;
    }
    if (routeKey) subject = '[ONESTEP] Space Confirmation Request — ' + routeKey;
    var body = [
      'Hi ONESTEP Global Team,',
      '',
      'I would like to confirm space on the following route.',
      ''
    ];
    if (ctx.length) {
      body.push('Current selection:');
      for (var i = 0; i < ctx.length; i++) body.push('  • ' + ctx[i]);
      body.push('');
    }
    body.push('Please send me a confirmed quotation with stable space options and total transit time.');
    body.push('');
    body.push('My details:');
    body.push('  Name: ');
    body.push('  Company: ');
    body.push('  Email: ');
    body.push('  contactChannel: ');
    body.push('  Cargo description: ');
    body.push('  Weight & volume: ');
    body.push('');
    body.push('Source: ' + window.location.href);
    body.push('Requested from: ' + (origin || 'website') + ' at ' + new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC');
    window.mailToManager(subject, body);
  }
  window.sendSpaceRequest = sendSpaceRequest;
  /* ---------- Inquiry form ---------- */
  function collectForm() {
    var g = function (id) { var n = document.getElementById(id); return n ? n.value.trim() : ''; };
    return {
      name: g('iname'), company: g('icompany'), email: g('iemail'),
      contactChannel: g('icontactChannel'), cargo: g('icargo'), weight: g('iweight')
    };
  }

  function inquiryLines(f, extra) {
    var route = els.modalRoute ? els.modalRoute.textContent : 'General inquiry';
    var lines = [
      'Hi ONESTEP Global Team,',
      '',
      'I would like to inquire about the following route:',
      route,
      ''
    ];
    if (extra && extra.length) {
      lines.push('Current selection:');
      for (var i = 0; i < extra.length; i++) lines.push('  • ' + extra[i]);
      lines.push('');
    }
    lines.push('Name: ' + f.name);
    lines.push('Company: ' + f.company);
    lines.push('Email: ' + f.email);
    lines.push('contactChannel: ' + f.contactChannel);
    if (f.cargo) lines.push('Cargo description: ' + f.cargo);
    if (f.weight) lines.push('Weight & volume: ' + f.weight);
    lines.push('');
    lines.push('Please send me a confirmed quotation.');
    lines.push('');
    lines.push('Best regards,');
    lines.push(f.name || '');
    lines.push('');
    lines.push('Source: ' + window.location.href);
    return lines;
  }

  var inquirySubmitting = false;
  async function submitInquiry(e) {
    e.preventDefault();
    if (inquirySubmitting) return;
    var form = e.currentTarget;
    var submitBtn = form.querySelector('button[type="submit"]');
    var submitLabel = submitBtn ? submitBtn.querySelector('span') : null;
    var oldLabel = submitLabel ? submitLabel.textContent : 'Send Inquiry';
    var status = document.getElementById('lead-submit-status');
    if (!status) {
      status = document.createElement('p');
      status.id = 'lead-submit-status';
      status.className = 'form-hint lead-status';
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
      form.appendChild(status);
    }
    var f = collectForm();
    var reqIds = [
      ['iname', L('Please enter your name.', '请填写您的姓名。')],
      ['icompany', L('Please enter your company name.', '请填写公司名称。')],
      ['iemail', L('Please enter a valid email address.', '请填写有效邮箱。')],
      ['icontactChannel', L('Please enter your contactChannel or phone number.', '请填写 contactChannel 或联系电话。')]
    ];
    for (var ri = 0; ri < reqIds.length; ri++) {
      var inp = document.getElementById(reqIds[ri][0]);
      if (!inp) continue;
      var val = inp.value.trim();
      var invalid = !val || (reqIds[ri][0] === 'iemail' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val));
      if (invalid) {
        inp.setCustomValidity(reqIds[ri][1]);
        inp.reportValidity();
        inp.addEventListener('input', function clearVal() { this.setCustomValidity(''); this.removeEventListener('input', clearVal); });
        return;
      }
      inp.setCustomValidity('');
    }
    var route = els.modalRoute ? els.modalRoute.textContent : L('General inquiry', '一般询价');
    var extra = contextSummary();
    var lines = inquiryLines(f, extra);
    var payload = {
      route: route,
      name: f.name, company: f.company, email: f.email,
      contact: f.contactChannel, cargo: f.cargo, weight: f.weight,
      message: lines.join('\n').slice(0, 1500),
      source: 'web-form'
    };
    var mm = String(route).match(/^([A-Z]{3})\s*\u2192\s*([A-Z]{3})/);
    if (mm) { payload.pol = mm[1]; payload.pod = mm[2]; }
    var cm = String(route).match(/\|\s*([A-Z0-9]{2})\b/);
    if (cm) payload.carrier = cm[1];

    inquirySubmitting = true;
    if (submitBtn) submitBtn.disabled = true;
    if (submitLabel) submitLabel.textContent = 'Sending…';
    status.className = 'form-hint lead-status';
    status.textContent = 'Submitting your inquiry. Please wait and do not close this window.';

    var result = { response: null, data: null };
    try {
      result = { response: { ok: false, status: 410 }, data: { error: 'disabled' } };
    } catch (err) {
      result = { response: null, data: null };
    }
    var response = result.response;
    var accepted = !!response && response.ok && (!result.data || result.data.ok !== false);
    var uncertain = !response || (window.OnestepApi && window.OnestepApi.isUncertainLeadFailure
      ? window.OnestepApi.isUncertainLeadFailure(null, response)
      : response.status >= 500 || response.status === 408 || response.status === 429);

    inquirySubmitting = false;
    if (accepted) {
      status.className = 'form-hint lead-status is-success';
      status.textContent = 'Inquiry received. Our team will review it during China business hours (Mon–Sat, 09:00–18:00 UTC+8). Quotations remain subject to shipment and booking confirmation.';
      if (submitLabel) submitLabel.textContent = 'Inquiry Sent';
      if (submitBtn) { submitBtn.disabled = true; submitBtn.classList.add('is-success'); }
      Analytics.send({ type: 'lead_saved', route: route });
    } else if (uncertain) {
      status.className = 'form-hint lead-status is-warning';
      status.textContent = 'The submission status is unknown and your inquiry may already have been received. Do not submit again; use contactChannel, email or Copy details below and mention that you already submitted the form.';
      if (submitLabel) submitLabel.textContent = 'Submission Status Unknown';
      if (submitBtn) submitBtn.disabled = true;
    } else {
      status.className = 'form-hint lead-status is-error';
      status.textContent = 'The inquiry was not submitted. Please check your connection and try again, or use contactChannel / email / Copy details below.';
      if (submitLabel) submitLabel.textContent = oldLabel;
      if (submitBtn) submitBtn.disabled = false;
    }
    Analytics.send({ type: 'inquiry', route: route });
  }
  window.submitInquiry = submitInquiry;

  function waTextFromForm(f, route, extra) {
    var t = 'Hi ONESTEP Global Team, I would like to inquire about:\n' + (route || 'General inquiry');
    if (extra && extra.length) { t += '\n\n'; for (var i = 0; i < extra.length; i++) t += '• ' + extra[i] + '\n'; }
    t += '\n\nName: ' + f.name + '\nCompany: ' + f.company + '\nEmail: ' + f.email +
      '\ncontactChannel: ' + f.contactChannel;
    if (f.cargo) t += '\nCargo: ' + f.cargo;
    if (f.weight) t += '\nWeight & volume: ' + f.weight;
    return t;
  }

  function copyText(text, btn) {
    var done = function () {
      if (!btn) return;
      var span = btn.querySelector('span');
      var old = span ? span.textContent : '';
      if (span) span.textContent = 'Copied!';
      btn.classList.add('copied');
      setTimeout(function () { if (span) span.textContent = old; btn.classList.remove('copied'); }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  function toggleContact() {
    if (!els.contactCard) return;
    var open = els.contactCard.classList.toggle('open');
    if (els.fabContact) els.fabContact.classList.toggle('active', open);
    if (open) hideFabBubble(true);
  }
  window.toggleContact = toggleContact;

  function hideFabBubble(forever) {
    var bubble = document.getElementById('fab-bubble');
    if (bubble) bubble.classList.remove('show');
    if (forever) { try { localStorage.setItem('fab_bubble_seen', '1'); } catch (e) {} }
  }

  /* ---------- FAB: drag anywhere, snap to screen edges, hint bubble ---------- */
  function bindFabContact() {
    var fab = els.fabContact;
    if (!fab) return;
    var POS_KEY = 'fab_contact_pos';
    var DRAG_PX = 6;
    var suppressClick = false;

    /* restore last position / dock state */
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null'); } catch (e) {}
    if (saved && typeof saved.top === 'number' && isFinite(saved.top)) {
      fab.style.right = 'auto'; fab.style.bottom = 'auto';
      if (saved.dock === 'left') fab.style.left = '0px';
      else if (saved.dock === 'right') fab.style.left = (window.innerWidth - fab.offsetWidth) + 'px';
      else if (typeof saved.left === 'number' && isFinite(saved.left)) fab.style.left = saved.left + 'px';
      fab.style.top = saved.top + 'px';
      if (saved.dock) fab.classList.add(saved.dock === 'left' ? 'docked-left' : 'docked-right');
    }

    function savePos(dock) {
      try {
        localStorage.setItem(POS_KEY, JSON.stringify({
          left: parseFloat(fab.style.left) || 0,
          top: parseFloat(fab.style.top) || 0,
          dock: dock || null
        }));
      } catch (e) {}
    }

    function undock() {
      fab.classList.remove('docked-left', 'docked-right');
      var r = fab.getBoundingClientRect();
      if (r.left <= 8) fab.style.left = '6px';
      else if (window.innerWidth - r.right <= 8) fab.style.left = (window.innerWidth - fab.offsetWidth - 6) + 'px';
      savePos(null);
    }

    var sx = 0, sy = 0, sl = 0, st = 0, dragged = false, dragging = false;

    fab.addEventListener('pointerdown', function (e) {
      if (e.button !== undefined && e.button !== 0) return;
      sx = e.clientX; sy = e.clientY;
      sl = fab.offsetLeft; st = fab.offsetTop;
      dragged = false; dragging = true;
      try { fab.setPointerCapture(e.pointerId); } catch (err) {}
    });

    fab.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var dx = e.clientX - sx, dy = e.clientY - sy;
      if (!dragged && Math.abs(dx) < DRAG_PX && Math.abs(dy) < DRAG_PX) return;
      if (!dragged) {
        dragged = true;
        fab.classList.add('dragging');
        fab.classList.remove('docked-left', 'docked-right');
        /* switch from right/bottom anchoring to left/top so dragging works */
        fab.style.right = 'auto'; fab.style.bottom = 'auto';
        fab.style.left = sl + 'px'; fab.style.top = st + 'px';
        if (els.contactCard) els.contactCard.classList.remove('open');
        fab.classList.remove('active');
      }
      var w = fab.offsetWidth, h = fab.offsetHeight;
      var x = Math.min(Math.max(sl + dx, 0), window.innerWidth - w);
      var y = Math.min(Math.max(st + dy, 0), window.innerHeight - h);
      fab.style.left = x + 'px'; fab.style.top = y + 'px';
    });

    function endDrag() {
      if (!dragging) return;
      dragging = false;
      fab.classList.remove('dragging');
      if (!dragged) return; /* plain click, let the click handler open the card */
      var w = fab.offsetWidth;
      var x = parseFloat(fab.style.left) || 0;
      var dock = null;
      if (x <= 24) dock = 'left';
      else if (x >= window.innerWidth - w - 24) dock = 'right';
      if (dock) {
        fab.style.left = (dock === 'left' ? '0px' : (window.innerWidth - w) + 'px');
        fab.classList.add(dock === 'left' ? 'docked-left' : 'docked-right');
      }
      savePos(dock);
      suppressClick = true;
    }
    fab.addEventListener('pointerup', endDrag);
    fab.addEventListener('pointercancel', endDrag);

    fab.addEventListener('click', function () {
      if (suppressClick) { suppressClick = false; return; }
      if (fab.classList.contains('docked-left') || fab.classList.contains('docked-right')) undock();
      toggleContact();
    });

    /* click anywhere outside card/fab closes the card */
    document.addEventListener('click', function (e) {
      if (!els.contactCard || !els.contactCard.classList.contains('open')) return;
      if (els.contactCard.contains(e.target)) return;
      if (fab.contains(e.target)) return;
      els.contactCard.classList.remove('open');
      fab.classList.remove('active');
    });

    /* first-visit hint bubble */
    var seen = false;
    try { seen = !!localStorage.getItem('fab_bubble_seen'); } catch (e) {}
    if (!seen) {
      setTimeout(function () {
        if (!document.getElementById('fab-bubble')) return;
        fab.classList.toggle('on-left', fab.getBoundingClientRect().left < 150);
        var bubble = document.getElementById('fab-bubble');
        if (bubble) bubble.classList.add('show');
        setTimeout(function () { hideFabBubble(false); }, 6000);
      }, 1500);
    }
  }

  /* ---------- Table header sort ---------- */
  function bindSort() {
    if (!els.table) return;
    var ths = els.table.querySelectorAll('th[data-sort]');
    for (var s = 0; s < ths.length; s++) {
      (function (th) {
        var key = th.getAttribute('data-sort');
        th.classList.add('sortable');
        th.addEventListener('click', function () {
          if (currentSort.key === key) currentSort.dir *= -1;
          else { currentSort.key = key; currentSort.dir = 1; }
          updateSortArrows();
          doFilter();
          updateURL();
        });
      })(ths[s]);
    }
    updateSortArrows();
  }

  /* ---------- Back to top ---------- */
  function bindBackToTop() {
    if (!els.backToTop) return;
    window.addEventListener('scroll', function () {
      if (window.pageYOffset > 400) els.backToTop.classList.add('show');
      else els.backToTop.classList.remove('show');
    }, { passive: true });
    els.backToTop.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  /* ---------- Keyboard shortcuts ---------- */
  function bindShortcuts() {
    document.addEventListener('keydown', function (e) {
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      var inField = (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT');
      if (e.key === '/' && !inField) {
        e.preventDefault();
        if (els.pol) els.pol.focus();
      }
    });
  }

  /* ---------- Init ---------- */
  if (els.btnSearch) els.btnSearch.addEventListener('click', function () { doFilter(); updateURL(); });
  if (els.btnReset) els.btnReset.addEventListener('click', doReset);
  [els.pol, els.pod, els.carrier].forEach(function (inp) {
    if (!inp) return;
    inp.addEventListener('input', function () { debouncedFilter(); updateURL(); });
    inp.addEventListener('change', function () { doFilter(); updateURL(); });
    inp.addEventListener('keypress', function (e) { if (e.key === 'Enter') { doFilter(); updateURL(); } });
  });

  if (els.contactClose) els.contactClose.addEventListener('click', toggleContact);
  bindFabContact();

  document.addEventListener('click', function (e) {
    if (!els.contactCard || !els.contactCard.classList.contains('open')) return;
    if (e.target.closest('#contact-card, #fab-contact, #sticky-inquire-btn, #btn-cta, .rc-inquire-link, #empty-inquire, #empty-inquire-m')) return;
    closeInquiry();
  });

  /* ---- Primary CTAs: one tap → direct contact card (no form) ---- */
  if (els.btnCta) els.btnCta.addEventListener('click', function () { openInquiry('General air freight inquiry'); });
  if (els.stickyInquireBtn) els.stickyInquireBtn.addEventListener('click', function () { openInquiry('Quick inquiry'); });
  if (els.footerInquire) els.footerInquire.addEventListener('click', function (e) { e.preventDefault(); sendSpaceRequest('Footer Request a Quote'); });
  if (els.ctacontactChannel) els.ctacontactChannel.setAttribute('href', waLink(WA_DEFAULT_TEXT));
  if (els.stickycontactChannel) els.stickycontactChannel.addEventListener('click', function () {
    openInquiry('Quick inquiry');
  });

  /* ---- Form alternative channels ---- */
  if (els.formcontactChannel) els.formcontactChannel.addEventListener('click', function () {
    var f = collectForm();
    var route = els.modalRoute ? els.modalRoute.textContent : 'General inquiry';
    window.open(waLink(waTextFromForm(f, route, contextSummary())), '_blank', 'noopener');
  });
  if (els.formCopy) els.formCopy.addEventListener('click', function () {
    var f = collectForm();
    var route = els.modalRoute ? els.modalRoute.textContent : 'General inquiry';
    copyText(inquiryLines(f, contextSummary()).join('\n'), els.formCopy);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      closeInquiry();
      if (els.contactCard) els.contactCard.classList.remove('open');
      if (els.fabContact) els.fabContact.classList.remove('active');
    }
  });

  if (els.year) els.year.textContent = new Date().getFullYear();

  bindHover();
  bindPriceLock();
  bindCxNotice();
  bindAdvFilters();
  var lm = document.getElementById('load-more');
  if (lm) {
    lm.addEventListener('click', function () { appendGroups(true); });
  }
  bindSort();
  bindBackToTop();
  bindShortcuts();
  loadRates();
  syncStickyHead();
})();
