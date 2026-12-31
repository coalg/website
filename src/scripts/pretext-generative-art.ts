import {
  clearCache,
  layoutNextLineRange,
  materializeLineRange,
  prepareWithSegments,
  type LayoutCursor,
  type PreparedTextWithSegments,
} from '@chenglou/pretext';
import {
  Delaunay,
  forceCenter,
  forceCollide,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationNodeDatum,
} from 'd3';

interface ArtNode extends SimulationNodeDatum {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  isOrb: boolean;
  label: string;
  phase: number;
}

interface Interval {
  x0: number;
  x1: number;
}

const SAMPLE_PROSE = [
  '組版とは、文字の連なりと余白のあいだに静かな秩序を与える営みである。',
  'Pretext measures and wraps multiline prose without triggering DOM layout reflow.',
  '広い紙面に視線が落ちるとき、行長と行間、そして図版を囲む呼吸のような空間が読み心地を決める。',
  'Using D3 force dynamics and Voronoi tessellation, each circle parts the stream of glyphs in real time.',
  'ボロノイ図の境界線が微かに揺れるたび、左右に生まれた空き幅へ日本語と欧文の行が滑らかに流れ込む。',
  'Typography is frozen rhythm; generative typography lets that rhythm respond directly to motion.',
  '一文字ずつの幅を事前に Canvas で測っておけば、毎フレームの折り返しは純粋な算術計算だけで完結する。',
  'Circles carve temporary clearings in the text field while Delaunay chords link their centers softly.',
  '小さな衛星のように漂う点が互いに斥力を及ぼし合い、紙面の密度が絶えず緩やかに再編されていく。',
  'Move the pointer across the field to open a new clearing and watch every line reflow instantaneously.',
].join(' ');

const LINE_HEIGHT = 22;
const MIN_INTERVAL_WIDTH = 52;
const PAD_X = 24;
const PAD_Y = 26;
const FONT_SIZE = 13.5;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resolveBodyFont(): string {
  return `${FONT_SIZE}px "Libertinus Serif", "Noto Serif JP", Georgia, serif`;
}

function subtractCircleIntervals(
  base: Interval[],
  cx: number,
  cy: number,
  r: number,
  rowY: number
): Interval[] {
  const dy = Math.abs(rowY - cy);
  if (dy >= r) return base;
  const dx = Math.sqrt(r * r - dy * dy);
  const cut0 = cx - dx;
  const cut1 = cx + dx;

  const next: Interval[] = [];
  for (const seg of base) {
    if (cut1 <= seg.x0 || cut0 >= seg.x1) {
      next.push(seg);
      continue;
    }
    if (cut0 > seg.x0) next.push({ x0: seg.x0, x1: cut0 });
    if (cut1 < seg.x1) next.push({ x0: cut1, x1: seg.x1 });
  }
  return next;
}

function sameCursor(a: LayoutCursor, b: LayoutCursor): boolean {
  return a.segmentIndex === b.segmentIndex && a.graphemeIndex === b.graphemeIndex;
}

function createNodes(width: number, height: number, seed: number): ArtNode[] {
  const rand = mulberry32(seed);
  const orbLabels = ['α', 'β', 'γ', 'δ'];
  const nodes: ArtNode[] = [];

  for (let i = 0; i < 4; i += 1) {
    const angle = (i / 4) * Math.PI * 2 + rand() * 0.7;
    const dist = Math.min(width, height) * (0.18 + rand() * 0.14);
    nodes.push({
      id: i,
      x: width / 2 + Math.cos(angle) * dist,
      y: height / 2 + Math.sin(angle) * dist,
      vx: 0,
      vy: 0,
      radius: 38 + Math.round(rand() * 22),
      isOrb: true,
      label: orbLabels[i] ?? `p${i}`,
      phase: rand() * Math.PI * 2,
    });
  }

  for (let i = 4; i < 18; i += 1) {
    const angle = rand() * Math.PI * 2;
    const dist = Math.min(width, height) * (0.15 + rand() * 0.32);
    nodes.push({
      id: i,
      x: width / 2 + Math.cos(angle) * dist,
      y: height / 2 + Math.sin(angle) * dist,
      vx: 0,
      vy: 0,
      radius: 6 + Math.round(rand() * 7),
      isOrb: false,
      label: '',
      phase: rand() * Math.PI * 2,
    });
  }

  return nodes;
}

function initPretextArt(root: HTMLElement): void {
  const canvas = root.querySelector<HTMLCanvasElement>('.pretext-art-canvas');
  const toggleBtn = root.querySelector<HTMLButtonElement>('[data-action="toggle"]');
  const reseedBtn = root.querySelector<HTMLButtonElement>('[data-action="reseed"]');
  const meshBtn = root.querySelector<HTMLButtonElement>('[data-action="mesh"]');
  const metricsEl = root.querySelector<HTMLElement>('[data-role="metrics"]');

  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let width = 720;
  let height = 440;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let seed = 20261231;
  let showMesh = true;
  let isPlaying = !reducedMotion;
  let isVisible = true;
  let rafId = 0;
  let frameCount = 0;
  let tickTime = 0;

  let font = resolveBodyFont();
  let prepared: PreparedTextWithSegments = prepareWithSegments(SAMPLE_PROSE, font);

  const pointer = {
    active: false,
    x: 0,
    y: 0,
    radius: 52,
  };

  let nodes: ArtNode[] = createNodes(width, height, seed);
  let simulation: Simulation<ArtNode, undefined> | null = null;

  const syncButtons = () => {
    if (toggleBtn) {
      toggleBtn.textContent = isPlaying ? '一時停止' : '再生';
      toggleBtn.setAttribute('aria-pressed', isPlaying ? 'true' : 'false');
    }
    if (meshBtn) {
      meshBtn.setAttribute('aria-pressed', showMesh ? 'true' : 'false');
    }
  };

  const buildSimulation = () => {
    simulation?.stop();
    simulation = forceSimulation<ArtNode>(nodes)
      .alphaDecay(0.002)
      .velocityDecay(0.28)
      .force(
        'charge',
        forceManyBody<ArtNode>().strength((d) => (d.isOrb ? -140 : -34))
      )
      .force(
        'collide',
        forceCollide<ArtNode>()
          .radius((d) => (d.isOrb ? d.radius + 14 : d.radius + 10))
          .strength(0.85)
      )
      .force('center', forceCenter(width / 2, height / 2).strength(0.04))
      .force('x', forceX<ArtNode>(width / 2).strength(0.015))
      .force('y', forceY<ArtNode>(height / 2).strength(0.02))
      .stop();
  };

  const resizeCanvas = () => {
    const rect = canvas.getBoundingClientRect();
    const nextWidth = Math.max(260, Math.round(rect.width));
    const nextHeight = Math.max(280, Math.round(rect.height));
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);

    if (nextWidth === width && nextHeight === height && nextDpr === dpr && canvas.width > 0) {
      return;
    }

    const scaleX = width > 0 ? nextWidth / width : 1;
    const scaleY = height > 0 ? nextHeight / height : 1;

    width = nextWidth;
    height = nextHeight;
    dpr = nextDpr;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    for (const node of nodes) {
      node.x *= scaleX;
      node.y *= scaleY;
    }

    if (simulation) {
      simulation
        .force('center', forceCenter(width / 2, height / 2).strength(0.04))
        .force('x', forceX<ArtNode>(width / 2).strength(0.015))
        .force('y', forceY<ArtNode>(height / 2).strength(0.02));
    }
  };

  const stepPhysics = () => {
    if (!simulation) return;
    tickTime += 0.008;

    for (const node of nodes) {
      const driftX = Math.cos(tickTime * (node.isOrb ? 0.9 : 1.4) + node.phase);
      const driftY = Math.sin(tickTime * (node.isOrb ? 0.7 : 1.2) + node.phase * 1.3);
      node.vx += driftX * (node.isOrb ? 0.055 : 0.032);
      node.vy += driftY * (node.isOrb ? 0.05 : 0.028);

      if (pointer.active) {
        const dx = node.x - pointer.x;
        const dy = node.y - pointer.y;
        const dist = Math.hypot(dx, dy) || 1;
        const influence = node.radius + pointer.radius + 48;
        if (dist < influence) {
          const push = ((influence - dist) / influence) * (node.isOrb ? 0.85 : 1.25);
          node.vx += (dx / dist) * push;
          node.vy += (dy / dist) * push;
        }
      }
    }

    simulation.alpha(0.32).tick();

    // Keep nodes comfortably inside the canvas frame
    for (const node of nodes) {
      const margin = node.isOrb ? node.radius * 0.65 : 16;
      if (node.x < margin) {
        node.x = margin;
        node.vx = Math.abs(node.vx) * 0.6;
      } else if (node.x > width - margin) {
        node.x = width - margin;
        node.vx = -Math.abs(node.vx) * 0.6;
      }
      if (node.y < margin) {
        node.y = margin;
        node.vy = Math.abs(node.vy) * 0.6;
      } else if (node.y > height - margin) {
        node.y = height - margin;
        node.vy = -Math.abs(node.vy) * 0.6;
      }
    }
  };

  const renderFrame = () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fefefe';
    ctx.fillRect(0, 0, width, height);

    const orbs = nodes.filter((n) => n.isOrb);

    // Subtle paper margin frame ticks
    ctx.strokeStyle = 'rgba(28, 28, 28, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD_X, 12);
    ctx.lineTo(width - PAD_X, 12);
    ctx.moveTo(PAD_X, height - 12);
    ctx.lineTo(width - PAD_X, height - 12);
    ctx.stroke();

    // Voronoi cells & Delaunay triangulation from D3
    if (showMesh && nodes.length >= 3) {
      const pts: [number, number][] = nodes.map((n) => [n.x, n.y]);
      if (pointer.active) pts.push([pointer.x, pointer.y]);

      const delaunay = Delaunay.from(pts);
      const voronoi = delaunay.voronoi([0, 0, width, height]);

      ctx.beginPath();
      voronoi.render(ctx);
      ctx.strokeStyle = 'rgba(91, 44, 130, 0.14)';
      ctx.lineWidth = 0.85;
      ctx.stroke();

      ctx.beginPath();
      delaunay.render(ctx);
      ctx.strokeStyle = 'rgba(91, 44, 130, 0.07)';
      ctx.lineWidth = 0.7;
      ctx.stroke();

      // Tiny satellite markers
      ctx.fillStyle = 'rgba(91, 44, 130, 0.35)';
      for (const node of nodes) {
        if (node.isOrb) continue;
        ctx.beginPath();
        ctx.arc(node.x, node.y, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Concentric orbital rings inside planetary exclusion orbs
    for (const orb of orbs) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(245, 239, 250, 0.55)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(91, 44, 130, 0.42)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.radius * 0.68, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(91, 44, 130, 0.18)';
      ctx.lineWidth = 0.75;
      ctx.stroke();

      ctx.fillStyle = 'rgba(91, 44, 130, 0.78)';
      ctx.font = '700 13px "Libertinus Serif", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(orb.label, orb.x, orb.y - 6);

      ctx.fillStyle = 'rgba(87, 87, 94, 0.75)';
      ctx.font = '10px "Libertinus Mono", ui-monospace, monospace';
      ctx.fillText(`r=${orb.radius}`, orb.x, orb.y + 10);
      ctx.restore();
    }

    // Pointer clearing halo
    if (pointer.active) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, pointer.radius, 0, Math.PI * 2);
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = 'rgba(91, 44, 130, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    // Live typographic flow via @chenglou/pretext (pure arithmetic, zero DOM reflow)
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#1c1c1c';

    let cursor: LayoutCursor = { segmentIndex: 0, graphemeIndex: 0 };
    let lineCount = 0;
    const t0 = performance.now();

    for (let rowY = PAD_Y + LINE_HEIGHT / 2; rowY <= height - PAD_Y; rowY += LINE_HEIGHT) {
      let intervals: Interval[] = [{ x0: PAD_X, x1: width - PAD_X }];

      for (const orb of orbs) {
        intervals = subtractCircleIntervals(intervals, orb.x, orb.y, orb.radius + 10, rowY);
      }
      if (pointer.active) {
        intervals = subtractCircleIntervals(
          intervals,
          pointer.x,
          pointer.y,
          pointer.radius + 8,
          rowY
        );
      }

      for (const seg of intervals) {
        const segWidth = seg.x1 - seg.x0;
        if (segWidth < MIN_INTERVAL_WIDTH) continue;

        let range = layoutNextLineRange(prepared, segWidth, cursor);
        if (range === null) {
          cursor = { segmentIndex: 0, graphemeIndex: 0 };
          range = layoutNextLineRange(prepared, segWidth, cursor);
        }
        if (range === null) continue;
        if (sameCursor(range.end, cursor)) continue;

        const line = materializeLineRange(prepared, range);
        if (line.text.trim().length > 0) {
          ctx.fillText(line.text, seg.x0, rowY);
          lineCount += 1;
        }
        cursor = range.end;
      }
    }

    const layoutMs = performance.now() - t0;
    frameCount += 1;
    if (metricsEl && (frameCount === 1 || frameCount % 12 === 0)) {
      metricsEl.textContent = `Pretext: ${layoutMs.toFixed(2)} ms · ${lineCount} 行`;
    }
  };

  const loop = () => {
    rafId = 0;
    if (!isPlaying || !isVisible) return;
    stepPhysics();
    renderFrame();
    rafId = window.requestAnimationFrame(loop);
  };

  const startLoop = () => {
    if (rafId !== 0 || !isPlaying || !isVisible) return;
    rafId = window.requestAnimationFrame(loop);
  };

  const stopLoop = () => {
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  // Controls
  toggleBtn?.addEventListener('click', () => {
    isPlaying = !isPlaying;
    syncButtons();
    if (isPlaying) {
      startLoop();
    } else {
      stopLoop();
      renderFrame();
    }
  });

  reseedBtn?.addEventListener('click', () => {
    seed = (seed + 7919) >>> 0;
    nodes = createNodes(width, height, seed);
    buildSimulation();
    for (let i = 0; i < 24; i += 1) stepPhysics();
    renderFrame();
  });

  meshBtn?.addEventListener('click', () => {
    showMesh = !showMesh;
    syncButtons();
    if (!isPlaying) renderFrame();
  });

  // Pointer interaction
  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect();
    pointer.active = true;
    pointer.x = event.clientX - rect.left;
    pointer.y = event.clientY - rect.top;
    if (!isPlaying) {
      stepPhysics();
      renderFrame();
    }
  });

  canvas.addEventListener('pointerleave', () => {
    pointer.active = false;
    if (!isPlaying) renderFrame();
  });

  // Responsive sizing
  const resizeObserver = new ResizeObserver(() => {
    resizeCanvas();
    renderFrame();
  });
  resizeObserver.observe(canvas);

  // Pause animation when off-screen
  if ('IntersectionObserver' in window) {
    const visibilityObserver = new IntersectionObserver(
      (entries) => {
        isVisible = entries.some((entry) => entry.isIntersecting);
        if (isVisible && isPlaying) startLoop();
        else stopLoop();
      },
      { threshold: 0.05 }
    );
    visibilityObserver.observe(root);
  }

  // Re-prepare metrics once webfonts finish loading
  if (document.fonts && typeof document.fonts.ready?.then === 'function') {
    document.fonts.ready.then(() => {
      const nextFont = resolveBodyFont();
      font = nextFont;
      clearCache();
      prepared = prepareWithSegments(SAMPLE_PROSE, font);
      renderFrame();
    });
  }

  // Initial warm-up and render
  syncButtons();
  resizeCanvas();
  buildSimulation();
  for (let i = 0; i < 36; i += 1) stepPhysics();
  renderFrame();
  if (isPlaying) startLoop();
}

document.querySelectorAll<HTMLElement>('[data-pretext-art]').forEach(initPretextArt);
