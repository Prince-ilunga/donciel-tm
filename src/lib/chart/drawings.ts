// ═════════════════════════════════════════════════════════════
// DONCIEL CHART PRO — moteur d'outils de dessin.
// Framework-agnostic : reçoit un "pont" vers la charte (conversions
// temps/prix ↔ pixels) et rend sur un canvas 2D superposé.
// Gère : création point par point, sélection, déplacement, redimensionnement
// par poignées, aperçu, hit-testing. La persistance est portée par le
// workspace (JSON) — ce module reste sans effet de bord réseau.
// ═════════════════════════════════════════════════════════════

import type { Drawing, DrawingPoint, DrawingTool } from './types';

/** Pont minimal entre la charte (lightweight-charts) et le canvas de dessin. */
export interface ChartBridge {
  timeToX(time: number): number | null;
  priceToY(price: number): number | null;
  xToTime(x: number): number | null;
  yToPrice(y: number): number | null;
  width(): number;
  height(): number;
  /** Notifie quand la vue bouge (scroll/zoom/resize) → re-rendu nécessaire. */
  onViewChange(cb: () => void): () => void;
  /** Bar spacing actuel (px par bougie) — pour largeurs de zones. */
  barSpacing(): number;
}

export interface DrawingEngineCallbacks {
  /** Engage le dessin dans le store (avec historique undo/redo). */
  onCommit: (drawing: Drawing) => void;
  /** Outil actif lu à chaque événement (source de vérité fraîche, sans course d'effet). */
  getTool?: () => DrawingTool;
  /** Notifie la sélection (pour l'UI : propriétés, suppression). */
  onSelect: (id: string | null) => void;
  /** Déplacement/redimension d'un dessin existant (commit immédiat, undo). */
  onUpdate: (drawing: Drawing) => void;
  /** Double-clic → édition (texte / propriétés). */
  onEdit?: (id: string) => void;
}

const HANDLE_R = 5;
const HIT_TOL = 8;

export class DrawingEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bridge: ChartBridge;
  private cbs: DrawingEngineCallbacks;
  private drawings: Drawing[] = [];
  private symbol: string;
  private tool: DrawingTool = 'cursor';
  private pending: DrawingPoint[] = [];
  private selectedId: string | null = null;
  private drag: { id: string; handle: number; lastPt: DrawingPoint; orig: Drawing } | null = null;
  private panMoved = false;
  private disposers: Array<() => void> = [];
  private raf = 0;
  private previewPt: DrawingPoint | null = null;
  private renderCallback: () => void = () => {};
  private getTool: () => DrawingTool;

  constructor(canvas: HTMLCanvasElement, bridge: ChartBridge, cbs: DrawingEngineCallbacks, symbol: string, toolProvider?: () => DrawingTool) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponible');
    this.ctx = ctx;
    this.bridge = bridge;
    this.cbs = cbs;
    this.symbol = symbol;
    // L'outil peut venir du 5e paramètre ou des callbacks (cbs.getTool).
    this.getTool = toolProvider ?? cbs.getTool ?? (() => this.tool);
    this.attach();
    this.disposers.push(bridge.onViewChange(() => this.requestRender()));
  }

  destroy() {
    this.disposers.forEach((d) => d());
    this.disposers = [];
    cancelAnimationFrame(this.raf);
  }

  setSymbol(s: string) {
    if (s !== this.symbol) {
      this.symbol = s;
      this.pending = [];
      this.selectedId = null;
      this.requestRender();
    }
  }

  setDrawings(ds: Drawing[]) {
    this.drawings = ds;
    this.requestRender();
  }

  setTool(t: DrawingTool) {
    this.tool = t;
    this.pending = [];
    if (t !== 'cursor') this.selectedId = null;
    this.cbs.onSelect(this.selectedId);
    this.canvas.style.cursor = t === 'cursor' ? 'default' : 'crosshair';
    this.requestRender();
  }

  setSelected(id: string | null) {
    this.selectedId = id;
    this.requestRender();
  }

  setRenderCallback(cb: () => void) { this.renderCallback = cb; }

  requestRender() {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => { this.render(); this.renderCallback(); });
  }

  cancelPending() { this.pending = []; this.requestRender(); }

  // ─── Conversions ────────────────────────────────────────────

  private ptToPx(p: DrawingPoint): { x: number; y: number } | null {
    const x = this.bridge.timeToX(p.time);
    const y = this.bridge.priceToY(p.price);
    if (x === null || y === null) return null;
    return { x, y };
  }

  private pxToPt(x: number, y: number): DrawingPoint | null {
    const time = this.bridge.xToTime(x);
    const price = this.bridge.yToPrice(y);
    if (time === null || price === null) return null;
    return { time, price };
  }

  // ─── Pointer events ─────────────────────────────────────────

  private attach() {
    const c = this.canvas;
    const down = (e: PointerEvent) => this.onDown(e);
    const move = (e: PointerEvent) => this.onMove(e);
    const up = (e: PointerEvent) => this.onUp(e);
    const dbl = (e: MouseEvent) => this.onDbl(e);
    const key = (e: KeyboardEvent) => this.onKey(e);
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('dblclick', dbl);
    window.addEventListener('keydown', key);
    this.disposers.push(() => {
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      c.removeEventListener('dblclick', dbl);
      window.removeEventListener('keydown', key);
    });
  }

  private localPos(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    const tool = this.getTool();
    const { x, y } = this.localPos(e);
    const pt = this.pxToPt(x, y);
    if (!pt) return;

    if (tool !== 'cursor') {
      this.tool = tool;
      // Outil actif : accumulation des points selon l'outil.
      this.pending.push(pt);
      const need = toolPointCount(this.tool);
      if (this.pending.length >= need) {
        const d: Drawing = {
          id: `d${Date.now()}${Math.random().toString(36).slice(2, 7)}`,
          tool: this.tool,
          symbol: this.symbol,
          points: [...this.pending],
          style: defaultStyleFor(this.tool),
          createdAt: Date.now(),
        };
        if (this.tool === 'text') {
          const txt = window.prompt('Texte :', '');
          if (txt) d.style.text = txt;
        }
        this.cbs.onCommit(d);
        this.pending = [];
        this.requestRender();
      } else {
        this.requestRender();
      }
      return;
    }

    // Mode curseur : sélection / drag.
    const hit = this.hitTest(x, y);
    this.cbs.onSelect(hit?.id ?? null);
    this.selectedId = hit?.id ?? null;
      if (hit) {
        const d = this.drawings.find((x2) => x2.id === hit.id);
        if (d && !d.locked) {
          this.drag = { id: d.id, handle: hit.handle, lastPt: pt, orig: JSON.parse(JSON.stringify(d)) };
          this.panMoved = false;
          this.canvas.style.cursor = 'grabbing';
          try { this.canvas.setPointerCapture(e.pointerId); } catch { /* pointeur non actif (tests synthétiques) */ }
        }
      }
    this.requestRender();
  }

  private onMove(e: PointerEvent) {
    const { x, y } = this.localPos(e);
    if (this.getTool() !== 'cursor' && this.pending.length > 0) {
      const pt = this.pxToPt(x, y);
      if (pt) { this.previewPt = pt; this.requestRender(); }
      return;
    }
    if (this.drag) {
      const pt = this.pxToPt(x, y);
      if (!pt) return;
      const d = this.drawings.find((z) => z.id === this.drag!.id);
      if (!d || d.locked) return;
      this.panMoved = true;
      const orig = this.drag.orig;
      const next: Drawing = { ...d, points: d.points.map((p) => ({ ...p })) };
      if (this.drag.handle === -1) {
        // Déplacement global : delta temps/prix entre orig et actuel.
        const dt = pt.time - this.drag.lastPt.time;
        const dp = pt.price - this.drag.lastPt.price;
        next.points = orig.points.map((p) => ({ time: p.time + dt, price: p.price + dp }));
      } else if (this.drag.handle >= 0 && this.drag.handle < next.points.length) {
        next.points[this.drag.handle] = { ...pt };
      }
      Object.assign(d, next);
      this.drag.lastPt = pt;
      this.requestRender();
      return;
    }
    // Survol : curseur main sur un objet.
    if (this.getTool() === 'cursor') {
      const hit = this.hitTest(x, y);
      this.canvas.style.cursor = hit ? 'pointer' : 'default';
    }
  }

  private onUp(e: PointerEvent) {
    if (this.drag) {
      this.canvas.style.cursor = 'default';
      const d = this.drawings.find((z) => z.id === this.drag!.id);
      if (d && this.panMoved) this.cbs.onUpdate(d);
      try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* noop */ }
      this.drag = null;
    }
  }

  private onDbl(e: MouseEvent) {
    const { x, y } = this.localPos(e);
    const hit = this.hitTest(x, y);
    if (hit && this.cbs.onEdit) this.cbs.onEdit(hit.id);
  }

  private onKey(e: KeyboardEvent) {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
    if (e.key === 'Escape') { this.pending = []; this.requestRender(); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.selectedId) {
      const d = this.drawings.find((z) => z.id === this.selectedId);
      if (d && !d.locked) {
        this.cbs.onUpdate({ ...d, hidden: true, points: [], tool: 'deleted' as unknown as DrawingTool });
      }
    }
  }

  // ─── Hit testing ────────────────────────────────────────────

  hitTest(x: number, y: number): { id: string; handle: number } | null {
    // Poignées d'abord (redimensionnement), puis corps.
    for (const d of [...this.drawings].reverse()) {
      if (d.hidden || d.locked === true && this.tool !== 'cursor') continue;
      if (d.hidden) continue;
      for (let h = 0; h < d.points.length; h++) {
        const p = this.ptToPx(d.points[h]);
        if (p && Math.hypot(p.x - x, p.y - y) <= HANDLE_R + 4) return { id: d.id, handle: h };
      }
    }
    for (const d of [...this.drawings].reverse()) {
      if (d.hidden) continue;
      if (this.hitDrawing(d, x, y)) return { id: d.id, handle: -1 };
    }
    return null;
  }

  private hitDrawing(d: Drawing, x: number, y: number): boolean {
    const pts = d.points.map((p) => this.ptToPx(p));
    if (pts.some((p) => p === null)) return false;
    const P = pts as Array<{ x: number; y: number }>;
    const W = this.bridge.width();
    switch (d.tool) {
      case 'hline':
        return Math.abs(P[0].y - y) <= HIT_TOL;
      case 'vline':
        return Math.abs(P[0].x - x) <= HIT_TOL;
      case 'text': {
        const fs = d.style.fontSize ?? 12;
        const w = (d.style.text?.length ?? 4) * fs * 0.6 + 8;
        return x >= P[0].x && x <= P[0].x + w && Math.abs(y - P[0].y) <= fs + 4;
      }
      case 'rect':
      case 'zone': {
        const x1 = Math.min(P[0].x, P[1].x), x2 = Math.max(P[0].x, P[1].x);
        const y1 = Math.min(P[0].y, P[1].y), y2 = Math.max(P[0].y, P[1].y);
        const inside = x >= x1 && x <= x2 && y >= y1 && y <= y2;
        const border = Math.abs(x - x1) <= HIT_TOL || Math.abs(x - x2) <= HIT_TOL || Math.abs(y - y1) <= HIT_TOL || Math.abs(y - y2) <= HIT_TOL;
        return border || (inside && d.tool === 'zone');
      }
      case 'price-range':
      case 'fib':
      case 'fib-ext': {
        // lignes horizontales entre x1..x2 (fib) ; price-range : lignes sur toute la largeur
        const x1 = d.tool === 'price-range' ? 0 : Math.min(P[0].x, P[1].x);
        const x2 = d.tool === 'price-range' ? W : Math.max(P[0].x, P[1].x);
        if (x < x1 - HIT_TOL || x > x2 + HIT_TOL) return false;
        return d.points.some((p) => Math.abs((this.bridge.priceToY(p.price) ?? -9999) - y) <= HIT_TOL);
      }
      case 'date-range':
        return Math.abs(P[0].x - x) <= HIT_TOL || Math.abs(P[1].x - x) <= HIT_TOL;
      case 'position-long':
      case 'position-short': {
        // Corps des rectangles entry→target / entry→stop
        const eY = this.bridge.priceToY(d.points[0].price) ?? -1;
        const tY = this.bridge.priceToY(d.points[1].price) ?? -1;
        const sY = this.bridge.priceToY(d.points[2].price) ?? -1;
        const w = Math.max(30, this.bridge.barSpacing() * 8);
        const half = w / 2;
        if (x >= P[0].x - half && x <= P[0].x + half) {
          if (y >= Math.min(eY, tY) && y <= Math.max(eY, tY)) return true;
          if (y >= Math.min(eY, sY) && y <= Math.max(eY, sY)) return true;
        }
        return Math.abs(eY - y) <= HIT_TOL && x >= P[0].x - half && x <= P[0].x + half + 40;
      }
      default: {
        // trend / ray / extended / channel / trend-channel : segments
        const segs = drawingSegments(d, P, W);
        return segs.some((s) => distToSegment(x, y, s.a, s.b) <= HIT_TOL);
      }
    }
  }

  // ─── Rendu ──────────────────────────────────────────────────

  render() {
    const ctx = this.ctx;
    const W = this.bridge.width();
    const H = this.bridge.height();
    ctx.clearRect(0, 0, W, H);
    const visible = this.drawings.filter((d) => d.symbol === this.symbol && !d.hidden);
    for (const d of visible) {
      try { this.renderDrawing(d); } catch { /* dessin suivant */ }
    }
    // Aperçu en cours de création
    if (this.pending.length > 0) {
      const preview: Drawing = {
        id: '__preview',
        tool: this.tool,
        symbol: this.symbol,
        points: [...this.pending, ...(this.previewPt ? [this.previewPt] : [])],
        style: { ...defaultStyleFor(this.tool), color: '#94A3B8' },
        createdAt: 0,
      };
      try { this.renderDrawing(preview, true); } catch { /* noop */ }
    }
  }

  private renderDrawing(d: Drawing, preview = false) {
    const ctx = this.ctx;
    const W = this.bridge.width();
    const P = d.points.map((p) => this.ptToPx(p));
    if (d.tool !== 'hline' && d.tool !== 'vline' && P.some((p) => p === null)) return;
    const PP = P as Array<{ x: number; y: number }>;
    const color = d.style.color;
    const w = d.style.width;
    const dashed = d.style.dashed ? [6, 4] : undefined;
    ctx.save();
    ctx.lineWidth = w;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.font = `${d.style.fontSize ?? 12}px ui-sans-serif, system-ui`;
    if (dashed) ctx.setLineDash(dashed);

    const line = (a: { x: number; y: number }, b: { x: number; y: number }) => {
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    };
    const fillRect = (x1: number, y1: number, x2: number, y2: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    };
    const label = (x: number, y: number, txt: string, bg = true) => {
      const fs = d.style.fontSize ?? 12;
      ctx.font = `${fs}px ui-sans-serif, system-ui`;
      const tw = ctx.measureText(txt).width;
      if (bg) {
        ctx.fillStyle = 'rgba(15,15,15,0.75)';
        ctx.fillRect(x - 2, y - fs, tw + 6, fs + 4);
      }
      ctx.fillStyle = '#E5E7EB';
      ctx.fillText(txt, x + 1, y + 2);
    };

    switch (d.tool) {
      case 'hline': {
        if (PP[0]) line({ x: 0, y: PP[0].y }, { x: W, y: PP[0].y });
        break;
      }
      case 'vline': {
        if (PP[0]) line({ x: PP[0].x, y: 0 }, { x: PP[0].x, y: this.bridge.height() });
        break;
      }
      case 'trend':
      case 'ray':
      case 'extended': {
        if (PP.length < 2) break;
        const [a, b] = PP;
        if (d.tool === 'trend') line(a, b);
        else {
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const k = d.tool === 'ray' && dx !== 0 ? Math.max((W - a.x) / dx, 0) : W * 2 / (Math.abs(dx) + 1e-9);
          const ex = dx === 0 ? a.x : a.x + dx * (d.tool === 'ray' ? k : (dx < 0 ? -k : k));
          const ey = dy === 0 ? a.y : a.y + dy * (d.tool === 'ray' ? k : (dx < 0 ? -k : k));
          line(a, { x: ex, y: ey });
        }
        break;
      }
      case 'rect': {
        if (PP.length < 2) break;
        const [a, b] = PP;
        if (d.style.fill) fillRect(a.x, a.y, b.x, b.y, d.style.fill);
        ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        break;
      }
      case 'zone': {
        if (PP.length < 2) break;
        const [a, b] = PP;
        fillRect(a.x, a.y, b.x, b.y, d.style.fill ?? `${color}22`);
        ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        break;
      }
      case 'price-range': {
        if (PP.length < 2) break;
        const [a, b] = PP;
        const y1 = a.y, y2 = b.y;
        fillRect(0, y1, W, y2, d.style.fill ?? `${color}1A`);
        line({ x: 0, y: y1 }, { x: W, y: y1 });
        line({ x: 0, y: y2 }, { x: W, y: y2 });
        const priceA = d.points[0].price;
        const priceB = d.points[1].price;
        const diff = priceB - priceA;
        const pct = priceA !== 0 ? (diff / priceA) * 100 : 0;
        const mid = { x: W - 130, y: (y1 + y2) / 2 };
        label(mid.x, mid.y, `${diff >= 0 ? '+' : ''}${formatNum(diff)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`);
        break;
      }
      case 'date-range': {
        if (PP.length < 2) break;
        const [a, b] = PP;
        fillRect(a.x, 0, b.x, this.bridge.height(), d.style.fill ?? `${color}1A`);
        line({ x: a.x, y: 0 }, { x: a.x, y: this.bridge.height() });
        line({ x: b.x, y: 0 }, { x: b.x, y: this.bridge.height() });
        const dt = Math.abs(d.points[1].time - d.points[0].time);
        const bars = Math.max(1, Math.round(Math.abs(PP[1].x - PP[0].x) / Math.max(1, this.bridge.barSpacing())));
        const days = dt / 86400;
        label(Math.max(a.x, b.x) - 120, 16, `${bars} barres · ${days >= 1 ? `${days.toFixed(1)} j` : `${(dt / 3600).toFixed(1)} h`}`);
        break;
      }
      case 'text': {
        if (PP[0]) {
          ctx.font = `${d.style.fontSize ?? 13}px ui-sans-serif, system-ui`;
          ctx.fillStyle = color;
          ctx.fillText(d.style.text ?? 'Texte', PP[0].x, PP[0].y);
        }
        break;
      }
      case 'fib':
      case 'fib-ext': {
        if (PP.length < 2) break;
        const [a, b] = PP;
        const p1 = d.points[0].price;
        const p2 = d.points[1].price;
        const levels = d.tool === 'fib' ? [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] : [1, 1.272, 1.618, 2, 2.618];
        const x1 = Math.min(a.x, b.x);
        const x2 = Math.max(a.x, b.x);
        fillRect(x1, a.y, x2, b.y, `${color}10`);
        for (const lv of levels) {
          const price = d.tool === 'fib' ? p2 - (p2 - p1) * lv : p2 + (p2 - p1) * (lv - 1);
          const y = this.bridge.priceToY(price);
          if (y === null) continue;
          line({ x: x1, y }, { x: x2, y });
          label(x2 + 4, y, `${lv.toFixed(3)} · ${formatNum(price)}`, true);
        }
        break;
      }
      case 'channel':
      case 'trend-channel': {
        if (PP.length < 2) break;
        const [a, b] = PP;
        if (PP.length >= 3) {
          // Décalage parallèle défini par le 3e point (projection sur la normale).
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const len2 = dx * dx + dy * dy || 1;
          const c = PP[2];
          const t = ((c.x - a.x) * dx + (c.y - a.y) * dy) / len2;
          const projX = a.x + dx * t;
          const projY = a.y + dy * t;
          const offX = c.x - projX;
          const offY = c.y - projY;
          line({ x: a.x + offX, y: a.y + offY }, { x: b.x + offX, y: b.y + offY });
          fillRect(a.x, a.y, b.x, b.y, `${color}12`);
        } else if (d.tool === 'trend-channel') {
          fillRect(a.x, a.y, b.x, b.y, `${color}12`);
        }
        line(a, b);
        break;
      }
      case 'position-long':
      case 'position-short': {
        if (d.points.length < 3) break;
        const entryY = this.bridge.priceToY(d.points[0].price);
        const targetY = this.bridge.priceToY(d.points[1].price);
        const stopY = this.bridge.priceToY(d.points[2].price);
        if (entryY === null || targetY === null || stopY === null) break;
        const bw = Math.max(40, this.bridge.barSpacing() * 8);
        const x0 = PP[0].x - bw / 2;
        const isLong = d.tool === 'position-long';
        fillRect(x0, entryY, x0 + bw, targetY, 'rgba(22,163,74,0.18)');
        fillRect(x0, entryY, x0 + bw, stopY, 'rgba(220,38,38,0.18)');
        line({ x: x0, y: entryY }, { x: x0 + bw + 24, y: entryY });
        const risk = Math.abs(d.points[0].price - d.points[2].price);
        const reward = Math.abs(d.points[1].price - d.points[0].price);
        const rr = risk > 0 ? reward / risk : 0;
        const entry = d.points[0].price;
        label(x0 + bw + 28, entryY, `Entrée ${formatNum(entry)} · RR 1:${rr.toFixed(2)}`);
        label(x0 + bw + 28, targetY, `${isLong ? 'TP' : 'TP'} ${formatNum(d.points[1].price)}`);
        label(x0 + bw + 28, stopY, `SL ${formatNum(d.points[2].price)}`);
        break;
      }
    }

    ctx.restore();

    // Poignées + sélection
    if (!preview && (this.selectedId === d.id || this.pending.length > 0)) {
      ctx.save();
      for (const p of PP) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, HANDLE_R, 0, Math.PI * 2);
        ctx.fillStyle = this.selectedId === d.id ? color : '#94A3B8';
        ctx.fill();
        ctx.strokeStyle = '#0B0E13';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

// ─── Helpers ────────────────────────────────────────────────

export function toolPointCount(tool: DrawingTool): number {
  switch (tool) {
    case 'hline': case 'vline': case 'text': return 1;
    case 'channel': case 'trend-channel': case 'position-long': case 'position-short': return 3;
    default: return 2;
  }
}

export function toolNeeds3Points(tool: DrawingTool): boolean {
  return toolPointCount(tool) === 3;
}

export function defaultStyleFor(tool: DrawingTool): Drawing['style'] {
  const palette: Record<string, string> = {
    trend: '#3B82F6', ray: '#3B82F6', extended: '#3B82F6',
    hline: '#F59E0B', vline: '#F59E0B',
    rect: '#8B5CF6', zone: '#22C55E',
    'price-range': '#14B8A6', 'date-range': '#14B8A6',
    fib: '#EAB308', 'fib-ext': '#F97316',
    channel: '#3B82F6', 'trend-channel': '#3B82F6',
    text: '#E5E7EB',
    'position-long': '#16A34A', 'position-short': '#DC2626',
  };
  return { color: palette[tool] ?? '#3B82F6', width: tool === 'text' ? 1 : 2 };
}

function drawingSegments(d: Drawing, P: Array<{ x: number; y: number }>, W: number): Array<{ a: { x: number; y: number }; b: { x: number; y: number } }> {
  const segs: Array<{ a: { x: number; y: number }; b: { x: number; y: number } }> = [];
  if (P.length < 2) return segs;
  const [a, b] = P;
  segs.push({ a, b });
  if (d.tool === 'channel' || d.tool === 'trend-channel') {
    if (P.length >= 3) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy || 1;
      const c = P[2];
      const t = ((c.x - a.x) * dx + (c.y - a.y) * dy) / len2;
      const projX = a.x + dx * t;
      const projY = a.y + dy * t;
      segs.push({ a: { x: c.x - (projX - a.x), y: c.y - (projY - a.y) }, b: { x: c.x + (b.x - projX), y: c.y + (b.y - projY) } });
    } else if (d.tool === 'trend-channel') {
      segs.push({ a: { x: a.x, y: a.y + 60 }, b: { x: b.x, y: b.y + 60 } });
    }
  }
  return segs;
}

function distToSegment(x: number, y: number, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(x - a.x, y - a.y);
  let t = ((x - a.x) * dx + (y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
}

function formatNum(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1000) return v.toFixed(2);
  if (abs >= 1) return v.toFixed(4);
  return v.toPrecision(6);
}
