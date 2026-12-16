/* InkChat 打印分页补丁
 * 问题：超长单条回答跨页后，绝对定位的 svg.ink / svg.lasso 与文字错位（高亮漂移）。
 * 思路：打印时不再让浏览器直接切 .sheet，而是把整张 sheet 深克隆、平移 + 缩放(0.89)后
 *      放进 overflow:hidden / break-inside:avoid 的“切片”容器；切片总高 ≤ 1060 逻辑像素，
 *      切点取自 Range.getClientRects() 的行间隙（按当前 scale 还原成逻辑尺寸）。
 *      文字（仍可选中）与 SVG 作为一个整体移动，绝对定位高亮不再漂移。
 * 依赖：无（原生 JS，随 style.css 的 .sheet / .text 结构工作）。
 */
(function () {
  'use strict';
  if (window.__inkchatPrintPatch) return;
  window.__inkchatPrintPatch = true;

  var MAX_SLICE = 1060;    // 每片最大逻辑像素高（A4 内容区按 96dpi 留余量）
  var SCALE = 0.89;        // 打印缩放（宽度 756 -> ~673 逻辑像素）
  var CSS_ID = 'inkchat-print-css';

  var CSS = [
    '.inkchat-print{display:none;}',
    '@media print{',
    '  @page{size:A4;margin:8mm;}',
    '  body.inkchat-printing .inkchat-print{display:block !important;}',
    '  body.inkchat-printing .inkchat-print-source{display:none !important;}',
    '  /* 覆盖原型式样 article{break-inside:avoid;}：分页完全由切片控制 */',
    '  body.inkchat-printing article{break-inside:auto !important;page-break-inside:auto !important;}',
    '  /* 覆盖原型 .sheet{transform:none!important;zoom:.9;}（原 sheet 已隐藏，仅兜底） */',
    '  body.inkchat-printing .wrap .sheet{transform:none !important;zoom:1 !important;}',
    '  body.inkchat-printing .notes form{display:none !important;}',
    '  .inkchat-print-slice{position:relative;display:block;width:100%;margin:0;padding:0;',
    '    overflow:hidden;break-inside:avoid !important;page-break-inside:avoid !important;',
    '    break-after:page;page-break-after:always;}',
    '  .inkchat-print-slice:last-child{break-after:auto;page-break-after:auto;}',
    '  /* 末尾不许多出一张空页：最后一个流元素不留外边距、不留底部内边距，空切片不占位 */',
    '  body.inkchat-printing #feed{padding-bottom:0 !important;margin-bottom:0 !important;}',
    '  body.inkchat-printing #feed > :last-child{margin-bottom:0 !important;padding-bottom:0 !important;}',
    '  body.inkchat-printing .inkchat-print:last-child{margin-bottom:0 !important;}',
    '  .inkchat-print-slice:empty{display:none !important;}',
    '  body.inkchat-printing .inkchat-print-slice .sheet{',
    '    position:relative !important;margin:0 !important;width:756px !important;',
    '    zoom:1 !important;transform-origin:0 0 !important;',
    '    transform:var(--inkchat-slice-t) !important;break-inside:avoid !important;}',
    '}'
  ].join('\n');

  function injectStyle() {
    if (document.getElementById(CSS_ID)) return;
    var st = document.createElement('style');
    st.id = CSS_ID;
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  // 收集文字行盒（统一换算成 sheet 内部逻辑坐标）
  function lineBands(sheet) {
    var host = sheet.querySelector('.text') || sheet;
    var box = sheet.getBoundingClientRect();
    var k = sheet.offsetWidth ? box.width / sheet.offsetWidth : 1;
    if (!k || !isFinite(k) || k <= 0) k = 1;

    var bands = [], node;
    var walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, null, false);
    while ((node = walker.nextNode())) {
      if (!node.nodeValue || !/\S/.test(node.nodeValue)) continue;
      var range = document.createRange();
      try { range.selectNodeContents(node); } catch (e) { continue; }
      var rects = range.getClientRects();
      for (var i = 0; i < rects.length; i++) {
        var r = rects[i];
        if (!(r.height > 0.5)) continue;
        var top = (r.top - box.top) / k;          // 转回逻辑尺寸
        var bottom = top + r.height / k;
        if (bottom <= 0) continue;
        bands.push([top, bottom]);
      }
      if (range.detach) range.detach();
    }
    bands.sort(function (a, b) { return a[0] - b[0]; });

    var merged = [];
    for (var j = 0; j < bands.length; j++) {
      var b = bands[j], last = merged[merged.length - 1];
      if (last && b[0] <= last[1] + 0.5) last[1] = Math.max(last[1], b[1]);
      else merged.push([b[0], b[1]]);
    }
    return merged;
  }

  // 计算切片区间：每片 ≤ MAX_SLICE，切点落在“本行底边与下一行顶边”之间间隙的正中
  // （末行则取其底边到 sheet 底部 total 的间隙）。原先取行盒下沿，会把上一行的
  // 字母下缘（字形的下伸部分/行距）带到下一页顶部，看起来像残留笔画。
  function planSlices(sheet) {
    var total = sheet.offsetHeight || 0;
    var bands = lineBands(sheet), i;
    var cuts = [];
    for (i = 0; i < bands.length; i++) {
      var nextTop = i + 1 < bands.length ? bands[i + 1][0] : total;   // 末行对 total
      var gap = nextTop - bands[i][1];
      if (gap <= 0.5) continue;                                      // 紧贴：无可切之处
      var c = bands[i][1] + gap / 2;                                 // 间隙正中，上下均留一半行距
      if (c > 0.5 && c < total - 0.5) cuts.push(c);
    }
    cuts.sort(function (a, b) { return a - b; });

    // 切点之后是否还有文字？没有则只剩空白。
    var hasTextAfter = function (c) {
      for (var k = 0; k < bands.length; k++) if (bands[k][1] > c + 0.5) return true;
      return false;
    };

    var plan = [], start = 0, guard = 0;
    while (start < total - 0.5 && guard++ < 500) {
      var limit = start + MAX_SLICE, end = 0;
      for (var j = 0; j < cuts.length; j++) {
        if (cuts[j] > start + 1 && cuts[j] <= limit) end = cuts[j];
      }
      // 若切点之后只剩空白，就不单独立一页：整块并入本片，至少把末行留在本页。
      if (end && !hasTextAfter(end)) end = total;
      if (!end) end = Math.min(total, limit);   // 找不到间隙时的兜底
      if (end <= start) break;
      plan.push([start, end]);
      start = end;
    }
    if (!plan.length) plan.push([0, Math.max(total, 1)]);
    return plan;
  }

  // 末尾空白：最后一行文字底边以下不再另起一页
  function tailLimit(sheet, total) {
    var bands = lineBands(sheet), last = 0, i;
    for (i = 0; i < bands.length; i++) if (bands[i][1] > last) last = bands[i][1];
    // 手写笔迹可能落在最后一行文字下面：以墨迹的底边为准，不能被切掉
    var box = sheet.getBoundingClientRect();
    var k = sheet.offsetWidth ? box.width / sheet.offsetWidth : 1;
    if (!k || !isFinite(k) || k <= 0) k = 1;
    var paths = sheet.querySelectorAll('svg.ink path, svg.lasso path, svg.part path');
    for (i = 0; i < paths.length; i++) {
      var r = paths[i].getBoundingClientRect();
      if (!(r.height > 0.5)) continue;
      var bottom = (r.bottom - box.top) / k;
      if (bottom > last) last = bottom;
    }
    if (!last) return total;
    return Math.min(total, last + 26);
  }

  function buildSlice(sheet, start, end) {
    var boxEl = document.createElement('div');
    boxEl.className = 'inkchat-print-slice';
    boxEl.style.height = ((end - start) * SCALE).toFixed(2) + 'px';
    boxEl.style.setProperty('--inkchat-slice-t',
      'scale(' + SCALE + ') translateY(' + (-start).toFixed(2) + 'px)');

    var clone = sheet.cloneNode(true);   // 深克隆：文字可选中，SVG 一并保留
    clone.removeAttribute('id');
    clone.style.transform = '';          // 交给 --inkchat-slice-t 统一控制
    clone.style.zoom = '';
    clone.classList.add('inkchat-print-clone');
    boxEl.appendChild(clone);
    return boxEl;
  }

  var state = null;

  function teardown() {
    if (document.body) document.body.classList.remove('inkchat-printing');

    var hosts = document.querySelectorAll('.inkchat-print');
    for (var i = 0; i < hosts.length; i++) {
      if (hosts[i].parentNode) hosts[i].parentNode.removeChild(hosts[i]);
    }
    var srcs = document.querySelectorAll('.inkchat-print-source');
    for (var j = 0; j < srcs.length; j++) srcs[j].classList.remove('inkchat-print-source');

    if (state && state.details) {
      for (var m = 0; m < state.details.length; m++) {
        var d = state.details[m][0];
        if (d) d.open = state.details[m][1];
      }
    }
    state = null;
  }

  function setup() {
    teardown();                 // 幂等：重复进入打印前先清理
    injectStyle();

    state = { details: [] };
    var articles = document.querySelectorAll('article');
    for (var i = 0; i < articles.length; i++) {
      var article = articles[i];
      var wrap = article.querySelector('.wrap');
      var sheet = (wrap && wrap.querySelector('.sheet')) || article.querySelector('.sheet');
      if (!wrap || !sheet) continue;

      var plan = planSlices(sheet);
      var tail = tailLimit(sheet, sheet.offsetHeight || 0);
      if (plan.length) plan[plan.length - 1][1] = Math.min(plan[plan.length - 1][1], tail);
      plan = plan.filter(function (p) { return p[1] - p[0] >= 2; });   // 0 高 / 极薄片不占页
      if (!plan.length) continue;
      var host = document.createElement('div');
      host.className = 'inkchat-print';
      for (var j = 0; j < plan.length; j++) {
        host.appendChild(buildSlice(sheet, plan[j][0], plan[j][1]));
      }
      wrap.parentNode.insertBefore(host, wrap.nextSibling);   // 放在 notes 之前
      wrap.classList.add('inkchat-print-source');

      var ds = article.querySelectorAll('.notes details');    // 展开批注
      for (var m = 0; m < ds.length; m++) {
        state.details.push([ds[m], ds[m].open]);
        ds[m].open = true;
      }
    }
    if (document.body) document.body.classList.add('inkchat-printing');
  }

  injectStyle();  // 提前注入，避免打印首帧缺样式
  window.addEventListener('beforeprint', setup);
  window.addEventListener('afterprint', teardown);
})();
