import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import Icon from 'components/AppIcon';
import { StatusMark } from 'components/admin/AdminPrimitives';
import {
  CAREER_SPEC,
  describeMissing,
  FAQ_SPEC,
  missingArabic,
  PROFILE_SPEC,
  PROJECT_SPEC,
  SEO_SPEC,
  SERVICE_SPEC,
  SITE_SPEC,
  SKILL_CATEGORY_SPEC,
} from '../../../i18n/content.mjs';

/** Everything with English text but no Arabic, grouped by where to fix it. */
export const arabicGaps = ({ projects = [], settings = {}, skillCategories = {}, services = [], faqs = [] }) => {
  const items = [];
  const settingsTabs = [
    { tab: 'profile', label: 'Profile', source: settings.profile, spec: PROFILE_SPEC },
    { tab: 'career', label: 'Career data', source: settings.career_data, spec: CAREER_SPEC },
    { tab: 'site', label: 'Site settings', source: settings.site_settings, spec: SITE_SPEC },
    { tab: 'seo', label: 'SEO', source: settings.seo_settings, spec: SEO_SPEC },
  ];
  settingsTabs.forEach(({ tab, label, source, spec }) => {
    const missing = missingArabic(source, spec);
    if (missing.length) items.push({ key: `settings-${tab}`, kind: 'settings', label, missing, to: '/admin/settings', state: { tab } });
  });
  projects
    .filter((project) => project.publishing_status !== 'draft')
    .forEach((project) => {
      const source = { ...project, problem: null, solution: null, results: null, client: null };
      const spec = {
        ...PROJECT_SPEC,
        fields: PROJECT_SPEC.fields.filter((field) => !['client', 'problem', 'solution', 'results'].includes(field)),
        lists: {
          ...PROJECT_SPEC.lists,
          testimonials: ['content'],
        },
      };
      const missing = missingArabic(source, spec);
      if (missing.length) items.push({ key: `project-${project.id}`, kind: 'project', label: project.title || 'Untitled project', missing, to: `/admin/projects/${project.id}` });
    });
  const categories = Object.values(skillCategories || {}).filter((category) => missingArabic(category, SKILL_CATEGORY_SPEC).length);
  if (categories.length) {
    items.push({ key: 'skills', kind: 'skills', label: 'Skill categories', missing: categories.map((category) => category.title), to: '/admin/skills' });
  }
  services
    .filter((service) => service.published)
    .forEach((service) => {
      const missing = missingArabic(service, SERVICE_SPEC);
      if (missing.length) items.push({ key: `service-${service.id}`, kind: 'service', label: `Service: ${service.title}`, missing, to: '/admin/services' });
    });
  const faqGaps = faqs.filter((faq) => faq.published && missingArabic(faq, FAQ_SPEC).length);
  if (faqGaps.length) {
    items.push({ key: 'faqs', kind: 'faq', label: 'FAQ', missing: faqGaps.map((faq) => faq.question), to: '/admin/services' });
  }
  return items;
};

const KIND_LABELS = {
  settings: 'SETTINGS',
  project: 'PROJECT',
  skills: 'SKILLS',
  service: 'SERVICE',
  faq: 'FAQ',
};

const ArabicChecklist = ({ projects, settings, skillCategories, services, faqs }) => {
  const items = useMemo(
    () => arabicGaps({ projects, settings, skillCategories, services, faqs }),
    [projects, settings, skillCategories, services, faqs]
  );

  return (
    <section className="a-panel h-full" aria-labelledby="arabic-checklist-title" data-arabic-checklist>
      <div className="flex items-baseline justify-between gap-4 pb-3 border-b" style={{ borderColor: 'var(--line)' }}>
        <div>
          <h3 id="arabic-checklist-title" className="a-cond text-lg">
            Arabic parity (/ar)
          </h3>
          <p className="text-xs mt-1">
            Live English entries missing an Arabic translation.
          </p>
        </div>
        <StatusMark
          tone={items.length === 0 ? 'live' : 'warn'}
          label={items.length === 0 ? 'Complete' : `${items.length} need AR`}
        />
      </div>

      {items.length === 0 ? (
        <p className="text-sm pt-4" style={{ color: 'var(--a-ok)' }}>
          Every published entry has Arabic copy.
        </p>
      ) : (
        <ul>
          {items.slice(0, 8).map((item) => (
            <li key={item.key} className="border-b" style={{ borderColor: 'var(--line)' }}>
              <Link
                to={item.to}
                state={item.state}
                className="flex items-center justify-between gap-3 py-3 text-sm hover:opacity-80 transition-opacity"
              >
                <span className="min-w-0">
                  <span className="block font-semibold truncate" dir="auto" style={{ color: 'var(--ink)' }}>
                    <span className="a-mono me-2">{KIND_LABELS[item.kind] || 'ITEM'}</span>
                    {item.label}
                  </span>
                  <span className="block text-xs mt-0.5 truncate">
                    {item.missing.length} missing: {(item.kind === 'skills' || item.kind === 'faq' ? item.missing : describeMissing(item.missing)).slice(0, 4).join(', ')}
                    {item.missing.length > 4 ? '…' : ''}
                  </span>
                </span>
                <Icon name="ArrowUpRight" size={14} style={{ color: 'var(--mute)' }} />
              </Link>
            </li>
          ))}
          {items.length > 8 && (
            <li className="a-mono pt-3">
              +{items.length - 8} more entries need Arabic copy.
            </li>
          )}
        </ul>
      )}
    </section>
  );
};

export default ArabicChecklist;
