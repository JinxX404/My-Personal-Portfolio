import React from 'react';
import { variantPartsFor } from 'lib/imageVariants.mjs';
import variantManifest from 'data/image-variants.json';

/**
 * <picture> with pre-encoded AVIF/WebP derivatives when the build has
 * them for this URL (#137); otherwise a plain <img> on the original.
 * Extra props (className, fetchpriority, width/height overrides) pass
 * through to the <img>.
 */
const ResponsiveImage = ({ src, alt = '', sizes, width, height, ...props }) => {
  const parts = variantPartsFor(src, variantManifest);
  if (!parts) {
    return <img src={src} alt={alt} width={width} height={height} decoding="async" {...props} />;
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
        {...props}
      />
    </picture>
  );
};

export default ResponsiveImage;
