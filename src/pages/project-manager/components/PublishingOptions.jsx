import React from 'react';
import BilingualField from 'components/admin/BilingualField';
import { PlacementLink } from 'components/admin/AdminPrimitives';

const WORKFLOW_STAGES = [
  { id: 'draft', label: 'Draft', hint: 'Saved in admin only' },
  { id: 'in_progress', label: 'In Progress', hint: 'Listed as in progress' },
  { id: 'published', label: 'Published', hint: 'Live on portfolio' },
];

const VISIBILITY_OPTIONS = [
  { value: 'public', label: 'Public', description: 'Visible on the live portfolio' },
  { value: 'private', label: 'Private', description: 'Hidden from public visitors' },
];

const CATEGORIES = [
  'Web Development', 'Mobile App', 'UI/UX Design', 'Backend Development',
  'E-commerce', 'API Development', 'DevOps', 'Database Design', 'Other',
];

const TAGS = [
  'React', 'JavaScript', 'TypeScript', 'Node.js', 'Python', 'Design System',
  'Responsive', 'API', 'Database', 'Cloud', 'Mobile', 'Performance', 'Security',
];

const PublishingOptions = ({ formData, setFormData, langMode = 'both' }) => {
  const handlePublishingStatusChange = (status) => {
    setFormData((prev) => ({ ...prev, publishingStatus: status }));
  };

  const toggleTag = (tag) => {
    const currentTags = formData?.tags || [];
    const updatedTags = currentTags.includes(tag)
      ? currentTags.filter((t) => t !== tag)
      : [...currentTags, tag];
    setFormData((prev) => ({ ...prev, tags: updatedTags }));
  };

  return (
    <div className="a-panel">
      <div className="flex flex-wrap items-baseline justify-between gap-3 pb-3 border-b mb-6" style={{ borderColor: 'var(--line)' }}>
        <div className="flex items-baseline gap-3">
          <h2 className="a-cond text-lg">Placement &amp; SEO</h2>
          <PlacementLink to="/#work" label="HOME · #WORK" />
        </div>
        <span className="a-mono">VISIBILITY &amp; INDEXING</span>
      </div>

      <div className="space-y-6">
        {/* Workflow Status */}
        <div>
          <label className="a-label mb-2">Workflow Status</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {WORKFLOW_STAGES.map((stage) => {
              const isSelected = formData?.publishingStatus === stage.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => handlePublishingStatusChange(stage.id)}
                  className="p-3 border text-start transition-colors"
                  style={{
                    borderRadius: '10px',
                    borderColor: isSelected ? 'var(--acc)' : 'var(--line)',
                    background: isSelected ? 'var(--bg)' : 'transparent',
                  }}
                >
                  <div className="font-semibold text-sm" style={{ color: 'var(--ink)' }}>{stage.label}</div>
                  <div className="a-mono mt-1">{stage.hint}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Visibility + Category */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
          <div>
            <label className="a-label mb-2">Visibility</label>
            <div className="space-y-2">
              {VISIBILITY_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  className="flex items-start gap-3 p-3 border cursor-pointer"
                  style={{
                    borderRadius: '10px',
                    borderColor: formData?.visibility === option.value ? 'var(--ink)' : 'var(--line)',
                  }}
                >
                  <input
                    type="radio"
                    name="visibility"
                    value={option.value}
                    checked={formData?.visibility === option.value}
                    onChange={(e) => setFormData((prev) => ({ ...prev, visibility: e.target.value }))}
                    className="mt-1"
                  />
                  <div>
                    <div className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>{option.label}</div>
                    <div className="text-xs">{option.description}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="a-label" htmlFor="project-category">
              Category <span style={{ color: 'var(--acc)' }}>*</span>
            </label>
            <select
              id="project-category"
              value={formData?.category || ''}
              onChange={(e) => setFormData((prev) => ({ ...prev, category: e.target.value }))}
            >
              <option value="">Select category…</option>
              {formData?.category && !CATEGORIES.includes(formData.category) && (
                <option value={formData.category}>{formData.category} (current)</option>
              )}
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
            <p className="text-xs mt-2">
              Used on generated share images. Public /projects filters use Project Type in Identity.
            </p>
          </div>
        </div>

        {/* Featured + Home Placement */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
          <div>
            <label className="a-label mb-2">Featured Highlight</label>
            <label className="flex items-center gap-3 p-3 border cursor-pointer" style={{ borderColor: 'var(--line)', borderRadius: '10px' }}>
              <input
                type="checkbox"
                checked={Boolean(formData?.featured)}
                onChange={(e) => setFormData((prev) => ({ ...prev, featured: e.target.checked }))}
              />
              <div>
                <div className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>Mark as featured</div>
                <div className="text-xs">Featured projects lead the Home list only when no homepage groups or saved order exist. Use Homepage Group to place this project explicitly.</div>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="a-label" htmlFor="home-placement">Homepage Group</label>
              <select
                id="home-placement"
                value={formData?.homePlacement || ''}
                onChange={(e) => setFormData((prev) => ({ ...prev, homePlacement: e.target.value }))}
              >
                <option value="">Automatic</option>
                <option value="list">Numbered list</option>
                <option value="strip">More projects strip</option>
              </select>
            </div>
            <div>
              <label className="a-label" htmlFor="home-order">Order</label>
              <input
                id="home-order"
                type="number"
                step="1"
                value={formData?.homeOrder ?? ''}
                onChange={(e) => setFormData((prev) => ({ ...prev, homeOrder: e.target.value }))}
                placeholder="1, 2, 3…"
              />
            </div>
          </div>
        </div>

        {/* Tags */}
        <div className="pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
          <label className="a-label mb-2">
            Tags <span className="opacity-70">(auto-translated on /ar)</span>
          </label>
          <div className="flex flex-wrap gap-2">
            {[...TAGS, ...(formData?.tags || []).filter((tag) => !TAGS.includes(tag))].map((tag) => {
              const isSelected = formData?.tags?.includes(tag) || false;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTag(tag)}
                  className="a-btn !px-3 !py-1.5 !rounded-full text-xs"
                  style={
                    isSelected
                      ? { background: 'var(--ink)', color: 'var(--bg)', borderColor: 'var(--ink)' }
                      : { background: 'transparent', color: 'var(--mute)', borderColor: 'var(--line)' }
                  }
                >
                  {tag} {isSelected ? '✓' : '+'}
                </button>
              );
            })}
          </div>
        </div>

        {/* SEO Meta */}
        <div className="pt-4 border-t space-y-4" style={{ borderColor: 'var(--line)' }}>
          <div className="flex items-baseline justify-between">
            <h3 className="a-cond text-base">Search Engine Metadata</h3>
            <span className="a-mono">META TAGS</span>
          </div>
          <BilingualField
            mode={langMode}
            label="Meta Title"
            value={formData?.metaTitle}
            valueAr={formData?.meta_title_ar}
            onChange={(value) => setFormData((prev) => ({ ...prev, metaTitle: value }))}
            onChangeAr={(value) => setFormData((prev) => ({ ...prev, meta_title_ar: value }))}
            placeholder="Title shown in search results"
            placeholderAr="عنوان مخصص لمحركات البحث"
            maxLength={70}
          />
          <BilingualField
            mode={langMode}
            label="Meta Description"
            multiline
            rows={3}
            value={formData?.metaDescription}
            valueAr={formData?.meta_description_ar}
            onChange={(value) => setFormData((prev) => ({ ...prev, metaDescription: value }))}
            onChangeAr={(value) => setFormData((prev) => ({ ...prev, meta_description_ar: value }))}
            placeholder="Brief description for search engine results"
            placeholderAr="وصف مختصر يظهر في نتائج البحث"
            maxLength={160}
          />
        </div>
      </div>
    </div>
  );
};

export default PublishingOptions;
