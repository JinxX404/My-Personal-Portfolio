import React, { useState } from 'react';
import Icon from 'components/AppIcon';

const GROUPS = [
  ['fe', 'Front end'],
  ['be', 'Back end'],
  ['db', 'Databases'],
  ['ops', 'Tools'],
];

const emptyMap = { nodes: [], edges: [], caption: '', caption_ar: '' };

/** Nodes, groups, and links for the skills canvas. Stored in site settings, so it works before any new table exists. */
const StackMapTab = ({ settings, onChange, langMode = 'both' }) => {
  const map = { ...emptyMap, ...(settings?.stack_map || {}) };
  const nodes = Array.isArray(map.nodes) ? map.nodes : [];
  const edges = Array.isArray(map.edges) ? map.edges : [];
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const write = (next) => onChange({ ...settings, stack_map: next });

  return (
    <div className="a-panel space-y-6">
      <div className="flex items-baseline justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--line)' }}>
        <div>
          <h2 className="a-cond text-lg">Stack Map</h2>
          <p className="text-xs mt-1">
            Nodes and connections for the interactive Home #skills diagram. Leave empty to auto-generate from Skills.
          </p>
        </div>
        <span className="a-mono">{nodes.length} NODES · {edges.length} LINKS</span>
      </div>

      <div className={`grid gap-4 ${langMode === 'both' ? 'md:grid-cols-2' : ''}`}>
        {langMode !== 'ar' && (
          <div>
            <label className="a-label" htmlFor="stack-caption-en">Caption (EN)</label>
            <input
              id="stack-caption-en"
              value={map.caption || ''}
              onChange={(e) => write({ ...map, caption: e.target.value })}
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
              onChange={(e) => write({ ...map, caption_ar: e.target.value })}
              placeholder="كيف ترتبط الأدوات التي أعمل بها. يمكنك سحب العناصر."
            />
          </div>
        )}
      </div>

      {/* Nodes */}
      <div className="pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
        <div className="flex items-center justify-between mb-3">
          <span className="a-label !mb-0">Diagram Nodes</span>
          <button
            type="button"
            onClick={() => write({ ...map, nodes: [...nodes, { id: `n${Date.now()}`, label: '', group: 'be' }] })}
            className="a-btn a-btn-secondary !px-3 !py-1.5"
          >
            <Icon name="Plus" size={14} />
            <span>Add Node</span>
          </button>
        </div>

        {nodes.length === 0 ? (
          <p className="a-mono py-4">No custom nodes — auto-derived from Skills Manager.</p>
        ) : (
          <div className="space-y-2">
            {nodes.map((node, index) => (
              <div key={node.id || index} className="grid gap-2 md:grid-cols-[minmax(0,1fr)_180px_auto] items-center">
                <input
                  value={node.label || ''}
                  aria-label="Node name"
                  placeholder="Technology name"
                  onChange={(e) => {
                    const next = nodes.slice();
                    next[index] = { ...node, label: e.target.value };
                    write({ ...map, nodes: next });
                  }}
                />
                <select
                  value={node.group || 'ops'}
                  aria-label="Group"
                  onChange={(e) => {
                    const next = nodes.slice();
                    next[index] = { ...node, group: e.target.value };
                    write({ ...map, nodes: next });
                  }}
                >
                  {GROUPS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    write({
                      ...map,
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

      {/* Links */}
      <div className="pt-4 border-t space-y-4" style={{ borderColor: 'var(--line)' }}>
        <span className="a-label !mb-0">Connections</span>
        <div className="grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 items-end">
          <div>
            <label className="a-label" htmlFor="edge-from">From</label>
            <select id="edge-from" value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">Select node…</option>
              {nodes.map((node) => <option key={node.id} value={node.id}>{node.label || node.id}</option>)}
            </select>
          </div>
          <div>
            <label className="a-label" htmlFor="edge-to">To</label>
            <select id="edge-to" value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Select node…</option>
              {nodes.map((node) => <option key={node.id} value={node.id}>{node.label || node.id}</option>)}
            </select>
          </div>
          <button
            type="button"
            className="a-btn a-btn-secondary"
            onClick={() => {
              if (!from || !to || from === to) return;
              write({ ...map, edges: [...edges, [from, to]] });
            }}
          >
            Add Link
          </button>
        </div>

        {edges.length > 0 && (
          <ul className="a-list">
            {edges.map((edge, index) => (
              <li key={`${edge[0]}-${edge[1]}-${index}`} className="flex items-center justify-between py-2.5 border-b text-sm" style={{ borderColor: 'var(--line)' }}>
                <span style={{ color: 'var(--ink)' }}>
                  {nodes.find((node) => node.id === edge[0])?.label || edge[0]}
                  <span className="mx-2 a-mono">→</span>
                  {nodes.find((node) => node.id === edge[1])?.label || edge[1]}
                </span>
                <button
                  type="button"
                  onClick={() => write({ ...map, edges: edges.filter((_, i) => i !== index) })}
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
