// Tests for Listen together's friend controls. Start a local copy of the cloud
// first (npm --prefix worker run dev), then: node worker/test/together.test.mjs
import assert from 'node:assert/strict';

const BASE = process.env.CLOUD || 'http://127.0.0.1:8799';
assert.match(BASE, /127\.0\.0\.1|localhost/, 'Only test against a local copy');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log('  ✓', name);
};

async function connect(code, query) {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/together/${code}/ws?${new URLSearchParams(query)}`);
  const inbox = [];
  ws.onmessage = (e) => inbox.push(JSON.parse(e.data));
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
  await wait(150);
  return {
    ws,
    send: (m) => ws.send(JSON.stringify(m)),
    // Messages of one type since the last look.
    async take(type) {
      await wait(150);
      const found = inbox.filter((m) => m.type === type);
      inbox.length = 0;
      return found;
    },
  };
}

const { code, key } = await fetch(BASE + '/together', { method: 'POST' }).then((r) => r.json());
const host = await connect(code, { role: 'host', key, name: 'Host' });
const friend = await connect(code, { role: 'guest', name: 'Asha' });
const song = { id: '1', title: 'Song', artist: 'Artist' };

await test('friends can only add songs until the host says otherwise', async () => {
  const [w] = await friend.take('welcome');
  assert.deepEqual(w.perms, { play: false, seek: false, change: false, queue: true });
  await host.take('');
  for (const action of ['play', 'seek', 'next', 'prev', 'song']) friend.send({ type: 'control', action, track: song });
  assert.equal((await friend.take('denied')).length, 5);
  assert.equal((await host.take('control')).length, 0);
  friend.send({ type: 'suggest', track: song, next: true });
  const [s] = await host.take('suggest');
  assert.equal(s.track.title, 'Song');
  assert.equal(s.next, true);
});
await test('a friend cannot give themself control', async () => {
  friend.send({ type: 'perms', perms: { play: true, seek: true, change: true, queue: true } });
  friend.send({ type: 'control', action: 'next' });
  assert.equal((await host.take('control')).length, 0);
});
await test('each permission opens only its own controls', async () => {
  host.send({ type: 'perms', perms: { play: true, seek: false, change: false, queue: false } });
  assert.equal((await friend.take('perms'))[0].perms.play, true);
  friend.send({ type: 'control', action: 'play', playing: false });
  friend.send({ type: 'control', action: 'next' });
  friend.send({ type: 'suggest', track: song });
  await wait(150);
  assert.deepEqual((await friend.take('denied')).map((d) => d.need), ['change', 'queue']);
  const got = await host.take('control');
  assert.deepEqual(got, [{ type: 'control', action: 'play', from: 'Asha', playing: false }]);
});
await test('song details are cleaned, unknown controls ignored', async () => {
  host.send({ type: 'perms', perms: { play: true, seek: true, change: true, queue: true } });
  await wait(100);
  friend.send({ type: 'control', action: 'song', track: { ...song, link: 'javascript:alert(1)', evil: 'x' } });
  friend.send({ type: 'control', action: 'constructor' });
  friend.send({ type: 'control', action: 'seek', time: -5 });
  const got = await host.take('control');
  assert.equal(got.length, 2);
  assert.deepEqual(got[0].track, song);
  assert.equal(got[1].time, 0);
});
await test('someone joining later gets the current rules', async () => {
  const late = await connect(code, { role: 'guest', name: 'Ravi' });
  assert.equal((await late.take('welcome'))[0].perms.change, true);
  late.ws.close();
});

host.send({ type: 'end' });
await wait(200);
console.log(`${passed} passed`);
process.exit(0);
