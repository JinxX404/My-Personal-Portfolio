import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { FAQ_SPEC, missingArabic, SERVICE_SPEC } from '../../../i18n/content.mjs';
import { SHOW_SERVICES_AND_CONTACT_ROUTES } from '../../../i18n/paths.mjs';
import { formatServicePrice } from 'lib/services.mjs';
import { createRow, deleteRow, fetchAllFaqs, fetchAllServices, updateRow } from 'services/servicesService';
import { invalidatePublicServices } from 'hooks/usePublicServices';

const ICONS = [
  'Briefcase', 'Code', 'Code2', 'Globe', 'Layout', 'Smartphone',
  'Database', 'Server', 'ShoppingCart', 'Settings', 'Layers', 'PenTool',
  'Palette', 'Zap', 'Shield', 'LifeBuoy', 'Search', 'BarChart3',
];

const emptyService = () => ({
  title: '', title_ar: '', description: '', description_ar: '',
  deliverables: [{ text: '', text_ar: '' }],
  price_from: '', currency: 'EGP', price_note: '', price_note_ar: '',
  icon: 'Briefcase', published: false,
});
const emptyFaq = () => ({ question: '', question_ar: '', answer: '', answer_ar: '', published: false });

const blankToNull = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** Form state -> database row (trimmed, empty Arabic stored as NULL). */
export function serviceRow(form) {
  const price = form.price_from === '' || form.price_from === null || form.price_from === undefined ? null : Number(form.price_from);
  return {
    title: form.title.trim(),
    title_ar: blankToNull(form.title_ar),
    description: blankToNull(form.description),
    description_ar: blankToNull(form.description_ar),
    deliverables: (form.deliverables || [])
      .filter((d) => (d.text || '').trim() || (d.text_ar || '').trim())
      .map((d) => ({ text: (d.text || '').trim(), text_ar: (d.text_ar || '').trim() })),
    price_from: Number.isFinite(price) && price >= 0 ? price : null,
    currency: form.currency === 'USD' ? 'USD' : 'EGP',
    price_note: price === null ? null : blankToNull(form.price_note),
    price_note_ar: price === null ? null : blankToNull(form.price_note_ar),
    icon: form.icon || 'Briefcase',
    published: Boolean(form.published),
  };
}

const faqRow = (form) => ({
  question: form.question.trim(),
  question_ar: blankToNull(form.question_ar),
  answer: form.answer.trim(),
  answer_ar: blankToNull(form.answer_ar),
  published: Boolean(form.published),
});

const nextOrder = (rows) => rows.reduce((max, row) => Math.max(max, row.order_index ?? 0), -1) + 1;

const ServicesManager = () => {
  const { success, warning, error: showError } = useToast();
  const [tab, setTab] = useState('services');
  const [services, setServices] = useState([]);
  const [faqs, setFaqs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [missingTable, setMissingTable] = useState(false);
  const [serviceForm, setServiceForm] = useState(null);
  const [faqForm, setFaqForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [s, f] = await Promise.all([fetchAllServices(), fetchAllFaqs()]);
    setServices(s.success ? s.data : []);
    setFaqs(f.success ? f.data : []);
    setMissingTable(Boolean(s.missingTable || f.missingTable));
    if (!s.success || !f.success) showError(s.error || f.error || 'Could not load services');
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
    if (!serviceForm.title.trim()) {
      setFormError('English title is required.');
      return;
    }
    if (serviceForm.price_from !== '' && !(Number(serviceForm.price_from) >= 0)) {
      setFormError('Price must be a positive number, or empty for "Contact for a quote".');
      return;
    }
    setFormError('');
    setSaving(true);
    const row = serviceRow(serviceForm);
    const result = serviceForm.id
      ? await updateRow('services', serviceForm.id, row)
      : await createRow('services', { ...row, order_index: nextOrder(services) });
    setSaving(false);
    if (afterWrite(result, serviceForm.id ? 'Service updated.' : 'Service added.', missingArabic(row, SERVICE_SPEC))) {
      setServiceForm(null);
      load();
    }
  };

  const editService = (service) => setServiceForm({
    ...emptyService(),
    ...service,
    title_ar: service.title_ar || '',
    description: service.description || '',
    description_ar: service.description_ar || '',
    price_from: service.price_from ?? '',
    price_note: service.price_note || '',
    price_note_ar: service.price_note_ar || '',
    deliverables: Array.isArray(service.deliverables) && service.deliverables.length
      ? service.deliverables.map((d) => ({ text: d.text || '', text_ar: d.text_ar || '' }))
      : [{ text: '', text_ar: '' }],
  });

  const setDeliverable = (index, field, value) => setServiceForm((prev) => ({
    ...prev,
    deliverables: prev.deliverables.map((d, i) => (i === index ? { ...d, [field]: value } : d)),
  }));

  const saveFaq = async () => {
    if (!faqForm.question.trim() || !faqForm.answer.trim()) {
      setFormError('English question and answer are required.');
      return;
    }
    setFormError('');
    setSaving(true);
    const row = faqRow(faqForm);
    const result = faqForm.id
      ? await updateRow('faqs', faqForm.id, row)
      : await createRow('faqs', { ...row, order_index: nextOrder(faqs) });
    setSaving(false);
    if (afterWrite(result, faqForm.id ? 'Question updated.' : 'Question added.', missingArabic(row, FAQ_SPEC))) {
      setFaqForm(null);
      load();
    }
  };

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
    const other = index + step;
    if (other < 0 || other >= rows.length) return;
    const ordered = [...rows];
    [ordered[index], ordered[other]] = [ordered[other], ordered[index]];
    const results = await Promise.all(
      ordered.map((row, position) => (row.order_index === position ? { success: true } : updateRow(table, row.id, { order_index: position })))
    );
    const failed = results.find((r) => !r.success);
    if (failed) showError(failed.error || 'Could not reorder');
    invalidatePublicServices();
    load();
  };

  const togglePublished = async (table, row) => {
    const result = await updateRow(table, row.id, { published: !row.published });
    if (afterWrite(result, row.published ? 'Hidden from the site.' : 'Published.')) load();
  };

  const serviceMissing = useMemo(() => services.reduce((n, s) => n + missingArabic(s, SERVICE_SPEC).length, 0), [services]);
  const faqMissing = useMemo(() => faqs.reduce((n, f) => n + missingArabic(f, FAQ_SPEC).length, 0), [faqs]);

  return (
    <div>
      <SectionHeader
        num="04"
        title="Services & FAQ"
        placement={SHOW_SERVICES_AND_CONTACT_ROUTES ? '/services' : '/#services'}
        placementLabel={SHOW_SERVICES_AND_CONTACT_ROUTES ? 'SERVICES PAGE' : 'HOME · SERVICES'}
        right={
          <button
            type="button"
            onClick={() => {
              setFormError('');
              tab === 'services' ? setServiceForm(emptyService()) : setFaqForm(emptyFaq());
            }}
            disabled={missingTable}
            className="a-btn a-btn-primary"
          >
            <Icon name="Plus" size={14} />
            <span>{tab === 'services' ? 'Add Service' : 'Add Question'}</span>
          </button>
        }
      />

      <p className="text-sm mb-4">
        {SHOW_SERVICES_AND_CONTACT_ROUTES
          ? <>Public <code>/services</code> and its menu link stay hidden until at least one service is published.</>
          : <>Published services appear in the homepage <code>#services</code> section. (The standalone <code>/services</code> page is currently hidden.)</>}
      </p>

      {missingTable && (
        <div
          className="mb-6 p-4 border text-sm"
          style={{ borderColor: 'var(--a-warn)', color: 'var(--a-warn)', background: 'var(--card)' }}
          role="status"
          data-missing-table
        >
          Apply <code>supabase/migrations/009_services_faq.sql</code> before adding services or FAQs.
        </div>
      )}

      <div className="a-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'services'}
          aria-pressed={tab === 'services'}
          onClick={() => setTab('services')}
          className={`a-tab ${tab === 'services' ? 'is-active' : ''}`}
        >
          <span>Services</span>
          <span className="a-mono">({services.length})</span>
          {serviceMissing > 0 && (
            <span className="a-mono" style={{ color: 'var(--a-warn)' }}>AR {serviceMissing}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'faq'}
          aria-pressed={tab === 'faq'}
          onClick={() => setTab('faq')}
          className={`a-tab ${tab === 'faq' ? 'is-active' : ''}`}
        >
          <span>FAQ</span>
          <span className="a-mono">({faqs.length})</span>
          {faqMissing > 0 && (
            <span className="a-mono" style={{ color: 'var(--a-warn)' }}>AR {faqMissing}</span>
          )}
        </button>
      </div>

      {loading ? (
        <div className="py-16 text-center">
          <p className="a-mono">Loading services…</p>
        </div>
      ) : tab === 'services' ? (
        services.length === 0 ? (
          <AdminEmpty
            title="NO SERVICES YET"
            description="Add offerings shown on /services. Prices are optional (empty displays 'Contact for a quote')."
            actionLabel={missingTable ? undefined : 'Add Service'}
            onAction={missingTable ? undefined : () => setServiceForm(emptyService())}
          />
        ) : (
          <div className="a-list" data-services-list>
            {services.map((service, index) => {
              const missing = missingArabic(service, SERVICE_SPEC);
              const price = formatServicePrice(service, 'en');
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
                    {service.title_ar && (
                      <p dir="rtl" lang="ar" className="text-sm mt-0.5">{service.title_ar}</p>
                    )}
                    <p className="a-mono mt-1">
                      {price ? `From ${price}${service.price_note ? ` · ${service.price_note}` : ''}` : 'Contact for a quote'}
                      {' · '}
                      {(service.deliverables || []).length} deliverable{(service.deliverables || []).length === 1 ? '' : 's'}
                    </p>
                  </div>

                  <div className="a-row-actions flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => togglePublished('services', service)}
                      className="a-btn a-btn-secondary !px-3 !py-1.5"
                    >
                      {service.published ? 'Hide' : 'Publish'}
                    </button>
                    <button
                      type="button"
                      onClick={() => move('services', services, index, -1)}
                      disabled={index === 0}
                      className="a-btn a-btn-ghost !p-1.5"
                      aria-label={`Move ${service.title} up`}
                    >
                      <Icon name="ChevronUp" size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => move('services', services, index, 1)}
                      disabled={index === services.length - 1}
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
      ) : faqs.length === 0 ? (
        <AdminEmpty
          title="NO QUESTIONS YET"
          description="Common questions answered once, shown below Services."
          actionLabel={missingTable ? undefined : 'Add Question'}
          onAction={missingTable ? undefined : () => setFaqForm(emptyFaq())}
        />
      ) : (
        <div className="a-list" data-faq-list>
          {faqs.map((faq, index) => (
            <div key={faq.id} className="a-row">
              <span className="a-row-idx">{String(index + 1).padStart(2, '0')}</span>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="font-semibold text-base" style={{ color: 'var(--ink)' }}>
                    {faq.question}
                  </h2>
                  <StatusMark tone={faq.published ? 'live' : 'muted'} label={faq.published ? 'Published' : 'Hidden'} />
                  {missingArabic(faq, FAQ_SPEC).length > 0 && <ArabicMissingBadge />}
                </div>
                {faq.question_ar && (
                  <p dir="rtl" lang="ar" className="text-sm mt-0.5">{faq.question_ar}</p>
                )}
                <p className="text-xs mt-1 line-clamp-2">{faq.answer}</p>
              </div>

              <div className="a-row-actions flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => togglePublished('faqs', faq)}
                  className="a-btn a-btn-secondary !px-3 !py-1.5"
                >
                  {faq.published ? 'Hide' : 'Publish'}
                </button>
                <button
                  type="button"
                  onClick={() => move('faqs', faqs, index, -1)}
                  disabled={index === 0}
                  className="a-btn a-btn-ghost !p-1.5"
                  aria-label={`Move ${faq.question} up`}
                >
                  <Icon name="ChevronUp" size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => move('faqs', faqs, index, 1)}
                  disabled={index === faqs.length - 1}
                  className="a-btn a-btn-ghost !p-1.5"
                  aria-label={`Move ${faq.question} down`}
                >
                  <Icon name="ChevronDown" size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormError('');
                    setFaqForm({ ...emptyFaq(), ...faq, question_ar: faq.question_ar || '', answer_ar: faq.answer_ar || '' });
                  }}
                  className="a-btn a-btn-ghost"
                  aria-label={`Edit ${faq.question}`}
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget({ table: 'faqs', row: faq, label: faq.question })}
                  className="a-btn a-btn-danger !px-3 !py-1.5"
                  aria-label={`Delete ${faq.question}`}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Service Sheet */}
      <Sheet
        isOpen={Boolean(serviceForm)}
        onClose={() => setServiceForm(null)}
        wide
        title={serviceForm?.id ? 'Edit Service' : 'Add Service'}
        footer={
          <>
            <button type="button" onClick={() => setServiceForm(null)} className="a-btn a-btn-secondary">Cancel</button>
            <button type="button" onClick={saveService} disabled={saving} className="a-btn a-btn-primary">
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="service-price" className="a-label">
                  Starting Price <span className="opacity-70">(optional)</span>
                </label>
                <input
                  id="service-price"
                  type="number"
                  min="0"
                  step="1"
                  inputMode="decimal"
                  dir="ltr"
                  value={serviceForm.price_from}
                  onChange={(e) => setServiceForm({ ...serviceForm, price_from: e.target.value })}
                  placeholder="Empty = Contact for a quote"
                />
              </div>
              <div>
                <label htmlFor="service-currency" className="a-label">Currency</label>
                <select
                  id="service-currency"
                  value={serviceForm.currency}
                  onChange={(e) => setServiceForm({ ...serviceForm, currency: e.target.value })}
                >
                  <option value="EGP">EGP</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </div>

            {serviceForm.price_from !== '' && (
              <BilingualField
                label="Price Note"
                hint="e.g. per page, per month"
                maxLength={120}
                value={serviceForm.price_note}
                valueAr={serviceForm.price_note_ar}
                onChange={(v) => setServiceForm({ ...serviceForm, price_note: v })}
                onChangeAr={(v) => setServiceForm({ ...serviceForm, price_note_ar: v })}
              />
            )}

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

      {/* FAQ Sheet */}
      <Sheet
        isOpen={Boolean(faqForm)}
        onClose={() => setFaqForm(null)}
        wide
        title={faqForm?.id ? 'Edit Question' : 'Add Question'}
        footer={
          <>
            <button type="button" onClick={() => setFaqForm(null)} className="a-btn a-btn-secondary">Cancel</button>
            <button type="button" onClick={saveFaq} disabled={saving} className="a-btn a-btn-primary">
              {saving ? 'Saving…' : faqForm?.id ? 'Update Question' : 'Add Question'}
            </button>
          </>
        }
      >
        {faqForm && (
          <div className="space-y-5" data-faq-form>
            {formError && <p className="text-sm" style={{ color: 'var(--a-bad)' }} role="alert">{formError}</p>}

            <BilingualField
              label="Question"
              required
              maxLength={300}
              value={faqForm.question}
              valueAr={faqForm.question_ar}
              onChange={(v) => setFaqForm({ ...faqForm, question: v })}
              onChangeAr={(v) => setFaqForm({ ...faqForm, question_ar: v })}
            />
            <BilingualField
              label="Answer"
              required
              multiline
              rows={6}
              maxLength={3000}
              value={faqForm.answer}
              valueAr={faqForm.answer_ar}
              onChange={(v) => setFaqForm({ ...faqForm, answer: v })}
              onChangeAr={(v) => setFaqForm({ ...faqForm, answer_ar: v })}
            />
            <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: 'var(--ink)' }}>
              <input
                type="checkbox"
                checked={faqForm.published}
                onChange={(e) => setFaqForm({ ...faqForm, published: e.target.checked })}
                className="h-4 w-4"
              />
              <span>Published (visible on the site)</span>
            </label>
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
