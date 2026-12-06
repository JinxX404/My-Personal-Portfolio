import React from 'react';
import BilingualField from 'components/admin/BilingualField';
import { AdminSwitch } from 'components/admin/AdminPrimitives';

const SiteSettingsTab = ({ settings, onChange, langMode = 'both' }) => {
  const features = [
    {
      key: 'enable_animations',
      label: 'Enable Page Animations',
      description: 'Smooth transitions and entrance choreography on public pages',
    },
    {
      key: 'enable_contact_form',
      label: 'Enable Contact Form',
      description: 'Display the interactive inquiry form on /contact-hub',
    },
  ];

  return (
    <div className="a-panel">
      <div className="flex items-baseline justify-between gap-3 pb-3 border-b mb-6" style={{ borderColor: 'var(--line)' }}>
        <h2 className="a-cond text-lg">Site Identity &amp; Flags</h2>
        <span className="a-mono">GLOBAL DEFAULTS</span>
      </div>

      <div className="space-y-6">
        <BilingualField
          mode={langMode}
          label="Site Title"
          required
          value={settings.site_title}
          valueAr={settings.site_title_ar}
          onChange={(value) => onChange({ ...settings, site_title: value })}
          onChangeAr={(value) => onChange({ ...settings, site_title_ar: value })}
          placeholder="My Portfolio"
          placeholderAr="عنوان الموقع"
        />

        <BilingualField
          mode={langMode}
          label="Site Description"
          multiline
          rows={3}
          value={settings.site_description}
          valueAr={settings.site_description_ar}
          onChange={(value) => onChange({ ...settings, site_description: value })}
          onChangeAr={(value) => onChange({ ...settings, site_description_ar: value })}
          placeholder="Welcome to my portfolio showcasing creative development work..."
          placeholderAr="وصف الموقع بالعربية..."
        />

        <div>
          <label className="a-label" htmlFor="site-keywords">
            Site Keywords (comma separated)
          </label>
          <input
            id="site-keywords"
            type="text"
            value={settings.site_keywords || ''}
            onChange={(e) => onChange({ ...settings, site_keywords: e.target.value })}
            placeholder="web developer, software engineer, react, nodejs"
          />
        </div>

        <div className="pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
          <p className="a-mono mb-2">Feature Toggles</p>
          {features.map((feature) => (
            <AdminSwitch
              key={feature.key}
              checked={Boolean(settings[feature.key])}
              onChange={(checked) => onChange({ ...settings, [feature.key]: checked })}
              label={feature.label}
              description={feature.description}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export default SiteSettingsTab;
