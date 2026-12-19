import React, { useState } from 'react';
import { originalSourceAfterDerivativeError, variantPartsFor } from 'lib/imageVariants.mjs';
import { IMAGE_VARIANTS_MANIFEST } from 'lib/assetManifest.mjs';
import { useAssetManifest } from 'lib/useAssetManifest';

/**
 * <picture> with pre-encoded AVIF/WebP derivatives when the build has
 * them for this URL (#137); otherwise a plain <img> on the original.
 * Extra props (className, fetchpriority, width/height overrides) pass
 * through to the <img>.
 */
const ResponsiveImage = ({ src, alt = '', sizes, width, height, useVariants = true, onError, ...props }) => {
  const manifest = useAssetManifest(IMAGE_VARIANTS_MANIFEST);
  const [failedVariantFor, setFailedVariantFor] = useState(null);
  const parts = useVariants && failedVariantFor !== src ? variantPartsFor(src, manifest) : null;
  const handleError = (event) => {
    if (parts && originalSourceAfterDerivativeError(src, parts.src)) setFailedVariantFor(src);
    onError?.(event);
  };
  if (!parts) {
    return <img src={src} alt={alt} width={width} height={height} decoding="async" onError={onError} {...props} />;
  }
  return (
    <picture>
      {parts.avifSrcSet && <source type="image/avif" srcSet={parts.avifSrcSet} sizes={sizes} />}
      {parts.srcSet && <source type="image/webp" srcSet={parts.srcSet} sizes={sizes} />}
      <img
        src={parts.src}
        alt={alt}
        width={width || parts.width}
        height={height || parts.height}
        decoding="async"
        onError={handleError}
        {...props}
      />
    </picture>
  );
};

export default ResponsiveImage;
