import React from 'react';
import BilingualField from 'components/admin/BilingualField';

const PROJECT_TYPES = [
  'Web Application',
  'Website',
  'Mobile App',
  'Desktop Software',
  'API Development',
  'UI/UX Design',
  'E-commerce',
  'Other',
];

const BasicInformation = ({ formData, setFormData, langMode = 'both' }) => {
  const handleInputChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  return (
    <div className="a-panel">
      <div className="flex items-baseline justify-between gap-3 pb-3 border-b mb-6" style={{ borderColor: 'var(--line)' }}>
        <h2 className="a-cond text-lg">Identity</h2>
        <span className="a-mono">CORE METADATA</span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="Project Title"
          required
          value={formData?.title}
          valueAr={formData?.title_ar}
          onChange={(value) => handleInputChange('title', value)}
          onChangeAr={(value) => handleInputChange('title_ar', value)}
          placeholder="Enter project title"
          placeholderAr="عنوان المشروع بالعربية"
          maxLength={200}
        />

        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="Client / Company"
          value={formData?.client}
          valueAr={formData?.client_ar}
          onChange={(value) => handleInputChange('client', value)}
          onChangeAr={(value) => handleInputChange('client_ar', value)}
          placeholder="Client or company name"
          placeholderAr="اسم العميل أو الشركة"
          maxLength={100}
        />

        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="Role on this project"
          hint="(leave blank to hide the Role row)"
          value={formData?.role}
          valueAr={formData?.role_ar}
          onChange={(value) => handleInputChange('role', value)}
          onChangeAr={(value) => handleInputChange('role_ar', value)}
          placeholder="e.g. Backend engineer"
          placeholderAr="الدور في هذا المشروع"
          maxLength={120}
        />

        <div>
          <label className="a-label" htmlFor="project-type">
            Project Type <span className="opacity-70">(optional)</span>
          </label>
          <select
            id="project-type"
            value={formData?.projectType || ''}
            onChange={(e) => handleInputChange('projectType', e.target.value)}
          >
            <option value="">Select project type</option>
            {formData?.projectType && !PROJECT_TYPES.includes(formData.projectType) && (
              <option value={formData.projectType}>{formData.projectType} (current)</option>
            )}
            {PROJECT_TYPES.map((type) => (
              <option key={type} value={type}>{type}</option>
            ))}
          </select>
          <p className="text-xs mt-2">Used by the public filters on /projects.</p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="a-label" htmlFor="project-start-date">Start Date</label>
            <input
              id="project-start-date"
              type="date"
              value={formData?.startDate || ''}
              onChange={(e) => handleInputChange('startDate', e.target.value)}
            />
          </div>
          <div>
            <label className="a-label" htmlFor="project-end-date">End Date</label>
            <input
              id="project-end-date"
              type="date"
              value={formData?.endDate || ''}
              onChange={(e) => handleInputChange('endDate', e.target.value)}
            />
          </div>
        </div>

        <BilingualField
          className="md:col-span-2"
          mode={langMode}
          label="Short Summary"
          hint="(shown in project cards)"
          required
          multiline
          rows={3}
          value={formData?.description}
          valueAr={formData?.description_ar}
          onChange={(value) => handleInputChange('description', value)}
          onChangeAr={(value) => handleInputChange('description_ar', value)}
          placeholder="Brief summary shown in project cards..."
          placeholderAr="ملخص قصير للمشروع يظهر في البطاقات..."
          maxLength={2000}
        />
      </div>
    </div>
  );
};

export default BasicInformation;
