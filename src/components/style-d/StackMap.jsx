import React, { useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from 'i18n/I18nContext';
import { separateBoxes, stackPositions } from 'lib/styleD.mjs';

/** Draggable boxes with SVG lines between related skills. No WebGL. */
const StackMap = ({ nodes, edges, label }) => {
  const wrapRef = useRef(null);
  const dragRef = useRef(null);
  const { t } = useI18n();
  const [spots, setSpots] = useState({});
  const [active, setActive] = useState(null);

  useLayoutEffect(() => {
    const root = wrapRef.current;
    if (!root || !nodes?.length) return undefined;
    const place = () => {
      if (dragRef.current) return;
      const width = root.clientWidth;
      const height = root.clientHeight;
      if (!width || !height) return;
      const rtl = document.dir === 'rtl';
      const homes = stackPositions(nodes, { rtl, maxRows: width < 560 ? 4 : 5 });
      const boxes = nodes.map((node, index) => {
        const button = root.querySelector(`[data-id="${CSS.escape(node.id)}"]`);
        const rect = button?.getBoundingClientRect();
        return {
          id: node.id,
          x: (homes[index]?.x ?? 0.5) * width,
          y: (homes[index]?.y ?? 0.5) * height,
          w: rect?.width || 72,
          h: rect?.height || 28,
        };
      });
      const placed = separateBoxes(boxes, width, height);
      setSpots(Object.fromEntries(placed.map((box) => [box.id, box])));
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(root);
    return () => observer.disconnect();
  }, [nodes]);

  if (!nodes?.length) return null;

  const linked = new Set();
  (edges || []).forEach(([from, to]) => {
    if (from === active || to === active) {
      linked.add(from);
      linked.add(to);
    }
  });

  const move = (id, dx, dy) => {
    const root = wrapRef.current;
    const spot = spots[id];
    if (!root || !spot) return;
    const width = root.clientWidth;
    const height = root.clientHeight;
    const x = Math.min(Math.max(spot.x + dx, spot.w / 2 + 6), width - spot.w / 2 - 6);
    const y = Math.min(Math.max(spot.y + dy, spot.h / 2 + 6), height - spot.h / 2 - 6);
    setSpots((current) => ({ ...current, [id]: { ...spot, x, y } }));
  };

  const onPointerDown = (event, id) => {
    const spot = spots[id];
    const root = wrapRef.current;
    if (!spot || !root) return;
    const rect = root.getBoundingClientRect();
    dragRef.current = {
      id,
      dx: event.clientX - rect.left - spot.x,
      dy: event.clientY - rect.top - spot.y,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event) => {
    const drag = dragRef.current;
    const root = wrapRef.current;
    if (!drag || !root) return;
    const rect = root.getBoundingClientRect();
    setSpots((current) => {
      const spot = current[drag.id];
      if (!spot) return current;
      const x = Math.min(Math.max(event.clientX - rect.left - drag.dx, spot.w / 2 + 6), rect.width - spot.w / 2 - 6);
      const y = Math.min(Math.max(event.clientY - rect.top - drag.dy, spot.h / 2 + 6), rect.height - spot.h / 2 - 6);
      return { ...current, [drag.id]: { ...spot, x, y } };
    });
  };
  const onPointerUp = () => { dragRef.current = null; };

  const onKey = (event, id) => {
    const step = event.shiftKey ? 28 : 14;
    const keys = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] };
    const delta = keys[event.key];
    if (!delta) return;
    event.preventDefault();
    move(id, delta[0], delta[1]);
  };

  return (
    <figure className="d-map map" ref={wrapRef} role="group" aria-label={label}>
      <svg aria-hidden="true">
        {(edges || []).map(([from, to]) => {
          const a = spots[from];
          const b = spots[to];
          if (!a || !b) return null;
          const mid = (a.x + b.x) / 2;
          const on = active && (from === active || to === active);
          return (
            <path
              key={`${from}-${to}`}
              d={`M ${a.x} ${a.y} C ${mid} ${a.y}, ${mid} ${b.y}, ${b.x} ${b.y}`}
              className={on ? 'on' : undefined}
            />
          );
        })}
      </svg>
      {nodes.map((node) => {
        const spot = spots[node.id];
        const names = (edges || [])
          .filter(([from, to]) => from === node.id || to === node.id)
          .map(([from, to]) => nodes.find((item) => item.id === (from === node.id ? to : from))?.label)
          .filter(Boolean);
        return (
          <button
            key={node.id}
            type="button"
            className={`d-map-node${linked.has(node.id) ? ' on' : ''}`}
            data-id={node.id}
            style={spot ? { left: spot.x, top: spot.y } : undefined}
            aria-label={t('d.stackMove', { name: names.length ? `${node.label}, ${names.join(', ')}` : node.label })}
            onPointerDown={(event) => onPointerDown(event, node.id)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={(event) => onKey(event, node.id)}
            onFocus={() => setActive(node.id)}
            onBlur={() => setActive((current) => (current === node.id ? null : current))}
            onPointerEnter={() => setActive(node.id)}
            onPointerLeave={() => {
              if (dragRef.current) return;
              setActive((current) => (current === node.id ? null : current));
            }}
          >
            <bdi>{node.label}</bdi>
          </button>
        );
      })}
    </figure>
  );
};

export default StackMap;
