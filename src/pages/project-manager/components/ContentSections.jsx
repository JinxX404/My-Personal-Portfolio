import React from 'react';
import Icon from 'components/AppIcon';
import BilingualField from 'components/admin/BilingualField';
import { CASE_STUDY_SECTION_KINDS } from 'lib/styleD.mjs';

// English labels for the named case-study sections. The heading on the
// public page comes from the translations, so these are editor-only.
const KIND_LABELS = {
  problem: 'Problem',
  my_part: 'My part',
  result: 'Result',
  learned: 'Learned',
};

const ContentSections = ({ formData, setFormData, langMode = 'both' }) => {
  const sections = formData?.content_sections || [];
  const usedKinds = new Set(sections.map((section) => section?.kind).filter(Boolean));

  const handleAddSection = () => {
    const newSection = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      title: '',
      title_ar: '',
      content: '',
      content_ar: '',
    };
    setFormData((prev) => ({
      ...prev,
      content_sections: [...(prev.content_sections || []), newSection],
    }));
  };

  // One named section per kind: the heading is fixed and translated on the
  // public page, so only the body is edited, in English and Arabic.
  const handleAddKindSection = (kind) => {
    if (usedKinds.has(kind)) return;
    const newSection = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      kind,
      title: '',
      title_ar: '',
      content: '',
      content_ar: '',
    };
    setFormData((prev) => ({
      ...prev,
      content_sections: [...(prev.content_sections || []), newSection],
    }));
  };

  const handleUpdateSection = (id, field, value) => {
    setFormData((prev) => ({
      ...prev,
      content_sections: (prev.content_sections || []).map((section) =>
        section.id === id ? { ...section, [field]: value } : section
      ),
    }));
  };

  const handleDeleteSection = (id) => {
    setFormData((prev) => ({
      ...prev,
      content_sections: (prev.content_sections || []).filter((section) => section.id !== id),
    }));
  };

  const handleMoveSection = (id, direction) => {
    const currentSections = formData?.content_sections || [];
    const index = currentSections.findIndex((s) => s.id === id);
    if (index === -1) return;

    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= currentSections.length) return;

    const newSections = [...currentSections];
    [newSections[index], newSections[newIndex]] = [newSections[newIndex], newSections[index]];

    setFormData((prev) => ({ ...prev, content_sections: newSections }));
  };

  return (
    <div className="a-panel">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b mb-6" style={{ borderColor: 'var(--line)' }}>
        <div>
          <h2 className="a-cond text-lg">Custom Sections</h2>
          <p className="text-xs mt-0.5">Optional narrative blocks rendered in order on the project page.</p>
        </div>
        <button type="button" onClick={handleAddSection} className="a-btn a-btn-secondary">
          <Icon name="Plus" size={14} />
          <span>Add Section</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-6">
        <span className="a-mono">Case study structure:</span>
        {CASE_STUDY_SECTION_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => handleAddKindSection(kind)}
            disabled={usedKinds.has(kind)}
            className="a-btn a-btn-ghost"
            title={usedKinds.has(kind) ? `${KIND_LABELS[kind]} is already added` : `Add a ${KIND_LABELS[kind]} section`}
          >
            <Icon name="Plus" size={14} />
            <span>{KIND_LABELS[kind]}</span>
          </button>
        ))}
        <span className="text-xs">Each renders only when filled, with a fixed heading in English and Arabic.</span>
      </div>

      {sections.length === 0 ? (
        <div className="text-center py-10 border border-dashed" style={{ borderColor: 'var(--line)', borderRadius: '10px' }}>
          <p className="a-mono mb-3">No custom sections yet</p>
          <button type="button" onClick={handleAddSection} className="a-btn a-btn-secondary">
            Add First Section
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {sections.map((section, index) => (
            <div
              key={section.id}
              className="p-4 border"
              style={{ borderColor: 'var(--line)', background: 'var(--bg)', borderRadius: '10px' }}
            >
              <div className="flex items-center justify-between pb-3 mb-4 border-b" style={{ borderColor: 'var(--line)' }}>
                <span className="a-mono">
                  {section.kind ? KIND_LABELS[section.kind] : `Section ${String(index + 1).padStart(2, '0')}`}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleMoveSection(section.id, 'up')}
                    disabled={index === 0}
                    className="a-btn a-btn-ghost !p-1.5"
                    title="Move up"
                    aria-label="Move section up"
                  >
                    <Icon name="ChevronUp" size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveSection(section.id, 'down')}
                    disabled={index === sections.length - 1}
                    className="a-btn a-btn-ghost !p-1.5"
                    title="Move down"
                    aria-label="Move section down"
                  >
                    <Icon name="ChevronDown" size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSection(section.id)}
                    className="a-btn a-btn-ghost !p-1.5"
                    style={{ color: 'var(--a-bad)' }}
                    title="Delete section"
                    aria-label="Delete section"
                  >
                    <Icon name="Trash2" size={14} />
                  </button>
                </div>
              </div>

              <div className="space-y-4">
                {section.kind ? (
                  <p className="text-xs">Fixed heading on the project page ({KIND_LABELS[section.kind]}), translated into Arabic automatically. Fill in the text below; leave it empty and the section does not show.</p>
                ) : (
                  <BilingualField
                    mode={langMode}
                    label="Section Title"
                    value={section.title}
                    valueAr={section.title_ar}
                    onChange={(value) => handleUpdateSection(section.id, 'title', value)}
                    onChangeAr={(value) => handleUpdateSection(section.id, 'title_ar', value)}
                    placeholder="e.g., Architecture Overview"
                    placeholderAr="مثال: البنية المعمارية"
                    maxLength={100}
                  />
                )}
                <BilingualField
                  mode={langMode}
                  label="Content"
                  multiline
                  rows={5}
                  value={section.content}
                  valueAr={section.content_ar}
                  onChange={(value) => handleUpdateSection(section.id, 'content', value)}
                  onChangeAr={(value) => handleUpdateSection(section.id, 'content_ar', value)}
                  placeholder="Write section copy..."
                  placeholderAr="محتوى القسم بالعربية..."
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ContentSections;
