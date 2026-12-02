import React, { useEffect, useMemo, useState } from 'react';
import { useProjects } from 'context/ProjectsContext';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { isListedProject } from 'lib/styleD.mjs';

const move = (ids, index, delta) => {
  const next = ids.slice();
  const target = index + delta;
  if (target < 0 || target >= next.length) return next;
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next;
};

/** Which projects are in the numbered list, and their order. Saved in site settings, and on each project when migration 011 exists. */
const HomeOrderEditor = () => {
  const { projects, editProject } = useProjects();
  const { settings, siteSettings, updateSettings } = usePortfolioSettings();
  const published = useMemo(() => (projects || []).filter(isListedProject), [projects]);
  const initial = useMemo(() => {
    const placed = published.some((project) => project.home_placement === 'list' || project.home_placement === 'strip');
    if (placed) {
      const ordered = (group) => published
        .filter((project) => (group === 'list' ? project.home_placement === 'list' : project.home_placement !== 'list'))
        .sort((a, b) => (a.home_order ?? 999) - (b.home_order ?? 999))
        .map((project) => project.id);
      return { list: ordered('list'), strip: ordered('strip') };
    }
    const layout = siteSettings?.work_layout;
    if (layout?.list?.length || layout?.strip?.length) {
      const ids = new Set(published.map((project) => project.id));
      const list = (layout.list || []).filter((id) => ids.has(id));
      const strip = (layout.strip || []).filter((id) => ids.has(id) && !list.includes(id));
      const rest = published.map((project) => project.id).filter((id) => !list.includes(id) && !strip.includes(id));
      return { list, strip: [...strip, ...rest] };
    }
    const featured = published.filter((project) => project.featured).map((project) => project.id);
    const list = featured.length ? featured : published.slice(0, 6).map((project) => project.id);
    return { list, strip: published.map((project) => project.id).filter((id) => !list.includes(id)) };
  }, [published, siteSettings]);
  const [groups, setGroups] = useState(initial);
  useEffect(() => { setGroups(initial); }, [initial]);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const titleOf = (id) => published.find((project) => project.id === id)?.title || id;

  const save = async () => {
    setSaving(true);
    setNote('');
    const work_layout = { list: groups.list, strip: groups.strip };
    const result = await updateSettings({
      ...settings,
      site_settings: { ...(settings.site_settings || {}), work_layout },
    });
    let skipped = false;
    let failed = false;
    for (const [group, ids] of [['list', groups.list], ['strip', groups.strip]]) {
      for (let index = 0; index < ids.length; index += 1) {
        const saved = await editProject(ids[index], { home_placement: group, home_order: index });
        if (saved?.homeColumnsSkipped) skipped = true;
        else if (!saved?.success) failed = true;
      }
    }
    setSaving(false);
    if (!result?.success) {
      setNote(result?.error || 'Could not save the order.');
      return;
    }
    if (failed) setNote('Saved in site settings. The project rows could not be updated.');
    else if (skipped) setNote('Saved in site settings. Apply migration 011 to store the group on each project.');
    else setNote('Homepage order saved.');
  };

  const Column = ({ group, label }) => (
    <div>
      <h3 className="text-sm font-semibold mb-2">{label}</h3>
      <ul className="space-y-2">
        {groups[group].map((id, index) => (
          <li key={id} className="flex items-center gap-2 rounded-lg border border-primary-200 px-3 py-2 dark:border-border">
            <span className="flex-1 text-sm">{titleOf(id)}</span>
            <button type="button" className="text-xs" onClick={() => setGroups((prev) => ({ ...prev, [group]: move(prev[group], index, -1) }))} aria-label="Move up">Up</button>
            <button type="button" className="text-xs" onClick={() => setGroups((prev) => ({ ...prev, [group]: move(prev[group], index, 1) }))} aria-label="Move down">Down</button>
            <button
              type="button"
              className="text-xs"
              onClick={() => {
                const other = group === 'list' ? 'strip' : 'list';
                setGroups((prev) => ({
                  ...prev,
                  [group]: prev[group].filter((item) => item !== id),
                  [other]: [...prev[other], id],
                }));
              }}
            >
              {group === 'list' ? 'To strip' : 'To list'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  if (!published.length) return null;
  return (
    <section className="mb-8 rounded-xl border border-primary-200 p-4 dark:border-border">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 className="text-lg font-semibold">Homepage work order</h2>
        <button type="button" onClick={save} disabled={saving} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
          {saving ? 'Saving' : 'Save order'}
        </button>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <Column group="list" label="Numbered list" />
        <Column group="strip" label="More projects" />
      </div>
      {note && <p className="mt-3 text-sm text-secondary-600 dark:text-muted">{note}</p>}
    </section>
  );
};

export default HomeOrderEditor;
