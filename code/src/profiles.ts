import { join } from 'node:path';
import { ServerProfiles, type ProfileContext } from '@web-kit/profiles/server';
import { isAppEnv } from './app-env';
import { MemoryFs } from './memory-fs';
import {
  defaultContext, featureToursRoot, libraryRoot, newLibraryContext, presentationsRoot, protectedRoots, templatesRoot,
  type LibraryContext,
} from './profile-fs';
import { resetCatalogForRestore } from './library';
import { endProfileTalks } from './session';

/**
 * The Default profile keeps its plain folders, so its decks stay editable outside the app. A
 * protected profile gets its whole library in memory, written through to encrypted files.
 */
let defaultWasOpened = false;
async function openLibrary(profile: ProfileContext): Promise<LibraryContext> {
  if (profile.isDefault) {
    // Default is only ever reopened because its folders were just restored from a backup.
    if (defaultWasOpened) await resetCatalogForRestore();
    defaultWasOpened = true;
    // Registered so backups include the decks; the app keeps using the real folders directly.
    profile.files('presentations', presentationsRoot);
    profile.files('feature-tours', featureToursRoot);
    profile.files('templates', templatesRoot);
    return defaultContext;
  }
  const roots = protectedRoots(profile.profile.id);
  const memory = new MemoryFs(profile.files('library', ''), roots.libraryRoot);
  return newLibraryContext(profile.profile.id, true, memory.asFs(), roots, () => memory.close());
}

export const createProfiles = () => ServerProfiles.create<LibraryContext>({
  app: 'slides',
  env: isAppEnv(process.env.APP_ENV) ? process.env.APP_ENV : 'dev',
  dataDir: join(libraryRoot, '.web-kit'),
  open: openLibrary,
  // A talk started from a protected profile must not outlive the profile's key.
  close: context => {
    if (!context.protected) return;
    endProfileTalks(context.id);
    context.dispose?.();
  },
});
