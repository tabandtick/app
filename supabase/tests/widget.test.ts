// The home-screen widget's part of the server (functions/_shared/widget.ts): a list's
// open tasks, in order, and ticking them, against Google Tasks in memory (fake_google.ts).
// Needs nothing else running:
//   deno test -A supabase/tests/widget.test.ts

import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { FakeGoogle } from './fake_google.ts';
import { widgetList, widgetLists, widgetRequest, widgetTick, WidgetError, type WidgetDeps } from '../functions/_shared/widget.ts';

async function account() {
  const fake = new FakeGoogle(), token = 'tok-g-alex';
  const first = await fake.as(token, 'POST', 'users/@me/lists', { title: 'My Tasks' });
  const shop = await fake.as(token, 'POST', 'users/@me/lists', { title: 'Shopping' });
  // Google puts a new task first, unless it's given the one before it
  const add = async (list: string, title: string, extra: Record<string, unknown> = {}, where = '') =>
    await fake.as(token, 'POST', 'lists/' + list + '/tasks' + where, { title, ...extra });
  const milk = await add(shop.id, 'Milk');
  const bread = await add(shop.id, 'Bread', {}, '?previous=' + milk.id);
  const wholemeal = await add(shop.id, 'Wholemeal', {}, '?parent=' + bread.id);
  await add(shop.id, 'Seeded', { due: '2026-12-05T00:00:00.000Z' }, '?parent=' + bread.id + '&previous=' + wholemeal.id);
  await add(shop.id, 'Eggs', { status: 'completed' });
  await add(shop.id, '   ');
  const woken: string[][] = [];
  const d: WidgetDeps = {
    google: fake.google,
    token: () => Promise.resolve(token),
    shared: (tasklist) => Promise.resolve(tasklist === shop.id ? 'hub-shop' : null),
    wake: (l) => { woken.push(l); return Promise.resolve(); },
  };
  return { fake, token, d, first, shop, milk, bread, woken };
}

const titles = (shown: { tasks: { title: string; sub: boolean; due: string | null }[] }) =>
  shown.tasks.map((t) => (t.sub ? '  ' : '') + t.title + (t.due ? ' ' + t.due : ''));

Deno.test('your lists, to choose the widget’s', async () => {
  const { d } = await account();
  assertEquals((await widgetLists(d)).map((l) => l.title), ['My Tasks', 'Shopping']);
});

Deno.test('a list’s open tasks in order, each followed by its subtasks', async () => {
  const { d, shop } = await account();
  const shown = await widgetList(d, shop.id, null);
  assertEquals(shown.list, { id: shop.id, title: 'Shopping' });
  assertEquals(titles(shown), ['Milk', 'Bread', '  Wholemeal', '  Seeded 2026-12-05']); // not done, nor blank
  assertEquals(shown.more, 0);
});

Deno.test('no list chosen: the one chosen for Siri, or your first', async () => {
  const { d, first, shop } = await account();
  assertEquals((await widgetList(d, null, shop.id)).list.title, 'Shopping');
  assertEquals((await widgetList(d, null, null)).list.id, first.id);
  assertEquals((await widgetList(d, null, 'gone')).list.id, first.id); // Siri's was deleted
});

Deno.test('at most 50 tasks, and how many more', async () => {
  const { fake, token, d, first } = await account();
  for (let i = 0; i < 53; i++) await fake.as(token, 'POST', 'lists/' + first.id + '/tasks', { title: 'Task ' + i });
  const shown = await widgetList(d, first.id, null);
  assertEquals([shown.tasks.length, shown.more, shown.tasks[0].title], [50, 3, 'Task 52']);
});

Deno.test('ticking a task off, and back on; a shared list’s others are told', async () => {
  const { fake, token, d, first, shop, milk, woken } = await account();
  await widgetTick(d, shop.id, milk.id, true);
  assertEquals(titles(await widgetList(d, shop.id, null))[0], 'Bread');
  assertEquals(fake.find(token, shop.id, 'Milk').status, 'completed');
  assertEquals(woken, [['hub-shop']]);
  await widgetTick(d, shop.id, milk.id, false);
  assertEquals(titles(await widgetList(d, shop.id, null))[0], 'Milk');
  const mine = await fake.as(token, 'POST', 'lists/' + first.id + '/tasks', { title: 'Call Sam' });
  await widgetTick(d, first.id, mine.id, true);
  assertEquals(woken.length, 2); // not a shared list
});

Deno.test('what the widget is told when it can’t', async () => {
  const { fake, d, shop, milk } = await account();
  const why = async (work: Promise<unknown>) => (await assertRejects(() => work, WidgetError)).why;
  assertEquals(await why(widgetList({ ...d, token: () => Promise.resolve(null) }, shop.id, null)), 'google');
  assertEquals(await why(widgetList({ ...d, token: () => Promise.resolve('revoked') }, shop.id, null)), 'google');
  assertEquals(await why(widgetList(d, 'deleted', null)), 'gone');
  assertEquals(await why(widgetTick(d, shop.id, 'deleted', true)), 'gone');
  fake.busy = 1;
  assertEquals(await why(widgetTick(d, shop.id, milk.id, true)), 'busy');
});

// The key: only the app's own, not a shortcut's. The database, as a stub.
Deno.test('only the app’s own key reads tasks', async () => {
  const { fake, shop } = await account();
  const hash = async (key: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const appKey = 'tt_' + 'a'.repeat(48), shortcutKey = 'tt_' + 'b'.repeat(48);
  const rows: Record<string, unknown> = {
    [await hash(appKey)]: { id: 'k1', user_id: 'u1', tasklist: null, app: true },
    [await hash(shortcutKey)]: { id: 'k2', user_id: 'u1', tasklist: null, app: false },
  };
  const db = {
    from: () => {
      const q: any = { select: () => q, update: () => q, eq: (_: string, v: string) => { q.v = q.v ?? v; return q; }, maybeSingle: () => Promise.resolve({ data: rows[q.v] || null }) };
      return q;
    },
    rpc: () => Promise.resolve({ data: 'g-alex' }),
  } as any;
  const s = { google: fake.google, token: () => Promise.resolve('tok-g-alex'), wake: () => Promise.resolve(), later: () => {} };
  const ask = (key: string, query: string) => widgetRequest(db, s, key, 'GET', new URLSearchParams(query), null);
  assertEquals((await ask(appKey, 'list=' + shop.id)).status, 200);
  assertEquals(await ask(shortcutKey, 'list=' + shop.id), { status: 401, body: { error: 'key' } });
  assertEquals(await ask('tt_nonsense', 'lists'), { status: 401, body: { error: 'key' } });
  assertEquals(((await ask(appKey, 'lists')).body as any).lists.length, 2);
  assertEquals(await ask(appKey, 'list=../../x'), { status: 400, body: { error: 'asked' } });
  assertEquals(await widgetRequest(db, s, appKey, 'POST', new URLSearchParams(), { list: shop.id, task: 'T1' }), { status: 400, body: { error: 'asked' } });
});
