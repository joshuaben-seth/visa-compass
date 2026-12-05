import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { backofficeAdmins } from '@db/schema.ts';
import { desc } from 'drizzle-orm';
type AdministratorSummary = {
  email: string;
  id?: number;
  owner?: number;
  pages?: string[];
};
export const listAdministrators = endpoint(
  { admin: 'team' },
  async ({ env, user }): Promise<AdministratorSummary[]> => {
    const db = database(env.DB);
    if (!user.canManageTeam)
      return db
        .select({ email: backofficeAdmins.email })
        .from(backofficeAdmins)
        .orderBy(desc(backofficeAdmins.owner), backofficeAdmins.email)
        .all();
    const administrators = await db
      .select()
      .from(backofficeAdmins)
      .orderBy(desc(backofficeAdmins.owner), backofficeAdmins.email)
      .all();
    return administrators.map((administrator) => ({
      ...administrator,
      pages: JSON.parse(administrator.pages) as string[],
    }));
  },
);
