import {InkStroke} from './ink-core.js?v=gnink5'

const NS = 'http://www.w3.org/2000/svg';
const COLOR = '#235ad2';
const r2 = (v) => Math.round(v * 100) / 100;

/** Bind low-latency Pencil/touch/mouse strokes to an overlay SVG. */
export function bindPen(svg, hooks = {}) {
  // point(pt)：可选，每个采样点（逻辑坐标）即时回调，供局部橡皮跟笔指示用；不传则零开销。
  const { start = () => true, finish = () => {}, cancel = () => {}, point = null, style = null } = hooks || {};
  Object.assign(svg.style, { touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none', webkitTouchCallout: 'none', webkitTapHighlightColor: 'transparent' });
  let s = null, raf = 0;

  function flush() {
    raf = 0;
    if (!s) return;
    if (s.ink) {
      const d = s.ink.pathD();
      if (d) s.path.setAttribute('d', d);
      return;
    }
    if (!s.pts.length) return;
    const pts = s.pts;
    if (pts.length === 1) return s.path.setAttribute('d', `${s.d}l.01 0`);
    while (s.seg < pts.length - 1) {
      const a = pts[s.seg], b = pts[s.seg + 1];
      s.d += `Q${r2(a[0])} ${r2(a[1])} ${r2((a[0] + b[0]) / 2)} ${r2((a[1] + b[1]) / 2)}`;
      s.seg++;
    }
    const p = pts[pts.length - 1];
    s.path.setAttribute('d', `${s.d}L${r2(p[0])} ${r2(p[1])}`);
  }

  function add(pt, ev) {
    if (!s) return;
    if (s.ink) {
      const e = ev || {};
      s.ink.add({
        x: pt[0], y: pt[1],
        t: e.timeStamp != null ? e.timeStamp : performance.now(),
        pressure: e.pressure,
        pointerType: e.pointerType || s.type,
        tiltX: e.tiltX || 0,
        tiltY: e.tiltY || 0
      });
      if (point) point(pt);
      if (!raf) raf = requestAnimationFrame(flush);
      return;
    }
    const q = s.pts[s.pts.length - 1];
    if (q && Math.abs(q[0] - pt[0]) + Math.abs(q[1] - pt[1]) < 0.02) return;
    s.pts.push(pt);
    if (!s.d) s.d = `M${r2(pt[0])} ${r2(pt[1])}`;
    if (point) point(pt);
    if (!raf) raf = requestAnimationFrame(flush);
  }

  const pos = (e) => [(e.clientX - s.rect.left) * s.k, (e.clientY - s.rect.top) * s.k];

  function newPath() {
    const p = document.createElementNS(NS, 'path');
    const attrs = { fill: 'none', stroke: COLOR, 'stroke-width': 1.95, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'pointer-events': 'none' };
    for (const k in attrs) p.setAttribute(k, attrs[k]);
    return p;
  }

  function abort() {
    if (!s) return;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    s.path.remove();
    s = null;
    cancel();
  }

  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (s) {
      if (s.type === 'pen' || e.pointerType !== 'pen') return; // pen wins over palm
      abort();
    }
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height || start(e) === false) return;
    const path = newPath();
    let inkCfg = null;
    if (typeof style === 'function') {
      try {
        const st = style(e);
        if (st && typeof st === 'object') {
          if (st.ink && typeof st.ink === 'object') {
            inkCfg = st.ink;
            path.setAttribute('fill', typeof st.color === 'string' && st.color ? st.color : COLOR);
            path.setAttribute('stroke', 'none');
            path.setAttribute('stroke-linejoin', 'round');
          } else {
            if (typeof st.color === 'string' && st.color) path.setAttribute('stroke', st.color);
            if (st.width != null && isFinite(st.width) && st.width > 0) path.setAttribute('stroke-width', st.width);
          }
        }
      } catch (_) {}
    }
    svg.appendChild(path);
    s = { id: e.pointerId, type: e.pointerType, path, rect, k: (svg.clientWidth || rect.width) / rect.width, pts: [], d: '', seg: 1, ink: inkCfg ? new InkStroke(inkCfg) : null };
    try { svg.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault();
    add(pos(e), e);
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    flush();
  }

  function onMove(e) {
    if (!s || e.pointerId !== s.id) return;
    e.preventDefault();
    let evs;
    try { evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null; } catch (_) {}
    if (!evs || !evs.length) evs = [e];
    for (const ev of evs) add(pos(ev), ev);
  }

  function onUp(e) {
    if (!s || e.pointerId !== s.id) return;
    e.preventDefault();
    const p = pos(e);
    add(p, e);
    if (s.ink) {
      const pts = s.ink.points;
      const last = pts.length ? pts[pts.length - 1] : null;
      if (last) { last.x = p[0]; last.y = p[1]; }
    }
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    flush();
    const path = s.path;
    s = null;
    finish(path);
  }

  const onCancel = (e) => { if (s && e.pointerId === s.id) abort(); };

  svg.addEventListener('pointerdown', onDown, { passive: false });
  svg.addEventListener('pointermove', onMove, { passive: false });
  svg.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false }); // iOS Scribble
  svg.addEventListener('pointerup', onUp, { passive: false });
  svg.addEventListener('pointercancel', onCancel);
  svg.addEventListener('lostpointercapture', onCancel);
  svg.addEventListener('contextmenu', (e) => e.preventDefault());
}

/** Rasterize only the supplied annotation paths: cropped, white bg, dark 2.4px. */
export function questionPNG(paths = []) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of paths || []) {
    if (!p || typeof p.getBBox !== 'function') continue;
    let b;
    try { b = p.getBBox(); } catch (_) { continue; }
    if (!b || !isFinite(b.x) || !isFinite(b.y) || (!b.width && !b.height)) continue;
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.width);
    y1 = Math.max(y1, b.y + b.height);
  }
  if (!isFinite(x0)) { x0 = y0 = 0; x1 = y1 = 1; }

  const PAD = 8, bx = x0 - PAD, by = y0 - PAD;
  const bw = Math.max(1, x1 - x0 + PAD * 2), bh = Math.max(1, y1 - y0 + PAD * 2);
  let k = Math.min(2, 1600 / bw, 1600 / bh);
  if (bw * bh * k * k > 4e6) k = Math.sqrt(4e6 / (bw * bh));
  k = Math.max(k, 0.1);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bw * k));
  canvas.height = Math.max(1, Math.round(bh * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(k, k);
  ctx.translate(-bx, -by);
  ctx.strokeStyle = '#202b3c';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const p of paths || []) {
    const d = p && p.getAttribute ? p.getAttribute('d') : '';
    if (!d) continue;
    const fill = (p.getAttribute('fill') || '').trim();
    const stroke = (p.getAttribute('stroke') || '').trim();
    const filled = fill && fill !== 'none' && fill !== 'transparent'
      && (!stroke || stroke === 'none' || stroke === 'transparent');
    try {
      const shape = new Path2D(d);
      if (filled) {
        ctx.fillStyle = '#202b3c';
        ctx.fill(shape);
      } else {
        ctx.strokeStyle = '#202b3c';
        ctx.lineWidth = 2.4;
        ctx.stroke(shape);
      }
    } catch (_) {}
  }
  ctx.restore();
  return canvas.toDataURL('image/png');
}
