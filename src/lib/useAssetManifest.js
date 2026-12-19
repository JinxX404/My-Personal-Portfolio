import { useEffect, useState } from 'react';
import { EMPTY_ASSET_MANIFEST, loadAssetManifest } from './assetManifest.mjs';

export function useAssetManifest(url) {
  const [manifest, setManifest] = useState(EMPTY_ASSET_MANIFEST);

  useEffect(() => {
    let active = true;
    loadAssetManifest(url).then((nextManifest) => {
      if (active) setManifest(nextManifest);
    });
    return () => { active = false; };
  }, [url]);

  return manifest;
}
