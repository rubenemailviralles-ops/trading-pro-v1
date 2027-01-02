// Checks the rules of the traders hub against a local copy of Supabase (`npx supabase start`, with the migrations applied):
//   CLOUD_URL=http://127.0.0.1:54321 CLOUD_KEY=sb_publishable_... node supabase/hub.check.mjs
import { createClient } from '@supabase/supabase-js';

const { CLOUD_URL, CLOUD_KEY } = process.env;
if (!/127\.0\.0\.1|localhost/.test(CLOUD_URL ?? '')) throw new Error('This makes up traders and messages, so it only runs on a local copy.');
let failed = 0;
const is = (what, ok, seen) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ` — got ${JSON.stringify(seen)}`}`); };
const run = Date.now().toString(36).slice(-6);

const person = async name => {
  const client = createClient(CLOUD_URL, CLOUD_KEY, { auth: { persistSession: false, storageKey: name } });
  const { data, error } = await client.auth.signUp({ email: `${name}.${run}@example.com`, password: 'correct horse 1' });
  if (error) throw error;
  const rpc = async (fn, args) => { const r = await client.rpc(`hub_${fn}`, args); return r.error ? { error: r.error.message, code: r.error.code } : r.data; };
  const all = async (table, query = q => q) => (await query(client.from(`hub_${table}`).select('*'))).data;
  await client.realtime.setAuth(data.session.access_token);
  return { id: data.user.id, name, client, rpc, all, join: () => rpc('save_profile', { handle: `${name}_${run}`, name, bio: '', hue: 1, open_to_messages: true, accepts_rules: true }) };
};
const refused = r => r?.code === 'HB001' || r?.code === '42501';

const [ann, bob, cat, outsider] = await Promise.all(['ann', 'bob', 'cat', 'out'].map(person));
is('without a profile nothing can be read', (await outsider.all('rooms')).length === 0);
is('without a profile nothing can be sent', refused(await outsider.rpc('new_invite', { community: ann.id })));
is('the rules have to be accepted', refused(await ann.rpc('save_profile', { handle: `ann_${run}`, name: 'A', bio: '', hue: 1, open_to_messages: true, accepts_rules: false })));
await Promise.all([ann, bob, cat].map(p => p.join()));
is('a username is taken once', refused(await bob.rpc('save_profile', { handle: `ann_${run}`, name: 'B', bio: '', hue: 1, open_to_messages: true, accepts_rules: true })));
is('nobody can make themselves staff', (await bob.client.from('hub_profiles').update({ is_staff: true }).eq('id', bob.id)).error?.code === '42501');
const anon = createClient(CLOUD_URL, CLOUD_KEY, { auth: { persistSession: false, storageKey: 'anon' } });
is('signed out people read nothing', (await anon.from('hub_messages').select('*')).error !== null);
is('signed out people call nothing', (await anon.rpc('hub_home')).error !== null);

// Chat, with live updates
const room = (await ann.all('rooms', q => q.eq('kind', 'global').eq('sort', 0)))[0].id;
const follow = (p, topic) => new Promise(done => {
  const got = [];
  const channel = p.client.channel(topic, { config: { private: true } });
  ['message', 'change', 'direct', 'signal', 'trades'].forEach(event => channel.on('broadcast', { event }, m => got.push({ event, ...m.payload })));
  channel.subscribe(status => { if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR') done({ status, got, channel }); });
});
const heard = await follow(bob, `room:${room}`);
const sent = await ann.rpc('send', { room, body: ' Hello ' });
is('a message is sent', sent.body === 'Hello', sent);
await ann.rpc('react', { message: sent.id, emoji: 'fire' });
await bob.rpc('react', { message: sent.id, emoji: 'fire' });
await bob.rpc('react', { message: sent.id, emoji: 'fire' });
is('reactions can be taken back', JSON.stringify((await bob.all('messages', q => q.eq('id', sent.id)))[0].reactions) === JSON.stringify({ fire: [ann.id] }));
is('others cannot change a message', refused(await bob.rpc('edit_message', { message: sent.id, body: 'x' })) && refused(await bob.rpc('remove_message', { message: sent.id })));
is('nobody writes around the functions', (await bob.client.from('hub_messages').insert({ room_id: room, author_id: ann.id, body: 'fake' })).error?.code === '42501');
await heard.channel.send({ type: 'broadcast', event: 'message', payload: { body: 'fake', author_id: ann.id } });
await new Promise(r => setTimeout(r, 1500));
is('others hear it at once, and nothing made up', heard.got.filter(m => m.event === 'message').map(m => m.body).join() === 'Hello' && heard.got.some(m => m.event === 'change'), heard.got);

// Chats between two
const chat = await ann.rpc('open_chat', { person: bob.id });
const own = await follow(bob, `person:${bob.id}`);
is('a private message arrives', (await ann.rpc('send', { room: chat, body: 'psst' })).body === 'psst');
is('a third person cannot read it', (await cat.all('messages', q => q.eq('room_id', chat))).length === 0 && refused(await cat.rpc('send', { room: chat, body: 'hi' })));
is('a third person cannot listen in', (await follow(cat, `room:${chat}`)).status === 'CHANNEL_ERROR' && (await follow(cat, `person:${bob.id}`)).status === 'CHANNEL_ERROR');
is('it counts as unread for the other', (await bob.rpc('home')).rooms.find(r => r.id === chat)?.unread === 1);
await bob.rpc('block', { person: ann.id, is_on: true });
is('a blocked person cannot write', refused(await ann.rpc('send', { room: chat, body: 'again' })));
await bob.rpc('block', { person: ann.id, is_on: false });
await new Promise(r => setTimeout(r, 500));
is('the other is told about it', own.got.some(m => m.event === 'direct' && m.author_id === ann.id), own.got);

// Communities
const club = await ann.rpc('save_community', { community: null, name: `Club ${run}`, about: '', hue: 1, is_private: true });
const clubRoom = (await ann.all('rooms', q => q.eq('community_id', club)))[0].id;
await ann.rpc('send', { room: clubRoom, body: 'secret' });
is('a private community is hidden', (await bob.all('communities', q => q.eq('id', club))).length === 0 && (await bob.all('messages', q => q.eq('room_id', clubRoom))).length === 0);
is('it cannot be joined without the code', refused(await bob.rpc('join_community', { community: club })) && (await bob.all('invites', q => q.eq('community_id', club))).length === 0);
const { code } = (await ann.all('invites', q => q.eq('community_id', club)))[0];
is('it can with the code', (await bob.rpc('join_community', { community: null, code: code.toLowerCase() })) === club);
is('members read it', (await bob.all('messages', q => q.eq('room_id', clubRoom))).length === 1);
is('a member is no admin', refused(await bob.rpc('remove_member', { community: club, person: ann.id })) && refused(await bob.rpc('set_role', { community: club, person: bob.id, role: 'owner' })) && refused(await bob.rpc('save_competition', { competition: null, community: club, settings: { name: 'Mine', kind: 'live' } })));
is('members are counted', (await ann.all('communities', q => q.eq('id', club)))[0].member_count === 2);

// Pictures
const png = new Blob([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c => c.charCodeAt(0))], { type: 'image/png' });
const path = `${ann.id}/${run}.png`;
const files = p => p.client.storage.from('hub');
is('a picture can be added to the own folder only', !(await files(ann).upload(path, png)).error && !!(await files(bob).upload(`${ann.id}/x.png`, png)).error);
is('it is hidden until it is sent', !!(await files(bob).download(path)).error);
await ann.rpc('send', { room: clubRoom, body: '', picture: path });
is('then only the readers of the room see it', !(await files(bob).download(path)).error && !!(await files(cat).download(path)).error);
is('nobody else can list it', (await files(cat).list(ann.id)).data?.length === 0);

// Competitions: live, 2 trades each, 10 minutes a trade, in Bitcoin
const contest = await ann.rpc('save_competition', { competition: null, community: club, settings: { name: 'Sprint', kind: 'live', max_trades: 2, minutes_per_trade: 10, markets: ['BTC/USD'] } });
is('only members of the community see it', (await cat.all('competitions', q => q.eq('id', contest))).length === 0 && refused(await cat.rpc('join_competition', { competition: contest, show_money: false })));
await bob.rpc('join_competition', { competition: contest, show_money: false });
const open = (trade_id, more) => ({ trade_id, pair: 'BTCUSDT', direction: 'long', entry: 100, stop: 90, source: 'typed', is_open: true, opened_at: new Date(Math.floor(Date.now() / 60000) * 60000), ...more });
const report = (...trades) => bob.rpc('report_trades', { competition: contest, trades });
await report(open('a'), open('b', { pair: 'EUR/USD' }), open('late', { is_open: false, exit: 200 }), open('old', { opened_at: new Date(Date.now() - 3600e3) }));
await report(open('a', { is_open: false, exit: 120, r: 50, entry: 119 }));
await report(open('a', { is_open: false, exit: 300 }));
await report(open('c'), open('d'), open('broker', { source: 'broker', is_open: false, r: -1, money: -50, currency: 'USDT', account: 'demo', closed_at: new Date() }));
await report(open('c', { is_open: false, exit: 95 }), open('d', { is_open: false, exit: 200 }));
const board = Object.fromEntries((await ann.rpc('board', { competition: contest })).map(t => [t.trade_id, t]));
is('a trade scores by the prices it was opened with', board.a.score_r === 2, board.a);
is('a closed trade cannot be changed', board.a.exit === 120);
is('another market does not count', board.b.why === 'Another market');
is('a trade typed in afterwards does not count', board.late.why === 'Logged too late' && !board.late.counts);
is('a trade from before does not count', board.old.why === 'Opened before joining');
is('only as many trades as allowed count', ['a', 'c', 'd', 'broker'].filter(id => board[id].counts).length === 2 && board.c.score_r === -0.5 && board.c.counts, board);
is('money stays hidden', board.broker.money === null);
is('the trades are not readable directly', (await ann.all('trades', q => q.eq('competition_id', contest))).length === 0);
is('a member cannot end it', refused(await bob.rpc('end_competition', { competition: contest })));
await ann.rpc('end_competition', { competition: contest });
await report(open('after'));
is('nothing new counts after the end', !(await ann.rpc('board', { competition: contest })).some(t => t.trade_id === 'after'));
is('the host cannot change it after the end', refused(await ann.rpc('save_competition', { competition: contest, community: club, settings: { name: 'Sprint', kind: 'live' } })));

// Live video is passed on with the real sender
await ann.rpc('signal', { competition: contest, person: bob.id, payload: { type: 'watch', from: cat.id } });
await cat.rpc('signal', { competition: contest, person: bob.id, payload: { type: 'watch' } });
await new Promise(r => setTimeout(r, 800));
const signals = own.got.filter(m => m.event === 'signal');
is('a signal says who it is from, and outsiders send none', signals.length === 1 && signals[0].from === ann.id, signals);

// Systems and stats
const shared = await bob.rpc('share_system', { community: null, name: 'Breakout', description: '', rules: ['Wait for the close'] });
await cat.rpc('copy_system', { system: shared });
await cat.rpc('copy_system', { system: shared });
is('a copy counts once a person', (await ann.all('systems', q => q.eq('id', shared)))[0].copies === 1);
const stats = { kind: 'live', trades: 3, win_rate: 50, total_r: 2, avg_r: 0.6, drawdown_r: 1, curve: [1, 2] };
await cat.rpc('show_stats', { stats: [stats, { ...stats, system_id: shared, kind: 'test' }] });
is('stats show to others', (await ann.all('stats', q => q.eq('user_id', cat.id))).length === 2);
await cat.rpc('show_stats', { stats: [] });
is('and can be hidden again', (await ann.all('stats', q => q.eq('user_id', cat.id))).length === 0);

// Safety
await bob.rpc('report', { kind: 'message', target: String(sent.id), reason: 'Spam' });
await bob.rpc('report', { kind: 'message', target: String((await bob.all('messages', q => q.eq('room_id', clubRoom)))[0].id), reason: 'Rude' });
is('reports go to who runs the community, and not to others', (await ann.all('reports')).length === 1 && (await bob.all('reports')).length === 0);
is('an admin of a community cannot ban from the hub', refused(await ann.rpc('resolve_report', { report: (await ann.all('reports'))[0].id, action: 'ban' })));
await ann.rpc('remove_member', { community: club, person: bob.id });
is('a removed member is out, also with the code', (await bob.all('messages', q => q.eq('room_id', clubRoom))).length === 0 && refused(await bob.rpc('join_community', { community: null, code })));
let last;
for (let i = 0; i < 8; i++) last = await cat.rpc('send', { room, body: `${i}` });
is('messages cannot be sent without end', refused(last), last);
await ann.rpc('delete_profile');
is('leaving takes everything along', (await bob.all('messages', q => q.eq('id', sent.id))).length === 0 && (await bob.all('profiles', q => q.eq('id', ann.id))).length === 0);

console.log(failed ? `${failed} failed` : 'All good');
process.exit(failed ? 1 : 0);
