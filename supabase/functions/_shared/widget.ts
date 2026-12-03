// The home-screen widget in Tab & Tick's iPhone and Android app: one of your lists, with
// its open tasks, which can be ticked off there. Used by functions/widget, and by the
// tests. It reads only the list the widget shows (and, to choose one, your lists' names),
// and keeps none of it.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.4';
import type { Google } from './copies.ts';
import type { List } from './voice.ts';

export type WidgetTask = { id: string; title: string; due: string | null; sub: boolean };
export type Shown = { list: List; tasks: WidgetTask[]; more: number };

export type WidgetDeps = {
  google: Google;
  token: () => Promise<string | null>; // the key's owner's Google token, or null if there's none
  shared: (tasklist: string) => Promise<string | null>; // the shared list it's your copy of, if it is
  wake: (lists: string[]) => Promise<unknown>; // the sync, so the others get a tick
};

// What went wrong, for the widget to say: 'google' (log in again in the app), 'gone'
// (the list was deleted: choose another), 'busy' (try again later)
export class WidgetError extends Error {
  constructor(public why: 'google' | 'gone' | 'busy') { super(why); }
}

const MOST = 50; // tasks sent: more than the largest widget shows
const enc = encodeURIComponent;

function check(status: number, gone = false): void {
  if (status >= 200 && status < 300) return;
  if (status === 401 || status === 403) throw new WidgetError('google');
  if (status === 404 && gone) throw new WidgetError('gone');
  throw new WidgetError('busy');
}

async function tokenOf(d: WidgetDeps): Promise<string> {
  const token = await d.token();
  if (!token) throw new WidgetError('google');
  return token;
}

// Your lists, by name, to choose the widget's
export async function widgetLists(d: WidgetDeps): Promise<List[]> {
  const token = await tokenOf(d);
  const lists: List[] = [];
  let page = '';
  do {
    const answer = await d.google('GET', 'users/@me/lists?maxResults=100' + (page ? '&pageToken=' + enc(page) : ''), token);
    check(answer.status);
    for (const l of answer.body?.items || []) lists.push({ id: l.id, title: l.title || '' });
    page = answer.body?.nextPageToken || '';
  } while (page);
  return lists;
}

// A list's open tasks in order, each followed by its subtasks, as Tab & Tick shows them.
// tasklist '' (or null) is the list chosen for Siri, else your first.
export async function widgetList(d: WidgetDeps, tasklist: string | null, fallback: string | null): Promise<Shown> {
  const token = await tokenOf(d);
  let id = tasklist || fallback || '@default';
  let about = await d.google('GET', 'users/@me/lists/' + enc(id), token);
  if (about.status === 404 && !tasklist && id !== '@default') { // the list chosen for Siri is gone
    id = '@default';
    about = await d.google('GET', 'users/@me/lists/@default', token);
  }
  check(about.status, true);
  const list: List = { id: about.body.id, title: about.body.title || '' };

  type G = { id: string; title?: string; due?: string; parent?: string; position?: string };
  const all: G[] = [];
  let page = '';
  do {
    const answer = await d.google('GET', 'lists/' + enc(list.id) + '/tasks?maxResults=100&showCompleted=false&showHidden=false' + (page ? '&pageToken=' + enc(page) : ''), token);
    check(answer.status, true);
    all.push(...(answer.body?.items || []));
    page = answer.body?.nextPageToken || '';
  } while (page && all.length < 1000);

  const byPlace = (a: G, b: G) => ((a.position || '') < (b.position || '') ? -1 : (a.position || '') > (b.position || '') ? 1 : 0);
  const named = all.filter((t) => (t.title || '').trim());
  const ids = new Set(named.map((t) => t.id));
  const top = named.filter((t) => !t.parent || !ids.has(t.parent)).sort(byPlace);
  const tasks: WidgetTask[] = [];
  for (const t of top) {
    tasks.push(shown(t, false));
    for (const k of named.filter((x) => x.parent === t.id).sort(byPlace)) tasks.push(shown(k, true));
  }
  return { list, tasks: tasks.slice(0, MOST), more: Math.max(0, tasks.length - MOST) };

  function shown(t: G, sub: boolean): WidgetTask {
    return { id: t.id, title: (t.title || '').trim().slice(0, 300), due: t.due ? t.due.slice(0, 10) : null, sub };
  }
}

// Ticks a task off, or (done false) back on, and tells the sync if it's a shared list's
export async function widgetTick(d: WidgetDeps, tasklist: string, task: string, done: boolean): Promise<void> {
  const token = await tokenOf(d);
  const body = done ? { status: 'completed' } : { status: 'needsAction', completed: null };
  const answer = await d.google('PATCH', 'lists/' + enc(tasklist) + '/tasks/' + enc(task), token, body);
  check(answer.status, true);
  const hub = await d.shared(tasklist).catch(() => null);
  if (hub) await d.wake([hub]).catch(() => null);
}

// ---- A request, as functions/widget gets it
//   GET  ?lists                    → { lists: [{ id, title }] }
//   GET  ?list=<id, or empty>      → { list: { id, title }, tasks: [{ id, title, due, sub }], more }
//   POST { list, task, done }      → { ok: true }
// with Authorization: Bearer <the app's key>. Otherwise { error: 'key' | 'google' |
// 'gone' | 'busy' | 'asked' }.

export type Server = {
  google: Google;
  token: (sub: string) => Promise<string | null>;
  wake: (lists: string[]) => Promise<unknown>;
  later: (work: PromiseLike<unknown>) => void;
};

async function sha256(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const ID = /^[\w@-]{1,200}$/; // Google's list and task ids

export async function widgetRequest(db: SupabaseClient, s: Server, key: string, method: string, query: URLSearchParams, body: any): Promise<{ status: number; body: unknown }> {
  const fail = (status: number, error: string) => ({ status, body: { error } });
  if (!/^tt_[0-9a-f]{48}$/.test(key)) return fail(401, 'key');
  const { data: row } = await db.from('voice_keys').select('id, user_id, tasklist, app').eq('hash', await sha256(key)).maybeSingle();
  if (!row || !row.app) return fail(401, 'key'); // only the app's own key: a shortcut's only adds tasks
  const { data: sub } = await db.rpc('google_sub_of', { u: row.user_id });
  const d: WidgetDeps = {
    google: s.google,
    token: () => (sub ? s.token(sub) : Promise.resolve(null)),
    shared: async (tasklist) => {
      const { data } = await db.from('google_copies').select('list_id').eq('user_id', row.user_id).eq('tasklist', tasklist).eq('wanted', true).maybeSingle();
      return data ? data.list_id : null;
    },
    wake: s.wake,
  };
  s.later(db.from('voice_keys').update({ last_used_at: new Date().toISOString() }).eq('id', row.id));
  try {
    if (method === 'GET' && query.has('lists')) return { status: 200, body: { lists: await widgetLists(d) } };
    if (method === 'GET') {
      const list = query.get('list') || '';
      if (list && !ID.test(list)) return fail(400, 'asked');
      return { status: 200, body: await widgetList(d, list || null, row.tasklist) };
    }
    if (method === 'POST') {
      if (!body || typeof body.list !== 'string' || !ID.test(body.list) || typeof body.task !== 'string' || !ID.test(body.task) || typeof body.done !== 'boolean') return fail(400, 'asked');
      await widgetTick(d, body.list, body.task, body.done);
      return { status: 200, body: { ok: true } };
    }
    return fail(405, 'asked');
  } catch (error) {
    if (error instanceof WidgetError) return fail(error.why === 'google' ? 403 : error.why === 'gone' ? 404 : 503, error.why);
    throw error;
  }
}
