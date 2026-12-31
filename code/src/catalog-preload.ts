import { applyCatalogs, catalogUrl } from './runtime-data';

// Import first in browser entry points: top-level await finishes before dependent modules evaluate.
try {
  const response = await fetch(catalogUrl, { cache: 'no-cache', credentials: 'same-origin', signal: AbortSignal.timeout(3000) });
  if (response.ok) applyCatalogs(await response.json() as Record<string, unknown>);
} catch {
  // Offline or older host: bundled catalogs stay in effect.
}
