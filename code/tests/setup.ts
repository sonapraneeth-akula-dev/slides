import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Library paths are fixed when a module first loads. Without this, running a single test file could
// load it before the test picks a folder, and then create and delete decks in the real library.
process.env.SLIDES_LIBRARY ??= mkdtempSync(join(tmpdir(), 'slides-tests-'));
process.env.WEB_KIT_BACKUP_DIR ??= join(process.env.SLIDES_LIBRARY, 'backups');
