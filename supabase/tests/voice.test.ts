// Siri's part of the server (functions/_shared/voice.ts): reading what was said, and
// adding it to Google Tasks in memory (fake_google.ts). Needs nothing else running:
//   deno test -A supabase/tests/voice.test.ts

import { assertEquals } from 'jsr:@std/assert@1';
import { FakeGoogle } from './fake_google.ts';
import { addSaid, readSaid, SAY, typedDate, type VoiceDeps } from '../functions/_shared/voice.ts';

const lists = [
  { id: 'L1', title: 'My Tasks' }, { id: 'L2', title: 'Shopping' }, { id: 'L3', title: 'Things to buy' }, { id: 'L4', title: 'Personal' },
];
const MON = new Date(2026, 10, 30); // Monday 30 November 2026

Deno.test('what was said: the task, the list named, and a date at the end', () => {
  const read = (said: string) => {
    const r = readSaid(said, lists, MON);
    return [r.title, r.list ? r.list.title : null, r.due];
  };
  assertEquals(read('Milk'), ['Milk', null, null]);
  assertEquals(read('milk to Shopping.'), ['Milk', 'Shopping', null]);
  assertEquals(read('Add eggs to my shopping list'), ['Eggs', 'Shopping', null]);
  assertEquals(read('Bread on the Shopping list'), ['Bread', 'Shopping', null]);
  assertEquals(read('Batteries to Things to buy'), ['Batteries', 'Things to buy', null]);
  assertEquals(read('Send a card to Mum'), ['Send a card to Mum', null, null]);
  assertEquals(read('Add Sam to the group chat'), ['Add Sam to the group chat', null, null]); // no such list: as said
  assertEquals(read('Dentist tomorrow'), ['Dentist', null, '2026-12-01']);
  assertEquals(read('Dentist to Personal tomorrow'), ['Dentist', 'Personal', '2026-12-01']);
  assertEquals(read('Pay rent fri to Personal'), ['Pay rent', 'Personal', '2026-12-04']);
  assertEquals(read('Mum’s birthday on 5 Dec'), ['Mum’s birthday', null, '2026-12-05']);
  assertEquals(read('Mum’s birthday on the 5th of December to Personal.'), ['Mum’s birthday', 'Personal', '2026-12-05']);
  assertEquals(read('“Tomorrow”'), ['Tomorrow', null, null]); // a date and nothing else is the title
  assertEquals(read('  '), ['', null, null]);
});

// The server's copy of Tab & Tick's date reading must read as the app does
Deno.test('dates are read as Tab & Tick reads them', async () => {
  const app = await Deno.readTextFile(new URL('../../tasks.js', import.meta.url));
  const from = app.indexOf('var WEEKDAYS'), to = app.indexOf('// On leaving a title you changed');
  const iso = app.slice(app.indexOf('function isoDay('), app.indexOf('\n}\n', app.indexOf('function isoDay(')) + 3);
  const appTypedDate = new Function(iso + app.slice(from, to) + 'return typedDate;')();
  const phrases = ['Pay rent fri', 'Dentist tomorrow', 'Birthday on 5 dec', 'Taxes 31/1', 'Call in 2 weeks', 'Plan next week', 'Gym next tuesday',
    'Party dec 24th', 'Today', 'Nothing here', 'Leap 29/2', 'Bad 31/4', 'Lunch tod', 'Run due sat', 'x in 10 days', 'Sale 1st jan', 'Meet sun',
    'Birthday on the 5th of December', 'Party December the 24th', 'Pay this Friday', 'Trip in two weeks', 'Call in a day', 'Odd the 30th of February', 'in an hour',
    'Buy 4 marbles', 'Read 3 novels', 'Enjoy the sun', 'Football sat', 'Football on sat', 'Party this sun', 'Exam 3 sept', 'Birthday 5 dec.', 'Birthday 29 feb'];
  for (const now of [MON, new Date(2026, 11, 31), new Date(2028, 1, 28), new Date(2026, 5, 7), new Date(2028, 2, 5)]) {
    for (const p of phrases) assertEquals(typedDate(p, now), appTypedDate(p, now), p + ' on ' + now.toDateString());
  }
});

async function account() {
  const fake = new FakeGoogle(), token = 'tok-g-alex';
  const first = await fake.as(token, 'POST', 'users/@me/lists', { title: 'My Tasks' });
  const shop = await fake.as(token, 'POST', 'users/@me/lists', { title: 'Shopping' });
  const woken: string[][] = [];
  const d: VoiceDeps = {
    google: fake.google,
    token: () => Promise.resolve(token),
    shared: (tasklist) => Promise.resolve(tasklist === shop.id ? 'hub-shop' : null),
    wake: (l) => { woken.push(l); return Promise.resolve(); },
  };
  const tasks = async (list: string) => (await fake.as(token, 'GET', 'lists/' + list + '/tasks')).items.map((t: { title: string; due?: string }) => t.title + (t.due ? ' ' + t.due.slice(0, 10) : '')).sort();
  return { fake, d, first, shop, woken, tasks };
}

Deno.test('added to the list named, with its date, and the others told', async () => {
  const { d, first, shop, woken, tasks } = await account();
  assertEquals(await addSaid(d, { text: 'milk to shopping', today: '2026-11-30' }), 'Added “Milk” to Shopping.');
  assertEquals(await addSaid(d, { text: 'Eggs to Shopping tomorrow', today: '2026-11-30' }), 'Added “Eggs” to Shopping, for tomorrow.');
  assertEquals(await tasks(shop.id), ['Eggs 2026-12-01', 'Milk']);
  assertEquals(woken, [['hub-shop'], ['hub-shop']]);
  assertEquals(await addSaid(d, { text: 'Dentist on 4 Dec', today: '2026-11-30' }), 'Added “Dentist” to My Tasks, for Friday 4 December.');
  assertEquals(await tasks(first.id), ['Dentist 2026-12-04']);
  assertEquals(woken.length, 2); // not a shared list
});

Deno.test('otherwise to the list chosen for Siri, or your first', async () => {
  const { d, first, shop, tasks } = await account();
  assertEquals(await addSaid(d, { text: 'Bread', tasklist: shop.id }), 'Added “Bread” to Shopping.');
  assertEquals(await addSaid(d, { text: 'Call Sam', tasklist: 'gone' }), 'Added “Call Sam” to My Tasks.');
  assertEquals([await tasks(shop.id), await tasks(first.id)], [['Bread'], ['Call Sam']]);
});

Deno.test('what Siri says when it can’t', async () => {
  const { fake, d } = await account();
  assertEquals(await addSaid(d, { text: '' }), SAY.nothing);
  assertEquals(await addSaid(d, { text: 42 }), SAY.nothing);
  assertEquals(await addSaid({ ...d, token: () => Promise.resolve(null) }, { text: 'Milk' }), SAY.google);
  assertEquals(await addSaid({ ...d, token: () => Promise.resolve('revoked') }, { text: 'Milk' }), SAY.google);
  fake.busy = 1;
  assertEquals(await addSaid(d, { text: 'Milk' }), SAY.busy);
});
