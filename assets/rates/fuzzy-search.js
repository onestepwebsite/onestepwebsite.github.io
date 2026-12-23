/* Best-match search for IATA airport tool.
 * 用户不必输入正确单词：支持拼写容错、前缀/包含、多音词、拼音与首字母、国家中英别名。
 * 全局暴露 window.FuzzySearch = { buildIndex, search }。
 */
(function () {
  'use strict';

  // 有界编辑距离（Levenshtein），超过 max 立即返回 max+1，保证弱机性能
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    if (a === b) return 0;
    var prev = [], cur = [], j, i, cost;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur[0] = i;
      var rowMin = i;
      for (j = 1; j <= b.length; j++) {
        cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > max) return max + 1;
      for (j = 0; j <= b.length; j++) prev[j] = cur[j];
    }
    return prev[b.length];
  }

  // 归一化：小写、去多余空白、常见连字符/点转空格
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[\-_.]+/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  // 字段权重：代码最高，其次城市/名称/国家
  var W = { code: 100, city_code: 78, city: 88, name: 80, country: 118, icao: 70, cn: 92, py: 66, pyi: 62 };
  // 全球主要货运枢纽：容错/国家搜索时优先展示
  var HUBS = {};
  ("HKG MEM PVG ANC ICN SDF TPE DXB NRT FRA CAN PEK SZX JFK LAX ORD LHR CDG AMS SIN " +
   "SYD DEL BKK DFW ATL IAH MIA SFO SEA GRU EZE MEX DOH IST CAI JNB HND ICN BOM").split(" ").forEach(function (c) { HUBS[c] = 1; });

  /* buildIndex(airports, countries)
   * 为每个机场预计算 tokens[{t,w}] 与 hay 字符串，只在数据加载后执行一次。
   */
  function buildIndex(airports, countries) {
    countries = countries || {};
    for (var i = 0; i < airports.length; i++) {
      var a = airports[i];
      var toks = [];
      // c=true 表示这是"代码类" token（IATA/ICAO/城市码/两位国家码）。
      // 代码之间不应该被容错匹配 —— 否则搜 "can" 会因编辑距离 1 命中
      // 每一个国家的两位码 "cn"/"ca"，把 900+ 个机场全带出来。
      function add(txt, w, isCode) {
        if (!txt) return;
        var s = norm(txt);
        if (!s) return;
        toks.push({ t: s, w: w, c: !!isCode });
      }
      add(a.code, W.code, true);
      add(a.icao, W.icao, true);
      add(a.city_code, W.city_code, true);
      add(a.city, W.city);
      add(a.name, W.name);
      add(a.cn_name, W.cn);
      var c = countries[a.country] || [];
      add(c[0], W.country);
      add(c[1], W.country);
      add(a.country, W.country - 12, true); // 两位国家代码
      // 拼音（若数据带 py/py_initials）
      if (a.py) add(a.py, W.py);
      if (a.py_initials) add(a.py_initials, W.pyi, true);
      a._toks = toks;
      a._hay = toks.map(function (x) { return x.t; }).join(' ');
    }
    return airports;
  }

  // 单个词对单个机场的最佳得分
  function termScore(a, term) {
    var best = 0;
    var toks = a._toks;
    var L = term.length;
    // "短查询"判定：只针对 3-4 个 ASCII 字母（典型是 IATA/ICAO 三字码）。
    // 不能只看字符数 —— 中文查询"浦东"只有 2 个字符，却是很精确的查询，
    // 不能按短码处理。
    var isCodeLike = /^[a-z]{3,4}$/.test(term);
    // 1-2 字符的 ASCII 查询（如 "PV"）几乎没有判别力：任何机场都可能命中，
    // 结果会被淹没成上千条。这种查询只做"代码前缀"匹配，不做容错。
    var isTinyCode = /^[a-z]{1,2}$/.test(term);
    // 中文查询不做编辑距离容错：中文几乎不存在"错拼"场景（用户打不出
    // 就换个词，而不是打错一个字），而 2 字中文国名/城市名彼此的编辑距离
    // 极小，容错会把"埃及"匹配到"美国"，一次搜索带出上千条无关机场。
    var isCJK = /[\u4e00-\u9fff]/.test(term);
    for (var i = 0; i < toks.length; i++) {
      // 注意：tk 是 token 的文本（字符串），c 标记要单独取 ——
      // 若写成 tk.c，字符串没有该属性，恒为 undefined，代码类标记会整体失效。
      var tk = toks[i].t, w = toks[i].w, isCodeTok = !!toks[i].c, s = 0;
      if (tk === term) s = w;
      else if (tk.charAt(0) === term.charAt(0) && tk.indexOf(term) === 0) {
        // 三字码类查询：前缀匹配要求 token 自身也是代码长度（3-4 位）。
        // 否则 "canada"（国家名）会被当成 "CAN" 的前缀匹配，搜一次 CAN
        // 就返回 500+ 个加拿大机场。
        // 2026-12-01 修正：4 字母查询放行"非代码 token 的前缀匹配"——
        // 用户打字打到一半（kunm→Kunming、lond→London、beij→Beijing）
        // 是最高频的自然输入，此前被一刀切拒绝导致 4 字母前缀全盲。
        // 3 字母保持严格（真三字码主导，避免 CAN→canada 洪水），
        // 代码类 token 仍要求 3-4 位长度。
        if (isCodeLike && tk.length > 4 && !(L === 4 && !isCodeTok)) {
          s = 0;
        } else {
          s = w * 0.92;
        }
      }
      else if (tk.indexOf(term) >= 0) {
        // 三字码类查询不允许"词中包含"匹配：
        // 否则搜 "CAN" 会命中 "Canada"（国家名含 can），结果完全失真。
        // 长查询/中文查询不受影响，"guangzhou" 仍能匹配
        // "Guangzhou Baiyun International Airport"。
        if (isCodeLike) {
          s = 0;
        } else {
          s = w * 0.72;
        }
      }
      else {
        // 拼写容错：长词允许 2~3 处编辑，短词 1~2 处；避免把完全不同的短词误判
        var maxD = L >= 6 ? 3 : (L >= 4 ? 2 : 1);
        // 1-2 字符查询（"PV"）不参与容错：判别力太低，会返回上千条噪音。
        // 代码类 token（IATA/ICAO/两位国码）不参与编辑距离容错。
        // 代码要靠"精确/前缀"命中，"编辑"出来的码毫无意义，且会淹没结果：
        // 搜 "can" 时 "cn"/"ca"（各国两位码）编辑距离都是 1，
        // 会把 900+ 个机场全带出来。
        // 中文查询同样不参与容错（见上方 isCJK 说明）。
        if (!isTinyCode && !isCJK && !isCodeTok && tk.length <= L + maxD && tk.length >= L - maxD) {
          var d = lev(term, tk, maxD);
          // 关键：lev() 在超过 max 时返回 max+1 作为"超限"哨兵值，
          // 而不是真实距离。必须显式排除 d > maxD，否则会把哨兵值
          // 当成有效编辑距离 —— 例如"埃及"(maxD=1) 命中"美国"(哨兵 2)、
          // "egypt"(maxD=3) 命中"canada"(哨兵 4)。
          if (d > maxD) { s = 0; }
          else if (isCodeLike) {
            // 三字码类查询只容忍 1 处编辑。
            // 否则 "zzzz" → "szz"（编辑距离 2）会被当成有效匹配 —— 搜索结果里
            // 冒出毫不相干的机场，比搜不到更伤工具可信度。
            if (d === 1) s = w * 0.70;
            else s = 0;
          } else if (d === 1) s = w * 0.72;
          else if (d === 2) s = w * 0.45;
          else if (d === 3) s = w * 0.26;
        }
      }
      if (s > best) best = s;
    }
    return best;
  }

  /* search(airports, query, limit)
   * 返回按相关度排序的机场数组。query 为空返回 []。
   */
  function search(airports, query, limit) {
    var q = norm(query);
    if (!q) return [];
    var terms = q.split(' ').filter(Boolean).slice(0, 4);
    var scored = [];
    for (var i = 0; i < airports.length; i++) {
      var a = airports[i];
      // 快速跳过：整词包含时直接高分，避免多词逐一计算
      var total = 0, ok = true;
      for (var t = 0; t < terms.length; t++) {
        var s = termScore(a, terms[t]);
        if (s <= 0) { ok = false; break; }
        total += s;
      }
      if (!ok) continue;
      var avg = total / terms.length;
      // 低分噪音过滤：容错匹配太宽松时避免把无关机场顶上来
      if (avg < 26) continue;
      // 同分时按货运重要性排序：海关口岸 / 有城市码 / 大型枢纽优先
      var boost = 1;
      if (a.customs === 1) boost += 0.12;
      if (a.city_code && a.city_code !== a.code) boost += 0.04;
      if (a.name && /international/i.test(a.name)) boost += 0.05;
      // 主要货运枢纽（容错匹配时让最相关的枢纽排前）
      if (HUBS[a.code]) boost += 0.20;
      scored.push({ a: a, s: avg * boost });
    }
    scored.sort(function (x, y) { return y.s - x.s; });
    var out = [], n = Math.min(limit || 200, scored.length);
    for (var k = 0; k < n; k++) out.push(scored[k].a);
    return out;
  }

  window.FuzzySearch = { buildIndex: buildIndex, search: search, lev: lev, norm: norm };

  /* updateToken(airport, txt, weight, isCode)
   * 增量补一个 token —— 用于 geo 数据异步到达后补 ICAO 等字段。
   * 全量重建 9945 个机场的索引代价太大（每次 geo 到达都要几秒），
   * 增量只需追加缺失的 token。
   */
  function updateToken(a, txt, weight, isCode) {
    if (!a || !txt) return;
    var s = norm(txt);
    if (!s) return;
    if (!a._toks) a._toks = [];
    for (var i = 0; i < a._toks.length; i++) {
      if (a._toks[i].t === s) return;   // 已有，不重复
    }
    a._toks.push({ t: s, w: weight, c: !!isCode });
  }
  window.FuzzySearch.updateToken = updateToken;
})();
