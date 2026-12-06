// src/pages/project-manager/components/TechnicalDetails.jsx
import React, { useState } from 'react';
import Icon from 'components/AppIcon';

const TechnicalDetails = ({ formData, setFormData }) => {
  const [newTag, setNewTag] = useState('');

  const technologies = formData?.technologies || [];

  const commonTechnologies = [
    'React', 'JavaScript', 'TypeScript', 'Node.js', 'Python', 'Java',
    'HTML', 'CSS', 'Tailwind CSS', 'Bootstrap', 'Vue.js', 'Angular',
    'Express.js', 'MongoDB', 'PostgreSQL', 'MySQL', 'Firebase',
    'AWS', 'Docker', 'Kubernetes', 'Git', 'Jenkins', 'Redis'
  ];

  const addTechnology = (tech) => {
    if (tech && !technologies.includes(tech)) {
      setFormData(prev => ({
        ...prev,
        technologies: [...technologies, tech]
      }));
    }
    setNewTag('');
  };

  const removeTechnology = (tech) => {
    setFormData(prev => ({
      ...prev,
      technologies: technologies.filter(t => t !== tech)
    }));
  };

  return (
    <div className="bg-surface dark:bg-surface rounded-xl shadow-md p-6 mb-6 border border-border dark:border-border-strong">
      <div className="flex items-center mb-6">
        <div className="p-2 bg-success-100 dark:bg-success-900/30 rounded-lg mr-3">
          <Icon name="Code" size={20} className="text-success-600 dark:text-success-500" />
        </div>
        <h2 className="text-2xl font-bold text-text-primary dark:text-text-primary">Technical Details</h2>
      </div>

      <div className="space-y-6">
        {/* Technologies Used */}
        <div>
          <label className="block text-sm font-semibold text-text-secondary dark:text-text-secondary mb-3">
            Technologies Used
          </label>
          
          {/* Tag Input */}
          <div className="flex flex-wrap gap-2 mb-4">
            <input
              type="text"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addTechnology(newTag);
                }
              }}
              className="flex-1 min-w-48 px-3 py-2 border border-secondary-300 rounded-lg focus:ring-2 focus:ring-accent-500 focus:border-accent-500 transition-colors dark:border-border"
              placeholder="Type technology name and press Enter"
            />
            <button
              type="button"
              onClick={() => addTechnology(newTag)}
              className="px-4 py-2 bg-accent-600 text-white rounded-lg hover:bg-accent-700 transition-colors"
            >
              Add
            </button>
          </div>

          {/* Common Technologies */}
          <div className="mb-4">
            <p className="text-sm text-secondary-600 mb-2 dark:text-text-secondary">Common technologies:</p>
            <div className="flex flex-wrap gap-2">
              {commonTechnologies.map(tech => (
                <button
                  key={tech}
                  type="button"
                  onClick={() => addTechnology(tech)}
                  disabled={technologies.includes(tech)}
                  className={`px-3 py-1 text-sm rounded-full border transition-colors ${
                    technologies.includes(tech)
                      ? 'bg-secondary-100 text-secondary-600 border-secondary-200 cursor-not-allowed dark:bg-surface dark:text-muted dark:border-border' :'bg-white text-accent-600 border-accent-200 hover:bg-accent-50 dark:bg-surface-elevated dark:text-accent-text dark:border-border dark:hover:bg-accent-subtle'
                  }`}
                >
                  {tech}
                </button>
              ))}
            </div>
          </div>

          {/* Selected Technologies */}
          {technologies.length > 0 && (
            <div>
              <p className="text-sm text-secondary-600 mb-2 dark:text-text-secondary">Selected technologies:</p>
              <div className="flex flex-wrap gap-2">
                {technologies.map(tech => (
                  <span
                    key={tech}
                    className="inline-flex items-center px-3 py-1 bg-accent-100 text-accent-800 rounded-full text-sm dark:bg-accent-subtle dark:text-accent-text"
                  >
                    {tech}
                    <button
                      type="button"
                      onClick={() => removeTechnology(tech)}
                      className="ml-2 text-accent-600 hover:text-accent-800 dark:text-accent-text"
                    >
                      <Icon name="X" size={14} />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Additional Technical Info */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Repository URL */}
          <div>
            <label className="block text-sm font-semibold text-text-secondary dark:text-text-secondary mb-2">
              Repository URL
            </label>
            <input
              type="url"
              value={formData?.repositoryUrl || ''}
              onChange={(e) => setFormData(prev => ({ ...prev, repositoryUrl: e.target.value }))}
              className="w-full px-4 py-3 border border-secondary-300 rounded-lg focus:ring-2 focus:ring-accent-500 focus:border-accent-500 transition-colors dark:border-border"
              placeholder="https://github.com/username/repository"
            />
          </div>

          {/* Live Demo URL */}
          <div>
            <label className="block text-sm font-semibold text-text-secondary dark:text-text-secondary mb-2">
              Live Demo URL
            </label>
            <input
              type="url"
              value={formData?.demoUrl || ''}
              onChange={(e) => setFormData(prev => ({ ...prev, demoUrl: e.target.value }))}
              className="w-full px-4 py-3 border border-secondary-300 rounded-lg focus:ring-2 focus:ring-accent-500 focus:border-accent-500 transition-colors dark:border-border"
              placeholder="https://example.com/demo"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default TechnicalDetails;