import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePortfolioSettings } from '../../../context/PortfolioSettingsContext';
import { useToast } from '../../../context/ToastContext';
import { ConfirmSheet, SectionHeader } from 'components/admin/AdminPrimitives';
import ProfileSettingsTab from './settings-tabs/ProfileSettingsTab';
import SocialLinksTabDynamic from './settings-tabs/SocialLinksTabDynamic';
import SiteSettingsTab from './settings-tabs/SiteSettingsTab';
import SEOSettingsTab from './settings-tabs/SEOSettingsTab';
import CareerDataTab from './settings-tabs/CareerDataTab';
import SecuritySettingsTab from './settings-tabs/SecuritySettingsTab';
import AiSettingsTab from './settings-tabs/AiSettingsTab';
import { missingArabic, PROFILE_SPEC, SITE_SPEC, SEO_SPEC } from '../../../i18n/content.mjs';
import { syncSettingsSlices } from '../../../lib/adminSave.mjs';
import { profileMediaUrls } from '../../../lib/mediaLifecycle.mjs';
import { cleanupProfileMediaUrls, cleanupUploadedMedia } from '../../../services/storageService';
import { arabicCareerGaps } from '../../../lib/styleD.mjs';
import { shouldGuardNavigation } from '../../../lib/unsavedGuard.mjs';

const SETTINGS_LEAVE_MESSAGE = 'You have unsaved changes in Settings. Leave without saving?';

const TABS = [
  { id: 'profile', label: 'Profile', slice: 'profile', placement: '/about-story', placementLabel: 'ABOUT & HOME', bilingual: true },
  {
    id: 'social',
    label: 'Social Links',
    slice: 'social_links',
    placement: '/#contact',
    placementLabel: 'HOME & CONTACT',
    bilingual: false,
  },
  { id: 'site', label: 'Site Identity', slice: 'site_settings', placement: '/', placementLabel: 'HOME & GLOBAL', bilingual: true },
  { id: 'seo', label: 'SEO', slice: 'seo_settings', placement: '/', placementLabel: 'META & OG', bilingual: true },
  { id: 'career', label: 'Career', slice: 'career_data', placement: '/about-story', placementLabel: 'TIMELINE', bilingual: true },
  // Account security, not site content: actions go straight to Supabase Auth,
  // so this tab has no Save/Revert and no settings slice.
  { id: 'security', label: 'Security', placement: '/login', placementLabel: 'ADMIN SIGN-IN', bilingual: false, account: true },
  // AI chat index rebuild: action talks to rag-reindex, no settings slice.
  { id: 'ai', label: 'AI Chat', placement: '/', placementLabel: 'ASK ABOUT MOATAZ', bilingual: false, account: true },
];

const SettingsManager = () => {
  const { settings, updateSettings } = usePortfolioSettings();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState(location.state?.tab || 'profile');
  const [langMode, setLangMode] = useState('both');
  const [isSaving, setIsSaving] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [mediaResetVersion, setMediaResetVersion] = useState(0);

  const [profileSettings, setProfileSettings] = useState(settings.profile);
  const [socialLinks, setSocialLinks] = useState(settings.social_links);
  const [siteSettings, setSiteSettings] = useState(settings.site_settings);
  const [seoSettings, setSeoSettings] = useState(settings.seo_settings);
  const [careerData, setCareerData] = useState(settings.career_data || { timeline: [] });
  const stagedProfileUploadsRef = useRef([]);
  const saveInFlightRef = useRef(false);
  const unmountedRef = useRef(false);

  const recordProfileUpload = useCallback((upload) => {
    stagedProfileUploadsRef.current.push(upload);
    if (unmountedRef.current) void cleanupUploadedMedia([upload]);
  }, []);

  const cleanupStagedProfileUploads = useCallback(async () => {
    const abandoned = stagedProfileUploadsRef.current.splice(0);
    await cleanupUploadedMedia(abandoned.filter((item) => !item.submitted));
  }, []);

  useEffect(() => {
    if (location.state?.tab) {
      setActiveTab(location.state.tab);
    }
  }, [location.state?.tab]);

  // Last server values each slice was synced from. When settings change
  // (e.g. saving one tab), only clean slices follow the server — unsaved
  // edits in the other tabs are preserved instead of discarded.
  const syncedRef = useRef({
    profile: settings.profile,
    social_links: settings.social_links,
    site_settings: settings.site_settings,
    seo_settings: settings.seo_settings,
    career_data: settings.career_data || { timeline: [] },
  });
  const localRef = useRef(null);
  localRef.current = {
    profile: profileSettings,
    social_links: socialLinks,
    site_settings: siteSettings,
    seo_settings: seoSettings,
    career_data: careerData,
  };

  const [syncVersion, setSyncVersion] = useState(0);
  const guardPushedRef = useRef(false);
  const leavingRef = useRef(false);

  useEffect(() => {
    const { slices, synced } = syncSettingsSlices(localRef.current, syncedRef.current, {
      ...settings,
      career_data: settings.career_data || { timeline: [] },
    });
    syncedRef.current = synced;
    setSyncVersion((v) => v + 1);
    setProfileSettings(slices.profile);
    setSocialLinks(slices.social_links);
    setSiteSettings(slices.site_settings);
    setSeoSettings(slices.seo_settings);
    setCareerData(slices.career_data || { timeline: [] });
  }, [settings]);

  const isDirty = useMemo(() => {
    const synced = syncedRef.current;
    const same = (a, b) => {
      try {
        return JSON.stringify(a) === JSON.stringify(b);
      } catch {
        return a === b;
      }
    };
    return (
      !same(profileSettings, synced.profile)
      || !same(socialLinks, synced.social_links)
      || !same(siteSettings, synced.site_settings)
      || !same(seoSettings, synced.seo_settings)
      || !same(careerData, synced.career_data)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileSettings, socialLinks, siteSettings, seoSettings, careerData, syncVersion]);

  useEffect(() => {
    if (!isDirty || isSaving) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty, isSaving]);

  useEffect(() => {
    if (!isDirty) {
      if (!isSaving && !leavingRef.current && guardPushedRef.current && window.history.state?.unsavedGuard) {
        guardPushedRef.current = false;
        window.history.back();
      }
      return undefined;
    }
    if (isSaving) return undefined;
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
      if (!window.confirm(SETTINGS_LEAVE_MESSAGE)) {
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
      if (window.confirm(SETTINGS_LEAVE_MESSAGE)) {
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
  }, [isDirty, isSaving, navigate]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (!saveInFlightRef.current) void cleanupStagedProfileUploads();
    };
  }, [cleanupStagedProfileUploads]);

  const missingByTab = {
    profile: missingArabic(profileSettings, PROFILE_SPEC).length,
    site: missingArabic(siteSettings, SITE_SPEC).length,
    seo: missingArabic(seoSettings, SEO_SPEC).length,
    career: arabicCareerGaps(careerData).length,
  };

  const activeMeta = TABS.find((t) => t.id === activeTab) || TABS[0];

  const handleSaveSection = async () => {
    if (saveInFlightRef.current) return;
    setIsSaving(true);
    saveInFlightRef.current = true;
    try {
      const payloadByTab = {
        profile: { profile: profileSettings },
        social: { social_links: socialLinks },
        site: { site_settings: siteSettings },
        seo: { seo_settings: seoSettings },
        career: { career_data: careerData },
      };

      // Only the active tab's slice is written; the other slices keep
      // whatever is newest in the database (and their unsaved local edits).
      const patch = payloadByTab[activeTab] || {};
      const previousProfile = syncedRef.current.profile;
      const staged = [...stagedProfileUploadsRef.current];
      const submitted = new Set(profileMediaUrls(patch.profile));
      for (const upload of staged) {
        if (submitted.has(upload.data)) upload.submitted = true;
      }
      const result = await updateSettings(patch);
      // Keep the form and its files intact for retry on a lost response.
      if (!result.success) throw new Error(result.error);

      syncedRef.current = { ...syncedRef.current, ...patch };
      setSyncVersion((v) => v + 1);

      if (activeTab === 'profile') {
        stagedProfileUploadsRef.current = stagedProfileUploadsRef.current.filter((item) => !staged.includes(item));
        const oldMedia = [...profileMediaUrls(previousProfile), ...staged.map((item) => item.data)];
        // The server scan also covers references in other content or tabs.
        await cleanupProfileMediaUrls(oldMedia.filter((url) => !submitted.has(url)));
      }

      const tabMissing = missingByTab[activeTab] || 0;
      if (tabMissing > 0) {
        toast.warning(`${activeMeta.label} saved. ${tabMissing} Arabic field${tabMissing === 1 ? '' : 's'} still empty.`, 6000);
      } else {
        toast.success(`${activeMeta.label} settings saved.`);
      }
    } catch (error) {
      console.error('Error saving settings:', error);
      toast.error(error.message || 'Failed to save settings.');
    } finally {
      saveInFlightRef.current = false;
      if (unmountedRef.current) await cleanupStagedProfileUploads();
      setIsSaving(false);
    }
  };

  const handleConfirmReset = () => {
    void cleanupStagedProfileUploads();
    setMediaResetVersion((version) => version + 1);
    syncedRef.current = {
      profile: settings.profile,
      social_links: settings.social_links,
      site_settings: settings.site_settings,
      seo_settings: settings.seo_settings,
      career_data: settings.career_data || { timeline: [] },
    };
    setSyncVersion((v) => v + 1);
    setProfileSettings(settings.profile);
    setSocialLinks(settings.social_links);
    setSiteSettings(settings.site_settings);
    setSeoSettings(settings.seo_settings);
    setCareerData(settings.career_data || { timeline: [] });
    setConfirmResetOpen(false);
    toast.info('Reverted unsaved settings changes.');
  };

  return (
    <div>
      <SectionHeader
        title="Settings"
        placement={activeMeta.placement}
        placementLabel={activeMeta.placementLabel}
        right={
          <>
            {activeMeta.bilingual && (
              <div className="a-seg" role="group" aria-label="Language view">
                {[
                  { id: 'both', label: 'EN + AR' },
                  { id: 'en', label: 'EN' },
                  { id: 'ar', label: 'AR' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLangMode(opt.id)}
                    aria-pressed={langMode === opt.id}
                    className={langMode === opt.id ? 'is-active' : ''}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
            {!activeMeta.account && (
            <>
            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="a-btn a-btn-secondary"
            >
              Revert
            </button>
            <button
              type="button"
              onClick={handleSaveSection}
              disabled={isSaving}
              className="a-btn a-btn-primary"
            >
              {isSaving ? 'Saving…' : `Save ${activeMeta.label}`}
            </button>
            </>
            )}
          </>
        }
      />

      <div className="a-tabs" role="group" aria-label="Settings sections">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const missing = missingByTab[tab.id] || 0;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`a-tab ${isActive ? 'is-active' : ''}`}
            >
              <span>{tab.label}</span>
              {missing > 0 && (
                <span className="a-mono" style={{ color: 'var(--a-warn)' }} title={`${missing} field(s) missing Arabic`}>
                  AR {missing}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeTab === 'profile' && (
        <ProfileSettingsTab
          settings={profileSettings}
          onChange={setProfileSettings}
          onMediaUploaded={recordProfileUpload}
          mediaResetVersion={mediaResetVersion}
          langMode={langMode}
        />
      )}
      {activeTab === 'social' && (
        <SocialLinksTabDynamic settings={socialLinks} onChange={setSocialLinks} />
      )}
      {activeTab === 'site' && (
        <SiteSettingsTab settings={siteSettings} onChange={setSiteSettings} langMode={langMode} />
      )}
      {activeTab === 'seo' && (
        <SEOSettingsTab settings={seoSettings} onChange={setSeoSettings} langMode={langMode} />
      )}
      {activeTab === 'career' && (
        <CareerDataTab careerData={careerData} onChange={setCareerData} langMode={langMode} />
      )}
      {activeTab === 'security' && <SecuritySettingsTab />}
      {activeTab === 'ai' && <AiSettingsTab />}

      <ConfirmSheet
        isOpen={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        onConfirm={handleConfirmReset}
        title="Revert Changes"
        description="Discard any unsaved edits in Settings and restore the last saved values?"
        confirmLabel="Revert Changes"
        danger={false}
      />
    </div>
  );
};

export default SettingsManager;
