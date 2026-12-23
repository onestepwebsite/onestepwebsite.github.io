/* YouTube Shorts 紧凑竖屏影院弹窗：点击播放，顶部常驻 YouTube 直达提示，支持 ESC/遮罩关闭。 */
(function () {
  'use strict';

  var isZh = (document.documentElement.lang || '').toLowerCase().indexOf('zh') === 0;
  var modal = null;
  var titleEl = null;
  var directLinkEl = null;
  var frameWrap = null;
  var prevOverflow = '';

  function safeUrl(raw) {
    try {
      var u = new URL(raw || '', window.location.origin);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
    } catch (e) {
      return '';
    }
  }

  function closeModal() {
    if (!modal) return;
    modal.style.display = 'none';
    if (frameWrap) frameWrap.innerHTML = '';
    document.body.style.overflow = prevOverflow;
  }

  function ensureModal() {
    if (modal) return;
    modal = document.createElement('div');
    modal.id = 'os-shorts-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.style.cssText = 'position:fixed;inset:0;z-index:9999;display:none;align-items:center;justify-content:center;padding:16px;background:rgba(7,26,51,0.82);backdrop-filter:blur(6px);';

    var panel = document.createElement('div');
    panel.style.cssText = 'width:min(360px,calc(100vw - 32px));border-radius:20px;border:1px solid rgba(56,189,248,0.28);background:#071a33;color:#fff;box-shadow:0 24px 60px rgba(0,0,0,0.55);overflow:hidden;display:flex;flex-direction:column;';

    var header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.1);';

    titleEl = document.createElement('div');
    titleEl.style.cssText = 'font-size:13px;font-weight:700;color:#fff;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.35;flex:1;';

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', isZh ? '关闭视频' : 'Close video');
    closeBtn.innerHTML = '&times;';
    closeBtn.style.cssText = 'width:30px;height:30px;border-radius:999px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.08);color:#fff;font-size:18px;line-height:1;cursor:pointer;flex-shrink:0;';
    closeBtn.addEventListener('click', closeModal);

    header.appendChild(titleEl);
    header.appendChild(closeBtn);

    var banner = document.createElement('div');
    banner.style.cssText = 'padding:8px 14px;background:rgba(2,132,199,0.2);border-bottom:1px solid rgba(56,189,248,0.2);display:flex;align-items:center;justify-content:center;';

    directLinkEl = document.createElement('a');
    directLinkEl.target = '_blank';
    directLinkEl.rel = 'noopener noreferrer';
    directLinkEl.textContent = isZh ? '如遇 YouTube 登录验证，可直接点此打开 ↗' : 'Sign-in prompt? Watch on YouTube ↗';
    directLinkEl.style.cssText = 'font-size:12px;font-weight:700;color:#7dd3fc;text-decoration:none;';
    banner.appendChild(directLinkEl);

    frameWrap = document.createElement('div');
    frameWrap.style.cssText = 'position:relative;width:100%;aspect-ratio:9/16;max-height:74vh;background:#000;';

    panel.appendChild(header);
    panel.appendChild(banner);
    panel.appendChild(frameWrap);
    modal.appendChild(panel);
    document.body.appendChild(modal);

    modal.addEventListener('click', function (e) {
      if (e.target === modal) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modal && modal.style.display === 'flex') closeModal();
    });
  }

  document.querySelectorAll('.yt-facade').forEach(function (button) {
    button.addEventListener('click', function () {
      var embed = button.getAttribute('data-embed');
      if (!embed) return;
      ensureModal();
      prevOverflow = document.body.style.overflow || '';
      document.body.style.overflow = 'hidden';

      var title = button.getAttribute('data-title') || 'YouTube Shorts';
      var orig = safeUrl(button.getAttribute('data-original'));
      if (titleEl) titleEl.textContent = title;
      if (directLinkEl) {
        directLinkEl.href = orig || '#';
        directLinkEl.style.display = orig ? 'inline' : 'none';
      }

      if (frameWrap) {
        frameWrap.innerHTML = '';
        var loader = document.createElement('div');
        loader.style.cssText = 'position:absolute;inset:0;z-index:1;display:flex;align-items:center;justify-content:center;color:#bae6fd;font-size:12px;font-weight:600;';
        loader.textContent = isZh ? '正在加载 YouTube 视频…' : 'Loading YouTube Shorts…';
        frameWrap.appendChild(loader);
        var iframe = document.createElement('iframe');
        var sep = embed.indexOf('?') === -1 ? '?' : '&';
        iframe.src = embed + sep + 'autoplay=1&rel=0';
        iframe.title = title;
        iframe.style.cssText = 'position:absolute;inset:0;z-index:2;width:100%;height:100%;border:0;';
        iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture');
        iframe.setAttribute('allowfullscreen', '');
        frameWrap.appendChild(iframe);
      }

      modal.style.display = 'flex';
    });
  });
})();
