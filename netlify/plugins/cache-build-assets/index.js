// Local Netlify plugin: persist generated image assets between builds.
// .assets-cache is not in git, so cache restore is not blocked by
// existing repo files. build-screenshot-slices.mjs validates a
// fingerprint of project image URLs + encoder settings before reusing.
export const onPreBuild = async ({ utils }) => {
  const restored = await utils.cache.restore('.assets-cache');
  console.log(restored ? 'cache-build-assets: restored .assets-cache' : 'cache-build-assets: no cache yet');
};
export const onPostBuild = async ({ utils }) => {
  const saved = await utils.cache.save('.assets-cache');
  console.log(saved ? 'cache-build-assets: saved .assets-cache' : 'cache-build-assets: nothing to save');
};
