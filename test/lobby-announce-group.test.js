// test/lobby-announce-group.test.js — the co-op room option 「播报到 QQ 群」 (room.setAnnounceGroup {on}; 改编版自研,
// 2026-11-16): on by default, host-only, before the match only, co-op rooms only; room.state omits the key while it is on
// and carries `announceGroup: false` when the host turned it off; /api/admin/rooms reports the flag for the group bot.
import { describe, test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { startServer } from '../server/index.js';
import { StubMatch } from '../server/match/StubMatch.js';
import { TestClient } from './helpers/wsClient.js';
import { ERR } from '../shared/constants.js';
import { validateC2S } from '../shared/protocol.js';

function clientPool(getUrl) {
  const open = new Set();
  return {
    async connect() { const c = await TestClient.connect(getUrl()); open.add(c); return c; },
    async player(name, token) {
      const c = await this.connect();
      const w = await c.hello(name, token);
      c.id = w.playerId;
      c.token = w.token;
      return c;
    },
    async closeAll() {
      await Promise.all([...open].map((c) => c.terminate().catch(() => {})));
      open.clear();
    },
  };
}
const quietLog = () => {
  const errors = [];
  return { errors, log: { info() {}, warn() {}, debug() {}, error: (...a) => errors.push(a.map(String).join(' ')) } };
};
const ok = async (c, msg) => { const r = await c.request(msg); assert.equal(r.t, 'ok', `${msg.t}: ${JSON.stringify(r)}`); return r; };
const err = async (c, msg, code) => { const r = await c.request(msg); assert.equal(r.t, 'error', JSON.stringify(r)); assert.equal(r.code, code, JSON.stringify(r)); return r; };
const seatOf = (state, id) => state.seats.find((s) => s && s.playerId === id) || null;
async function createRoom(c, mode = 'coop') {
  await ok(c, { t: 'room.create', mode, difficulty: 'NORMAL' });
  return c.waitFor('room.state', (s) => s.hostId === c.id && s.mode === mode);
}
async function joinRoom(c, code) {
  await ok(c, { t: 'room.join', code });
  return c.waitFor('room.state', (s) => s.code === code && !!seatOf(s, c.id));
}

test('protocol: room.setAnnounceGroup takes exactly a boolean `on`', () => {
  assert.equal(validateC2S({ t: 'room.setAnnounceGroup', on: true }), null);
  assert.equal(validateC2S({ t: 'room.setAnnounceGroup', on: false }), null);
  for (const on of [undefined, null, 1, 0, 'true', 'yes', {}, []]) {
    assert.notEqual(validateC2S({ t: 'room.setAnnounceGroup', on }), null, JSON.stringify(on));
  }
});

describe('room.setAnnounceGroup (lobby)', () => {
  let srv;
  let pool;
  const cap = quietLog();
  const TOKEN = 'test-admin-token';
  before(async () => {
    process.env.SP_ADMIN_TOKEN = TOKEN;
    srv = await startServer({ port: 0, host: '127.0.0.1', log: cap.log, MatchClass: StubMatch, lobbyGraceMs: 60_000 });
    pool = clientPool(() => `ws://127.0.0.1:${srv.port}/ws`);
  });
  afterEach(async () => { await pool.closeAll(); });
  after(async () => {
    await srv?.close();
    delete process.env.SP_ADMIN_TOKEN;
    assert.deepEqual(cap.errors, [], 'no server errors logged');
  });

  test('on by default (the key is omitted); host-only; a guest stays ready when the host turns it off', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    assert.equal(st.announceGroup, undefined, 'a default room.state stays identical');
    const guest = await pool.player('Guest');
    const js = await joinRoom(guest, st.code);
    assert.equal(js.announceGroup, undefined);
    await err(guest, { t: 'room.setAnnounceGroup', on: false }, ERR.NOT_HOST);
    await ok(guest, { t: 'room.ready', ready: true });
    await host.waitFor('room.state', (s) => seatOf(s, guest.id)?.ready);
    await ok(host, { t: 'room.setAnnounceGroup', on: false });
    const off = await guest.waitFor('room.state', (s) => s.announceGroup === false);
    // the switch decides nothing about the match: the guest's ready stays
    assert.equal(seatOf(off, guest.id).ready, true);
    // the same value again changes nothing; on clears the key
    await ok(host, { t: 'room.setAnnounceGroup', on: false });
    await ok(host, { t: 'room.setAnnounceGroup', on: true });
    await guest.waitFor('room.state', (s) => s.announceGroup === undefined);
    // a malformed value never reaches the lobby
    await err(host, { t: 'room.setAnnounceGroup', on: 'yes' }, ERR.BAD_MSG);
  });

  test('solo rooms are never announced: refused', async () => {
    const host = await pool.player('Solo');
    const st = await createRoom(host, 'solo');
    assert.equal(st.announceGroup, undefined);
    await err(host, { t: 'room.setAnnounceGroup', on: false }, ERR.BAD_TARGET);
  });

  test('locked once the match runs; the room keeps it for the next match and a new host', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await ok(host, { t: 'room.setAnnounceGroup', on: false });
    await guest.waitFor('room.state', (s) => s.announceGroup === false);
    await ok(guest, { t: 'room.ready', ready: true });
    await host.waitFor('room.state', (s) => seatOf(s, guest.id)?.ready);
    await ok(host, { t: 'room.start' });
    await guest.waitFor('room.state', (s) => s.inMatch);
    await err(host, { t: 'room.setAnnounceGroup', on: true }, ERR.ROOM_STARTED);
    // the stub match ends once every human confirmed the briefing → back in the lobby with the option kept
    guest.clearInbox();
    await ok(host, { t: 'g.infoReady' });
    await ok(guest, { t: 'g.infoReady' });
    const back = await guest.waitFor('room.state', (s) => !s.inMatch);
    assert.equal(back.announceGroup, false);
    // host migration keeps the room's settings
    await ok(host, { t: 'room.leave' });
    const migrated = await guest.waitFor('room.state', (s) => s.hostId === guest.id);
    assert.equal(migrated.announceGroup, false);
    await ok(guest, { t: 'room.setAnnounceGroup', on: true });
    await guest.waitFor('room.state', (s) => s.announceGroup === undefined);
  });

  test('/api/admin/rooms reports the flag for the group bot', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const res = await fetch(`http://127.0.0.1:${srv.port}/api/admin/rooms?token=${TOKEN}`);
    assert.equal(res.status, 200, 'admin token accepted');
    const body = await res.json();
    const row = body.rooms.find((r) => r.code === st.code);
    assert.equal(row.announceGroup, true, 'on by default');
    await ok(host, { t: 'room.setAnnounceGroup', on: false });
    const after = await (await fetch(`http://127.0.0.1:${srv.port}/api/admin/rooms?token=${TOKEN}`)).json();
    assert.equal(after.rooms.find((r) => r.code === st.code).announceGroup, false);
  });
});
