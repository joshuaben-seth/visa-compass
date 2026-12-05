import initial from '@migrations/limits/0000_quota-storage.sql?raw';
import journal from '@migrations/limits/meta/_journal.json';
export const limitsMigrations = { journal, migrations: { m0000: initial } };
