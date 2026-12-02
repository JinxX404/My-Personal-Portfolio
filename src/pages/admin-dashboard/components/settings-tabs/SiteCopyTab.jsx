import React from 'react';
import BilingualField from 'components/admin/BilingualField';
import { SITE_COPY_FIELDS } from 'lib/siteCopy.mjs';

const SiteCopyTab = ({ settings, onChange }) => {
  const copy = { ...(settings?.copy || {}) };
  const write = (key, value, arabic) => {
    const next = { ...copy, [arabic ? `${key}_ar` : key]: value };
    onChange({ ...settings, copy: next });
  };
  const groups = [];
  SITE_COPY_FIELDS.forEach((field) => {
    const group = groups.find((item) => item.name === field.group);
    if (group) group.fields.push(field);
    else groups.push({ name: field.group, fields: [field] });
  });

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-semibold">Site copy</h2>
        <p className="mt-1 text-sm text-secondary-600 dark:text-muted">
          Headings and page descriptions on the public site. Leave a field empty to use the current default. Button labels stay in the interface and are not edited here.
        </p>
      </div>
      {groups.map((group) => (
        <section key={group.name}>
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-secondary-500">{group.name}</h3>
          <div className="grid gap-4">
            {group.fields.map((field) => (
              <BilingualField
                key={field.key}
                label={field.label}
                value={copy[field.key] ?? ''}
                valueAr={copy[`${field.key}_ar`] ?? ''}
                onChange={(value) => write(field.key, value, false)}
                onChangeAr={(value) => write(field.key, value, true)}
                placeholder={field.en}
                placeholderAr={field.ar}
                multiline={field.en.length > 80}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};

export default SiteCopyTab;
