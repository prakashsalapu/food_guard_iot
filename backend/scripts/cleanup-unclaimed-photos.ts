import { cleanupUnclaimedPhotos } from '../src/donations/photos.js';
import { disconnectDatabase } from '../src/database/client.js';
try { console.log(JSON.stringify({ removed: await cleanupUnclaimedPhotos() })); }
catch { console.error('Photo cleanup failed; provider/database details withheld.'); process.exitCode = 1; }
finally { await disconnectDatabase(); }
