import React, { createContext, useState, useEffect, useContext, useCallback, useMemo } from 'react';
import { getSupabase, readRows } from '../lib/supabase';
import { useI18n } from '../i18n/I18nContext';
import { localize, PROFILE_SPEC, SITE_SPEC, SEO_SPEC, CAREER_SPEC } from '../i18n/content.mjs';
import { buildSettingsPayload, mergeSettingsState } from '../lib/adminSave.mjs';

const PortfolioSettingsContext = createContext();

/**
 * Settings for the current page language. On /ar the profile, site, SEO and
 * career texts hold the Arabic version where it is filled in and English
 * otherwise. `settings` always stays the raw row, which the admin edits.
 */
export const usePortfolioSettings = () => {
  const context = useContext(PortfolioSettingsContext);
  if (!context) {
    throw new Error('usePortfolioSettings must be used within PortfolioSettingsProvider');
  }
  const { lang } = useI18n();
  return useMemo(() => {
    if (lang !== 'ar') return context;
    return {
      ...context,
      profile: localize(context.profile, PROFILE_SPEC, lang),
      siteSettings: localize(context.siteSettings, SITE_SPEC, lang),
      seoSettings: localize(context.seoSettings, SEO_SPEC, lang),
      careerData: localize(context.careerData, CAREER_SPEC, lang),
    };
  }, [context, lang]);
};

// Default settings - used when database has no data
const defaultSettings = {
  profile: {
    full_name: '',
    title: '',
    tagline: '',
    bio: '',
    avatar: '',
    cv_url: '',
    email: '',
    phone: '',
    location: '',
    availability: 'available'
  },
  social_links: {
    github: '',
    linkedin: '',
    email: '',
  },
  site_settings: {
    site_title: 'Portfolio',
    site_description: 'Portfolio of Moataz Mohammed, a full stack .NET developer in Assiut, Egypt, building apps with ASP.NET Core, Entity Framework Core, SQL Server and Angular.',
    site_keywords: 'Full-Stack .NET Developer, ASP.NET Core, Angular, React, SQL Server, Egypt',
  },
  seo_settings: {
    meta_title: 'Moataz Mohammed | Full-Stack .NET Developer',
    meta_description: 'Portfolio of Moataz Mohammed, a full stack .NET developer in Assiut, Egypt, building apps with ASP.NET Core, Entity Framework Core, SQL Server and Angular.',
    meta_description_ar: 'معرض أعمال معتز محمد، مطور Full Stack متخصص في \u200e.NET. يعمل في أسيوط، مصر، ويبني تطبيقات ويب باستخدام ASP.NET Core وEntity Framework Core وSQL Server وAngular.',
    analytics_consent_required: false,
    og_image: '',
    twitter_handle: '',
    google_analytics_id: '',
    google_site_verification: ''
  },
  career_data: {
    timeline: []
  }
};

// The public settings row (name, bio, links...) is cached in the browser so a
// repeat visit paints the real profile at once instead of empty defaults first.
const CACHE_KEY = 'portfolio-cache:settings:v1';

const readCachedSettings = () => {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' && parsed.profile ? parsed : null;
  } catch {
    return null;
  }
};

const writeCachedSettings = (value) => {
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(value));
  } catch {
    // Storage blocked or full: settings simply load from the network each time.
  }
};

export const PortfolioSettingsProvider = ({ children }) => {
  const [cached] = useState(readCachedSettings);
  const [settings, setSettings] = useState(() => cached || defaultSettings);
  // isLoading: a request is in flight. isReady: real settings (cached or fresh) are on screen.
  const [isLoading, setIsLoading] = useState(true);
  const [isReady, setIsReady] = useState(Boolean(cached));
  const [error, setError] = useState(null);

  const loadSettings = useCallback(async () => {
    try {
      setIsLoading(true);
      const { data, error: fetchError } = await readRows('portfolio_settings', {
        // Only the slices the site reads (#148), not select=*.
        select: 'profile,social_links,site_settings,seo_settings,career_data',
        order: 'updated_at.desc',
        limit: '1',
      });

      if (fetchError) {
        setError(fetchError.message);
        setIsLoading(false);
        return;
      }

      if (data && data.length > 0) {
        const next = {
          profile: data[0].profile || defaultSettings.profile,
          social_links: data[0].social_links || defaultSettings.social_links,
          site_settings: data[0].site_settings || defaultSettings.site_settings,
          seo_settings: data[0].seo_settings || defaultSettings.seo_settings,
          career_data: data[0].career_data || defaultSettings.career_data
        };
        setSettings(next);
        setError(null);
        writeCachedSettings(next);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
      setIsReady(true);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  // Silent background retry while settings are failing: defaults/cache
  // stay on screen, fresh data swaps in when the backend recovers.
  useEffect(() => {
    if (!error) return undefined;
    const timer = window.setTimeout(loadSettings, 15000);
    return () => window.clearTimeout(timer);
  }, [error, loadSettings]);

  // patch holds ONLY the slices the caller edited; untouched slices are not
  // written, so a stale snapshot can no longer roll back newer values saved
  // from another tab/device. Pass { merge: ['site_settings'] } to shallow-
  // merge a slice onto the freshest DB row (work_layout / stack_map saves).
  const updateSettings = useCallback(async (patch, options = {}) => {
    try {
      const supabase = await getSupabase();
      const { data: existing, error: fetchError } = await supabase
        .from('portfolio_settings')
        .select('id,profile,social_links,site_settings,seo_settings,career_data')
        .order('updated_at', { ascending: false })
        .limit(1);

      if (fetchError) {
        return { success: false, error: fetchError.message };
      }

      const existingRow = existing && existing.length > 0 ? existing[0] : null;
      const payload = buildSettingsPayload(existingRow, patch, options.merge || []);
      if (Object.keys(payload).length === 0) {
        return { success: false, error: 'Nothing to save.' };
      }
      const settingsData = { ...payload, updated_at: new Date().toISOString() };

      let result;
      if (existingRow) {
        result = await supabase
          .from('portfolio_settings')
          .update(settingsData)
          .eq('id', existingRow.id)
          .select();
      } else {
        result = await supabase
          .from('portfolio_settings')
          .insert(settingsData)
          .select();
      }

      if (result.error) {
        return { success: false, error: result.error.message };
      }
      if (!Array.isArray(result.data) || result.data.length === 0) {
        // RLS filtering / a deleted row answers 200 with no rows: that is
        // not a save, and must not be reported as one.
        return { success: false, error: 'Settings were not saved (no row was updated). Sign in again and retry.' };
      }

      setSettings((current) => {
        const next = mergeSettingsState(current, payload);
        writeCachedSettings(next);
        return next;
      });
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }, []);

  const value = useMemo(() => ({
    settings,
    isLoading,
    isReady,
    // Real settings from a previous visit are on screen, so gates that
    // depend on settings (analytics consent) can trust them even if
    // the fresh fetch fails.
    hasCachedSettings: Boolean(cached),
    error,
    loadSettings,
    updateSettings,
    profile: settings.profile,
    socialLinks: settings.social_links,
    siteSettings: settings.site_settings,
    seoSettings: settings.seo_settings,
    careerData: settings.career_data
  }), [settings, isLoading, isReady, cached, error, loadSettings, updateSettings]);

  return (
    <PortfolioSettingsContext.Provider value={value}>
      {children}
    </PortfolioSettingsContext.Provider>
  );
};

export default PortfolioSettingsContext;
