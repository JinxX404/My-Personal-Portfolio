import React, { useCallback, useEffect, useState } from 'react';
import Icon from 'components/AppIcon';
import BilingualField, { ArabicMissingBadge } from 'components/admin/BilingualField';
import {
  AdminEmpty,
  ConfirmSheet,
  SectionHeader,
  Sheet,
  StatusMark,
} from 'components/admin/AdminPrimitives';
import { useToast } from 'context/ToastContext';
import { missingArabic, SERVICE_SPEC } from '../../../i18n/content.mjs';
import { createRow, deleteRow, fetchAllServices, updateRow } from 'services/servicesService';
import { invalidatePublicServices } from 'hooks/usePublicServices';

const ICONS = [
  'Briefcase', 'Code', 'Code2', 'Globe', 'Layout', 'Smartphone',
  'Database', 'Server', 'ShoppingCart', 'Settings', 'Layers', 'PenTool',
  'Palette', 'Zap', 'Shield', 'LifeBuoy', 'Search', 'BarChart3',
];

const emptyService = () => ({
  title: '', title_ar: '', description: '', description_ar: '',
  deliverables: [{ text: '', text_ar: '' }],
  icon: 'Briefcase', published: false,
});

const blankToNull = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** Form state -> database row (trimmed, empty Arabic stored as NULL). */
export function serviceRow(form) {
  return {
    title: form.title.trim(),
    title_ar: blankToNull(form.title_ar),
    description: blankToNull(form.description),
    description_ar: blankToNull(form.description_ar),
    deliverables: (form.deliverables || [])
      .filter((d) => (d.text || '').trim() || (d.text_ar || '').trim())
      .map((d) => ({ text: (d.text || '').trim(), text_ar: (d.text_ar || '').trim() })),
    icon: form.icon || 'Briefcase',
    published: Boolean(form.published),
  };
}

const nextOrder = (rows) => rows.reduce((max, row) => Math.max(max, row.order_index ?? 0), -1) + 1;

const ServicesManager = () => {
  const { success, warning, error: showError } = useToast();
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [missingTable, setMissingTable] = useState(false);
  const [serviceForm, setServiceForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const s = await fetchAllServices();
    setServices(s.success ? s.data : []);
    setMissingTable(Boolean(s.missingTable));
    if (!s.success) showError(s.error || 'Could not load services');
    setLoading(false);
  }, [showError]);

  useEffect(() => { load(); }, [load]);

  const afterWrite = (result, okMessage, missing = []) => {
    if (!result.success) {
      showError(result.error || 'Save failed');
      return false;
    }
    invalidatePublicServices();
    if (missing.length) {
      warning(`${okMessage} Arabic is missing for ${missing.length} field${missing.length === 1 ? '' : 's'}.`, 6000);
    } else {
      success(okMessage);
    }
    return true;
  };

  const saveService = async () => {
    if (saving || !serviceForm) return;
    if (!serviceForm.title.trim()) {
      setFormError('English title is required.');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      const row = serviceRow(serviceForm);
      const result = serviceForm.id
        ? await updateRow('services', serviceForm.id, row)
        : await createRow('services', { ...row, order_index: nextOrder(services) });
      if (afterWrite(result, serviceForm.id ? 'Service updated.' : 'Service added.', missingArabic(row, SERVICE_SPEC))) {
        setServiceForm(null);
        load();
      }
    } finally {
      setSaving(false);
    }
  };

  const editService = (service) => setServiceForm({
    ...emptyService(),
    ...service,
    title_ar: service.title_ar || '',
    description: service.description || '',
    description_ar: service.description_ar || '',
    deliverables: Array.isArray(service.deliverables) && service.deliverables.length
      ? service.deliverables.map((d) => ({ text: d.text || '', text_ar: d.text_ar || '' }))
      : [{ text: '', text_ar: '' }],
  });

  const setDeliverable = (index, field, value) => setServiceForm((prev) => ({
    ...prev,
    deliverables: prev.deliverables.map((d, i) => (i === index ? { ...d, [field]: value } : d)),
  }));

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const result = await deleteRow(deleteTarget.table, deleteTarget.row.id);
    setDeleting(false);
    if (afterWrite(result, 'Deleted.')) {
      setDeleteTarget(null);
      load();
    }
  };

  const move = async (table, rows, index, step) => {
    if (busyAction) return;
    const other = index + step;
    if (other < 0 || other >= rows.length) return;
    setBusyAction(true);
    try {
      const ordered = [...rows];
      [ordered[index], ordered[other]] = [ordered[other], ordered[index]];
      const results = await Promise.all(
        ordered.map((row, position) => (row.order_index === position ? { success: true } : updateRow(table, row.id, { order_index: position })))
      );
      const failed = results.find((r) => !r.success);
      if (failed) showError(failed.error || 'Could not reorder');
      invalidatePublicServices();
      await load();
    } finally {
      setBusyAction(false);
    }
  };

  const togglePublished = async (table, row) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const result = await updateRow(table, row.id, { published: !row.published });
      if (afterWrite(result, row.published ? 'Hidden from the site.' : 'Published.')) await load();
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div>
      <SectionHeader
        title="Services"
        placement="/#services"
        placementLabel="HOME · SERVICES"
        right={
          <button
            type="button"
            onClick={() => {
              setFormError('');
              setServiceForm(emptyService());
            }}
            disabled={missingTable}
            className="a-btn a-btn-primary"
          >
            <Icon name="Plus" size={14} />
            <span>Add Service</span>
          </button>
        }
      />

      <p className="text-sm mb-4">
        Published services appear in the homepage <code>#services</code> section.
      </p>

      {missingTable && (
        <div
          className="mb-6 p-4 border text-sm"
          style={{ borderColor: 'var(--a-warn)', color: 'var(--a-warn)', background: 'var(--card)' }}
          role="status"
          data-missing-table
        >
          Apply <code>supabase/migrations/009_services_faq.sql</code> before adding services.
        </div>
      )}

      {loading ? (
        <div className="py-16 text-center">
          <p className="a-mono">Loading services…</p>
        </div>
      ) : (
        services.length === 0 ? (
          <AdminEmpty
            title="NO SERVICES YET"
            description="Add an offering. Published services appear on the homepage."
            actionLabel={missingTable ? undefined : 'Add Service'}
            onAction={missingTable ? undefined : () => setServiceForm(emptyService())}
          />
        ) : (
          <div className="a-list" data-services-list>
            {services.map((service, index) => {
              const missing = missingArabic(service, SERVICE_SPEC);
              return (
                <div key={service.id} className="a-row">
                  <span className="a-row-idx">{String(index + 1).padStart(2, '0')}</span>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="font-semibold text-base" style={{ color: 'var(--ink)' }}>
                        {service.title}
                      </h2>
                      <StatusMark tone={service.published ? 'live' : 'muted'} label={service.published ? 'Published' : 'Hidden'} />
                      {missing.length > 0 && <ArabicMissingBadge />}
                    </div>
                    {service.title_ar && service.title_ar !== service.title && (
                      <p dir="auto" lang="ar" className="text-sm mt-0.5">{service.title_ar}</p>
                    )}
                    <p className="a-mono mt-1">
                      {(service.deliverables || []).length} deliverable{(service.deliverables || []).length === 1 ? '' : 's'}
                    </p>
                  </div>

                  <div className="a-row-actions flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => togglePublished('services', service)}
                      className="a-btn a-btn-secondary !px-3 !py-1.5"
                    >
                      {service.published ? 'Hide' : 'Publish'}
                    </button>
                    <button
                      type="button"
                      onClick={() => move('services', services, index, -1)}
                      disabled={busyAction || index === 0}
                      className="a-btn a-btn-ghost !p-1.5"
                      aria-label={`Move ${service.title} up`}
                    >
                      <Icon name="ChevronUp" size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => move('services', services, index, 1)}
                      disabled={busyAction || index === services.length - 1}
                      className="a-btn a-btn-ghost !p-1.5"
                      aria-label={`Move ${service.title} down`}
                    >
                      <Icon name="ChevronDown" size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => { setFormError(''); editService(service); }}
                      className="a-btn a-btn-ghost"
                      aria-label={`Edit ${service.title}`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ table: 'services', row: service, label: service.title })}
                      className="a-btn a-btn-danger !px-3 !py-1.5"
                      aria-label={`Delete ${service.title}`}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* Service Sheet */}
      <Sheet
        isOpen={Boolean(serviceForm)}
        closeDisabled={saving}
        onClose={() => { if (!saving) setServiceForm(null); }}
        wide
        title={serviceForm?.id ? 'Edit Service' : 'Add Service'}
        footer={
          <>
            <button type="button" disabled={saving} onClick={() => setServiceForm(null)} className="a-btn a-btn-secondary">Cancel</button>
            <button type="button" onClick={saveService} disabled={saving || !serviceForm?.title?.trim()} className="a-btn a-btn-primary">
              {saving ? 'Saving…' : serviceForm?.id ? 'Update Service' : 'Add Service'}
            </button>
          </>
        }
      >
        {serviceForm && (
          <div className="space-y-5" data-service-form>
            {formError && <p className="text-sm" style={{ color: 'var(--a-bad)' }} role="alert">{formError}</p>}

            <BilingualField
              label="Service Title"
              required
              maxLength={120}
              value={serviceForm.title}
              valueAr={serviceForm.title_ar}
              onChange={(v) => setServiceForm({ ...serviceForm, title: v })}
              onChangeAr={(v) => setServiceForm({ ...serviceForm, title_ar: v })}
              placeholder="e.g. Web application development"
              placeholderAr="مثال: تطوير تطبيقات الويب"
            />

            <BilingualField
              label="Description"
              multiline
              rows={4}
              maxLength={1000}
              value={serviceForm.description}
              valueAr={serviceForm.description_ar}
              onChange={(v) => setServiceForm({ ...serviceForm, description: v })}
              onChangeAr={(v) => setServiceForm({ ...serviceForm, description_ar: v })}
            />

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="a-label !mb-0">Deliverables</span>
                <button
                  type="button"
                  onClick={() => setServiceForm({ ...serviceForm, deliverables: [...serviceForm.deliverables, { text: '', text_ar: '' }] })}
                  className="a-btn a-btn-ghost !py-1"
                >
                  + Add deliverable
                </button>
              </div>
              <div className="space-y-3">
                {serviceForm.deliverables.map((item, index) => (
                  <div key={index} className="flex items-start gap-2">
                    <BilingualField
                      className="flex-1"
                      label={`Deliverable ${index + 1}`}
                      maxLength={160}
                      value={item.text}
                      valueAr={item.text_ar}
                      onChange={(v) => setDeliverable(index, 'text', v)}
                      onChangeAr={(v) => setDeliverable(index, 'text_ar', v)}
                    />
                    <button
                      type="button"
                      onClick={() => setServiceForm({ ...serviceForm, deliverables: serviceForm.deliverables.filter((_, i) => i !== index) })}
                      className="mt-7 a-btn a-btn-ghost !p-2"
                      style={{ color: 'var(--a-bad)' }}
                      aria-label={`Remove deliverable ${index + 1}`}
                    >
                      <Icon name="X" size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div>
                <label htmlFor="service-icon" className="a-label">Icon</label>
                <select
                  id="service-icon"
                  value={serviceForm.icon}
                  onChange={(e) => setServiceForm({ ...serviceForm, icon: e.target.value })}
                >
                  {ICONS.map((icon) => <option key={icon} value={icon}>{icon}</option>)}
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm cursor-pointer pb-2" style={{ color: 'var(--ink)' }}>
                <input
                  type="checkbox"
                  checked={serviceForm.published}
                  onChange={(e) => setServiceForm({ ...serviceForm, published: e.target.checked })}
                  className="h-4 w-4"
                />
                <span>Published (visible on the site)</span>
              </label>
            </div>
          </div>
        )}
      </Sheet>

      <ConfirmSheet
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete Entry"
        description={deleteTarget ? `Permanently delete "${deleteTarget.label}"? This cannot be undone.` : ''}
        confirmLabel="Delete"
        busy={deleting}
      />
    </div>
  );
};

export default ServicesManager;
