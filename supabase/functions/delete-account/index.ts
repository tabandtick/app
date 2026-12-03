// Deleting your account, from the app's account menu: everything the server keeps about
// you (forget_account, in migrations/…_delete_account.sql), then the account itself, with
// its sessions. Your own Google Tasks stay as they are. Google's permission isn't
// cancelled here, as logging out doesn't cancel it either (see google-sign-out); anyone
// can remove Tab & Tick at myaccount.google.com.
// POST, with the Supabase session as Authorization  →  { ok: true }
import { admin, caller, cors, reply } from '../_shared/common.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return reply(req, 405, { error: 'method' });
  try {
    const db = admin();
    const who = await caller(req, db);
    if (!who) return reply(req, 401, { error: 'session' });
    const { error } = await db.rpc('forget_account', { u: who.user.id });
    if (error) throw error;
    const { error: gone } = await db.auth.admin.deleteUser(who.user.id);
    if (gone) throw gone;
    return reply(req, 200, { ok: true });
  } catch (error) {
    console.error('delete-account', error);
    return reply(req, 500, { error: 'server' });
  }
});
