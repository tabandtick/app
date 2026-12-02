// Checking a Tab & Tick session (sessionUserId in functions/_shared/common.ts): a session
// that isn't good is no one, but not being able to fetch the key to check it is an
// error, so no one is signed out for it. Needs no local server:
//   deno test -A supabase/tests/session.test.ts

import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { exportJWK, generateKeyPair, type KeyLike, SignJWT } from 'npm:jose@5.9.6';

// The project's signing key, served as Supabase serves it, or not
const ours = await generateKeyPair('ES256'), theirs = await generateKeyPair('ES256');
const jwk = { ...(await exportJWK(ours.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
let up = false;
const server = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen() {} }, () =>
  up ? Response.json({ keys: [jwk] }) : new Response('down', { status: 503 }));
const url = 'http://127.0.0.1:' + server.addr.port;
Deno.env.set('SUPABASE_URL', url);
const { sessionUserId } = await import('../functions/_shared/common.ts');

const session = (key: KeyLike, options: { expires?: number; audience?: string } = {}) =>
  new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject('user-1')
    .setIssuer(url + '/auth/v1').setAudience(options.audience || 'authenticated').setIssuedAt()
    .setExpirationTime(options.expires || Math.floor(Date.now() / 1000) + 3600).sign(key);
const asking = (jwt?: string) => new Request('http://x/', { headers: jwt ? { Authorization: 'Bearer ' + jwt } : {} });

Deno.test({ name: 'a session is checked against the project\'s key', sanitizeResources: false, sanitizeOps: false, fn: async (t) => {
  await t.step('if the key can\'t be fetched, it\'s an error, not signed out', async () => {
    const good = await session(ours.privateKey);
    await assertRejects(() => sessionUserId(asking(good)));
  });
  up = true;
  await t.step('a good session is its user', async () => {
    assertEquals(await sessionUserId(asking(await session(ours.privateKey))), 'user-1');
  });
  await t.step('an expired one, one signed by another key, or for another audience, is no one', async () => {
    assertEquals(await sessionUserId(asking(await session(ours.privateKey, { expires: Math.floor(Date.now() / 1000) - 60 }))), null);
    assertEquals(await sessionUserId(asking(await session(theirs.privateKey))), null);
    assertEquals(await sessionUserId(asking(await session(ours.privateKey, { audience: 'anon' }))), null);
  });
  await t.step('so is something that isn\'t a session, or nothing', async () => {
    assertEquals(await sessionUserId(asking('sb_publishable_abc')), null);
    assertEquals(await sessionUserId(asking()), null);
  });
  await server.shutdown();
} });
