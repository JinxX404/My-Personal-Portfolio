import React, { useState } from 'react';
import Icon from 'components/AppIcon';
import BilingualField from 'components/admin/BilingualField';
import { AdminSwitch } from 'components/admin/AdminPrimitives';

const CaseStudyContent = ({ formData, setFormData, langMode = 'both' }) => {
  const [testimonial, setTestimonial] = useState({ name: '', role: '', company: '', content: '', avatar: '' });

  const addTestimonial = () => {
    if (testimonial.name && testimonial.content) {
      const testimonials = formData?.testimonials || [];
      setFormData((prev) => ({
        ...prev,
        testimonials: [...testimonials, { ...testimonial, id: Date.now() }],
      }));
      setTestimonial({ name: '', role: '', company: '', content: '', avatar: '' });
    }
  };

  // By position: testimonials saved outside this editor may have no id.
  const updateTestimonial = (index, field, value) => {
    setFormData((prev) => ({
      ...prev,
      testimonials: (prev.testimonials || []).map((t, i) => (i === index ? { ...t, [field]: value } : t)),
    }));
  };

  const removeTestimonial = (index) => {
    setFormData((prev) => ({
      ...prev,
      testimonials: (prev.testimonials || []).filter((_, i) => i !== index),
    }));
  };

  const isCaseStudyEnabled = formData?.enableCaseStudy ?? false;

  return (
    <div className="a-panel">
      <div className="flex items-baseline justify-between gap-3 pb-3 border-b mb-4" style={{ borderColor: 'var(--line)' }}>
        <h2 className="a-cond text-lg">Case Study Write-Up</h2>
        <span className="a-mono">{isCaseStudyEnabled ? 'ENABLED' : 'OFF'}</span>
      </div>

      <AdminSwitch
        checked={isCaseStudyEnabled}
        onChange={(checked) => setFormData((prev) => ({ ...prev, enableCaseStudy: checked }))}
        label="Include Structured Case Study"
        description="Adds Problem, Solution, Results, and Client Testimonials to /projects/:id"
      />

      {isCaseStudyEnabled && (
        <div className="space-y-6 pt-6">
          <BilingualField
            mode={langMode}
            label="Problem Definition"
            multiline
            rows={6}
            value={formData?.problem}
            valueAr={formData?.problem_ar}
            onChange={(value) => setFormData((prev) => ({ ...prev, problem: value }))}
            onChangeAr={(value) => setFormData((prev) => ({ ...prev, problem_ar: value }))}
            placeholder="Describe the problem or challenge this project aimed to solve..."
            placeholderAr="ما المشكلة أو التحدي الذي يعالجه المشروع؟"
          />

          <BilingualField
            mode={langMode}
            label="Solution Approach"
            multiline
            rows={6}
            value={formData?.solution}
            valueAr={formData?.solution_ar}
            onChange={(value) => setFormData((prev) => ({ ...prev, solution: value }))}
            onChangeAr={(value) => setFormData((prev) => ({ ...prev, solution_ar: value }))}
            placeholder="Explain your approach, architecture decisions, and key implementations..."
            placeholderAr="كيف تم تصميم الحل وبناؤه؟"
          />

          <BilingualField
            mode={langMode}
            label="Results & Impact"
            multiline
            rows={6}
            value={formData?.results}
            valueAr={formData?.results_ar}
            onChange={(value) => setFormData((prev) => ({ ...prev, results: value }))}
            onChangeAr={(value) => setFormData((prev) => ({ ...prev, results_ar: value }))}
            placeholder="Document the measurable outcomes and impact..."
            placeholderAr="النتائج والأثر بالأرقام أو السياق..."
          />

          <div className="pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
            <label className="a-label mb-3">Client Testimonials</label>

            <div className="p-4 border mb-4" style={{ borderColor: 'var(--line)', background: 'var(--bg)', borderRadius: '10px' }}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
                <input
                  type="text"
                  value={testimonial.name}
                  onChange={(e) => setTestimonial((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="Client name"
                />
                <input
                  type="text"
                  value={testimonial.role}
                  onChange={(e) => setTestimonial((prev) => ({ ...prev, role: e.target.value }))}
                  placeholder="Role / Position"
                />
                <input
                  type="text"
                  value={testimonial.company}
                  onChange={(e) => setTestimonial((prev) => ({ ...prev, company: e.target.value }))}
                  placeholder="Company"
                />
                <input
                  type="url"
                  value={testimonial.avatar}
                  onChange={(e) => setTestimonial((prev) => ({ ...prev, avatar: e.target.value }))}
                  placeholder="Avatar URL (optional)"
                />
              </div>
              <textarea
                value={testimonial.content}
                onChange={(e) => setTestimonial((prev) => ({ ...prev, content: e.target.value }))}
                rows={3}
                className="mb-3"
                placeholder="Testimonial quote..."
              />
              <button type="button" onClick={addTestimonial} className="a-btn a-btn-secondary">
                Add Testimonial
              </button>
            </div>

            {formData?.testimonials?.length > 0 && (
              <div className="space-y-4">
                {formData.testimonials.map((item, index) => (
                  <div
                    key={item.id ?? `t-${index}`}
                    className="p-4 border"
                    style={{ borderColor: 'var(--line)', borderRadius: '10px' }}
                  >
                    <div className="flex justify-between items-start gap-3 mb-3 pb-3 border-b" style={{ borderColor: 'var(--line)' }}>
                      <div>
                        <p className="font-semibold text-sm" style={{ color: 'var(--ink)' }}>{item.name}</p>
                        <p className="text-xs">{item.role}{item.company && ` · ${item.company}`}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeTestimonial(index)}
                        className="a-btn a-btn-ghost !p-1"
                        aria-label="Remove testimonial"
                      >
                        <Icon name="Trash2" size={14} />
                      </button>
                    </div>

                    <div className="space-y-4">
                      <BilingualField
                        mode={langMode}
                        label="Quote"
                        multiline
                        rows={3}
                        value={item.content}
                        valueAr={item.content_ar}
                        onChange={(value) => updateTestimonial(index, 'content', value)}
                        onChangeAr={(value) => updateTestimonial(index, 'content_ar', value)}
                        placeholderAr="نص الشهادة بالعربية"
                      />
                      <BilingualField
                        mode={langMode}
                        label="Name"
                        value={item.name}
                        valueAr={item.name_ar}
                        onChange={(value) => updateTestimonial(index, 'name', value)}
                        onChangeAr={(value) => updateTestimonial(index, 'name_ar', value)}
                        placeholderAr="الاسم"
                      />
                      <BilingualField
                        mode={langMode}
                        label="Role"
                        value={item.role}
                        valueAr={item.role_ar}
                        onChange={(value) => updateTestimonial(index, 'role', value)}
                        onChangeAr={(value) => updateTestimonial(index, 'role_ar', value)}
                        placeholderAr="المسمى"
                      />
                      <BilingualField
                        mode={langMode}
                        label="Company"
                        value={item.company}
                        valueAr={item.company_ar}
                        onChange={(value) => updateTestimonial(index, 'company', value)}
                        onChangeAr={(value) => updateTestimonial(index, 'company_ar', value)}
                        placeholderAr="الشركة"
                      />
                      <label className="flex items-center gap-2 text-sm cursor-pointer pt-1" style={{ color: 'var(--ink)' }}>
                        <input
                          type="checkbox"
                          checked={item.featured === true}
                          onChange={(e) => updateTestimonial(index, 'featured', e.target.checked)}
                          className="h-4 w-4"
                          data-testimonial-featured
                        />
                        <span>Feature on Home page (published projects only)</span>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default CaseStudyContent;
