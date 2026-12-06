// src/pages/project-manager/components/BasicInformation.jsx
import React from 'react';
import Icon from 'components/AppIcon';
import BilingualField from 'components/admin/BilingualField';

const BasicInformation = ({ formData, setFormData }) => {
  const handleInputChange = (field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const projectTypes = [
    'Web Application',
    'Mobile App',
    'Desktop Software',
    'API Development',
    'UI/UX Design',
    'E-commerce',
    'Other'
  ];

  return (
    <div className="bg-surface dark:bg-surface rounded-xl shadow-md p-6 mb-6 border border-border dark:border-border-strong">
      <div className="flex items-center mb-6">
        <div className="p-2 bg-success-100 dark:bg-success-900/30 rounded-lg mr-3">
          <Icon name="Info" size={20} className="text-success-600 dark:text-success-500" />
        </div>
        <h2 className="text-2xl font-bold text-text-primary dark:text-text-primary">Basic Information</h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Project Title */}
        <BilingualField
          className="md:col-span-2"
          label="Project Title"
          required
          value={formData?.title}
          valueAr={formData?.title_ar}
          onChange={(value) => handleInputChange('title', value)}
          onChangeAr={(value) => handleInputChange('title_ar', value)}
          placeholder="Enter project title"
          placeholderAr="عنوان المشروع بالعربية"
          maxLength={100}
        />

        {/* Client */}
        <BilingualField
          className="md:col-span-2"
          label="Client/Company"
          value={formData?.client}
          valueAr={formData?.client_ar}
          onChange={(value) => handleInputChange('client', value)}
          onChangeAr={(value) => handleInputChange('client_ar', value)}
          placeholder="Client or company name"
          placeholderAr="اسم العميل أو الشركة"
        />

        {/* Project Type */}
        <div>
          <label className="block text-sm font-semibold text-text-secondary dark:text-text-secondary mb-2">
            Project Type <span className="text-secondary-600 font-normal dark:text-muted">(optional)</span>
          </label>
          <select
            value={formData?.projectType || ''}
            onChange={(e) => handleInputChange('projectType', e.target.value)}
            className="w-full px-4 py-3 border border-secondary-300 rounded-lg focus:ring-2 focus:ring-accent-500 focus:border-accent-500 transition-colors dark:border-border"
          >
            <option value="">Select project type</option>
            {projectTypes.map(type => (
              <option key={type} value={type}>{type}</option>
            ))}
          </select>
        </div>

        {/* Start Date */}
        <div>
          <label className="block text-sm font-semibold text-text-secondary dark:text-text-secondary mb-2">
            Start Date
          </label>
          <input
            type="date"
            value={formData?.startDate || ''}
            onChange={(e) => handleInputChange('startDate', e.target.value)}
            className="w-full px-4 py-3 border border-secondary-300 rounded-lg focus:ring-2 focus:ring-accent-500 focus:border-accent-500 transition-colors dark:border-border"
          />
        </div>

        {/* End Date */}
        <div>
          <label className="block text-sm font-semibold text-text-secondary dark:text-text-secondary mb-2">
            End Date
          </label>
          <input
            type="date"
            value={formData?.endDate || ''}
            onChange={(e) => handleInputChange('endDate', e.target.value)}
            className="w-full px-4 py-3 border border-secondary-300 rounded-lg focus:ring-2 focus:ring-accent-500 focus:border-accent-500 transition-colors dark:border-border"
          />
        </div>

        {/* Description */}
        <BilingualField
          className="md:col-span-2"
          label="Short Summary"
          hint="(shown in project cards)"
          required
          multiline
          rows={3}
          value={formData?.description}
          valueAr={formData?.description_ar}
          onChange={(value) => handleInputChange('description', value)}
          onChangeAr={(value) => handleInputChange('description_ar', value)}
          placeholder="Brief summary shown in project cards (you can add detailed content in Content Sections below)..."
          placeholderAr="ملخص قصير يظهر في بطاقة المشروع"
          maxLength={500}
        />
      </div>
    </div>
  );
};

export default BasicInformation;