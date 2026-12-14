import React from 'react';
import BilingualField from 'components/admin/BilingualField';

const SEOSettingsTab = ({ settings, onChange, langMode = 'both' }) => {
  const metaTitle = settings.meta_title || '';
  const metaDescription = settings.meta_description || '';
  const ogImage = settings.og_image || '';
  const twitterHandle = settings.twitter_handle || '';
  const googleAnalyticsId = settings.google_analytics_id || '';
  const googleSiteVerification = settings.google_site_verification || '';

  return (
    <div className="a-panel">
      <div className="flex items-baseline justify-between gap-3 pb-3 border-b mb-6" style={{ borderColor: 'var(--line)' }}>
        <h2 className="a-cond text-lg">SEO &amp; Analytics</h2>
        <span className="a-mono">SEARCH · SOCIAL · TRACKING</span>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="Default Meta Title"
          required
          value={metaTitle}
          valueAr={settings.meta_title_ar}
          onChange={(value) => onChange({ ...settings, meta_title: value })}
          onChangeAr={(value) => onChange({ ...settings, meta_title_ar: value })}
          placeholder="Moataz Mohammed | Full-Stack .NET Developer"
          placeholderAr="عنوان الصفحة الافتراضي لمحركات البحث"
          maxLength={60}
        />

        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="Default Meta Description"
          multiline
          rows={3}
          value={metaDescription}
          valueAr={settings.meta_description_ar}
          onChange={(value) => onChange({ ...settings, meta_description: value })}
          onChangeAr={(value) => onChange({ ...settings, meta_description_ar: value })}
          placeholder="Concise summary shown in search results and link previews..."
          placeholderAr="وصف افتراضي لمحركات البحث..."
          maxLength={160}
        />

        <div className="md:col-span-2">
          <label className="a-label" htmlFor="seo-og-image">Open Graph Image URL</label>
          <input
            id="seo-og-image"
            type="url"
            value={ogImage}
            onChange={(e) => onChange({ ...settings, og_image: e.target.value })}
            placeholder="https://example.com/og-image.jpg"
          />
          {ogImage && (
            <div className="mt-3 flex items-center gap-4">
              <img
                src={ogImage}
                alt="OG Preview"
                className="w-40 h-20 object-cover border"
                style={{ borderColor: 'var(--line)', borderRadius: '8px' }}
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
              <span className="a-mono">1200 × 630 recommended</span>
            </div>
          )}
        </div>

        <div>
          <label className="a-label" htmlFor="seo-twitter">Twitter / X Handle</label>
          <input
            id="seo-twitter"
            type="text"
            value={twitterHandle}
            onChange={(e) => onChange({ ...settings, twitter_handle: e.target.value })}
            placeholder="@username"
          />
        </div>

        <div>
          <label className="a-label" htmlFor="seo-ga">Google Analytics Measurement ID</label>
          <input
            id="seo-ga"
            type="text"
            value={googleAnalyticsId}
            onChange={(e) => onChange({ ...settings, google_analytics_id: e.target.value })}
            placeholder="G-XXXXXXXXXX"
          />
        </div>

        <div className="md:col-span-2">
          <label className="a-label" htmlFor="seo-gsc">Google Site Verification Code</label>
          <input
            id="seo-gsc"
            type="text"
            value={googleSiteVerification}
            onChange={(e) => onChange({ ...settings, google_site_verification: e.target.value })}
            placeholder="Search Console verification token"
          />
        </div>

        <div className="md:col-span-2">
          <label className="a-label" htmlFor="seo-consent">
            <input
              id="seo-consent"
              type="checkbox"
              checked={settings.analytics_consent_required === true}
              onChange={(e) => onChange({ ...settings, analytics_consent_required: e.target.checked })}
            />
            {' '}Require consent before loading analytics (Google Analytics + this site's own collector)
          </label>
          <p className="text-xs mt-1">When on, visitors see a banner and both Google Analytics and this site's own analytics collector load only after they accept. The choice is stored in their browser. Off keeps the current behaviour: analytics loads for all visitors. See the Privacy page (/privacy).</p>
        </div>
      </div>
    </div>
  );
};

export default SEOSettingsTab;
