import { copyFileSync } from 'node:fs';

const SRC = 'assets/js/regional-releases.js';
const DEST = 'supabase/functions/watchlog-reminders/regional-releases.js';

copyFileSync(SRC, DEST);
console.log(`Synced ${SRC} -> ${DEST}`);
