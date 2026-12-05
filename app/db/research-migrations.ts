import initial from '@migrations/research/0000_research-storage.sql?raw';
import journal from '@migrations/research/meta/_journal.json';
export const researchMigrations = { journal, migrations: { m0000: initial } };
