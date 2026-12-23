/* 全站共享 API 回退：GET 可安全重试；POST 仅在确定服务器未受理时切换。 */
(function () {
  'use strict';

  var PREVIEW_ORIGIN = 'https://preview.onestepgsc.com';
  var API_BUDGET_MS = 8000;
  var STATIC_TIMEOUT_MS = 10000;
  var STATIC_HOST_RE = /(?:^|\.)onestepwebsite\.github\.io$/i;
  var DEFAULT_STATIC_PATHS = {
    core: '/data/rates/core.json',
    rates: '/data/rates/rates.json'
  };

  function previewUrl(path) {
    return new URL(path, PREVIEW_ORIGIN).toString();
  }

  function isStaticHost() {
    return STATIC_HOST_RE.test(window.location.hostname);
  }

  async function readJson(response) {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  function timeoutSignal(timeoutMs, maxTimeoutMs) {
    var controller = new AbortController();
    var requested = Math.max(1, Number(timeoutMs) || 20000);
    var ceiling = Number(maxTimeoutMs) > 0 ? Math.min(requested, Number(maxTimeoutMs)) : requested;
    window.setTimeout(function () { controller.abort(); }, ceiling);
    return controller.signal;
  }

  async function fetchJson(url, timeoutMs, maxTimeoutMs) {
    var response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: timeoutSignal(timeoutMs, maxTimeoutMs)
    });
    if (!response.ok) throw new Error('HTTP ' + response.status + ' for ' + url);
    var data = await response.json();
    if (!data || typeof data !== 'object') throw new Error('Invalid JSON from ' + url);
    return data;
  }

  function staticPathFor(segment, options) {
    if (Object.prototype.hasOwnProperty.call(options, 'staticUrl')) return options.staticUrl;
    if (isStaticHost()) return DEFAULT_STATIC_PATHS[segment] || null;
    return null;
  }

  function notifyUpdate(segment, data, source, options) {
    if (typeof options.onUpdate === 'function') {
      try { options.onUpdate(data, { segment: segment, source: source }); } catch {}
    }
    try {
      window.dispatchEvent(new CustomEvent('onestep:rate-update', {
        detail: { segment: segment, data: data, source: source }
      }));
    } catch {}
  }

  async function tryApi(segment, options) {
    var timeoutMs = options.timeoutMs || API_BUDGET_MS;
    var startedAt = Date.now();
    var endpoints = ['/api/' + segment];
    if (window.location.origin !== PREVIEW_ORIGIN) {
      endpoints.push(previewUrl('/api/' + segment));
    }

    var lastError = null;
    for (var i = 0; i < endpoints.length; i++) {
      // 同源与 preview 共用 8 秒总预算，旧调用方传入的 45/120 秒不会放大等待。
      var remaining = API_BUDGET_MS - (Date.now() - startedAt);
      if (remaining <= 0) break;
      try {
        return await fetchJson(endpoints[i], Math.min(timeoutMs, remaining), API_BUDGET_MS);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error('All API endpoints failed');
  }

  async function getRateData(segment, options = {}) {
    var staticUrl = staticPathFor(segment, options);
    var staticFirst = options.staticFirst === true
      || (options.staticFirst !== false && isStaticHost() && staticUrl);

    if (staticFirst && staticUrl) {
      var snapshot = null;
      try {
        snapshot = await fetchJson(
          staticUrl,
          options.staticTimeoutMs || STATIC_TIMEOUT_MS,
          STATIC_TIMEOUT_MS
        );
      } catch {
        // 快照缺失或损坏时仍尝试实时 API；不会把旧快照错误地当成成功响应。
      }

      if (snapshot) {
        if (options.backgroundRefresh !== false) {
          // 不 await：页面先用快照，API 成功后由 onUpdate/事件热更新。
          tryApi(segment, options).then(function (data) {
            notifyUpdate(segment, data, 'api', options);
          }).catch(function () {});
        }
        return snapshot;
      }
    }

    try {
      return await tryApi(segment, options);
    } catch (apiError) {
      if (staticUrl) {
        return fetchJson(
          staticUrl,
          options.staticTimeoutMs || STATIC_TIMEOUT_MS,
          STATIC_TIMEOUT_MS
        );
      }
      throw apiError;
    }
  }

  async function postLead(payload, options = {}) {
    var timeoutMs = options.timeoutMs || 20000;
    var first;
    try {
      first = await fetch('/api/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: timeoutSignal(timeoutMs),
      });
    } catch {
      // 网络层失败没有 HTTP 响应，调用方必须按“可能已受理”处理。
      return { response: null, data: null };
    }
    var firstData = await readJson(first);

    // GitHub Pages 等纯静态托管会明确返回 404/405/501，可确定未受理。
    // 502、超时、断网均不自动重发，因为上游可能已经收到询盘。
    var canFailOver = [404, 405, 501].includes(first.status)
      && window.location.origin !== PREVIEW_ORIGIN;
    if (!canFailOver) return { response: first, data: firstData };

    var second;
    try {
      second = await fetch(previewUrl('/api/lead'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: timeoutSignal(timeoutMs),
      });
    } catch {
      return { response: null, data: null };
    }
    return { response: second, data: await readJson(second) };
  }

  function isUncertainLeadFailure(error, response) {
    if (!response) return true;
    if (response.ok) return true; // 2xx 但缺少可确认的成功 JSON，也可能已经受理。
    return [408, 425, 429].includes(response.status) || response.status >= 500;
  }

  window.OnestepApi = {
    getRateData: getRateData,
    postLead: postLead,
    timeoutSignal: timeoutSignal,
    isUncertainLeadFailure: isUncertainLeadFailure,
    isStaticHost: isStaticHost,
    DEFAULT_STATIC_PATHS: DEFAULT_STATIC_PATHS
  };
})();
