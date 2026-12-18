/* 双轨新闻自动加载引擎：
   - 行业快讯轨道：/api/news → 预览域 /api/news → 本地 news.json → news-fallback.json
   - 公司动态轨道：由构建期 src/data/news.ts 直接渲染，不经过本脚本
   - 支持首页杂志风 3 条行业快讯 + /news/ 独立页分类、搜索与加载更多 */
(function () {
  'use strict';

  var PREVIEW_ORIGIN = 'https://preview.onestepgsc.com';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function cleanTitle(t) {
    return String(t || '').replace(/\s+-\s+[^-]+$/, '').trim();
  }

  function safeLink(url) {
    var value = String(url || '').trim();
    try {
      var parsed = new URL(value, window.location.origin);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
    } catch (error) {
      return '';
    }
  }

  function fmtDate(pub, isZh) {
    if (!pub) return '';
    var d = new Date(pub);
    if (isNaN(d.getTime())) return String(pub).slice(0, 16);
    return d.toLocaleDateString(isZh ? 'zh-CN' : 'en-US', {
      month: isZh ? 'long' : 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  function loadJSON(url, timeoutMs) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = controller ? window.setTimeout(function () { controller.abort(); }, timeoutMs || 12000) : null;
    return fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller ? controller.signal : undefined,
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
      return r.json();
    }).then(function (d) {
      if (!d || !Array.isArray(d.items) || !d.items.length) throw new Error('empty ' + url);
      return d;
    }).finally(function () {
      if (timer) window.clearTimeout(timer);
    });
  }

  function fetchAPINews() {
    // api.js 已在新闻页先加载；首页未引入时仍可直接请求两个 API 来源。
    if (window.OnestepApi && typeof window.OnestepApi.getRateData === 'function') {
      return window.OnestepApi.getRateData('news', { timeoutMs: 8000 }).then(function (data) {
        if (!data || !Array.isArray(data.items) || !data.items.length) throw new Error('empty /api/news');
        return data;
      });
    }
    return loadJSON('/api/news', 8000)
      .catch(function () { return loadJSON(PREVIEW_ORIGIN + '/api/news', 8000); });
  }

  function fetchNewsData() {
    return fetchAPINews()
      .catch(function () { return loadJSON('/data/news.json', 10000); })
      .catch(function () { return loadJSON('/data/news-fallback.json', 10000); });
  }

  window.initOnestepNewsFeed = function (opts) {
    var box = document.getElementById(opts.containerId);
    if (!box) return;
    var limit = opts.limit || 3;
    var isZh = opts.lang === 'zh';
    var mode = opts.mode || 'home'; // 'home' | 'list'
    var filterBar = opts.filterBarId ? document.getElementById(opts.filterBarId) : null;
    var searchInput = opts.searchInputId ? document.getElementById(opts.searchInputId) : null;
    var searchStatus = opts.searchStatusId ? document.getElementById(opts.searchStatusId) : null;
    var loadMoreButton = opts.loadMoreId ? document.getElementById(opts.loadMoreId) : null;
    var pageSize = opts.pageLimit || 24;
    var visibleCount = pageSize;
    var activeCat = 'all';
    var query = '';
    var items = [];

    function normalize(value) {
      return String(value == null ? '' : value).toLocaleLowerCase();
    }

    function filteredItems() {
      var keywords = normalize(query).trim().split(/\s+/).filter(Boolean);
      return items.filter(function (it) {
        var category = String(it.category || '').toLowerCase();
        if (activeCat !== 'all' && category !== activeCat) return false;
        if (!keywords.length) return true;
        var haystack = normalize([
          it.title,
          it.source,
          it.category,
          it.region,
          it.link,
        ].join(' '));
        return keywords.every(function (keyword) { return haystack.indexOf(keyword) !== -1; });
      });
    }

    function rowHTML(it) {
      var title = cleanTitle(it.title) || (isZh ? '未命名快讯' : 'Untitled brief');
      var href = safeLink(it.link);
      var date = fmtDate(it.published, isZh);
      if (mode === 'home') {
        var homeMeta = [it.source || 'Industry Brief', date].filter(Boolean).join(' · ');
        if (!href) {
          return '<div class="news-brief-row"><div class="news-brief-meta">' + esc(homeMeta) +
            '</div><div class="news-brief-title">' + esc(title) + '</div></div>';
        }
        return '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" class="news-brief-row">' +
          '<div class="news-brief-meta">' + esc(homeMeta) + '</div>' +
          '<div class="news-brief-title">' + esc(title) + '</div></a>';
      }

      var cat = String(it.category || 'market').toUpperCase();
      var meta = [cat, it.source || 'Industry Brief', date].filter(Boolean).join(' · ');
      var content = '<div style="font-size:13px;font-weight:600;color:#0284c7;">' + esc(meta) + '</div>' +
        '<div style="margin-top:6px;font-size:18px;font-weight:700;color:#071a33;line-height:1.4;">' + esc(title) + '</div>';
      if (!href) {
        return '<div style="padding:22px 0;border-bottom:1px solid #d4e5f7;">' + content + '</div>';
      }
      return '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" style="display:block;padding:22px 0;border-bottom:1px solid #d4e5f7;text-decoration:none;transition:opacity 180ms;">' +
        content + '</a>';
    }

    function updateStatus(total, shown) {
      if (!searchStatus || mode !== 'list') return;
      if (!total) {
        searchStatus.textContent = '';
        return;
      }
      var parts = [];
      if (query.trim()) {
        parts.push(isZh ? '关键词“' + query.trim() + '”' : '“' + query.trim() + '”');
      }
      if (activeCat !== 'all') parts.push(activeCat);
      if (isZh) {
        searchStatus.textContent = (parts.length ? parts.join(' · ') + '：' : '') +
          '共 ' + total + ' 条，当前显示 ' + shown + ' 条。';
      } else {
        searchStatus.textContent = (parts.length ? parts.join(' · ') + ': ' : '') +
          total + ' result' + (total === 1 ? '' : 's') + ', showing ' + shown + '.';
      }
    }

    function emptyHTML() {
      var hasFilters = activeCat !== 'all' || query.trim();
      var message;
      if (query.trim()) {
        message = isZh ? '没有找到匹配关键词的快讯，请更换关键词或清除筛选。' :
          'No briefs match your search. Try another keyword or clear the filters.';
      } else if (activeCat !== 'all') {
        message = isZh ? '该分类暂时没有资讯，请切换其他分类或清除筛选。' :
          'No briefs in this category yet. Try another category or clear the filters.';
      } else {
        message = isZh ? '暂时没有可显示的行业快讯。' : 'No market briefs are available.';
      }
      return '<div style="padding:24px 0;color:#526d8a;font-size:14px;">' + esc(message) +
        (hasFilters ? '<div style="margin-top:12px;"><button type="button" data-news-reset-filters ' +
          'style="min-height:40px;padding:8px 16px;border:1px solid #0284c7;color:#0284c7;background:#fff;cursor:pointer;font-weight:700;">' +
          (isZh ? '清除搜索与分类筛选' : 'Clear search and filters') + '</button></div>' : '') + '</div>';
    }

    function syncFilterButtons() {
      if (!filterBar) return;
      filterBar.querySelectorAll('[data-news-cat]').forEach(function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-news-cat') === activeCat ? 'true' : 'false');
      });
    }

    function resetFilters(focusSearch) {
      activeCat = 'all';
      query = '';
      visibleCount = pageSize;
      if (searchInput) searchInput.value = '';
      syncFilterButtons();
      render();
      if (focusSearch && searchInput) searchInput.focus();
    }

    function render() {
      var list = filteredItems();
      var slice = mode === 'home' ? list.slice(0, limit) : list.slice(0, visibleCount);
      box.innerHTML = slice.map(rowHTML).join('') || emptyHTML();

      if (mode === 'list') {
        updateStatus(list.length, slice.length);
        if (loadMoreButton) {
          var remaining = Math.max(0, list.length - slice.length);
          loadMoreButton.hidden = remaining === 0;
          loadMoreButton.disabled = false;
          loadMoreButton.textContent = isZh ?
            '加载更多（剩余 ' + remaining + ' 条）' :
            'Load more (' + remaining + ' remaining)';
        }
      }
    }

    fetchNewsData().then(function (data) {
      items = (data && data.items) || [];
      render();
    }).catch(function () {
      box.innerHTML = '<div style="padding:20px 0;color:#526d8a;font-size:14px;">' +
        (isZh ? '全球空运快讯暂时离线，请稍后重试。' : 'Market news feed temporarily unavailable. Please try again later.') + '</div>';
      if (loadMoreButton) loadMoreButton.hidden = true;
      if (searchStatus) searchStatus.textContent = '';
    });

    if (filterBar) {
      filterBar.querySelectorAll('[data-news-cat]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          activeCat = btn.getAttribute('data-news-cat') || 'all';
          visibleCount = pageSize;
          syncFilterButtons();
          render();
        });
      });
    }

    if (searchInput && mode === 'list') {
      searchInput.addEventListener('input', function () {
        query = searchInput.value;
        visibleCount = pageSize;
        render();
      });
    }

    if (loadMoreButton && mode === 'list') {
      loadMoreButton.addEventListener('click', function () {
        visibleCount += pageSize;
        render();
      });
    }

    box.addEventListener('click', function (event) {
      var target = event.target;
      if (target && target.closest && target.closest('[data-news-reset-filters]')) {
        resetFilters(true);
      }
    });
  };
})();
