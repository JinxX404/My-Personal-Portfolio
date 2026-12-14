import React, { useState } from 'react';
import { detectPlatform as detectSocialPlatform } from 'lib/socialPlatforms.mjs';
import Icon from 'components/AppIcon';

const SocialLinksTabDynamic = ({ settings, onChange }) => {
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');

  const PINNED = ['github', 'linkedin', 'email'];
  const pinned = PINNED.map((key) => ({
    key,
    url: settings?.[key] || '',
    platform: detectSocialPlatform(settings?.[key] || '', key),
  }));
  const extras = Object.entries(settings || {})
    .filter(([key, value]) => value && !PINNED.includes(key) && !/email|mail/i.test(key) && key.toLowerCase() !== 'leetcode' && !/(^|[/.])leetcode\.com([/:?#]|$)/i.test(String(value)))
    .map(([key, url]) => ({ key, url, platform: detectSocialPlatform(url, key) }));
  const linksArray = [...pinned, ...extras];

  const handleAddLink = () => {
    if (!newLinkUrl.trim()) return;
    const platform = detectSocialPlatform(newLinkUrl);
    const key = (newLinkLabel || platform.name).toLowerCase().replace(/[^a-z0-9]/g, '_');
    onChange({
      ...settings,
      [key]: newLinkUrl.trim(),
    });
    setNewLinkLabel('');
    setNewLinkUrl('');
  };

  const handleRemoveLink = (key) => {
    const newSettings = { ...settings };
    delete newSettings[key];
    onChange(newSettings);
  };

  const handleUpdateLink = (key, url) => {
    onChange({
      ...settings,
      [key]: url,
    });
  };

  return (
    <div className="a-panel">
      <div className="flex items-baseline justify-between gap-3 pb-3 border-b mb-6" style={{ borderColor: 'var(--line)' }}>
        <h2 className="a-cond text-lg">Social &amp; Profile Links</h2>
        <span className="a-mono">{linksArray.length} ACTIVE</span>
      </div>

      {/* Add Link Row */}
      <div className="grid md:grid-cols-[200px_minmax(0,1fr)_auto] gap-3 items-end pb-6 mb-6 border-b" style={{ borderColor: 'var(--line)' }}>
        <div>
          <label className="a-label" htmlFor="social-label">Label (optional)</label>
          <input
            id="social-label"
            type="text"
            value={newLinkLabel}
            onChange={(e) => setNewLinkLabel(e.target.value)}
            placeholder="e.g., GitHub"
          />
        </div>
        <div>
          <label className="a-label" htmlFor="social-url">
            URL <span style={{ color: 'var(--acc)' }}>*</span>
          </label>
          <input
            id="social-url"
            type="url"
            value={newLinkUrl}
            onChange={(e) => setNewLinkUrl(e.target.value)}
            placeholder="https://github.com/username"
            onKeyDown={(e) => e.key === 'Enter' && handleAddLink()}
          />
        </div>
        <button type="button" onClick={handleAddLink} className="a-btn a-btn-primary">
          <Icon name="Plus" size={14} />
          <span>Add Link</span>
        </button>
      </div>

      {/* Existing Links List */}
      {linksArray.length === 0 ? (
        <p className="a-mono py-8 text-center">No social links configured yet.</p>
      ) : (
        <div className="a-list">
          {linksArray.map(({ key, url, platform }, index) => (
            <div key={key} className="a-row">
              <span className="a-row-idx">{String(index + 1).padStart(2, '0')}</span>

              <div className="min-w-0 grid sm:grid-cols-[160px_minmax(0,1fr)] gap-3 items-center">
                <div className="flex items-center gap-2 min-w-0">
                  <Icon name={platform.icon} size={16} style={{ color: 'var(--mute)' }} />
                  <span className="font-semibold text-sm truncate" style={{ color: 'var(--ink)' }}>
                    {platform.name}
                  </span>
                </div>
                <input
                  type="url"
                  value={url}
                  aria-label={`${platform.name} URL`}
                  onChange={(e) => handleUpdateLink(key, e.target.value)}
                />
              </div>

              <div className="a-row-actions flex items-center gap-2">
                {url ? (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="a-btn a-btn-ghost"
                    title="Open link"
                  >
                    Test ↗
                  </a>
                ) : null}
                <button
                  type="button"
                  onClick={() => handleRemoveLink(key)}
                  className="a-btn a-btn-danger !px-3 !py-1.5"
                  aria-label={`Remove ${platform.name}`}
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default SocialLinksTabDynamic;
