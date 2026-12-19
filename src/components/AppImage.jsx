import React from 'react';

const FALLBACK_IMAGE = '/assets/images/no_image.png';

function Image({
  src,
  alt = "",
  className = "",
  loading = "lazy",
  width,
  height,
  onError,
  ...props
}) {
  const fallbackKey = String(src || '1');

  return (
    <img
      {...props}
      src={src}
      alt={alt}
      className={className}
      loading={loading}
      width={width}
      height={height}
      decoding="async"
      onError={(e) => {
        const img = e.currentTarget;
        if (img.dataset.fallbackApplied !== fallbackKey && img.getAttribute?.('src') !== FALLBACK_IMAGE) {
          img.dataset.fallbackApplied = fallbackKey;
          img.onerror = null;
          img.src = FALLBACK_IMAGE;
        }
        onError?.(e);
      }}
    />
  );
}

export default Image;
