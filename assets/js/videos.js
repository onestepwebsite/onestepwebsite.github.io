/* 视频页：自托管视频互播；YouTube facade 加载失败时保留可操作的原视频入口。 */
(function () {
  'use strict';

  var isZh = (document.documentElement.lang || '').toLowerCase().indexOf('zh') === 0;
  var selfHostedVideos = Array.prototype.slice.call(document.querySelectorAll('video[data-self-hosted-video]'));

  selfHostedVideos.forEach(function (video) {
    video.addEventListener('play', function () {
      selfHostedVideos.forEach(function (other) {
        if (other !== video && !other.paused) other.pause();
      });
    });
  });

  function originalURL(button) {
    var url = button.getAttribute('data-original') || '';
    try {
      var parsed = new URL(url, window.location.origin);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
    } catch (error) {
      return '';
    }
  }

  function createFallback(container, button, retry) {
    var existing = container.querySelector('[data-yt-fallback]');
    if (existing) existing.remove();

    var panel = document.createElement('div');
    panel.setAttribute('data-yt-fallback', '');
    panel.setAttribute('role', 'status');
    panel.className = 'absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#071a33]/95 p-4 text-center text-white';

    var message = document.createElement('p');
    message.className = 'text-sm leading-relaxed';
    message.textContent = isZh
      ? 'YouTube 播放器加载超时或未能嵌入。这可能与网络、浏览器限制或视频嵌入设置有关，不能据此判断视频不可用。'
      : 'The YouTube player timed out or could not be embedded. This may be caused by network, browser or embedding restrictions; it does not mean the video is unavailable.';
    panel.appendChild(message);

    var actions = document.createElement('div');
    actions.className = 'flex flex-wrap items-center justify-center gap-3';

    var retryButton = document.createElement('button');
    retryButton.type = 'button';
    retryButton.className = 'min-h-10 px-4 py-2 bg-[#0284c7] hover:bg-[#38bdf8] text-white text-xs font-bold cursor-pointer';
    retryButton.textContent = isZh ? '重新加载播放器' : 'Retry player';
    retryButton.addEventListener('click', function () { retry(); });
    actions.appendChild(retryButton);

    var href = originalURL(button);
    if (href) {
      var link = document.createElement('a');
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'min-h-10 inline-flex items-center px-4 py-2 border border-white/50 hover:bg-white/10 text-white text-xs font-bold';
      link.textContent = isZh ? '在 YouTube 打开原视频 ↗' : 'Open original on YouTube ↗';
      actions.appendChild(link);
    }
    panel.appendChild(actions);
    container.appendChild(panel);
  }

  document.querySelectorAll('.yt-facade').forEach(function (button) {
    button.addEventListener('click', function () {
      var url = button.getAttribute('data-embed');
      if (!url) return;
      var container = button.parentElement;
      var original = originalURL(button);
      var iframe = null;
      var timer = null;
      var settled = false;
      var attempt = 0;

      function clearFallback() {
        var panel = container.querySelector('[data-yt-fallback]');
        if (panel) panel.remove();
        if (timer) window.clearTimeout(timer);
      }

      function showTimeout(currentAttempt) {
        if (settled || currentAttempt !== attempt || !container.isConnected) return;
        createFallback(container, button, function () {
          if (iframe) iframe.remove();
          clearFallback();
          settled = false;
          mount();
        });
      }

      function mount() {
        var currentAttempt = ++attempt;
        iframe = document.createElement('iframe');
        var separator = url.indexOf('?') === -1 ? '?' : '&';
        iframe.src = url + separator + 'autoplay=1&rel=0';
        iframe.title = button.getAttribute('data-title') || 'YouTube video';
        iframe.className = 'absolute inset-0 z-10 w-full h-full border-0';
        iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture');
        iframe.setAttribute('allowfullscreen', '');
        iframe.tabIndex = -1;
        iframe.addEventListener('load', function () {
          if (currentAttempt !== attempt) return;
          settled = true;
          if (timer) window.clearTimeout(timer);
          clearFallback();
        });
        iframe.addEventListener('error', function () { showTimeout(currentAttempt); });
        container.appendChild(iframe);
        timer = window.setTimeout(function () { showTimeout(currentAttempt); }, 20000);
        iframe.focus({ preventScroll: true });
      }

      // 保留原 facade 的按钮数据，不使用一次性监听，以便超时后重试。
      button.remove();
      mount();

    });
  });
})();
