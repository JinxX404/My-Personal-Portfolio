import React, { useState, useCallback } from 'react';
import Icon from 'components/AppIcon';
import { useToast } from 'context/ToastContext';
import { explicitLayout, MAX_SCREENSHOTS } from 'lib/screenshotLayout.mjs';

const assetSource = (image) => {
  if (typeof image === 'string') return image.trim();
  if (!image || typeof image !== 'object') return '';
  const src = image.preview || image.url || image.src || image.image || '';
  return typeof src === 'string' ? src.trim() : '';
};

const assetLabel = (item, idx) => {
  if (item && typeof item === 'object' && typeof item.name === 'string' && item.name.trim()) {
    return item.name.trim();
  }
  const src = assetSource(item);
  if (src && !src.startsWith('blob:')) {
    try {
      const path = src.split('?')[0].split('#')[0];
      const base = decodeURIComponent(path.split('/').filter(Boolean).pop() || '');
      if (base) return base;
    } catch {
      // fall through
    }
  }
  return `Image ${idx + 1}`;
};

const LAYOUT_OPTIONS = [
  { value: 'auto', label: 'Auto', title: 'Detect frame automatically' },
  { value: 'scroll', label: 'Scroll', title: 'Full-page scroll frame' },
  { value: 'phone', label: 'Phone', title: 'Phone frame' },
  { value: 'tile', label: 'Tile', title: 'Standard tile' },
];

const DropZone = ({ zone, title, description, accept, maxFiles = 5, formData, setFormData, allowLayout = false }) => {
  const toast = useToast();
  const [dragActive, setDragActive] = useState(false);
  const images = formData?.[zone] || [];

  const handleFiles = useCallback((files) => {
    const fileArray = Array.from(files);
    const remainingSlots = maxFiles - images.length;

    if (remainingSlots <= 0) {
      toast.warning(`Maximum ${maxFiles} files allowed for ${title}.`);
      return;
    }

    const imageFiles = fileArray.filter((file) => {
      if (accept.includes('image/*')) {
        return file.type.startsWith('image/');
      }
      return true;
    });

    if (imageFiles.length === 0) {
      toast.warning('Please select valid image files.');
      return;
    }

    if (imageFiles.length > remainingSlots) {
      toast.warning(`Added ${remainingSlots} of ${imageFiles.length} images (max ${maxFiles} allowed for ${title}).`);
    }

    const validFiles = imageFiles.slice(0, remainingSlots);
    const newImages = validFiles.map((file) => ({
      id: Date.now() + Math.random(),
      name: file.name,
      size: file.size,
      preview: URL.createObjectURL(file),
      file,
      uploadedAt: new Date().toISOString(),
    }));

    setFormData((prev) => ({
      ...prev,
      [zone]: [...(prev?.[zone] || []), ...newImages],
    }));
  }, [zone, images.length, maxFiles, title, accept, setFormData, toast]);

  const handleInputChange = useCallback((e) => {
    const files = e.target.files;
    if (files && files.length > 0) handleFiles(files);
    e.target.value = '';
  }, [handleFiles]);

  const moveImage = useCallback((index, direction) => {
    setFormData((prev) => {
      const imgs = [...(prev?.[zone] || [])];
      const target = index + direction;
      if (target < 0 || target >= imgs.length) return prev;
      [imgs[index], imgs[target]] = [imgs[target], imgs[index]];
      return { ...prev, [zone]: imgs };
    });
  }, [zone, setFormData]);

  const setImageLayout = useCallback((index, layout) => {
    setFormData((prev) => {
      const imgs = [...(prev?.[zone] || [])];
      const current = imgs[index];
      if (typeof current === 'string') {
        imgs[index] = layout && layout !== 'auto' ? { url: current, layout } : current;
      } else if (current && typeof current === 'object') {
        imgs[index] = { ...current, layout: layout || 'auto' };
      }
      return { ...prev, [zone]: imgs };
    });
  }, [zone, setFormData]);

  const removeImage = useCallback((index) => {
    setFormData((prev) => {
      const imgs = prev?.[zone] || [];
      const img = imgs[index];
      if (img?.preview?.startsWith('blob:')) URL.revokeObjectURL(img.preview);
      return { ...prev, [zone]: imgs.filter((_, i) => i !== index) };
    });
  }, [zone, setFormData]);

  const handleDragEnter = (e) => { e.preventDefault(); e.stopPropagation(); setDragActive(true); };
  const handleDragLeave = (e) => { e.preventDefault(); e.stopPropagation(); setDragActive(false); };
  const handleDragOver = (e) => { e.preventDefault(); e.stopPropagation(); };
  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
  };

  return (
    <div className="mb-8 last:mb-0">
      <div className="flex items-baseline justify-between gap-4 mb-2">
        <div>
          <label className="a-label !mb-0">{title}</label>
          <p className="text-xs mt-0.5">{description}</p>
        </div>
        <span className="a-mono">{images.length} / {maxFiles}</span>
      </div>

      <div
        className="border border-dashed p-6 text-center transition-colors cursor-pointer"
        style={{
          borderColor: dragActive ? 'var(--acc)' : 'var(--line)',
          background: dragActive ? 'var(--bg)' : 'transparent',
          borderRadius: '10px',
        }}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onClick={(e) => {
          if (e.target.tagName !== 'BUTTON') {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = accept;
            input.multiple = maxFiles > 1;
            input.onchange = handleInputChange;
            input.click();
          }
        }}
      >
        <p className="text-sm" style={{ color: 'var(--ink)' }}>
          Drop images here, or click to select from disk
        </p>
        <p className="a-mono mt-1">
          {images.length >= maxFiles
            ? `Limit reached (${maxFiles} max)`
            : `${maxFiles - images.length} slot${maxFiles - images.length === 1 ? '' : 's'} remaining · PNG, JPG, WEBP`}
        </p>
      </div>

      {images.length > 0 && (
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          {images.map((image, idx) => {
            const src = assetSource(image);
            const label = assetLabel(image, idx);
            const key = (image && typeof image === 'object' && image.id) || `${zone}-${idx}-${src}`;
            return (
              <div
                key={key}
                className="relative group border overflow-hidden"
                style={{ borderColor: 'var(--line)', background: 'var(--bg)', borderRadius: '10px' }}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    removeImage(idx);
                  }}
                  className="absolute top-2 end-2 z-10 w-7 h-7 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                  style={{ background: 'var(--ink)', color: 'var(--bg)' }}
                  aria-label={`Remove ${label}`}
                >
                  <Icon name="X" size={14} />
                </button>

                {src ? (
                  <img
                    src={src}
                    alt={label}
                    className="w-full h-36 object-cover"
                    onError={(e) => {
                      e.target.style.display = 'none';
                      e.target.nextSibling.style.display = 'flex';
                    }}
                  />
                ) : null}

                <div
                  className="w-full h-36 items-center justify-center"
                  style={{ display: src ? 'none' : 'flex', color: 'var(--mute)' }}
                >
                  <Icon name="Image" size={28} />
                </div>

                <div className="p-2.5 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--line)', background: 'var(--card)' }}>
                  <p className="a-mono truncate">{label}</p>
                  {allowLayout && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveImage(idx, -1)}
                        disabled={idx === 0}
                        className="a-btn a-btn-ghost !p-1"
                        title="Move left"
                        aria-label="Move image earlier"
                      >
                        <Icon name="ChevronLeft" size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveImage(idx, 1)}
                        disabled={idx === images.length - 1}
                        className="a-btn a-btn-ghost !p-1"
                        title="Move right"
                        aria-label="Move image later"
                      >
                        <Icon name="ChevronRight" size={12} />
                      </button>
                    </div>
                  )}
                </div>

                {allowLayout && (
                  <div className="px-2.5 pb-2.5 flex items-center gap-1" style={{ background: 'var(--card)' }}>
                    {LAYOUT_OPTIONS.map((opt) => {
                      const active = (explicitLayout(image) || 'auto') === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setImageLayout(idx, opt.value)}
                          title={opt.title}
                          className="flex-1 py-1 text-[10px] a-mono border transition-colors"
                          style={
                            active
                              ? { background: 'var(--ink)', color: 'var(--bg)', borderColor: 'var(--ink)', borderRadius: '6px' }
                              : { background: 'transparent', color: 'var(--mute)', borderColor: 'var(--line)', borderRadius: '6px' }
                          }
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const VisualAssets = ({ formData, setFormData }) => (
  <div className="a-panel">
    <div className="flex items-baseline justify-between gap-3 pb-3 border-b mb-6" style={{ borderColor: 'var(--line)' }}>
      <h2 className="a-cond text-lg">Media</h2>
      <span className="a-mono">COVERS &amp; SCREENSHOTS</span>
    </div>
    <DropZone
      zone="heroImages"
      title="Hero Images"
      description="Primary cover art shown in cards and case study hero (first image is used as cover)"
      accept="image/*"
      maxFiles={3}
      formData={formData}
      setFormData={setFormData}
    />
    <DropZone
      zone="screenshots"
      title="Screenshots"
      description="Case study gallery shots; set Full / Wide / Pair layout per shot"
      accept="image/*"
      maxFiles={MAX_SCREENSHOTS}
      formData={formData}
      setFormData={setFormData}
      allowLayout
    />
  </div>
);

export default VisualAssets;
