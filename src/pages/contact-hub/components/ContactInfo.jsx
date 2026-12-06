import React from 'react';
import Icon from 'components/AppIcon';
import { usePortfolioSettings } from 'context/PortfolioSettingsContext';
import { safeHref } from 'lib/safeUrl';
import SocialLinks from './SocialLinks';
import { useI18n } from 'i18n/I18nContext';
import { whatsappUrl } from 'lib/whatsapp.mjs';

const ContactInfo = () => {
  const { profile } = usePortfolioSettings();
  const { t } = useI18n();

  const cvUrl = safeHref(profile?.cv_url || profile?.resume_url);
  const whatsapp = whatsappUrl(profile?.whatsapp, t('contact.whatsapp.message'));

  const contactMethods = [
    profile?.email && {
      icon: 'Mail',
      title: t('contact.info.email'),
      value: profile.email,
      description: t('contact.info.emailHint'),
      action: safeHref(`mailto:${profile.email}`),
    },
    profile?.phone && {
      icon: 'Phone',
      title: t('contact.info.phone'),
      value: profile.phone,
      description: t('contact.info.phoneHint'),
      action: safeHref(`tel:${profile.phone.replace(/[^\d+]/g, '')}`),
    },
    profile?.location && {
      icon: 'MapPin',
      title: t('contact.info.location'),
      value: profile.location,
      description: t('contact.info.locationHint'),
      action: null,
    },
  ].filter(Boolean);

  return (
    <div
      className="p-7 border space-y-6"
      style={{ background: 'var(--card)', borderColor: 'var(--line)', borderRadius: '12px' }}
    >
      <div className="pb-4 border-b" style={{ borderColor: 'var(--line)' }}>
        <h2 className="cond text-2xl mb-1">{t('contact.info.title')}</h2>
        <p className="text-sm" style={{ color: 'var(--mute)' }}>
          {t('contact.info.subtitle')}
        </p>
      </div>

      {whatsapp && (
        <a
          href={whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-2.5 w-full py-3 px-4 text-white font-semibold text-sm transition-opacity hover:opacity-90"
          style={{ background: '#167a40', borderRadius: '10px' }}
          data-whatsapp-button
        >
          <Icon name="MessageCircle" size={18} strokeWidth={2} />
          <span>{t('contact.whatsapp.cta')}</span>
        </a>
      )}

      <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
        {contactMethods.map((method) => {
          const Tag = method.action ? 'a' : 'div';
          return (
            <Tag
              key={method.icon}
              {...(method.action
                ? {
                    href: method.action,
                    ...(method.action.startsWith('http')
                      ? { target: '_blank', rel: 'noopener noreferrer' }
                      : {}),
                  }
                : {})}
              className="flex items-start gap-3 py-4 first:pt-0 last:pb-0 transition-colors group"
              style={{ borderColor: 'var(--line)' }}
            >
              <Icon
                name={method.icon}
                size={18}
                className="mt-0.5 shrink-0"
                style={{ color: 'var(--mute)' }}
                strokeWidth={1.75}
              />
              <div className="flex-1 min-w-0">
                <div className="mono mb-0.5" style={{ color: 'var(--mute)' }}>
                  {method.title}
                </div>
                <p
                  dir={method.icon === 'Phone' || method.icon === 'Mail' ? 'ltr' : 'auto'}
                  className="font-semibold text-sm [overflow-wrap:anywhere] text-start group-hover:underline"
                  style={{ color: 'var(--ink)' }}
                >
                  {method.value}
                </p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--mute)' }}>
                  {method.description}
                </p>
              </div>
              {method.action && (
                <span className="mono" style={{ color: 'var(--mute)' }} aria-hidden="true">↗</span>
              )}
            </Tag>
          );
        })}
      </div>

      {cvUrl && (
        <div
          className="pt-4 border-t flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--line)' }}
        >
          <div>
            <p className="font-semibold text-sm" style={{ color: 'var(--ink)' }}>
              {t('contact.info.cvTitle')}
            </p>
            <p className="text-xs" style={{ color: 'var(--mute)' }}>
              {t('contact.info.cvBody')}
            </p>
          </div>
          <a
            href={cvUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono uppercase border transition-colors"
            style={{ borderColor: 'var(--ink)', color: 'var(--ink)', borderRadius: '8px' }}
            aria-label={t('common.downloadCv')}
            title={t('common.downloadCv')}
          >
            <Icon name="Download" size={14} />
            <span>PDF</span>
          </a>
        </div>
      )}

      <div className="pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
        <SocialLinks embedded />
      </div>

      {profile?.availability && (
        <div className="pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
          <p className="d-avail mono !mb-1" data-state={profile.availability}>
            <i aria-hidden="true" />
            <span>
              {profile.availability === 'available'
                ? t('contact.info.available')
                : profile.availability === 'busy'
                  ? t('availability.busy')
                  : t('home.hero.unavailable')}
            </span>
          </p>
          <p className="text-xs" style={{ color: 'var(--mute)' }}>
            {profile.availability === 'available'
              ? t('contact.info.availableBody')
              : profile.availability === 'busy'
                ? t('contact.info.busyBody')
                : t('contact.info.closedBody')}
          </p>
        </div>
      )}
    </div>
  );
};

export default ContactInfo;
