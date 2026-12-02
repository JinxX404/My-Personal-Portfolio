import React, { useEffect, useRef } from 'react';
import { useTheme } from 'context/ThemeContext';

const COL = { fe: 0.18, be: 0.5, db: 0.82, ops: 0.5 };

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    || getComputedStyle(document.querySelector('.d-site') || document.body).getPropertyValue(name).trim();
}

/** Draggable 2D canvas of the stack. No WebGL. Reduced motion draws once. */
const StackMap = ({ nodes, edges, label }) => {
  const ref = useRef(null);
  const { theme } = useTheme();

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !nodes?.length) return undefined;
    const context = canvas.getContext('2d');
    let width = 0;
    let height = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const rtl = document.dir === 'rtl';
    const points = [];
    const counts = {};
    nodes.forEach((node) => {
      const count = (counts[node.group] = (counts[node.group] || 0) + 1);
      const ops = node.group === 'ops';
      let cx = ops ? [0.22, 0.5, 0.78][(count - 1) % 3] : (COL[node.group] ?? 0.5);
      const cy = ops ? 0.88 : [0.16, 0.4, 0.64][(count - 1) % 3];
      if (rtl) cx = 1 - cx;
      points.push({ label: node.label, x: 0, y: 0, vx: 0, vy: 0, hx: cx, hy: cy });
    });
    const indexOf = new Map(nodes.map((node, index) => [node.id, index]));
    const lines = (edges || [])
      .map(([from, to]) => [indexOf.get(from), indexOf.get(to)])
      .filter(([from, to]) => from !== undefined && to !== undefined);

    let drag = null;
    const mouse = { x: -1e3, y: -1e3 };
    let frame = 0;
    let time = 0;

    const size = () => {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, width * dpr);
      canvas.height = Math.max(1, height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      points.forEach((point) => {
        if (point.x === 0 && point.y === 0) {
          point.x = width * point.hx;
          point.y = height * point.hy;
        }
      });
    };
    size();

    const draw = () => {
      const ink = cssVar('--node') || '#141414';
      const accent = cssVar('--acc') || '#E4471B';
      const line = cssVar('--line') || '#CFCCC4';
      const card = cssVar('--card') || '#F6F5F1';
      context.clearRect(0, 0, width, height);
      for (let gx = 0; gx < width; gx += 28) {
        for (let gy = 0; gy < height; gy += 28) {
          context.fillStyle = line;
          context.fillRect(gx, gy, 1.2, 1.2);
        }
      }
      lines.forEach(([from, to]) => {
        const a = points[from];
        const b = points[to];
        const near = Math.hypot((a.x + b.x) / 2 - mouse.x, (a.y + b.y) / 2 - mouse.y) < 120;
        context.strokeStyle = near ? accent : line;
        context.lineWidth = near ? 2 : 1.4;
        context.beginPath();
        context.moveTo(a.x, a.y);
        const mid = (a.x + b.x) / 2;
        context.bezierCurveTo(mid, a.y, mid, b.y, b.x, b.y);
        context.stroke();
      });
      const fontSize = width < 520 ? 11 : 13;
      context.font = `500 ${fontSize}px JetBrains Mono, monospace`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      points.forEach((point) => {
        const boxW = context.measureText(point.label).width + (width < 520 ? 14 : 22);
        const boxH = width < 520 ? 24 : 28;
        const hot = Math.hypot(point.x - mouse.x, point.y - mouse.y) < 50 || point === drag;
        context.fillStyle = hot ? accent : card;
        context.strokeStyle = hot ? accent : ink;
        context.lineWidth = 1.2;
        const radius = 8;
        const x = point.x - boxW / 2;
        const y = point.y - boxH / 2;
        context.beginPath();
        context.moveTo(x + radius, y);
        context.arcTo(x + boxW, y, x + boxW, y + boxH, radius);
        context.arcTo(x + boxW, y + boxH, x, y + boxH, radius);
        context.arcTo(x, y + boxH, x, y, radius);
        context.arcTo(x, y, x + boxW, y, radius);
        context.fill();
        context.stroke();
        context.fillStyle = hot ? card : ink;
        context.fillText(point.label, point.x, point.y + 1);
      });
    };

    const step = () => {
      time += 0.012;
      points.forEach((point, index) => {
        if (point === drag) return;
        const tx = width * point.hx + Math.sin(time + index) * 4;
        const ty = height * point.hy + Math.cos(time * 1.3 + index) * 4;
        const dx = point.x - mouse.x;
        const dy = point.y - mouse.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 90 && distance > 0) {
          point.vx += (dx / distance) * 1.2;
          point.vy += (dy / distance) * 1.2;
        }
        point.vx += (tx - point.x) * 0.04;
        point.vy += (ty - point.y) * 0.04;
        point.vx *= 0.82;
        point.vy *= 0.82;
        point.x += point.vx;
        point.y += point.vy;
      });
      draw();
      frame = requestAnimationFrame(step);
    };

    const pos = (event) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const down = (event) => {
      const p = pos(event);
      drag = points.find((point) => Math.hypot(point.x - p.x, point.y - p.y) < 46) || null;
      if (drag) canvas.setPointerCapture?.(event.pointerId);
    };
    const move = (event) => {
      const p = pos(event);
      mouse.x = p.x;
      mouse.y = p.y;
      if (drag) {
        drag.x = p.x;
        drag.y = p.y;
        drag.hx = width ? p.x / width : drag.hx;
        drag.hy = height ? p.y / height : drag.hy;
      }
      if (reduce) draw();
    };
    const up = () => { drag = null; };
    const leave = () => { mouse.x = -1e3; mouse.y = -1e3; if (reduce) draw(); };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointerleave', leave);
    window.addEventListener('resize', size);
    if (reduce) draw();
    else frame = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(frame);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointerleave', leave);
      window.removeEventListener('resize', size);
    };
  }, [nodes, edges, theme]);

  if (!nodes?.length) return null;
  return (
    <figure className="d-map map">
      <canvas ref={ref} role="img" aria-label={label} />
    </figure>
  );
};

export default StackMap;
