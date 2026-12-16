/**
 * 橡皮擦胶水层：切分/裁剪/求交全部交给现成库。
 *   - 普通描边笔迹：vendor/svg-erase.js 的 erase()（16 倍整数折线）
 *   - 旧版 Drauu 纯填充笔迹：vendor/clipper.js 的 ClipperOffset + Clipper(ctDifference)
 * 不直接改原始 DOM，只返回 {原 path -> 新 path 数组}。
 */
import {erase} from './vendor/svg-erase.js';
import ClipperLib from './vendor/clipper.js';

const K = 16;      // 整数坐标缩放（两库都需要整数坐标）
const STEP = 1.5;  // 采样折线间距（SVG 逻辑像素）
const GAP = 0.6;   // 橡皮轨迹去重间距（逻辑像素）

const ix = (v) => Math.round(v * K);
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const px = (p) => `${(p[0] / K).toFixed(2)} ${(p[1] / K).toFixed(2)}`;

/** 浏览器原生 API 把 path 采样为 16 倍整数折线。 */
function sample(node) {
  const L = num(node.getTotalLength());
  if (!(L > 0.05)) { const p = node.getPointAtLength(0); return [[ix(p.x), ix(p.y)]]; }
  const n = Math.max(2, Math.ceil(L / STEP) + 1), pts = [];
  for (let i = 0; i < n; i++) { const p = node.getPointAtLength(L * i / (n - 1)); pts.push([ix(p.x), ix(p.y)]); }
  return pts;
}

/** 折线 -> d（M…L…）；单点补 0.02px 极短线，保证仍可见且能被再擦。 */
function dOf(pts) {
  if (pts.length === 1) return `M${px(pts[0])}L${px([pts[0][0] + 0.3, pts[0][1]])}`;
  return 'M' + pts.map(px).join('L');
}

function area(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s) / 2;
}

/** 轨迹 -> 16 倍整数数组，去掉重合点（单点原样保留）。 */
function thin(trail) {
  const out = [];
  for (const p of trail || []) {
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    const q = out[out.length - 1], x = ix(p[0]), y = ix(p[1]);
    if (!q || Math.hypot(x - q[0], y - q[1]) >= GAP * K) out.push([x, y]);
  }
  return out;
}

/** 旧版 Drauu 纯填充笔迹：有实色 fill 且没有描边。 */
function fillOnly(cs) {
  const f = (cs.fill || '').trim(), s = (cs.stroke || '').trim();
  const solid = f && f !== 'none' && f !== 'transparent' && f !== 'rgba(0, 0, 0, 0)';
  return !!solid && (!s || s === 'none' || s === 'transparent' || num(cs.strokeWidth) === 0);
}

/** 开放折线擦除；未变化返回 null（调用方据此不替换）。 */
function cutStroke(poly, trail, R) {
  const res = erase([poly.map((p) => [p[0], p[1]])], trail.map((p) => [p[0], p[1]]), R);
  const same = res.length === 1 && res[0].length === poly.length && res[0].every((p, i) => p[0] === poly[i][0] && p[1] === poly[i][1]);
  return same ? null : res.filter((p) => p.length).map(dOf);
}

/** 封闭填充差集：轨迹经 ClipperOffset 变区域，再与闭合路径做 ctDifference。 */
function cutFill(poly, trail, R) {
  const C = ClipperLib, tp = trail.map((p) => ({X: p[0], Y: p[1]}));
  if (tp.length === 1) tp.push({X: tp[0].X + 1, Y: tp[0].Y});
  const off = new C.ClipperOffset(2, 0.25), clip = new C.Paths();
  off.AddPath(tp, C.JoinType.jtRound, C.EndType.etOpenRound);
  off.Execute(clip, R);
  const c = new C.Clipper(), sol = new C.Paths();
  c.AddPaths([poly.map((p) => ({X: p[0], Y: p[1]}))], C.PolyType.ptSubject, true);
  c.AddPaths(clip, C.PolyType.ptClip, true);
  c.Execute(C.ClipType.ctDifference, sol, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  const res = sol.map((path) => path.map((q) => [q.X, q.Y]));
  if (res.length === 1 && Math.abs(area(res[0]) - area(poly)) < 1) return null; // 未变化
  return res.filter((p) => p.length > 2).map((p) => dOf(p) + 'Z');
}

/**
 * @param {SVGPathElement[]} nodes 候选笔迹
 * @param {[number,number][]} trail 橡皮擦轨迹（SVG 逻辑像素，单点也可）
 * @param {number} radius 橡皮半径（逻辑像素）
 * @returns {Map<SVGPathElement, SVGPathElement[]>} 被改动的原元素 -> 新片段（全擦掉为空数组）
 */
export function cutInk(nodes, trail, radius = 11) {
  const out = new Map();
  const T = thin(trail);
  if (!T.length) return out;
  let x0 = T[0][0], x1 = x0, y0 = T[0][1], y1 = y0;
  for (const p of T) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  for (const node of nodes || []) {
    try {
      if (!node || typeof node.getTotalLength !== 'function') continue;
      const box = node.getBBox(), cs = getComputedStyle(node), filled = fillOnly(cs);
      const sw = filled ? 0 : num(cs.strokeWidth);
      const R = radius + (sw > 8 ? sw / 2 : 0); // 荧光笔圆头：墨迹本身有 sw/2 半径
      const m = ix(R);
      const bx0 = ix(box.x), bx1 = ix(box.x + box.width), by0 = ix(box.y), by1 = ix(box.y + box.height);
      if (x0 - m > bx1 || x1 + m < bx0 || y0 - m > by1 || y1 + m < by0) continue; // getBBox 快速排除（同一 K 倍坐标系）
      const poly = sample(node);
      const ds = filled ? cutFill(poly, T, m) : cutStroke(poly, T, m);
      if (!ds) continue; // 未变化不替换
      out.set(node, ds.map((d) => {
        const n = node.cloneNode(false);
        n.removeAttribute('data-drauu_index');
        n.setAttribute('d', d);
        return n;
      }));
    } catch (_) { /* 采样/几何异常的节点直接跳过 */ }
  }
  return out;
}
