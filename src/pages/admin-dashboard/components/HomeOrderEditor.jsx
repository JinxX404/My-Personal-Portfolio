import React, { useEffect, useMemo, useState } from 'react';
import { useProjects } from 'context/ProjectsContext';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useToast } from 'context/ToastContext';
import { isListedProject } from 'lib/styleD.mjs';
import Icon from 'components/AppIcon';
import { PlacementLink, AdminEmpty } from 'components/admin/AdminPrimitives';

const move = (ids, index, delta) => {
  const next = ids.slice();
  const target = index + delta;
  if (target < 0 || target >= next.length) return next;
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next;
};

/** Which projects appear in the numbered list vs compact strip on Home, and their order. */
const HomeOrderEditor = () => {
  const { projects, editProject } = useProjects();
  const { settings, siteSettings, updateSettings } = usePortfolioSettings();
  const toast = useToast();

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
  const [saving, setSaving] = useState(false);

  const titleOf = (id) => published.find((project) => project.id === id)?.title || id;

  const save = async () => {
    setSaving(true);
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
      toast.error(result?.error || 'Could not save the homepage order.');
      return;
    }
    if (failed) {
      toast.warning('Saved in site settings, though some project rows could not be updated.');
    } else if (skipped) {
      toast.info('Saved in site settings. Run migration 011 to also store group on each project row.');
    } else {
      toast.success('Homepage placement order saved.');
    }
  };

  if (!published.length) {
    return (
      <AdminEmpty
        title="NO PUBLISHED PROJECTS YET"
        description="Publish at least one project before arranging the homepage #work section."
      />
    );
  }

  const Column = ({ group, label, hint }) => (
    <div className="a-panel">
      <div className="flex items-baseline justify-between gap-2 pb-3 border-b mb-2" style={{ borderColor: 'var(--line)' }}>
        <div>
          <h3 className="a-cond text-base">{label}</h3>
          <p className="text-xs mt-0.5">{hint}</p>
        </div>
        <span className="a-mono">{groups[group].length}</span>
      </div>

      {groups[group].length === 0 ? (
        <p className="a-mono py-6 text-center">Empty slot — move a project here</p>
      ) : (
        <ul>
          {groups[group].map((id, index) => (
            <li
              key={id}
              className="flex items-center justify-between gap-3 py-3 border-b"
              style={{ borderColor: 'var(--line)' }}
            >
              <div className="flex items-baseline gap-3 min-w-0">
                <span className="a-row-idx">{String(index + 1).padStart(2, '0')}</span>
                <span dir="auto" className="text-sm font-semibold truncate" style={{ color: 'var(--ink)' }}>
                  {titleOf(id)}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setGroups((prev) => ({ ...prev, [group]: move(prev[group], index, -1) }))}
                  disabled={index === 0}
                  className="a-btn a-btn-ghost !px-2 !py-1"
                  aria-label="Move up"
                  title="Move up"
                >
                  <Icon name="ChevronUp" size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setGroups((prev) => ({ ...prev, [group]: move(prev[group], index, 1) }))}
                  disabled={index === groups[group].length - 1}
                  className="a-btn a-btn-ghost !px-2 !py-1"
                  aria-label="Move down"
                  title="Move down"
                >
                  <Icon name="ChevronDown" size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const other = group === 'list' ? 'strip' : 'list';
                    setGroups((prev) => ({
                      ...prev,
                      [group]: prev[group].filter((item) => item !== id),
                      [other]: [...prev[other], id],
                    }));
                  }}
                  className="a-btn a-btn-ghost !px-2 !py-1"
                >
                  {group === 'list' ? 'To strip →' : '← To list'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">
            Arrange how live projects appear in the numbered showcase and compact strip on Home.
          </p>
          <PlacementLink to="/#work" label="HOME · #WORK" />
        </div>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="a-btn a-btn-primary"
        >
          {saving ? 'Saving…' : 'Save Order'}
        </button>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Column
          group="list"
          label="Numbered List"
          hint="Primary projects displayed with large typography in #work."
        />
        <Column
          group="strip"
          label="More Projects Strip"
          hint="Compact grid shown below the numbered showcase."
        />
      </div>
    </div>
  );
};

export default HomeOrderEditor;
