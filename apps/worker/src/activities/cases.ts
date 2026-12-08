import type { Pool } from 'pg';

import type { CaseActivities } from './types.ts';

/** Activities can run more than once, so every write here is safe to repeat. */
export function createCaseActivities(db: Pool): CaseActivities {
  return {
    async saveCase(snapshot, event) {
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO cases (id, revision, snapshot) VALUES ($1, $2, $3)
           ON CONFLICT (id) DO UPDATE SET revision = excluded.revision, snapshot = excluded.snapshot
           WHERE cases.revision < excluded.revision`,
          [snapshot.id, snapshot.revision, snapshot],
        );
        await client.query(
          `INSERT INTO case_events (case_id, revision, actor, message, at) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT DO NOTHING`,
          [snapshot.id, event.revision, event.actor, event.message, event.at],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },

    async sendNotification({ key, caseId, to, message }) {
      await db.query(
        `INSERT INTO notifications (key, case_id, recipient, message) VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [key, caseId, to, message],
      );
    },
  };
}
