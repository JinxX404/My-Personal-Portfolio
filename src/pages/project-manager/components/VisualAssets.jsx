import React, { useState, useCallback, useEffect, useRef } from 'react';
import Icon from 'components/AppIcon';
import { useToast } from 'context/ToastContext';
import { MAX_SCREENSHOTS } from 'lib/screenshotLayout.mjs';
import { PROJECT_IMAGE_MIMES, validateStorageFile } from 'lib/mediaLifecycle.mjs';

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

const DropZone = ({ zone, title, description, accept, maxFiles = 5, formData, setFormData, reorderable = false, onBlobCreated, onBlobRevoked }) => {
  const toast = useToast();
  const [dragActive, setDragActive] = useState(false);
  const createdBlobsRef = useRef(new Set());
  const images = formData?.[zone] || [];

  useEffect(() => {
    const blobs = createdBlobsRef.current;
    return () => {
      if (onBlobCreated) return;
      blobs.forEach((url) => URL.revokeObjectURL(url));
      blobs.clear();
    };
  }, [onBlobCreated]);

  const handleFiles = useCallback((files) => {
    const fileArray = Array.from(files);
    const remainingSlots = maxFiles - images.length;

    if (remainingSlots <= 0) {
      toast.warning(`Maximum ${maxFiles} files allowed for ${title}.`);
      return;
    }

    const imageFiles = fileArray.filter((file) => {
      const validation = validateStorageFile(file, PROJECT_IMAGE_MIMES, 'Image');
      if (!validation.success) toast.warning(`${file.name || 'Selected file'}: ${validation.error}`);
      return validation.success;
    });

    if (imageFiles.length === 0) {
      toast.warning('Please select valid image files.');
      return;
    }

    if (imageFiles.length > remainingSlots) {
      toast.warning(`Added ${remainingSlots} of ${imageFiles.length} images (max ${maxFiles} allowed for ${title}).`);
    }

    const validFiles = imageFiles.slice(0, remainingSlots);
    const newImages = validFiles.map((file) => {
      const preview = URL.createObjectURL(file);
      createdBlobsRef.current.add(preview);
      onBlobCreated?.(preview);
      return {
        id: Date.now() + Math.random(),
        name: file.name,
        size: file.size,
        preview,
        file,
        uploadedAt: new Date().toISOString(),
      };
    });

    setFormData((prev) => ({
      ...prev,
      [zone]: [...(prev?.[zone] || []), ...newImages],
    }));
  }, [zone, images.length, maxFiles, title, accept, setFormData, toast, onBlobCreated]);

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

  const removeImage = useCallback((index) => {
    setFormData((prev) => {
      const imgs = prev?.[zone] || [];
      const img = imgs[index];
      if (img?.preview?.startsWith('blob:')) {
        URL.revokeObjectURL(img.preview);
        createdBlobsRef.current.delete(img.preview);
        onBlobRevoked?.(img.preview);
      }
      return { ...prev, [zone]: imgs.filter((_, i) => i !== index) };
    });
  }, [zone, setFormData, onBlobRevoked]);

  // Per-screenshot caption / alt text (screenshots zone only). Stored with
  // the screenshot entry on save; blank values are dropped.
  const updateImageField = useCallback((index, field, value) => {
    setFormData((prev) => {
      const imgs = [...(prev?.[zone] || [])];
      const current = imgs[index];
      if (current === undefined) return prev;
      const next = typeof current === 'string' ? { url: current } : { ...current };
      if (value.trim()) next[field] = value;
      else delete next[field];
      imgs[index] = next;
      return { ...prev, [zone]: imgs };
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
        role="button"
        tabIndex={0}
        aria-label={`Upload ${title}: choose files`}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.currentTarget.click();
          }
        }}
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
          Drop images here, or click / press Enter to select from disk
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
                  className="a-asset-remove absolute top-2 end-2 z-10 w-7 h-7 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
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
                  {reorderable && (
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

                {zone === 'screenshots' && (
                  <div className="p-2.5 border-t grid gap-2" style={{ borderColor: 'var(--line)', background: 'var(--card)' }}>
                    <label className="grid gap-1">
                      <span className="a-mono">Caption (English)</span>
                      <input
                        type="text"
                        className="a-input"
                        value={typeof image === 'object' ? image?.caption || '' : ''}
                        onChange={(e) => updateImageField(idx, 'caption', e.target.value)}
                        placeholder="Shown under the image"
                      />
                    </label>
                    <label className="grid gap-1">
                      <span className="a-mono">Caption (Arabic)</span>
                      <input
                        type="text"
                        className="a-input"
                        dir="rtl"
                        lang="ar"
                        value={typeof image === 'object' ? image?.caption_ar || '' : ''}
                        onChange={(e) => updateImageField(idx, 'caption_ar', e.target.value)}
                        placeholder="تظهر أسفل الصورة"
                      />
                    </label>
                    <label className="grid gap-1">
                      <span className="a-mono">Alt text (English)</span>
                      <input
                        type="text"
                        className="a-input"
                        value={typeof image === 'object' ? image?.alt || '' : ''}
                        onChange={(e) => updateImageField(idx, 'alt', e.target.value)}
                        placeholder="Describes the screenshot for screen readers"
                      />
                    </label>
                    <label className="grid gap-1">
                      <span className="a-mono">Alt text (Arabic)</span>
                      <input
                        type="text"
                        className="a-input"
                        dir="rtl"
                        lang="ar"
                        value={typeof image === 'object' ? image?.alt_ar || '' : ''}
                        onChange={(e) => updateImageField(idx, 'alt_ar', e.target.value)}
                        placeholder="يصف لقطة الشاشة لقارئات الشاشة"
                      />
                    </label>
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

const VisualAssets = ({ formData, setFormData, onBlobCreated, onBlobRevoked }) => (
  <div className="a-panel">
    <div className="flex items-baseline justify-between gap-3 pb-3 border-b mb-6" style={{ borderColor: 'var(--line)' }}>
      <h2 className="a-cond text-lg">Media</h2>
      <span className="a-mono">COVERS &amp; SCREENSHOTS</span>
    </div>
    <DropZone
      zone="heroImages"
      title="Hero Images"
      description="The first image is the public cover for cards and case studies. Additional hero images stay saved here but are not shown publicly."
      accept="image/*"
      maxFiles={3}
      formData={formData}
      setFormData={setFormData}
      reorderable
      onBlobCreated={onBlobCreated}
      onBlobRevoked={onBlobRevoked}
    />
    <DropZone
      zone="screenshots"
      title="Screenshots"
      description="Case study gallery shots"
      accept="image/*"
      maxFiles={MAX_SCREENSHOTS}
      formData={formData}
      setFormData={setFormData}
      reorderable
      onBlobCreated={onBlobCreated}
      onBlobRevoked={onBlobRevoked}
    />
  </div>
);

export default VisualAssets;
