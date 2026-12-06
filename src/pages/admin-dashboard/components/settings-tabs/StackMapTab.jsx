import React, { useMemo, useState } from 'react';
import Icon from 'components/AppIcon';
import { resolveStack } from 'lib/styleD.mjs';
import { StatusMark } from 'components/admin/AdminPrimitives';

const GROUPS = [
  ['fe', 'Front end'],
  ['be', 'Back end'],
  ['db', 'Databases'],
  ['ops', 'Tools'],
];

export const EMPTY_STACK_MAP = { nodes: [], edges: [], caption: '', caption_ar: '' };

/** Nodes, groups, and links for the Home #skills interactive canvas. */
const StackMapTab = ({ stackMap, onChange, skillCategories, langMode = 'both' }) => {
  const map = { ...EMPTY_STACK_MAP, ...(stackMap || {}) };
  const nodes = Array.isArray(map.nodes) ? map.nodes : [];
  const edges = Array.isArray(map.edges) ? map.edges : [];
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const autoResolved = useMemo(() => resolveStack(null, skillCategories), [skillCategories]);
  const isCustom = nodes.length > 0;
  const blankNodesCount = nodes.filter((n) => !String(n?.label || '').trim()).length;

  const write = (next) => onChange({ ...map, ...next });

  const importFromSkills = () => {
    write({
      nodes: autoResolved.nodes.map((n) => ({
        id: n.id,
        label: n.label,
        group: n.group || 'ops',
      })),
      edges: autoResolved.edges.map(([a, b]) => [a, b]),
    });
  };

  const resetToAuto = () => {
    setFrom('');
    setTo('');
    write({ nodes: [], edges: [] });
  };

  const addEdge = () => {
    if (!from || !to || from === to) return;
    const exists = edges.some(([a, b]) => (a === from && b === to) || (a === to && b === from));
    if (exists) return;
    write({ edges: [...edges, [from, to]] });
    setFrom('');
    setTo('');
  };

  return (
    <div className="a-panel space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b" style={{ borderColor: 'var(--line)' }}>
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="a-cond text-lg">Interactive Stack Canvas</h2>
            <StatusMark
              tone={isCustom ? 'live' : 'muted'}
              label={isCustom ? 'Custom Override' : 'Auto from Skills'}
            />
          </div>
          <p className="text-xs mt-1">
            {isCustom
              ? `Using ${nodes.length} custom node${nodes.length === 1 ? '' : 's'} and ${edges.length} link${edges.length === 1 ? '' : 's'} on Home #skills.`
              : `Automatically derived from your Skills tab (${autoResolved.nodes.length} nodes · ${autoResolved.edges.length} links).`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isCustom && autoResolved.nodes.length > 0 && (
            <button type="button" onClick={importFromSkills} className="a-btn a-btn-secondary !px-3 !py-1.5">
              Customize from Skills
            </button>
          )}
          {isCustom && (
            <button type="button" onClick={resetToAuto} className="a-btn a-btn-ghost">
              Reset to Auto
            </button>
          )}
        </div>
      </div>

      {/* Canvas Caption */}
      <div className={`grid gap-4 ${langMode === 'both' ? 'md:grid-cols-2' : ''}`}>
        {langMode !== 'ar' && (
          <div>
            <label className="a-label" htmlFor="stack-caption-en">Caption (EN)</label>
            <input
              id="stack-caption-en"
              value={map.caption || ''}
              onChange={(e) => write({ caption: e.target.value })}
              placeholder="How my stack fits together. You can drag the boxes."
            />
          </div>
        )}
        {langMode !== 'en' && (
          <div>
            <label className="a-label" htmlFor="stack-caption-ar">Caption (AR)</label>
            <input
              id="stack-caption-ar"
              dir="rtl"
              value={map.caption_ar || ''}
              onChange={(e) => write({ caption_ar: e.target.value })}
              placeholder="كيف ترتبط الأدوات التي أعمل بها. يمكنك سحب العناصر."
            />
          </div>
        )}
      </div>

      {/* Nodes */}
      <div className="pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <span className="a-label !mb-0">Diagram Nodes</span>
            {blankNodesCount > 0 && (
              <p className="text-xs mt-0.5" style={{ color: 'var(--a-warn)' }}>
                {blankNodesCount} empty node{blankNodesCount === 1 ? '' : 's'} will be omitted on save.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => write({ nodes: [...nodes, { id: `n${Date.now()}`, label: '', group: 'be' }] })}
            className="a-btn a-btn-secondary !px-3 !py-1.5"
          >
            <Icon name="Plus" size={14} />
            <span>Add Node</span>
          </button>
        </div>

        {nodes.length === 0 ? (
          <p className="a-mono py-4">
            No custom nodes — Home #skills automatically builds the diagram from your skill categories.
          </p>
        ) : (
          <div className="space-y-2">
            {nodes.map((node, index) => (
              <div key={node.id || index} className="grid gap-2 md:grid-cols-[minmax(0,1fr)_180px_auto] items-center">
                <input
                  value={node.label || ''}
                  aria-label="Node name"
                  placeholder="Technology name (e.g., ASP.NET Core)"
                  onChange={(e) => {
                    const next = nodes.slice();
                    next[index] = { ...node, label: e.target.value };
                    write({ nodes: next });
                  }}
                />
                <select
                  value={node.group || 'ops'}
                  aria-label="Group"
                  onChange={(e) => {
                    const next = nodes.slice();
                    next[index] = { ...node, group: e.target.value };
                    write({ nodes: next });
                  }}
                >
                  {GROUPS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    write({
                      nodes: nodes.filter((_, i) => i !== index),
                      edges: edges.filter(([a, b]) => a !== node.id && b !== node.id),
                    })
                  }
                  className="a-btn a-btn-danger !px-3 !py-2"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Connections */}
      <div className="pt-4 border-t space-y-4" style={{ borderColor: 'var(--line)' }}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="a-label !mb-0">Connections</span>
          {isCustom && edges.length === 0 && (
            <span className="a-mono">Using automatic related links until custom links are added</span>
          )}
        </div>

        <div className="grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 items-end">
          <div>
            <label className="a-label" htmlFor="edge-from">From</label>
            <select id="edge-from" value={from} onChange={(e) => setFrom(e.target.value)} disabled={nodes.length < 2}>
              <option value="">Select node…</option>
              {nodes.map((node) => <option key={node.id} value={node.id}>{node.label || node.id}</option>)}
            </select>
          </div>
          <div>
            <label className="a-label" htmlFor="edge-to">To</label>
            <select id="edge-to" value={to} onChange={(e) => setTo(e.target.value)} disabled={nodes.length < 2}>
              <option value="">Select node…</option>
              {nodes.map((node) => <option key={node.id} value={node.id}>{node.label || node.id}</option>)}
            </select>
          </div>
          <button
            type="button"
            onClick={addEdge}
            disabled={!from || !to || from === to}
            className="a-btn a-btn-secondary"
          >
            Add Link
          </button>
        </div>

        {edges.length > 0 && (
          <ul className="a-list">
            {edges.map((edge, index) => (
              <li
                key={`${edge[0]}-${edge[1]}-${index}`}
                className="flex items-center justify-between py-2.5 border-b text-sm"
                style={{ borderColor: 'var(--line)' }}
              >
                <span style={{ color: 'var(--ink)' }}>
                  {nodes.find((node) => node.id === edge[0])?.label || edge[0]}
                  <span className="mx-2 a-mono">→</span>
                  {nodes.find((node) => node.id === edge[1])?.label || edge[1]}
                </span>
                <button
                  type="button"
                  onClick={() => write({ edges: edges.filter((_, i) => i !== index) })}
                  className="a-btn a-btn-ghost !py-1"
                  style={{ color: 'var(--a-bad)' }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default StackMapTab;
