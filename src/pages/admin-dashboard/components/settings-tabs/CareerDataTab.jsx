import React from 'react';
import Icon from 'components/AppIcon';
import BilingualField from 'components/admin/BilingualField';

const CareerDataTab = ({ careerData, onChange }) => {
  const timeline = careerData?.timeline || [];

  const addTimelineItem = () => {
    onChange({
      ...careerData,
      timeline: [...timeline, { year: '', year_ar: '', kind: 'experience', title: '', title_ar: '', company: '', company_ar: '', description: '', description_ar: '' }]
    });
  };

  const updateTimelineItem = (index, field, value) => {
    const updated = [...timeline];
    updated[index] = { ...updated[index], [field]: value };
    onChange({ ...careerData, timeline: updated });
  };

  const removeTimelineItem = (index) => {
    onChange({ ...careerData, timeline: timeline.filter((_, i) => i !== index) });
  };

  return (
    <div className="space-y-8">
      {/* Philosophy */}
      <div>
        <h3 className="text-lg font-semibold text-primary-800 dark:text-primary-200 mb-4">Philosophy</h3>
        <div className="space-y-4">
          <BilingualField
            label="Philosophy"
            multiline
            rows={4}
            value={careerData?.philosophy}
            valueAr={careerData?.philosophy_ar}
            onChange={(value) => onChange({ ...careerData, philosophy: value })}
            onChangeAr={(value) => onChange({ ...careerData, philosophy_ar: value })}
            placeholder="Your professional philosophy..."
            placeholderAr="فلسفتك في العمل"
          />
        </div>
      </div>

      {/* Timeline */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-primary-800 dark:text-primary-200">Timeline</h3>
          <button onClick={addTimelineItem} className="text-sm text-accent hover:text-accent-700 flex items-center gap-1 dark:text-accent-text dark:hover:text-accent-text">
            <Icon name="Plus" size={16} /> Add Item
          </button>
        </div>
        <div className="space-y-4">
          {timeline.map((item, index) => (
            <div key={index} className="bg-primary-50 dark:bg-primary-900/20 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-primary-700 dark:text-primary-300">Item #{index + 1}</span>
                <button onClick={() => removeTimelineItem(index)} className="text-error-500 hover:text-error-700" aria-label="Remove timeline item">
                  <Icon name="Trash2" size={16} />
                </button>
              </div>
              <div>
                <label className="mb-2 block text-sm font-semibold text-text-secondary dark:text-text-secondary">Section</label>
                <select
                  value={item.kind === 'education' ? 'education' : 'experience'}
                  onChange={(e) => updateTimelineItem(index, 'kind', e.target.value)}
                  className="px-3 py-2 border border-primary-200 dark:border-primary-700 rounded-lg text-sm dark:bg-background dark:text-primary-200"
                >
                  <option value="experience">Experience</option>
                  <option value="education">Education</option>
                </select>
                <p className="mt-1 text-xs text-secondary-500 dark:text-muted">Education titles and schools stay in English on the Arabic site.</p>
              </div>
              <BilingualField
                label="Date line"
                value={item.year}
                valueAr={item.year_ar}
                onChange={(value) => updateTimelineItem(index, 'year', value)}
                onChangeAr={(value) => updateTimelineItem(index, 'year_ar', value)}
                placeholder="March 2026 to now"
                placeholderAr="من مارس 2026 حتى الآن"
              />
              <BilingualField
                label="Title"
                value={item.title}
                valueAr={item.title_ar}
                onChange={(value) => updateTimelineItem(index, 'title', value)}
                onChangeAr={(value) => updateTimelineItem(index, 'title_ar', value)}
                placeholder="Title"
                placeholderAr="المسمى أو الشهادة"
              />
              <BilingualField
                label="Company / Organization"
                value={item.company}
                valueAr={item.company_ar}
                onChange={(value) => updateTimelineItem(index, 'company', value)}
                onChangeAr={(value) => updateTimelineItem(index, 'company_ar', value)}
                placeholder="Company / Organization"
                placeholderAr="الجهة"
              />
              <BilingualField
                label="Description"
                multiline
                rows={3}
                value={item.description}
                valueAr={item.description_ar}
                onChange={(value) => updateTimelineItem(index, 'description', value)}
                onChangeAr={(value) => updateTimelineItem(index, 'description_ar', value)}
                placeholder="Description"
                placeholderAr="الوصف"
              />
            </div>
          ))}
          {timeline.length === 0 && (
            <p className="text-sm text-secondary-500 text-center py-4 dark:text-muted">No timeline items yet. Click "Add Item" to start.</p>
          )}
        </div>
      </div>
    </div>
  );
};

export default CareerDataTab;
