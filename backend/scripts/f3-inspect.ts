import 'dotenv/config';
import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
try {
  const q = await c.query("SELECT count(*)::int AS lots FROM donations WHERE description='F3 synthetic lentil tray'");
  const clock = await c.query('SELECT now() AS time');
  const n = await c.query("SELECT kind,count(*)::int AS count,count(*) FILTER (WHERE read_at IS NULL)::int AS unread FROM notifications WHERE owner_id IN (SELECT id FROM users WHERE email LIKE 'f3-%@example.invalid') GROUP BY kind ORDER BY kind");
  const owners = await c.query("SELECT u.email,count(n.id)::int AS count FROM users u LEFT JOIN notifications n ON n.owner_id=u.id WHERE u.email LIKE 'f3-%@example.invalid' GROUP BY u.email ORDER BY u.email");
  console.log(JSON.stringify({ appTime: new Date().toISOString(), dbTime: clock.rows[0].time, lots: q.rows[0].lots, notifications: n.rows, owners: owners.rows }));
} finally { await c.end(); }
