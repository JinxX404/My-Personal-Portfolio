import React from 'react';
import Icon from 'components/AppIcon';
import BilingualField from 'components/admin/BilingualField';

const CareerDataTab = ({ careerData, onChange, langMode = 'both' }) => {
  const timeline = careerData?.timeline || [];

  const addTimelineItem = () => {
    onChange({
      ...careerData,
      timeline: [
        ...timeline,
        {
          year: '',
          year_ar: '',
          kind: 'experience',
          title: '',
          title_ar: '',
          company: '',
          company_ar: '',
          description: '',
          description_ar: '',
        },
      ],
    });
  };

  const updateTimelineItem = (index, field, value) => {
    const updated = [...timeline];
    updated[index] = { ...updated[index], [field]: value };
    onChange({ ...careerData, timeline: updated });
  };

  const moveTimelineItem = (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= timeline.length) return;
    const updated = [...timeline];
    [updated[index], updated[target]] = [updated[target], updated[index]];
    onChange({ ...careerData, timeline: updated });
  };

  const removeTimelineItem = (index) => {
    onChange({ ...careerData, timeline: timeline.filter((_, i) => i !== index) });
  };

  return (
    <div className="a-panel">
      <div className="flex items-baseline justify-between gap-3 pb-3 border-b mb-6" style={{ borderColor: 'var(--line)' }}>
        <h2 className="a-cond text-lg">Career &amp; Timeline</h2>
        <span className="a-mono">{timeline.length} ENTRIES</span>
      </div>

      <div className="space-y-8">
        <div>
          <BilingualField
            mode={langMode}
            label="Work Philosophy"
            multiline
            rows={4}
            value={careerData?.philosophy}
            valueAr={careerData?.philosophy_ar}
            onChange={(value) => onChange({ ...careerData, philosophy: value })}
            onChangeAr={(value) => onChange({ ...careerData, philosophy_ar: value })}
            placeholder="Your engineering philosophy..."
            placeholderAr="فلسفتك في العمل..."
          />
        </div>

        <div className="pt-6 border-t" style={{ borderColor: 'var(--line)' }}>
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h3 className="a-cond text-base">Timeline</h3>
              <p className="text-xs mt-0.5">Experience and education milestones displayed on About.</p>
            </div>
            <button type="button" onClick={addTimelineItem} className="a-btn a-btn-secondary">
              <Icon name="Plus" size={14} />
              <span>Add Entry</span>
            </button>
          </div>

          {timeline.length === 0 ? (
            <p className="a-mono py-8 text-center">No timeline entries yet. Click &quot;Add Entry&quot; to start.</p>
          ) : (
            <div className="space-y-4">
              {timeline.map((item, index) => (
                <div
                  key={index}
                  className="p-4 border space-y-4"
                  style={{ borderColor: 'var(--line)', background: 'var(--bg)', borderRadius: '10px' }}
                >
                  <div className="flex items-center justify-between pb-3 border-b" style={{ borderColor: 'var(--line)' }}>
                    <span className="a-mono">Entry {String(index + 1).padStart(2, '0')}</span>
                    <span className="flex items-center gap-1">
                    <button type="button" onClick={() => moveTimelineItem(index, -1)} disabled={index === 0} className="a-btn a-btn-ghost !p-1" aria-label="Move timeline entry up"><Icon name="ChevronUp" size={14} /></button>
                    <button type="button" onClick={() => moveTimelineItem(index, 1)} disabled={index === timeline.length - 1} className="a-btn a-btn-ghost !p-1" aria-label="Move timeline entry down"><Icon name="ChevronDown" size={14} /></button>
                    <button
                      type="button"
                      onClick={() => removeTimelineItem(index)}
                      className="a-btn a-btn-ghost !p-1"
                      style={{ color: 'var(--a-bad)' }}
                      aria-label="Remove timeline item"
                    >
                      <Icon name="Trash2" size={14} />
                    </button>
                    </span>
                  </div>

                  <div>
                    <label className="a-label" htmlFor={`timeline-kind-${index}`}>Section</label>
                    <select
                      id={`timeline-kind-${index}`}
                      value={item.kind === 'education' ? 'education' : 'experience'}
                      onChange={(e) => updateTimelineItem(index, 'kind', e.target.value)}
                      className="max-w-xs"
                    >
                      <option value="experience">Experience</option>
                      <option value="education">Education</option>
                    </select>
                    <p className="text-xs mt-1">Education titles and schools stay in English on /ar.</p>
                  </div>

                  <BilingualField
                    mode={langMode}
                    label="Date Range"
                    value={item.year}
                    valueAr={item.year_ar}
                    onChange={(value) => updateTimelineItem(index, 'year', value)}
                    onChangeAr={(value) => updateTimelineItem(index, 'year_ar', value)}
                    placeholder="Mar 2026 to Present"
                    placeholderAr="من مارس 2026 حتى الآن"
                  />

                  <BilingualField
                    mode={langMode}
                    label="Title / Role"
                    value={item.title}
                    valueAr={item.title_ar}
                    onChange={(value) => updateTimelineItem(index, 'title', value)}
                    onChangeAr={(value) => updateTimelineItem(index, 'title_ar', value)}
                    placeholder="Freelance Full-Stack Developer"
                    placeholderAr="المسمى أو الشهادة"
                  />

                  <BilingualField
                    mode={langMode}
                    label="Company / Organization"
                    value={item.company}
                    valueAr={item.company_ar}
                    onChange={(value) => updateTimelineItem(index, 'company', value)}
                    onChangeAr={(value) => updateTimelineItem(index, 'company_ar', value)}
                    placeholder="Company or University"
                    placeholderAr="الجهة"
                  />

                  <BilingualField
                    mode={langMode}
                    label="Description"
                    multiline
                    rows={3}
                    value={item.description}
                    valueAr={item.description_ar}
                    onChange={(value) => updateTimelineItem(index, 'description', value)}
                    onChangeAr={(value) => updateTimelineItem(index, 'description_ar', value)}
                    placeholder="Scope, key deliverables, outcomes..."
                    placeholderAr="الوصف"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default CareerDataTab;
