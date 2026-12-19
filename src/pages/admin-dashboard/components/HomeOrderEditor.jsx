import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProjects } from 'context/ProjectsContext';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { useToast } from 'context/ToastContext';
import { isListedProject } from 'lib/styleD.mjs';
import { shouldGuardNavigation } from 'lib/unsavedGuard.mjs';
import Icon from 'components/AppIcon';
import { PlacementLink, AdminEmpty } from 'components/admin/AdminPrimitives';

const HOME_ORDER_LEAVE_MESSAGE = 'You have unsaved homepage order changes. Leave without saving?';

const move = (ids, index, delta) => {
  const next = ids.slice();
  const target = index + delta;
  if (target < 0 || target >= next.length) return next;
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next;
};

const Column = ({ group, label, hint, ids, titleOf, onMove, onTransfer }) => (
  <div className="a-panel">
    <div className="flex items-baseline justify-between gap-2 pb-3 border-b mb-2" style={{ borderColor: 'var(--line)' }}>
      <div>
        <h3 className="a-cond text-base">{label}</h3>
        <p className="text-xs mt-0.5">{hint}</p>
      </div>
      <span className="a-mono">{ids.length}</span>
    </div>

    {ids.length === 0 ? (
      <p className="a-mono py-6 text-center">Empty slot. Move a project here.</p>
    ) : (
      <ul>
        {ids.map((id, index) => (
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
                onClick={() => onMove(group, index, -1)}
                disabled={index === 0}
                className="a-btn a-btn-ghost !px-2 !py-1"
                aria-label="Move up"
                title="Move up"
              >
                <Icon name="ChevronUp" size={14} />
              </button>
              <button
                type="button"
                onClick={() => onMove(group, index, 1)}
                disabled={index === ids.length - 1}
                className="a-btn a-btn-ghost !px-2 !py-1"
                aria-label="Move down"
                title="Move down"
              >
                <Icon name="ChevronDown" size={14} />
              </button>
              <button
                type="button"
                onClick={() => onTransfer(group, id)}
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

/** Which projects appear in the numbered list vs compact strip on Home, and their order. */
const HomeOrderEditor = () => {
  const { projects, editProject } = useProjects();
  const { siteSettings, updateSettings } = usePortfolioSettings();
  const navigate = useNavigate();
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
  const [dirty, setDirty] = useState(false);
  // Follow server changes only while there is no unsaved rearrangement to lose.
  useEffect(() => { if (!dirty) setGroups(initial); }, [initial, dirty]);
  const [saving, setSaving] = useState(false);
  const guardPushedRef = useRef(false);
  const leavingRef = useRef(false);

  useEffect(() => {
    if (!dirty || saving) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, saving]);

  useEffect(() => {
    if (!dirty) {
      if (!saving && !leavingRef.current && guardPushedRef.current && window.history.state?.unsavedGuard) {
        guardPushedRef.current = false;
        window.history.back();
      }
      return undefined;
    }
    if (saving) return undefined;
    leavingRef.current = false;
    if (!guardPushedRef.current) {
      guardPushedRef.current = true;
      if (!window.history.state?.unsavedGuard) {
        window.history.pushState(
          { ...(window.history.state || {}), unsavedGuard: true },
          '',
          window.location.href,
        );
      }
    }
    const onClick = (event) => {
      const leaveEl = event.target.closest?.('[data-leave-guard]');
      const anchor = event.target.closest?.('a[href]');
      const leaves = leaveEl || (anchor && shouldGuardNavigation({
        href: anchor.getAttribute('href'),
        currentUrl: window.location.href,
        target: anchor.getAttribute('target') || '',
        button: event.button,
        modifierKey: event.metaKey || event.ctrlKey || event.shiftKey || event.altKey,
      }));
      if (!leaves) return;
      if (!window.confirm(HOME_ORDER_LEAVE_MESSAGE)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const hadSentinel = guardPushedRef.current || Boolean(window.history.state?.unsavedGuard);
      guardPushedRef.current = false;
      leavingRef.current = true;
      if (anchor && !leaveEl && hadSentinel) {
        const dest = new URL(anchor.getAttribute('href'), window.location.href);
        if (dest.origin === window.location.origin) {
          event.preventDefault();
          event.stopPropagation();
          navigate(dest.pathname + dest.search + dest.hash, { replace: true });
        }
      }
    };
    const onPopState = () => {
      if (window.confirm(HOME_ORDER_LEAVE_MESSAGE)) {
        guardPushedRef.current = false;
        leavingRef.current = true;
        window.removeEventListener('popstate', onPopState);
        window.history.back();
      } else {
        guardPushedRef.current = true;
        window.history.pushState(
          { ...(window.history.state || {}), unsavedGuard: true },
          '',
          window.location.href,
        );
      }
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('popstate', onPopState);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('popstate', onPopState);
    };
  }, [dirty, saving, navigate]);

  const handleMove = (group, index, delta) => {
    setDirty(true);
    setGroups((prev) => ({ ...prev, [group]: move(prev[group], index, delta) }));
  };
  const handleTransfer = (group, id) => {
    const other = group === 'list' ? 'strip' : 'list';
    setDirty(true);
    setGroups((prev) => ({
      ...prev,
      [group]: prev[group].filter((item) => item !== id),
      [other]: [...prev[other], id],
    }));
  };

  const titleOf = (id) => published.find((project) => project.id === id)?.title || id;

  const save = async () => {
    setSaving(true);
    try {
      const work_layout = { list: groups.list, strip: groups.strip };
      const result = await updateSettings(
        { site_settings: { work_layout } },
        { merge: ['site_settings'] },
      );

      // Nothing else is touched until the settings save is known to have
      // succeeded — previously every project row changed live even when
      // this failed, under a "could not save" toast.
      if (!result?.success) {
        toast.error(result?.error || 'Could not save the homepage order. Nothing was changed.');
        return;
      }

      let skipped = false;
      let failed = false;
      for (const [group, ids] of [['list', groups.list], ['strip', groups.strip]]) {
        for (let index = 0; index < ids.length; index += 1) {
          const saved = await editProject(ids[index], { home_placement: group, home_order: index });
          if (saved?.homeColumnsSkipped) skipped = true;
          else if (!saved?.success) failed = true;
        }
      }

      if (failed) {
        // Rows win over work_layout on the homepage, so a partial row
        // failure can show a mixed order until Save is retried; keep the
        // arrangement marked unsaved so it is not silently reset.
        toast.warning('Order saved in site settings, but some project rows could not be updated, so Home may show a mixed order. Press Save Order again to retry.');
      } else if (skipped) {
        setDirty(false);
        toast.info('Saved in site settings. Run migration 011 to also store group on each project row.');
      } else {
        setDirty(false);
        toast.success('Homepage placement order saved.');
      }
    } catch (error) {
      toast.error(error?.message || 'Could not save the homepage order.');
    } finally {
      setSaving(false);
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
          ids={groups.list}
          titleOf={titleOf}
          onMove={handleMove}
          onTransfer={handleTransfer}
        />
        <Column
          group="strip"
          label="More Projects Strip"
          hint="Compact grid shown below the numbered showcase."
          ids={groups.strip}
          titleOf={titleOf}
          onMove={handleMove}
          onTransfer={handleTransfer}
        />
      </div>
    </div>
  );
};

export default HomeOrderEditor;
