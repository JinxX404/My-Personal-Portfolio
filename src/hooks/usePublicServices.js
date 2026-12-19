import { useEffect, useState } from 'react';
import { fetchPublishedServices } from 'services/servicesService';

let cache = null;
let pending = null;

function load() {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = fetchPublishedServices()
      .then((services) => {
        if (!services.success) {
          // Leave failures uncached so the next mount retries.
          return { services: [], error: true };
        }
        cache = { services: services.data, error: false };
        return cache;
      })
      .catch(() => ({ services: [], error: true }))
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

export function usePublicServices() {
  const [state, setState] = useState(() =>
    cache ? { ...cache, loaded: true } : { services: [], error: false, loaded: false }
  );
  useEffect(() => {
    if (cache) return undefined;
    let active = true;
    load().then((value) => {
      if (active) setState({ ...value, loaded: true });
    });
    return () => {
      active = false;
    };
  }, []);
  return state;
}

/** Admin saves call this so the public views reload fresh data. */
export function invalidatePublicServices() {
  cache = null;
}
