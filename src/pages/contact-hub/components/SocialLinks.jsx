import React from 'react';
import Icon from 'components/AppIcon';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { safeHref } from 'lib/safeUrl';
import { useI18n } from 'i18n/I18nContext';
import { detectPlatform } from 'lib/socialPlatforms.mjs';

const SocialLinks = ({ embedded = false }) => {
  const { socialLinks } = usePortfolioSettings();
  const { t, lang } = useI18n();

  const socialPlatforms = Object.entries(socialLinks || {})
    .map(([key, url]) => ({ key, url: safeHref(url), platform: detectPlatform(url, key, lang) }))
    .filter((link) => link.url)
    .map(({ key, url, platform }) => ({ key, url, name: platform.label, icon: platform.icon }));

  const wrapperClass = embedded ? '' : 'p-7 border';
  const wrapperStyle = embedded
    ? undefined
    : { background: 'var(--card)', borderColor: 'var(--line)', borderRadius: '12px' };

  return (
    <div className={wrapperClass} style={wrapperStyle}>
      {!embedded && (
        <div className="pb-4 mb-5 border-b" style={{ borderColor: 'var(--line)' }}>
          <h2 className="cond text-2xl mb-1">{t('contact.social.title')}</h2>
          <p className="text-sm" style={{ color: 'var(--mute)' }}>
            {t('contact.social.subtitle')}
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        {socialPlatforms.map((platform) => (
          <a
            key={platform.key}
            href={platform.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2.5 px-3 py-2.5 border transition-colors hover:opacity-80"
            style={{
              background: 'var(--bg)',
              borderColor: 'var(--line)',
              borderRadius: '8px',
              color: 'var(--ink)',
            }}
          >
            <Icon name={platform.icon} size={16} strokeWidth={1.75} style={{ color: 'var(--mute)' }} />
            <span className="text-xs font-semibold truncate">{platform.name}</span>
          </a>
        ))}
      </div>
    </div>
  );
};

export default SocialLinks;
