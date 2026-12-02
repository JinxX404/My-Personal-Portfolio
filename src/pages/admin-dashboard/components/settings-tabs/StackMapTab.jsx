import React, { useState } from 'react';

const GROUPS = [
  ['fe', 'Front end'],
  ['be', 'Back end'],
  ['db', 'Databases'],
  ['ops', 'Tools'],
];

const emptyMap = { nodes: [], edges: [], caption: '', caption_ar: '' };

/** Nodes, groups, and links for the skills canvas. Stored in site settings, so it works before any new table exists. */
const StackMapTab = ({ settings, onChange }) => {
  const map = { ...emptyMap, ...(settings?.stack_map || {}) };
  const nodes = Array.isArray(map.nodes) ? map.nodes : [];
  const edges = Array.isArray(map.edges) ? map.edges : [];
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const write = (next) => onChange({ ...settings, stack_map: next });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold mb-2">Stack map</h2>
        <p className="text-sm text-secondary-600 dark:text-muted">Boxes on the skills diagram. Leave this empty and the site uses the skill list and draws links between related tools. Add links here to replace those. Names stay in English.</p>
      </div>
      <label className="block text-sm font-semibold">Caption
        <input className="mt-1 w-full rounded-lg border px-3 py-2 dark:border-border dark:bg-background" value={map.caption || ''} onChange={(e) => write({ ...map, caption: e.target.value })} placeholder="How my stack fits together. You can drag the boxes." />
      </label>
      <label className="block text-sm font-semibold">Caption, Arabic
        <input className="mt-1 w-full rounded-lg border px-3 py-2 dark:border-border dark:bg-background" dir="rtl" value={map.caption_ar || ''} onChange={(e) => write({ ...map, caption_ar: e.target.value })} placeholder="كيف ترتبط الأدوات التي أعمل بها. يمكنك سحب العناصر." />
      </label>
      <div className="space-y-3">
        {nodes.map((node, index) => (
          <div key={node.id || index} className="grid gap-2 md:grid-cols-[1fr_180px_auto]">
            <input
              className="rounded-lg border px-3 py-2 dark:border-border dark:bg-background"
              value={node.label || ''}
              aria-label="Node name"
              onChange={(e) => {
                const next = nodes.slice();
                next[index] = { ...node, label: e.target.value };
                write({ ...map, nodes: next });
              }}
            />
            <select
              className="rounded-lg border px-3 py-2 dark:border-border dark:bg-background"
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
            <button type="button" className="text-sm text-error" onClick={() => write({ ...map, nodes: nodes.filter((_, i) => i !== index), edges: edges.filter(([a, b]) => a !== node.id && b !== node.id) })}>Remove</button>
          </div>
        ))}
        <button
          type="button"
          className="text-sm font-semibold text-accent"
          onClick={() => write({ ...map, nodes: [...nodes, { id: `n${Date.now()}`, label: '', group: 'be' }] })}
        >
          Add node
        </button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">From
          <select className="mt-1 block rounded-lg border px-3 py-2 dark:border-border dark:bg-background" value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">Node</option>
            {nodes.map((node) => <option key={node.id} value={node.id}>{node.label || node.id}</option>)}
          </select>
        </label>
        <label className="text-sm">To
          <select className="mt-1 block rounded-lg border px-3 py-2 dark:border-border dark:bg-background" value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Node</option>
            {nodes.map((node) => <option key={node.id} value={node.id}>{node.label || node.id}</option>)}
          </select>
        </label>
        <button
          type="button"
          className="rounded-lg border px-3 py-2 text-sm dark:border-border"
          onClick={() => {
            if (!from || !to || from === to) return;
            write({ ...map, edges: [...edges, [from, to]] });
          }}
        >
          Add link
        </button>
      </div>
      <ul className="text-sm space-y-1">
        {edges.map((edge, index) => (
          <li key={`${edge[0]}-${edge[1]}-${index}`} className="flex gap-3">
            <span>{nodes.find((node) => node.id === edge[0])?.label || edge[0]} → {nodes.find((node) => node.id === edge[1])?.label || edge[1]}</span>
            <button type="button" className="text-error" onClick={() => write({ ...map, edges: edges.filter((_, i) => i !== index) })}>Remove</button>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default StackMapTab;
