import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import Breadcrumb from 'components/ui/Breadcrumb';
import { usePortfolioSettings } from '../../../context/PortfolioSettingsContext';
import ProfileSettingsTab from './settings-tabs/ProfileSettingsTab';
import SocialLinksTabDynamic from './settings-tabs/SocialLinksTabDynamic';
import SiteSettingsTab from './settings-tabs/SiteSettingsTab';
import SEOSettingsTab from './settings-tabs/SEOSettingsTab';
import CareerDataTab from './settings-tabs/CareerDataTab';
import StackMapTab from './settings-tabs/StackMapTab';
import SiteCopyTab from './settings-tabs/SiteCopyTab';
import { missingArabic, PROFILE_SPEC, SITE_SPEC, SEO_SPEC, CAREER_SPEC } from '../../../i18n/content.mjs';

const SettingsManager = () => {
  const { settings, updateSettings } = usePortfolioSettings();
  const location = useLocation();
  const [activeTab, setActiveTab] = useState(location.state?.tab || 'profile');
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState(null);
  
  // All Settings State - initialized from context
  const [profileSettings, setProfileSettings] = useState(settings.profile);
  const [freelanceProjects, setFreelanceProjects] = useState(settings.freelance_projects || 0);
  const [socialLinks, setSocialLinks] = useState(settings.social_links);
  const [siteSettings, setSiteSettings] = useState(settings.site_settings);
  const [seoSettings, setSeoSettings] = useState(settings.seo_settings);
  const [careerData, setCareerData] = useState(settings.career_data || { timeline: [], values: [], interests: [] });

  const tabs = [
    { id: 'profile', label: 'Profile' },
    { id: 'social', label: 'Social links' },
    { id: 'site', label: 'Site' },
    { id: 'copy', label: 'Site copy' },
    { id: 'seo', label: 'Search' },
    { id: 'career', label: 'Career' },
    { id: 'stack', label: 'Stack map' },
  ];

  // English text without Arabic, per tab (Arabic is optional but flagged).
  const missingByTab = {
    profile: missingArabic(profileSettings, PROFILE_SPEC).length,
    site: missingArabic(siteSettings, SITE_SPEC).length,
    seo: missingArabic(seoSettings, SEO_SPEC).length,
    career: missingArabic(careerData, CAREER_SPEC).length,
  };
  const missingTotal = Object.values(missingByTab).reduce((sum, count) => sum + count, 0);

  // Sync local state with context when settings load
  useEffect(() => {
    setProfileSettings(settings.profile);
    setFreelanceProjects(settings.freelance_projects || 0);
    setSocialLinks(settings.social_links);
    setSiteSettings(settings.site_settings);
    setSeoSettings(settings.seo_settings);
    setCareerData(settings.career_data || { timeline: [], values: [], interests: [] });
  }, [settings]);

  const handleSave = async () => {
    setIsSaving(true);
    setSaveMessage(null);

    try {
      const settingsData = {
        profile: profileSettings,
        freelance_projects: freelanceProjects,
        social_links: socialLinks,
        site_settings: siteSettings,
        seo_settings: seoSettings,
        career_data: careerData
      };

      const result = await updateSettings(settingsData);

      if (result.success) {
        setSaveMessage({
          type: 'success',
          text: missingTotal > 0
            ? `Settings saved. Arabic is missing for ${missingTotal} field${missingTotal === 1 ? '' : 's'}; the Arabic site shows English there.`
            : 'Settings saved.',
        });
        setTimeout(() => setSaveMessage(null), 3000);
      } else {
        throw new Error(result.error);
      }
    } catch (error) {
      console.error('Error saving settings:', error);
      setSaveMessage({ type: 'error', text: 'Failed to save settings. Please try again.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    setProfileSettings(settings.profile);
    setFreelanceProjects(settings.freelance_projects || 0);
    setSocialLinks(settings.social_links);
    setSiteSettings(settings.site_settings);
    setSeoSettings(settings.seo_settings);
    setCareerData(settings.career_data || { timeline: [], values: [], interests: [] });
    setSaveMessage({ type: 'success', text: 'Changes reset to last saved state' });
    setTimeout(() => setSaveMessage(null), 3000);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="max-w-5xl">
        <Breadcrumb items={[
          { href: '/admin-dashboard', label: 'Dashboard' },
          { label: 'Settings' }
        ]} />
        <div className="mb-6">
          <h1 className="text-2xl font-semibold text-primary-800 dark:text-text-primary">Settings</h1>
          <p className="text-sm text-secondary-600 dark:text-text-secondary mt-1">Profile, links, headings, and search text.</p>
        </div>

        {saveMessage && (
          <p
            role="status"
            className={`mb-4 text-sm ${saveMessage.type === 'success' ? 'text-success-800 dark:text-success-text' : 'text-error'}`}
          >
            {saveMessage.text}
          </p>
        )}

        <div className="mb-6 flex gap-1 overflow-x-auto border-b border-secondary-200 dark:border-border">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`shrink-0 px-3 py-2 text-sm ${
                  activeTab === tab.id
                    ? 'border-b-2 border-accent font-semibold text-primary-800 dark:text-text-primary'
                    : 'text-secondary-600 dark:text-text-secondary'
                }`}
              >
                {tab.label}
                {missingByTab[tab.id] > 0 && (
                  <span className="ms-2 text-[11px] text-warning-800 dark:text-warning">AR {missingByTab[tab.id]}</span>
                )}
              </button>
            ))}
        </div>

        {/* Content */}
        <div className="bg-white border border-secondary-200 p-4 sm:p-6 dark:bg-surface dark:border-border">
          {activeTab === 'profile' && (
            <ProfileSettingsTab 
              settings={profileSettings}
              freelanceProjects={freelanceProjects}
              onFreelanceProjectsChange={setFreelanceProjects}
              onChange={setProfileSettings}
            />
          )}
          
          {activeTab === 'social' && (
            <SocialLinksTabDynamic 
              settings={socialLinks} 
              onChange={setSocialLinks}
            />
          )}
          
          {activeTab === 'site' && (
            <SiteSettingsTab 
              settings={siteSettings} 
              onChange={setSiteSettings}
            />
          )}

          {activeTab === 'copy' && (
            <SiteCopyTab settings={siteSettings} onChange={setSiteSettings} />
          )}
          
          {activeTab === 'seo' && (
            <SEOSettingsTab 
              settings={seoSettings} 
              onChange={setSeoSettings}
            />
          )}
          
          {activeTab === 'stack' && (
            <StackMapTab settings={siteSettings} onChange={setSiteSettings} />
          )}

          {activeTab === 'career' && (
            <CareerDataTab
              careerData={careerData}
              onChange={setCareerData}
            />
          )}
        </div>

        {/* Save Button */}
        <div className="mt-8 flex justify-end space-x-4">
          <button
            onClick={handleReset}
            className="px-8 py-4 bg-secondary-100 text-secondary-700 rounded-lg font-semibold hover:bg-secondary-200 transition-colors duration-200 dark:bg-surface dark:text-text-secondary dark:hover:bg-surface-elevated"
          >
            Reset Changes
          </button>
          <button
            onClick={handleSave}
            disabled={isSaving}
            className="px-4 py-2 bg-accent text-white text-sm font-semibold disabled:opacity-50"
          >
            {isSaving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SettingsManager;
