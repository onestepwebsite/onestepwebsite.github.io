/* 工具页导航与页脚：主站已有 #osHeader 时直接退出，避免重复绑定 */
(function () {
  'use strict';

  var DESKTOP_MQ = '(min-width: 1024px)';
  var SITE_CONFIG = window.ONESTEP_SITE_CONFIG || {};
  var SOCIAL_LINKS = Array.isArray(SITE_CONFIG.social) ? SITE_CONFIG.social : [];
  var CONTACTS = Array.isArray(SITE_CONFIG.contacts) ? SITE_CONFIG.contacts : [];

  // 所有配置字段在进入 innerHTML 前统一转义，避免引号或标记破坏结构。
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
    });
  }

  function socialIcons(withLabel) {
    return SOCIAL_LINKS.map(function (item) {
      var label = esc(item.label || item.id);
      return '<a href="' + esc(item.href) + '" target="_blank" rel="noopener noreferrer" aria-label="' + label + '" title="' + label + '">' +
        '<img src="' + esc(item.icon || '/assets/social/' + item.id + '.svg') + '" alt="" width="16" height="16" loading="lazy">' +
        (withLabel ? '<span>' + label + '</span>' : '') +
        '</a>';
    }).join('');
  }

  function closeDrop(drop, restoreFocus) {
    if (!drop) return;
    var btn = drop.querySelector('.nav-drop-btn');
    var wasOpen = drop.classList.contains('open');
    drop.classList.remove('open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    if (restoreFocus && wasOpen && btn) btn.focus();
  }

  function footerMarkup() {
    var cards = CONTACTS.map(function (person) {
      var whatsappHref = person.whatsapp || '';
      if (whatsappHref && person.whatsappMessage) {
        whatsappHref += (whatsappHref.indexOf('?') === -1 ? '?' : '&') +
          'text=' + encodeURIComponent(person.whatsappMessage);
      }
      return '<div class="os-footer-contact">' +
        '<div class="os-footer-role">' + esc(person.role) + '</div>' +
        '<div class="os-footer-person">' + esc(person.name) + '</div>' +
        '<div class="os-footer-contact-lines">' +
          '<div><span>Email:</span> <a href="mailto:' + esc(person.email) + '">' + esc(person.email) + '</a></div>' +
          '<div><span>Tel:</span> <a href="tel:' + esc(person.telHref) + '">' + esc(person.phone) + '</a></div>' +
          (whatsappHref ? '<div class="os-footer-whatsapp-line"><a class="os-footer-whatsapp" href="' + esc(whatsappHref) + '" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp ' + esc(person.name) + '">WhatsApp <span aria-hidden="true">↗</span></a></div>' : '') +
        '</div>' +
      '</div>';
    }).join('');
    var hqLines = [];
    if (SITE_CONFIG.primaryEmail) {
      hqLines.push('<a href="mailto:' + esc(SITE_CONFIG.primaryEmail) + '">' + esc(SITE_CONFIG.primaryEmail) + '</a>');
    }
    if (SITE_CONFIG.hqPhone && SITE_CONFIG.hqTelHref) {
      hqLines.push('<a href="tel:' + esc(SITE_CONFIG.hqTelHref) + '">' + esc(SITE_CONFIG.hqPhone) + '</a>');
    }
    var year = new Date().getFullYear();

    return '<footer id="contacts" class="os-tool-footer" data-tool-footer>' +
      '<div class="os-footer-container">' +
        '<div class="os-footer-top">' +
          '<div class="os-footer-brand-column">' +
            '<div class="os-footer-brand">' +
              '<img src="/assets/brand/onestep-mark.webp" width="44" height="44" alt="" loading="lazy">' +
              '<div><strong>' + esc(SITE_CONFIG.brand || 'ONESTEP GLOBAL') + '</strong><span>' + esc(SITE_CONFIG.legalName) + '</span></div>' +
            '</div>' +
            '<p>China-origin international air freight specialist covering major gateways and other airports, with transparent reference rates.</p>' +
            '<address>' + esc(SITE_CONFIG.address) + '</address>' +
            (hqLines.length ? '<div class="os-footer-hq">' + hqLines.join('<span aria-hidden="true"> · </span>') + '</div>' : '') +
            (SOCIAL_LINKS.length ? '<div class="os-footer-social-title">Official Social Channels</div>' : '') +
            '<div class="os-footer-social">' + socialIcons(false) + '</div>' +
          '</div>' +
          '<div class="os-footer-contacts">' + cards + '</div>' +
        '</div>' +
        '<div class="os-footer-sitemap">' +
          '<section><h2>Services</h2><ul>' +
            '<li><a href="/air-freight/">Air Freight</a></li>' +
            '<li><a href="/rates/">Live Air Rates</a></li>' +
          '</ul></section>' +
          '<section><h2>Company</h2><ul>' +
            '<li><a href="/about/">About ONESTEP</a></li>' +
            '<li><a href="/videos/">Featured Videos</a></li>' +
            '<li><a href="/news/">Industry News</a></li>' +
            '<li><a href="/contact/">Contact &amp; Quote</a></li>' +
          '</ul></section>' +
          '<section><h2>Cargo Tools</h2><ul>' +
            '<li><a href="/tools/air-calculator.html">Air Cargo Calculator</a></li>' +
            '<li><a href="/tools/airport-codes.html">Airport Codes</a></li>' +
            '<li><a href="/tools/airline-codes.html">Airline Codes</a></li>' +
          '</ul></section>' +
          '<section><h2>Origin Gateways</h2><ul class="os-footer-gateways">' +
            '<li><a href="/rates/?pol=PVG">PVG · Shanghai Pudong</a></li>' +
            '<li><a href="/rates/?pol=CAN">CAN · Guangzhou Baiyun</a></li>' +
            '<li><a href="/rates/?pol=SZX">SZX · Shenzhen Baoan</a></li>' +
            '<li><a href="/rates/?pol=HKG">HKG · Hong Kong</a></li>' +
            '<li><a href="/rates/?pol=PEK">PEK · Beijing Capital</a></li>' +
            '<li class="os-footer-gateway-note">These are major origin gateways; other China airports can also be quoted and handled.</li>' +
            '<li><a class="os-footer-all-rates" href="/rates/">All origin gateways →</a></li>' +
          '</ul></section>' +
        '</div>' +
        '<div class="os-footer-bottom">' +
          '<div>© ' + year + ' ' + esc(SITE_CONFIG.legalName) + '. All rights reserved.</div>' +
          '<div>Reference airport-to-airport rates; space and final charges are subject to airline confirmation</div>' +
        '</div>' +
      '</div>' +
    '</footer>';
  }

  function initNav() {
    // 新版主站头部由 SiteHeader.astro 自行接管，这里不能重复绑定。
    if (document.querySelector('#osHeader, #osMobileMenuBtn')) return;

    var nav = document.querySelector('.os-nav, .nav');
    if (!nav || nav.hasAttribute('data-tool-nav-ready')) return;
    nav.setAttribute('data-tool-nav-ready', 'true');

    var logo = nav.querySelector('.os-logo');
    if (logo) {
      logo.setAttribute('href', '/');
      var logoImg = logo.querySelector('img');
      if (logoImg) logoImg.setAttribute('alt', '');
      var brandWord = logo.querySelector('.os-logo-copy strong');
      if (brandWord && SITE_CONFIG.brand) brandWord.textContent = SITE_CONFIG.brand;
    }

    // 静态工具页没有对应中文译文，不能把中文首页伪装成当前工具的语言切换。
    nav.querySelectorAll('a[href="/zh/"], a[href="/zh"]').forEach(function (link) {
      link.hidden = true;
      link.style.setProperty('display', 'none', 'important');
      link.setAttribute('aria-hidden', 'true');
      link.tabIndex = -1;
    });

    var drops = Array.prototype.slice.call(nav.querySelectorAll('.nav-drop'));
    drops.forEach(function (drop, index) {
      var btn = drop.querySelector('.nav-drop-btn');
      var menu = drop.querySelector('.nav-drop-menu');
      if (!btn) return;
      if (menu) {
        if (!menu.id) menu.id = 'tool-nav-menu-' + (index + 1);
        btn.setAttribute('aria-controls', menu.id);
      }
      btn.setAttribute('aria-haspopup', 'true');
      btn.setAttribute('aria-expanded', 'false');
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var willOpen = !drop.classList.contains('open');
        drops.forEach(function (other) {
          if (other !== drop) closeDrop(other, false);
        });
        drop.classList.toggle('open', willOpen);
        btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      });
      if (menu) {
        menu.querySelectorAll('a').forEach(function (link) {
          link.addEventListener('click', function () { closeDrop(drop, false); });
        });
      }
    });

    var toggle = nav.querySelector('.nav-toggle');
    var drawer = nav.querySelector('.nav-links');
    var mobileOpen = false;

    function setMobileOpen(open, restoreFocus) {
      var wasOpen = mobileOpen;
      mobileOpen = open;
      nav.classList.toggle('nav-open', open);
      if (toggle) {
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      }
      if (!open) drops.forEach(function (drop) { closeDrop(drop, false); });
      if (!open && restoreFocus && wasOpen && toggle) toggle.focus();
    }

    if (toggle && drawer) {
      if (!toggle.id) toggle.id = 'tool-nav-toggle';
      if (!drawer.id) drawer.id = 'tool-nav-drawer';
      toggle.setAttribute('aria-controls', drawer.id);
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Open menu');

      var mobileSocial = document.createElement('div');
      mobileSocial.className = 'nav-social-mobile';
      mobileSocial.setAttribute('aria-label', 'Official social channels');
      mobileSocial.innerHTML = socialIcons(true);
      drawer.appendChild(mobileSocial);

      toggle.addEventListener('click', function (e) {
        e.stopPropagation();
        setMobileOpen(!mobileOpen, false);
      });

      drawer.querySelectorAll('a').forEach(function (link) {
        link.addEventListener('click', function () { setMobileOpen(false, false); });
      });

      document.addEventListener('click', function (e) {
        if (mobileOpen && !nav.contains(e.target)) setMobileOpen(false, false);
      });

      var desktopMQ = window.matchMedia(DESKTOP_MQ);
      var handleViewport = function () {
        if (desktopMQ.matches) setMobileOpen(false, false);
      };
      if (desktopMQ.addEventListener) desktopMQ.addEventListener('change', handleViewport);
      else if (desktopMQ.addListener) desktopMQ.addListener(handleViewport);
    }

    document.addEventListener('click', function (e) {
      drops.forEach(function (drop) {
        if (!drop.contains(e.target)) closeDrop(drop, false);
      });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var openDrop = drops.filter(function (drop) { return drop.classList.contains('open'); })[0];
      if (openDrop) {
        closeDrop(openDrop, true);
        return;
      }
      if (mobileOpen) setMobileOpen(false, true);
    });

    // 标记当前页面；工具父级仅在确实位于工具页时保持 active。
    var currentPath = location.pathname.replace(/\/index\.html$/, '/');
    nav.querySelectorAll('a[href]').forEach(function (link) {
      var url;
      try { url = new URL(link.getAttribute('href'), location.href); } catch (e) { return; }
      if (url.origin !== location.origin) return;
      var linkPath = url.pathname.replace(/\/index\.html$/, '/');
      if (linkPath !== currentPath) return;
      link.setAttribute('aria-current', 'page');
      link.classList.add('active');
      var parentDrop = link.closest('.nav-drop');
      if (parentDrop) parentDrop.classList.add('active');
    });

    var main = document.querySelector('main');
    if (main && !main.id) main.id = 'main-content';
    if (main && !main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
    if (!document.querySelector('.os-skip-link')) {
      var skipLink = document.createElement('a');
      skipLink.className = 'os-skip-link';
      skipLink.href = '#main-content';
      skipLink.textContent = 'Skip to main content';
      document.body.insertBefore(skipLink, document.body.firstChild);
    }

    // 三页均无旧 footer；若以后已有真实页脚，则尊重原内容，不重复注入。
    if (!document.querySelector('footer') && !document.querySelector('[data-tool-footer]')) {
      var wrapper = document.createElement('div');
      wrapper.innerHTML = footerMarkup();
      document.body.appendChild(wrapper.firstElementChild);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNav, { once: true });
  } else {
    initNav();
  }
})();
