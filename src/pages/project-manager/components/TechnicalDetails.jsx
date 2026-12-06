import React, { useState } from 'react';
import Icon from 'components/AppIcon';

const COMMON_TECHS = [
  'React', 'Next.js', 'TypeScript', 'JavaScript', 'Node.js', 'Python',
  'Tailwind CSS', 'PostgreSQL', 'MongoDB', 'Docker', 'AWS', 'Firebase',
  'Supabase', 'GraphQL', 'REST API',
];

const TechnicalDetails = ({ formData, setFormData }) => {
  const [newTech, setNewTech] = useState('');

  const addTechnology = (tech) => {
    const trimmed = tech.trim();
    if (!trimmed) return;
    const current = formData?.technologies || [];
    if (current.includes(trimmed)) return;
    setFormData((prev) => ({
      ...prev,
      technologies: [...current, trimmed],
    }));
  };

  const removeTechnology = (techToRemove) => {
    setFormData((prev) => ({
      ...prev,
      technologies: (prev?.technologies || []).filter((t) => t !== techToRemove),
    }));
  };

  return (
    <div className="a-panel mt-6">
      <div className="flex items-baseline justify-between gap-3 pb-3 border-b mb-6" style={{ borderColor: 'var(--line)' }}>
        <h2 className="a-cond text-lg">Stack &amp; Links</h2>
        <span className="a-mono">TECHNICAL</span>
      </div>

      <div className="space-y-6">
        <div>
          <label className="a-label" htmlFor="tech-input">Technologies Used</label>
          <div className="flex gap-2 mb-4">
            <input
              id="tech-input"
              type="text"
              value={newTech}
              onChange={(e) => setNewTech(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newTech.trim()) {
                  e.preventDefault();
                  addTechnology(newTech);
                  setNewTech('');
                }
              }}
              placeholder="Add technology (e.g., React, PostgreSQL)…"
            />
            <button
              type="button"
              onClick={() => {
                addTechnology(newTech);
                setNewTech('');
              }}
              className="a-btn a-btn-secondary shrink-0"
            >
              Add
            </button>
          </div>

          <div className="mb-4">
            <p className="a-mono mb-2">Quick Select</p>
            <div className="flex flex-wrap gap-2">
              {COMMON_TECHS.map((tech) => {
                const isSelected = formData?.technologies?.includes(tech);
                return (
                  <button
                    key={tech}
                    type="button"
                    onClick={() => (isSelected ? removeTechnology(tech) : addTechnology(tech))}
                    className="a-btn !px-3 !py-1.5 !rounded-full text-xs"
                    style={
                      isSelected
                        ? { background: 'var(--ink)', color: 'var(--bg)', borderColor: 'var(--ink)' }
                        : { background: 'transparent', color: 'var(--mute)', borderColor: 'var(--line)' }
                    }
                  >
                    {tech} {isSelected ? '✓' : '+'}
                  </button>
                );
              })}
            </div>
          </div>

          {formData?.technologies?.length > 0 && (
            <div>
              <p className="a-mono mb-2">Selected ({formData.technologies.length})</p>
              <div className="flex flex-wrap gap-2">
                {formData.technologies.map((tech) => (
                  <span
                    key={tech}
                    className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border"
                    style={{ borderColor: 'var(--ink)', color: 'var(--ink)' }}
                  >
                    {tech}
                    <button
                      type="button"
                      onClick={() => removeTechnology(tech)}
                      className="hover:opacity-70"
                      aria-label={`Remove ${tech}`}
                    >
                      <Icon name="X" size={12} />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
          <div>
            <label className="a-label" htmlFor="repo-url">Repository URL</label>
            <input
              id="repo-url"
              type="url"
              value={formData?.repositoryUrl || ''}
              onChange={(e) => setFormData((prev) => ({ ...prev, repositoryUrl: e.target.value }))}
              placeholder="https://github.com/username/repository"
            />
          </div>
          <div>
            <label className="a-label" htmlFor="demo-url">Live Demo URL</label>
            <input
              id="demo-url"
              type="url"
              value={formData?.demoUrl || ''}
              onChange={(e) => setFormData((prev) => ({ ...prev, demoUrl: e.target.value }))}
              placeholder="https://demo.example.com"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default TechnicalDetails;
