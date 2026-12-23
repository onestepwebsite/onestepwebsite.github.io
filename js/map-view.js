/* =========================================================================
 * MapView — 可交互的世界地图组件（纯 SVG，无外部依赖）
 *
 * 解决 v2 的三个硬伤：
 *   1. 地图永远是整个世界 → 改成按经纬范围自适应取景（fitBounds），
 *      近距离航线自动放大到能看清，跨洲航线保持全球视野。
 *   2. 不能缩放 → 加 zoom in/out 按钮、滚轮缩放、拖拽平移、双击放大。
 *   3. 机场没有标注、航线是死的 → 机场加 IATA 标签；航线用 stroke-dashoffset
 *      动画从出发机场"流"向到达机场，并带一个沿路径移动的飞机标记。
 *
 * 暴露 window.MapView = new MapView(svgEl, opts)
 *   .setWorld(worldOutline)                 底图数据 {paths:[d,...]}
 *   .fitTo(points, opts)                   按点集自适应取景
 *   .render({points, arcs, selected, labels})
 *   .zoomBy(f) / .zoomTo(level) / .reset()  缩放控制
 *   .on('click', fn) / .on('zoom', fn)
 *
 * 坐标系：使用标准 equirectangular 投影（经度线性、纬度线性截断），
 *         与原 proj() 一致，保证与既有数据/SEO 页一致。
 * ========================================================================= */
(function (global) {
  'use strict';

  var LAT_TOP = 84, LAT_BOT = -58;   // 与原工具页保持一致的纬度裁剪范围
  var VW = 1000, VH = 480;            // viewBox 基准尺寸

  // ---- 工具函数 ---------------------------------------------------------
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function haversine(lon1, lat1, lon2, lat2) {
    var R = 6371, r = Math.PI / 180;
    var dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  // 把 [lon,lat] 映射到 SVG 用户坐标（考虑 zoom/pan）
  function project(lon, lat, view) {
    var x0 = (lon + 180) / 360 * VW;
    var y0 = (LAT_TOP - lat) / (LAT_TOP - LAT_BOT) * VH;
    return [(x0 - view.cx) * view.k + VW / 2, (y0 - view.cy) * view.k + VH / 2];
  }

  // 反投影：SVG 用户坐标 → [lon,lat]
  function unproject(x, y, view) {
    var x0 = (x - VW / 2) / view.k + view.cx;
    var y0 = (y - VH / 2) / view.k + view.cy;
    return [x0 / VW * 360 - 180, LAT_TOP - y0 / VH * (LAT_TOP - LAT_BOT)];
  }

  // 生成大圆弧路径（两点间的"飞行路线"）。跨经线时用两段绘制，避免直线穿过整张图。
  function arcPath(lon1, lat1, lon2, lat2, view) {
    var p1 = project(lon1, lat1, view), p2 = project(lon2, lat2, view);
    var dx = Math.abs(lon2 - lon1);
    // 跨 180° 经线：拆成两段，否则弧线会横穿地图中部
    if (dx > 180) {
      var midLon = lon2 > lon1 ? -180 + (lon2 - 180) / 2 : 180 - (180 - lon2) / 2;
      var mid = project(midLon, (lat1 + lat2) / 2, view);
      var a = project(lon1, lat1, view), b = project(lon2, lat2, view);
      return 'M' + a[0].toFixed(1) + ',' + a[1].toFixed(1) +
        ' L' + mid[0].toFixed(1) + ',' + mid[1].toFixed(1) +
        ' L' + b[0].toFixed(1) + ',' + b[1].toFixed(1);
    }
    // 计算弧线控制点：向上凸出的二次贝塞尔，高度随距离缩放
    var dist = haversine(lon1, lat1, lon2, lat2);
    var lift = clamp(dist / 9000, 0.02, 0.42) * VH * 0.5;
    var mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
    // 控制点方向：垂直于连线，偏向地图上方（北），并考虑缩放
    var nx = -(p2[1] - p1[1]), ny = (p2[0] - p1[0]);
    var nl = Math.sqrt(nx * nx + ny * ny) || 1;
    var sign = (my + lift * (ny / nl)) < my ? 1 : 1;
    var cx = mx + (nx / nl) * lift * sign, cy = my + (ny / nl) * lift * sign;
    // 保证控制点在两点上方
    if (cy > Math.min(p1[1], p2[1])) { cy = Math.min(p1[1], p2[1]) - lift; }
    return 'M' + p1[0].toFixed(1) + ',' + p1[1].toFixed(1) +
      ' Q' + cx.toFixed(1) + ',' + cy.toFixed(1) +
      ' ' + p2[0].toFixed(1) + ',' + p2[1].toFixed(1);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  // ---- MapView ----------------------------------------------------------
  function MapView(svg, opts) {
    opts = opts || {};
    this.svg = svg;
    this.world = null;
    this.state = { k: 1, cx: VW / 2, cy: VH / 2 };  // cx/cy 为"视图中心"在基准坐标系里的位置
    this.minK = 1; this.maxK = 24;
    this.data = { points: [], arcs: [], selected: null, showLabels: true };
    this.handlers = {};
    this._animTimer = null;

    var self = this;
    svg.setAttribute('viewBox', '0 0 ' + VW + ' ' + VH);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

    this._build();
    this._bindPointer();
  }

  MapView.prototype._build = function () {
    this.svg.innerHTML =
      '<defs>' +
      '<radialGradient id="mv-sea" cx="38%" cy="34%" r="78%">' +
      '<stop offset="0%" stop-color="#f4f9ff"/><stop offset="100%" stop-color="#e2ecf7"/>' +
      '</radialGradient>' +
      '<filter id="mv-shadow" x="-40%" y="-40%" width="180%" height="180%">' +
      '<feDropShadow dx="0" dy="1.2" stdDeviation="1.6" flood-color="#0a2447" flood-opacity="0.22"/>' +
      '</filter>' +
      '<marker id="mv-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">' +
      '<path d="M0,0 L10,5 L0,10 z" fill="#e07a00"/>' +
      '</marker>' +
      '<marker id="mv-arrow-sel" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">' +
      '<path d="M0,0 L10,5 L0,10 z" fill="#dc2626"/>' +
      '</marker>' +
      '<symbol id="mv-plane" viewBox="0 0 24 24">' +
      '<path d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" fill="#e07a00" stroke="#fff" stroke-width="1.1"/>' +
      '</symbol>' +
      '<symbol id="mv-plane-sel" viewBox="0 0 24 24">' +
      '<path d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" fill="#dc2626" stroke="#fff" stroke-width="1.1"/>' +
      '</symbol>' +
      '</defs>' +
      '<rect class="mv-sea" x="0" y="0" width="' + VW + '" height="' + VH + '" fill="url(#mv-sea)"/>' +
      '<g class="mv-grid"></g>' +
      '<g class="mv-land"></g>' +
      '<g class="mv-arcs"></g>' +
      '<g class="mv-points"></g>' +
      '<g class="mv-labels"></g>' +
      '<g class="mv-planes"></g>';
    this.gGrid = this.svg.querySelector('.mv-grid');
    this.gLand = this.svg.querySelector('.mv-land');
    this.gArcs = this.svg.querySelector('.mv-arcs');
    this.gPoints = this.svg.querySelector('.mv-points');
    this.gLabels = this.svg.querySelector('.mv-labels');
    this.gPlanes = this.svg.querySelector('.mv-planes');
    this._drawGrid();
  };

  MapView.prototype._drawGrid = function () {
    var g = '';
    for (var lat = -40; lat <= 80; lat += 20) {
      var y = (LAT_TOP - lat) / (LAT_TOP - LAT_BOT) * VH;
      g += '<line x1="0" y1="' + y.toFixed(1) + '" x2="' + VW + '" y2="' + y.toFixed(1) + '"/>';
    }
    for (var lon = -120; lon <= 120; lon += 30) {
      var x = (lon + 180) / 360 * VW;
      g += '<line x1="' + x.toFixed(1) + '" y1="0" x2="' + x.toFixed(1) + '" y2="' + VH + '"/>';
    }
    this.gGrid.innerHTML = g;
  };

  MapView.prototype.setWorld = function (world) {
    this.world = world;
    if (!world || !world.paths) return;
    this.gLand.innerHTML = world.paths.map(function (p) {
      return '<path d="' + p + '"/>';
    }).join('');
  };

  MapView.prototype.on = function (evt, fn) {
    (this.handlers[evt] = this.handlers[evt] || []).push(fn);
    return this;
  };
  MapView.prototype._emit = function (evt, data) {
    (this.handlers[evt] || []).forEach(function (f) { try { f(data); } catch (e) { } });
  };

  // ---- 取景 ------------------------------------------------------------
  // points: [{lon, lat, code, city, ...}]
  //
  // 关键点：不能直接用全部点的极值算包围盒 —— 只要有一个远端离群点
  // （例如 CAN 的航线里有一条飞到巴西），整个视野就被拉到全球，
  // 结果"就这么一些点也缩得看不清"。所以先做**离群点剔除**：
  // 以中位数位置为中心，剔除偏离过远的少数点，再算包围盒。
  MapView.prototype.fitTo = function (points, opts) {
    opts = opts || {};
    if (!points || !points.length) { this.reset(); return; }
    var valid = points.filter(function (p) { return p.lon != null && p.lat != null; });
    if (!valid.length) { this.reset(); return; }

    // keepAll：详情页航线图必须让起点和终点同时留在视野内。
    // 默认仍剔除离群点（结果集地图需要）；但航线图里"远端目的地"恰恰是主角，
    // 不能当离群点扔掉 —— 这正是图一只剩中国一侧的根因。
    var kept = opts.keepAll ? valid : this._dropOutliers(valid, opts.outlierFactor);

    var lons = [], lats = [];
    kept.forEach(function (p) { lons.push(p.lon); lats.push(p.lat); });

    var minLon = Math.min.apply(null, lons), maxLon = Math.max.apply(null, lons);
    var minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);

    // 单一/极近的点：给一个合理的最小视野（约 ±2.5°），不至于放大到失真
    var padLon = Math.max((maxLon - minLon) * 0.16, 2.5);
    var padLat = Math.max((maxLat - minLat) * 0.16, 2);
    minLon -= padLon; maxLon += padLon;
    minLat -= padLat; maxLat += padLat;

    // 视野中心（基准坐标）
    var cx = ((minLon + maxLon) / 2 + 180) / 360 * VW;
    var cy = (LAT_TOP - (minLat + maxLat) / 2) / (LAT_TOP - LAT_BOT) * VH;

    // 需要的缩放：把经纬范围映射到画布内
    var spanX = ((maxLon - minLon) / 360) * VW;
    var spanY = ((maxLat - minLat) / (LAT_TOP - LAT_BOT)) * VH;
    var k = Math.min(VW / spanX, VH / spanY);

    k = clamp(k, this.minK, opts.maxK || this.maxK);
    if (opts.maxK) k = Math.min(k, opts.maxK);

    this.state.k = k; this.state.cx = cx; this.state.cy = cy;
    this._render();
  };

  // 剔除离群点：以"点到质心的距离"为准，留下的点若不足 2 个则不剔除
  MapView.prototype._dropOutliers = function (pts, factor) {
    if (pts.length < 4) return pts;
    var f = factor || 2.2;
    var mLon = 0, mLat = 0, i;
    for (i = 0; i < pts.length; i++) { mLon += pts[i].lon; mLat += pts[i].lat; }
    mLon /= pts.length; mLat /= pts.length;
    var ds = pts.map(function (p) { return haversine(mLon, mLat, p.lon, p.lat); });
    var sorted = ds.slice().sort(function (a, b) { return a - b; });
    var med = sorted[Math.floor(sorted.length / 2)];
    var limit = Math.max(med * f, 800);   // 至少 800km，避免近距点被误剔
    var kept = pts.filter(function (p, idx) { return ds[idx] <= limit; });
    // 若剔除后太少（说明本来就是密集小范围），保留全部
    return kept.length >= 2 ? kept : pts;
  };

  MapView.prototype.reset = function () {
    this.state.k = 1; this.state.cx = VW / 2; this.state.cy = VH / 2;
    this._render();
  };

  MapView.prototype.zoomBy = function (factor) {
    this.state.k = clamp(this.state.k * factor, this.minK, this.maxK);
    this._render();
    this._emit('zoom', this.state.k);
  };
  MapView.prototype.zoomTo = function (k) {
    this.state.k = clamp(k, this.minK, this.maxK);
    this._render();
    this._emit('zoom', this.state.k);
  };

  // ---- 指针交互（缩放/平移） -------------------------------------------
  MapView.prototype._bindPointer = function () {
    var self = this, svg = this.svg;
    var dragging = false, moved = false, last = null, pinch = null;

    function pt(e) {
      var r = svg.getBoundingClientRect();
      // viewBox 是 1000x480 且 preserveAspectRatio=meet，需换算用户坐标
      var scale = Math.min(r.width / VW, r.height / VH);
      var ox = (r.width - VW * scale) / 2, oy = (r.height - VH * scale) / 2;
      return [(e.clientX - r.left - ox) / scale, (e.clientY - r.top - oy) / scale];
    }

    svg.addEventListener('wheel', function (e) {
      e.preventDefault();
      var p = pt(e);
      var before = unproject(p[0], p[1], self.state);
      self.zoomBy(e.deltaY < 0 ? 1.18 : 1 / 1.18);
      // 保持鼠标指向的地理位置不动
      var after = unproject(p[0], p[1], self.state);
      self.state.cx += (before[0] - after[0]) / 360 * VW;
      self.state.cy += (before[1] - after[1]) / (LAT_TOP - LAT_BOT) * VH;
      self._render();
    }, { passive: false });

    svg.addEventListener('pointerdown', function (e) {
      if (e.target.closest('[data-code]')) return;  // 点机场不触发拖动
      dragging = true; moved = false; last = pt(e);
      svg.setPointerCapture(e.pointerId);
      svg.classList.add('mv-grabbing');
    });
    svg.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var p = pt(e);
      var dx = p[0] - last[0], dy = p[1] - last[1];
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) moved = true;
      self.state.cx -= dx / self.state.k;
      self.state.cy -= dy / self.state.k;
      last = p;
      self._render();
    });
    function endDrag(e) {
      if (!dragging) return;
      dragging = false;
      svg.classList.remove('mv-grabbing');
      try { svg.releasePointerCapture(e.pointerId); } catch (err) { }
    }
    svg.addEventListener('pointerup', endDrag);
    svg.addEventListener('pointercancel', endDrag);

    svg.addEventListener('dblclick', function (e) {
      e.preventDefault();
      self.zoomBy(1.6);
    });
  };

  // ---- 渲染 ------------------------------------------------------------
  MapView.prototype.render = function (data) {
    if (data) this.data = data;
    this._render();
  };

  MapView.prototype._render = function () {
    var v = this.state, self = this;
    var pts = this.data.points || [], arcs = this.data.arcs || [];
    var sel = this.data.selected;
    var showLabels = this.data.showLabels !== false;

    // 底图：视口变换（不裁剪，允许平移出界）
    this.gLand.setAttribute('transform', 'translate(' + (VW / 2 - v.cx * v.k) + ',' + (VH / 2 - v.cy * v.k) + ') scale(' + v.k + ')');
    this.gGrid.setAttribute('transform', this.gLand.getAttribute('transform'));

    // 机场点
    var ph = '';
    pts.forEach(function (p) {
      if (p.lon == null || p.lat == null) return;
      var xy = project(p.lon, p.lat, v);
      var isSel = sel && sel.code === p.code;
      var r = isSel ? 6.5 : (p.customs === 1 ? 4.2 : 3);
      ph += '<circle data-code="' + esc(p.code) + '" cx="' + xy[0].toFixed(1) + '" cy="' + xy[1].toFixed(1) +
        '" r="' + r + '" class="' + (isSel ? 'mv-pt mv-pt-sel' : ('mv-pt' + (p.customs === 1 ? ' mv-pt-hub' : ''))) +
        '" filter="url(#mv-shadow)"><title>' + esc(p.code + ' ' + (p.city || p.name || '')) + '</title></circle>';
    });
    this.gPoints.innerHTML = ph;

    // 机场标注（IATA）。选中机场始终高亮且优先占位，其余按八方位环绕点试放：
    // 与已放置标签冲突就换下一个方位，八个方位都放不下才跳过
    // （旧逻辑只会一味向上挪，于是 HKG 的四个标签堆成一列小字）。
    var lh = '', placed = [];
    function overlaps(x, y, w, h) {
      for (var i = 0; i < placed.length; i++) {
        var q = placed[i];
        if (x < q.x + q.w + 3 && x + w + 3 > q.x && y < q.y + q.h + 3 && y + h + 3 > q.y) return true;
      }
      return false;
    }
    if (sel && sel.lon != null && sel.lat != null) {
      var sxy = project(sel.lon, sel.lat, v);
      var nm = (sel.city || sel.name || '');
      var sw = Math.max(sel.code.length, nm.length * 0.62) * 8.4 + 16, sh = 19;
      var sx = sxy[0] + 9, sy = sxy[1] - 21;
      lh += '<g class="mv-lbl mv-lbl-sel">' +
        '<rect x="' + sx.toFixed(1) + '" y="' + sy.toFixed(1) + '" width="' + sw.toFixed(1) +
        '" height="' + sh + '" rx="5" class="mv-lbl-bg-sel"/>' +
        '<text x="' + (sx + 6).toFixed(1) + '" y="' + (sy + 13).toFixed(1) + '" class="mv-lbl-tx-sel">' +
        esc(sel.code + (nm ? ' · ' + nm : '')) + '</text></g>';
      placed.push({ x: sx, y: sy, w: sw, h: sh });
    }
    if (showLabels && v.k >= 1.6) {
      // 右上 / 右下 / 左上 / 左下 / 正上 / 正下 / 正右 / 正左
      var slots = [
        function (x, y, w, h) { return [x + 8, y - h - 6]; },
        function (x, y, w, h) { return [x + 8, y + 7]; },
        function (x, y, w, h) { return [x - w - 8, y - h - 6]; },
        function (x, y, w, h) { return [x - w - 8, y + 7]; },
        function (x, y, w, h) { return [x - w / 2, y - h - 8]; },
        function (x, y, w, h) { return [x - w / 2, y + 9]; },
        function (x, y, w, h) { return [x + 12, y - h / 2]; },
        function (x, y, w, h) { return [x - w - 12, y - h / 2]; }
      ];
      pts.forEach(function (p) {
        if (p.lon == null || p.lat == null) return;
        if (sel && sel.code === p.code) return;
        var xy = project(p.lon, p.lat, v);
        if (xy[0] < -40 || xy[0] > VW + 40 || xy[1] < -30 || xy[1] > VH + 30) return;
        var w = p.code.length * 8.2 + 12, h = 19;
        var bx = 0, by = 0, ok = false;
        for (var s = 0; s < slots.length; s++) {
          var c = slots[s](xy[0], xy[1], w, h);
          bx = c[0]; by = c[1];
          if (bx < 2 || by < 2 || bx + w > VW - 2 || by + h > VH - 2) continue;
          if (!overlaps(bx, by, w, h)) { ok = true; break; }
        }
        if (!ok) return;
        placed.push({ x: bx, y: by, w: w, h: h });
        lh += '<g class="mv-lbl" data-code="' + esc(p.code) + '">' +
          '<rect x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + w.toFixed(1) +
          '" height="' + h + '" rx="4" class="mv-lbl-bg"/>' +
          '<text x="' + (bx + 6).toFixed(1) + '" y="' + (by + 13).toFixed(1) + '" class="mv-lbl-tx">' + esc(p.code) + '</text></g>';
      });
    }
    this.gLabels.innerHTML = lh;

    // 航线：底色 + 动态流光 + 方向箭头 + 移动的飞机
    var ah = '', planeH = '';
    arcs.forEach(function (a, i) {
      if (a.fromLon == null || a.toLon == null) return;
      var d = arcPath(a.fromLon, a.fromLat, a.toLon, a.toLat, v);
      var isSel = sel && (sel.code === a.from || sel.code === a.to);
      ah += '<path class="mv-arc-bg" d="' + d + '"/>';
      ah += '<path class="mv-arc' + (isSel ? ' mv-arc-sel' : '') + '" d="' + d + '" ' +
        'marker-end="url(#' + (isSel ? 'mv-arrow-sel' : 'mv-arrow') + ')"/>';
      // 动态流光：dashoffset 动画
      ah += '<path class="mv-arc-flow" d="' + d + '" style="animation-delay:' + (i * 0.12).toFixed(2) + 's"/>';
    });
    this.gArcs.innerHTML = ah;

    // 移动的飞机标记（用 CSS offset-path 无法跨浏览器，改为沿路径的 SMIL animateMotion）
    arcs.forEach(function (a, i) {
      if (a.fromLon == null || a.toLon == null) return;
      var d = arcPath(a.fromLon, a.fromLat, a.toLon, a.toLat, v);
      var isSel = sel && (sel.code === a.from || sel.code === a.to);
      planeH += '<g class="mv-plane-move">' +
        '<animateMotion dur="' + (isSel ? '4.5s' : '6.5s') + '" repeatCount="indefinite" begin="' + (i * 0.35).toFixed(2) + 's" path="' + d + '"/>' +
        '<use href="#' + (isSel ? 'mv-plane-sel' : 'mv-plane') + '" x="-6" y="-6" width="12" height="12"/>' +
        '</g>';
    });
    this.gPlanes.innerHTML = planeH;

    // 机场点点击
    var self2 = this;
    this.gPoints.querySelectorAll('[data-code]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        self2._emit('click', { code: el.getAttribute('data-code') });
      });
    });
    this.gLabels.querySelectorAll('[data-code]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        self2._emit('click', { code: el.getAttribute('data-code') });
      });
    });
  };

  global.MapView = MapView;
  global.MapView.haversine = haversine;
})(window);
