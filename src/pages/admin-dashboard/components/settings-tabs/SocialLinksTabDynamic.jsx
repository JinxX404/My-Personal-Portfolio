import React, { useState } from 'react';
import { detectPlatform as detectSocialPlatform } from 'lib/socialPlatforms.mjs';
import { safeHref } from 'lib/safeUrl';
import Icon from 'components/AppIcon';

const PINNED = ['github', 'linkedin', 'email'];

const nextLinkKey = (label, platform, existingSettings) => {
  const slug = String(label || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = slug || platform?.key || 'link';
  const occupied = new Set([
    ...PINNED,
    ...Object.entries(existingSettings || {})
      .filter(([, value]) => typeof value === 'string' && value.trim())
      .map(([key]) => key),
  ]);
  if (!occupied.has(base)) return base;
  let suffix = 2;
  while (occupied.has(`${base}_${suffix}`)) suffix += 1;
  return `${base}_${suffix}`;
};

const resolveTestHref = (key, rawUrl) => {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return null;
  if (key === 'email' || (!/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed))) {
    return safeHref(/^mailto:/i.test(trimmed) ? trimmed : `mailto:${trimmed}`);
  }
  return safeHref(trimmed);
};

const SocialLinksTabDynamic = ({ settings, onChange }) => {
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');

  const pinned = PINNED.map((key) => ({
    key,
    url: settings?.[key] || '',
    platform: key === 'email'
      ? { key: 'email', name: 'Email', icon: 'Mail' }
      : detectSocialPlatform(settings?.[key] || '', key),
  }));
  const extras = Object.entries(settings || {})
    .filter(([key, value]) => !PINNED.includes(key) && typeof value === 'string' && value.trim().length > 0)
    .map(([key, url]) => ({ key, url, platform: detectSocialPlatform(url, key) }));
  const linksArray = [...pinned, ...extras];
  const activeCount = linksArray.filter((item) => typeof item.url === 'string' && item.url.trim().length > 0).length;

  const handleAddLink = () => {
    const trimmedUrl = newLinkUrl.trim();
    if (!trimmedUrl) return;
    const platform = detectSocialPlatform(trimmedUrl);
    const key = nextLinkKey(newLinkLabel, platform, settings);
    onChange({
      ...settings,
      [key]: trimmedUrl,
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
        <span className="a-mono">{activeCount} ACTIVE</span>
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
          {linksArray.map(({ key, url, platform }, index) => {
            const testHref = resolveTestHref(key, url);
            return (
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
                    type={key === 'email' ? 'email' : 'url'}
                    value={url}
                    aria-label={key === 'email' ? 'Email address' : `${platform.name} URL`}
                    onChange={(e) => handleUpdateLink(key, e.target.value)}
                  />
                </div>

                <div className="a-row-actions flex items-center gap-2">
                  {testHref ? (
                    <a
                      href={testHref}
                      target={testHref.startsWith('mailto:') ? undefined : '_blank'}
                      rel={testHref.startsWith('mailto:') ? undefined : 'noopener noreferrer'}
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
            );
          })}
        </div>
      )}
    </div>
  );
};

export default SocialLinksTabDynamic;
