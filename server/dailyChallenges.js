import { DEFAULT_VERSION, versionById } from '../shared/versions.js';
import { t } from '../shared/i18n.js';
// Settlement-only daily ranking. No client-submitted results, per-tick work, match hosts or art downloads.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { challengeDay, dailyChallenges, DAILY_VERSION, ROTATING_CHALLENGES, challengePreview } from '../shared/dailyChallenges.js';
import { ACHIEVEMENTS, earnedAchievements, updateCollectionAwards } from '../shared/achievements.js';
import { SCORE_SCALE, BOSS_HP_SCORE, bossHpScore } from '../shared/constants.js';

const COOKIE = 'sp_challenge_identity';
const CAP = 2000;
const RETAIN_DAYS = 8;
const TOTAL_CAP = 20000;
/**
 * 存储格式版本：
 *   5 = 日榜 / 累计积分 / 永久成就全部按官方版本分桶（boards[版本 id]）；二期旧数据整体落进
 *       boards['act2autochess']，即「第二期下半」。
 *   4 = 积分改为 1/100 分整数刻度（3.25× 首领血量按倍率加权），三张表仍在顶层。
 */
const STORAGE_VERSION = 5;
/** 单个目标一天的得分上限（3.25× 挡位），用于校验日榜条目。 */
const MAX_TARGET_SCORE = BOSS_HP_SCORE[3.25];
/** 一张榜（一个官方版本）的日榜、累计与永久收藏。 */
function emptyBoard() {
  return { days: {}, totals: { solo: {}, coop: {} }, achievements: {} };
}
export async function createDailyChallengeBoard({ file, legacyFile = null, now = Date.now, log = console, defaultVersion = DEFAULT_VERSION, enabledVersions = null }) {
  /** 读取接口在没有 ?version= 时展示的版本：大厅默认版本（规程·序列Ⅰ），兜底第二期下半。 */
  const readDefault = versionById(defaultVersion) ? defaultVersion : DEFAULT_VERSION;
  let data = { version: STORAGE_VERSION, rules: DAILY_VERSION, secret: randomBytes(32).toString('hex'),
    rotationStart: challengeDay(now() + 86400000), boards: { [DEFAULT_VERSION]: emptyBoard() } };
  let healthy = true, writing = Promise.resolve();
  let cachedDay = null, cachedRows = {};
  /** 一个版本桶的结构校验 + 老数据回填（v4 时这些检查都在顶层，现按桶重复）。 */
  function validateBoard(versionId, board, rotationStart) {
    if (typeof versionId !== 'string' || !versionId) throw new Error('invalid board version');
    if (!board || typeof board !== 'object' || Array.isArray(board)) throw new Error('invalid board set');
    const days = board.days;
    if (!days || typeof days !== 'object' || Array.isArray(days)) throw new Error('invalid daily board');
    if (Object.keys(days).length > RETAIN_DAYS) throw new Error('too many retained days');
    for (const [day, divisions] of Object.entries(days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !divisions || typeof divisions !== 'object' || Array.isArray(divisions)
        || Object.keys(divisions).some(key => !['solo', 'coop'].includes(key))) throw new Error('invalid daily board');
      for (const rows of Object.values(divisions)) {
        if (!rows || typeof rows !== 'object' || Array.isArray(rows) || Object.keys(rows).length > CAP) throw new Error('invalid division');
        for (const [id, row] of Object.entries(rows)) {
          if (!/^[a-f0-9]{32}$/.test(id) || typeof row?.name !== 'string' || row.name.length > 24
            || !Array.isArray(row.completed) || row.completed.length > 3 || new Set(row.completed).size !== row.completed.length
            || row.completed.some(task => !ROTATING_CHALLENGES.some(c => c.id === task))
            // 当日加权分（存储刻度）：v4 起必填，且不会超过「已完成目标数 × 最高挡位」。
            || !Number.isSafeInteger(row.w) || row.w < 0 || row.w > row.completed.length * MAX_TARGET_SCORE) throw new Error('invalid score entry');
        }
      }
    }
    // 老存档没有永久成就表时补一张空的（与 v4 时代顶层缺失的处理一致，不追溯补发）。
    if (!Object.hasOwn(board, 'achievements') || !board.achievements) board.achievements = {};
    const achievements = board.achievements;
    if (!achievements || typeof achievements !== 'object' || Array.isArray(achievements) || Object.keys(achievements).length > 10000) throw new Error('invalid permanent collection');
    for (const [id, divisions] of Object.entries(achievements)) {
      if (!/^[a-f0-9]{32}$/.test(id) || !divisions || typeof divisions !== 'object' || Array.isArray(divisions)) throw new Error('invalid collector');
      for (const [division, state] of Object.entries(divisions)) {
        if (!['solo', 'coop'].includes(division) || !state || typeof state !== 'object' || Array.isArray(state)
          || !Array.isArray(state.recent) || state.recent.length > 32 || state.recent.some(k => !/^[a-f0-9]{32}$/.test(k))) throw new Error('invalid collection division');
        for (const field of ['progress', 'unlocked']) {
          if (!state[field] || typeof state[field] !== 'object' || Array.isArray(state[field])) throw new Error('invalid collection state');
          for (const [key, value] of Object.entries(state[field])) {
            const def = ACHIEVEMENTS.find(a => a.id === key);
            if (!def || !Number.isSafeInteger(value) || value <= 0
              || (field === 'progress' ? value > def.target : state.progress[key] !== def.target)) throw new Error('invalid achievement value');
          }
        }
      }
    }
    // Backfill only a provable lower bound: overlapping old counters cannot be summed.
    for (const divisions of Object.values(achievements)) for (const state of Object.values(divisions)) {
      if (!state.daily) state.daily = {};
      if (!state.legacyDaily) state.legacyDaily = {};
      if (typeof state.legacyDaily !== 'object' || Array.isArray(state.legacyDaily) || Object.entries(state.legacyDaily).some(([k,v]) => k !== 'collection' || !/^\d{4}-\d{2}-\d{2}$/.test(v))) throw new Error('invalid legacy medal');
      if (typeof state.daily !== 'object' || Array.isArray(state.daily)) throw new Error('invalid daily collection');
      for (const [key, at] of Object.entries(state.daily)) if (!ROTATING_CHALLENGES.some(c => c.id === key) || !Number.isSafeInteger(at) || at <= 0) throw new Error('invalid daily collection');
      const lower = Math.max(0, ...Object.entries(state.progress).filter(([id]) => !['all-core', 'all-covenants'].includes(id)).map(([, n]) => n));
      for (const id of ['clear-ten', 'clear-thirty']) {
        const target = ACHIEVEMENTS.find(a => a.id === id).target;
        state.progress[id] = Math.max(state.progress[id] || 0, Math.min(lower, target));
        if (!state.progress[id]) delete state.progress[id];
        if (state.progress[id] === target && !state.unlocked[id]) state.unlocked[id] = now();
      }
      updateCollectionAwards(state, now());
    }
    for (const [day, divisions] of Object.entries(days)) for (const [division, rows] of Object.entries(divisions)) for (const [id, row] of Object.entries(rows)) {
      const own = achievements[id] ||= {};
      const state = own[division] ||= { progress: {}, unlocked: {}, recent: [], daily: {} };
      for (const task of row.completed) state.daily[task] ||= Date.parse(day + 'T12:00:00+08:00');
      state.legacyDaily ||= {};
      if (day < rotationStart && ['victory','perfect','core'].every(k => row.completed.includes(k))) state.legacyDaily.collection ||= day;
    }
    if (!board.totals || typeof board.totals !== 'object' || Array.isArray(board.totals)
      || Object.keys(board.totals).some(k => !['solo','coop'].includes(k))) throw new Error('invalid cumulative totals');
    for (const division of ['solo','coop']) {
      const rows = board.totals[division];
      if (!rows || typeof rows !== 'object' || Array.isArray(rows) || Object.keys(rows).length > TOTAL_CAP) throw new Error('invalid cumulative division');
      for (const [id, row] of Object.entries(rows)) {
        if (!/^[a-f0-9]{32}$/.test(id) || typeof row?.name !== 'string' || row.name.length > 24
          || !Number.isSafeInteger(row.points) || row.points < SCORE_SCALE) throw new Error('invalid cumulative score');
      }
    }
    return board;
  }
  async function load(source) {
    if ((await fs.stat(source)).size > 16 * 1024 * 1024) throw new Error('leaderboard data too large');
    const raw = await fs.readFile(source, 'utf8');
    const parsed = JSON.parse(raw);
    if (![1, 2, 3, 4, STORAGE_VERSION].includes(parsed.version) || !/^[a-f0-9]{64}$/.test(parsed.secret)) throw new Error('invalid leaderboard data');
    if (parsed.version < STORAGE_VERSION && (!parsed.days || typeof parsed.days !== 'object' || Array.isArray(parsed.days))) throw new Error('invalid leaderboard data');
    // rules 4 是旧的目标集版本（21 个目标未变），迁移时原样沿用。
    if (parsed.version >= 2 && ![3, 4, DAILY_VERSION].includes(parsed.rules)) throw new Error('unsupported rules version; preserve data');
    if (parsed.version < 2 || ![3, 4, DAILY_VERSION].includes(parsed.rules)) {
      // Preserve identity and the old file; easy-task scores never become ultimate/no-AI scores.
      await fs.copyFile(source, source + '.previous-rules', 1).catch(e => { if (e.code !== 'EEXIST') throw e; });
      parsed.version = 2;parsed.rules = DAILY_VERSION;parsed.days = {};
    }
    if (parsed.rules === 3) await fs.copyFile(source, source + '.pre-rotation', 1).catch(e => { if (e.code !== 'EEXIST') throw e; });
    if (!parsed.rotationStart) parsed.rotationStart = challengeDay(now() + 86400000);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(parsed.rotationStart)) throw new Error('invalid rotation start');
    parsed.rules = DAILY_VERSION;
    if (parsed.version < STORAGE_VERSION) {
      // ---- v4 及更早：日榜、累计、永久收藏都在顶层 ----
      if (!Object.hasOwn(parsed, 'achievements')) parsed.achievements = {};
      if (!parsed.achievements || typeof parsed.achievements !== 'object' || Array.isArray(parsed.achievements)) throw new Error('invalid permanent collection');
      if (parsed.version < 3) {
        // Only retained, server-owned daily receipts are provable. Never infer points from medals.
        await fs.copyFile(source, source + '.pre-cumulative', 1).catch(e => { if (e.code !== 'EEXIST') throw e; });
        parsed.totals = { solo: {}, coop: {} };
        for (const day of Object.keys(parsed.days).sort()) for (const [division, rows] of Object.entries(parsed.days[day])) {
          for (const [id, row] of Object.entries(rows)) {
            if (!row?.completed?.length) continue;
            const total = parsed.totals[division][id] ||= { name: row.name, points: 0 };
            total.name = row.name;total.points += row.completed.length;
          }
        }
        parsed.version = 3;
      }
      if (parsed.version < 4) {
        // v3 → v4：积分从「每个目标 1 分」换成 1/100 分整数刻度，日榜补当日加权分。
        // 旧对局一律按 1× 计（当时 3.25× 根本不入榜），所以已完成目标数 × 1 分即可。
        await fs.copyFile(source, source + '.pre-weighted').catch(e => { if (e.code !== 'EEXIST') throw e; });
        for (const rows of Object.values(parsed.totals || {})) for (const row of Object.values(rows)) row.points *= SCORE_SCALE;
        for (const divisions of Object.values(parsed.days)) {
          for (const rows of Object.values(divisions)) {
            for (const row of Object.values(rows)) row.w = row.completed.length * SCORE_SCALE;
          }
        }
        parsed.version = 4;
      }
      // v4 → v5：三张表整体搬进「第二期下半」桶，旧榜原样保留。
      await fs.copyFile(source, source + '.pre-seasons').catch(e => { if (e.code !== 'EEXIST') throw e; });
      parsed.boards = { [DEFAULT_VERSION]: { days: parsed.days, totals: parsed.totals, achievements: parsed.achievements } };
      delete parsed.days;delete parsed.totals;delete parsed.achievements;
      parsed.version = STORAGE_VERSION;
    }
    if (!parsed.boards || typeof parsed.boards !== 'object' || Array.isArray(parsed.boards) || !Object.keys(parsed.boards).length) throw new Error('invalid leaderboard data');
    if (!parsed.recoveryReceipts || typeof parsed.recoveryReceipts !== 'object' || Array.isArray(parsed.recoveryReceipts)) delete parsed.recoveryReceipts;
    for (const [versionId, board] of Object.entries(parsed.boards)) validateBoard(versionId, board, parsed.rotationStart);
    return parsed;
  }
  try { data = await load(file); }
  catch (primaryError) {
    try {
      data = await load(file + '.backup');
      log.info?.('[daily] recovered score store from backup');
    } catch (backupError) {
      if (primaryError.code === 'ENOENT' && backupError.code === 'ENOENT') {
        if (legacyFile) {
          try { data = await load(legacyFile); }
          catch (e) { if (e.code !== 'ENOENT') { healthy = false;log.error('[daily] unreadable legacy store'); } }
        }
      } else { healthy = false;log.error('[daily] no readable store or backup; ranking disabled, game unaffected'); }
    }
  }
  const identities = new WeakMap();
  const signature = id => createHmac('sha256', data.secret).update(id).digest('hex');
  function recoveryIdentity(raw) {
    if (typeof raw !== 'string' || !/^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(raw)) return null;
    const [id, sig] = raw.split('.');
    return timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(signature(id), 'hex')) ? id : null;
  }
  function cookieIdentity(req) {
    const raw = String(req.headers?.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
    return recoveryIdentity(raw);
  }
  function setCookie(res, id) {
    res.setHeader('Set-Cookie', `${COOKIE}=${id}.${signature(id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`);
  }
  function ensureCookie(req, res) {
    let id = cookieIdentity(req);
    if (!id && healthy) { id = randomBytes(16).toString('hex');setCookie(res, id); }
    return id;
  }
  function bindRequest(session, req) {
    const id = cookieIdentity(req);
    if (id && session && !identities.has(session)) identities.set(session, id);
  }
  function sessionOf(req, registry) {
    const bearer = /^Bearer ([a-f0-9]{32})$/i.exec(String(req.headers.authorization || ''));
    return bearer ? registry.byToken(bearer[1]) : null;
  }
  function persist() {
    const snapshot = JSON.stringify(data);
    writing = writing.catch(() => {}).then(async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      const out = await fs.open(file + '.tmp', 'w', 0o600);
      try { await out.writeFile(snapshot);await out.sync(); } finally { await out.close(); }
      await fs.rename(file + '.tmp', file);
      await fs.copyFile(file, file + '.backup.tmp');
      await fs.rename(file + '.backup.tmp', file + '.backup');
      const archive = path.join(path.dirname(file), 'challenge-backups');
      await fs.mkdir(archive, { recursive: true });
      const archiveName = `daily-${challengeDay(now())}.json`;
      await fs.copyFile(file, path.join(archive, archiveName), 1).catch(e => { if (e.code !== 'EEXIST') throw e; });
      const old = (await fs.readdir(archive)).filter(n => /^daily-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().slice(0, -7);
      for (const name of old) await fs.unlink(path.join(archive, name));
    }).catch(() => { healthy = false; log.error('[daily] persistence failed; ranking disabled, game unaffected'); });
    return writing;
  }
  if (healthy) await persist(); // Persist the signing secret before issuing identities.
  /** 一个版本桶（不存在时给空桶读，不落盘）。 */
  function boardOf(versionId) {
    return data.boards[versionId] || emptyBoard();
  }
  /** 写入用：缺桶就建。 */
  function boardFor(versionId) {
    return data.boards[versionId] || (data.boards[versionId] = emptyBoard());
  }
  function trim(board) {
    const oldest = challengeDay(now() - (RETAIN_DAYS - 1) * 86400000);
    for (const day of Object.keys(board.days)) if (day < oldest) delete board.days[day];
  }
  function trimAll() {
    for (const board of Object.values(data.boards)) trim(board);
  }
  trimAll();
  const cacheKey = (versionId, division) => `${versionId}|${division}`;
  function resetCache(versionId = null, division = null) {
    if (versionId == null) { cachedRows = {};cachedDay = null;return; }
    if (division == null) {
      for (const key of Object.keys(cachedRows)) if (key.startsWith(versionId + '|')) delete cachedRows[key];
    } else {
      delete cachedRows[cacheKey(versionId, division)];
    }
  }
  function labelOf(versionId) {
    const entry = versionById(versionId);
    return entry ? String(t(entry.label)) : versionId;
  }
  function hasData(versionId) {
    const board = data.boards[versionId];
    if (!board) return false;
    return Object.keys(board.days).length > 0 || Object.keys(board.achievements).length > 0
      || Object.keys(board.totals.solo).length > 0 || Object.keys(board.totals.coop).length > 0;
  }
  /** 页面上可切换的版本：大厅默认、服务器启用的版本、以及任何已有存档的版本。 */
  function versionChoices() {
    const seen = new Set(), ids = [];
    for (const id of [readDefault, ...(enabledVersions || []), ...Object.keys(data.boards)]) {
      if (!id || seen.has(id) || !versionById(id)) continue;
      seen.add(id);ids.push(id);
    }
    return ids.map(id => ({ id, label: labelOf(id), hasData: hasData(id) }));
  }
  function snapshot(id, division = 'solo', includeRows = true, versionId = readDefault) {
    const board = boardOf(versionId);
    const day = challengeDay(now());
    const today = board.days[day]?.[division]?.[id];
    const total = board.totals[division]?.[id];
    const self = today || total ? { name: total?.name || today.name, completed: today?.completed || [],
      points: today?.w || 0, totalPoints: total?.points || 0, mine: true } : null;
    const base = { ok: healthy, day, division, version: versionId, versionLabel: labelOf(versionId), rankingScope: 'cumulative',
      rotationStart: data.rotationStart, challenges: dailyChallenges([], now(), data.rotationStart).challenges, rows: [], self };
    // No ranking sort or roster serialization until explicitly requested.
    if (!includeRows) return base;
    if (cachedDay !== day) { cachedRows = {};cachedDay = day; }
    const key = cacheKey(versionId, division);
    if (!cachedRows[key]) {
      const rows = Object.entries(board.totals[division] || {}).map(([k, value]) => ({ key: k, ...value }));
      rows.sort((a, b) => b.points - a.points || a.key.localeCompare(b.key));
      let rank = 0, previous = -1;
      cachedRows[key] = rows.map((r, i) => {
        if (r.points !== previous) rank = i + 1;
        previous = r.points;
        return { key: r.key, rank, name: r.name, points: r.points };
      });
    }
    const ranked = cachedRows[key], own = ranked.find(r => r.key === id);
    return { ...base, rows: ranked.slice(0, 100).map(({ key: k, ...r }) => ({ ...r, mine: k === id })),
      total: ranked.length, self: self ? { ...self, ...(own ? { rank: own.rank } : {}) } : null };
  }

  function identityHasData(id) {
    if (!/^[a-f0-9]{32}$/.test(String(id || ''))) return false;
    for (const board of Object.values(data.boards)) {
      const own = board.achievements[id];
      if (own) for (const state of Object.values(own)) {
        if (state && (Object.keys(state.progress || {}).length || Object.keys(state.unlocked || {}).length
          || Object.keys(state.daily || {}).length || Object.keys(state.legacyDaily || {}).length)) return true;
      }
      if ((board.totals.solo?.[id]?.points || 0) + (board.totals.coop?.[id]?.points || 0) > 0) return true;
    }
    return false;
  }
  function mergeIdentities(from, to) {
    if (!healthy || !/^[a-f0-9]{32}$/.test(String(from || '')) || !/^[a-f0-9]{32}$/.test(String(to || '')) || from === to) throw new Error('INVALID_IDENTITY');
    const oldest = challengeDay(now() - (RETAIN_DAYS - 1) * 86400000);
    const at = now();
    for (const board of Object.values(data.boards)) {
      const achievements = board.achievements;
      const source = achievements[from];
      const target = achievements[to] || (achievements[to] = {});
      const overlap = { solo: 0, coop: 0 };
      // 保留期内的同日重复由 days 回执证明；保留期外的只能靠「首次完成时间戳」估计。只减不加，宁可少算也不多算。
      if (source) for (const [div, state] of Object.entries(source)) {
        const own = target[div];
        if (!own || !state.daily) continue;
        for (const [key, stamp] of Object.entries(state.daily)) {
          const mine = own.daily?.[key];
          if (!Number.isSafeInteger(stamp) || !Number.isSafeInteger(mine)) continue;
          const day = challengeDay(stamp);
          if (day < oldest && day === challengeDay(mine)) overlap[div] = (overlap[div] || 0) + 1;
        }
      }
      if (source) for (const [div, state] of Object.entries(source)) {
        const own = target[div] || (target[div] = { progress: {}, unlocked: {}, recent: [], daily: {}, legacyDaily: {} });
        for (const [k, v] of Object.entries(state.progress || {})) own.progress[k] = Math.max(own.progress[k] || 0, v);
        for (const [k, v] of Object.entries(state.unlocked || {})) {
          const cur = own.unlocked[k];
          if (v && (!cur || v < cur)) own.unlocked[k] = v;
        }
        for (const [k, v] of Object.entries(state.daily || {})) {
          const cur = own.daily[k];
          if (v && (!cur || v < cur)) own.daily[k] = v;
        }
        for (const [k, v] of Object.entries(state.legacyDaily || {})) {
          const cur = own.legacyDaily[k];
          if (v && (!cur || String(v) < String(cur))) own.legacyDaily[k] = v;
        }
        own.recent = Array.from(new Set([...(own.recent || []), ...(state.recent || [])])).slice(-32);
      }
      delete achievements[from];
      const days = board.days;
      for (const [day, divs] of Object.entries(days)) {
        for (const [div, rows] of Object.entries(divs)) {
          const src = rows[from];
          if (!src) continue;
          const mine = rows[to];
          if (mine) {
            const missing = (src.completed || []).filter((x) => !(mine.completed || []).includes(x));
            overlap[div] = (overlap[div] || 0) + (src.completed || []).length - missing.length;
            mine.completed = Array.from(new Set([...(mine.completed || []), ...(src.completed || [])])).slice(0, 3);
          } else rows[to] = { ...src, completed: [...(src.completed || [])].slice(0, 3) };
          delete rows[from];
          if (!Object.keys(rows).length) delete divs[div];
        }
        if (!Object.keys(divs).length) delete days[day];
      }
      for (const div of ['solo', 'coop']) {
        const rows = board.totals[div] || (board.totals[div] = {});
        const src = rows[from];
        if (!src) continue;
        delete rows[from];
        const gained = Math.max(0, (src.points || 0) - (overlap[div] || 0));
        if (!gained) continue;
        const mine = rows[to] || (rows[to] = { name: src.name || '', points: 0 });
        mine.points = (mine.points || 0) + gained;
        if (src.name && !mine.name) mine.name = src.name;
      }
      for (const div of ['solo', 'coop']) {
        const own = target[div];
        if (!own) continue;
        updateCollectionAwards(own, at);
        for (const a of ACHIEVEMENTS) {
          if ((own.progress[a.id] || 0) >= a.target && !own.unlocked[a.id]) own.unlocked[a.id] = at;
        }
      }
    }
    resetCache();
    return persist().then(() => true);
  }
  return {
    identityOf(req) { return healthy ? cookieIdentity(req) : null; },
    identityHasData,
    mergeIdentities,
    accountIdentity(req, res) { return healthy ? ensureCookie(req, res) : null; },
    restoreAccountIdentity(res, session, id) {
      if (!healthy || !/^[a-f0-9]{32}$/.test(id)) throw new Error('SCORES_UNAVAILABLE');
      setCookie(res, id);
      if (session) identities.set(session, id);
    },
    // Trusted server-only recovery adapter; never accepted as a client result or identity claim.
    recoveryIdentity: session => identities.get(session) || null,
    restoreRecoveryIdentity(session, id) { if (typeof id === 'string' && /^[a-f0-9]{32}$/.test(id)) identities.set(session, id); },
    ensureCookie,
    bindRequest,
    versionChoices,
    collection(req, res, registry) {
      const id = ensureCookie(req, res), session = sessionOf(req, registry);
      if (session?.connected && id && !identities.has(session)) identities.set(session, id);
      const requested = new URL(req.url || '/', 'http://localhost').searchParams.get('version');
      const versionId = requested && versionById(requested) ? requested : readDefault;
      const own = boardOf(versionId).achievements[id] || {};
      const body = JSON.stringify({ ok: healthy, version: versionId, versionLabel: labelOf(versionId), versions: versionChoices(),
        achievements: ACHIEVEMENTS, unlocked: { solo: own.solo?.unlocked || {}, coop: own.coop?.unlocked || {} },
        legacyDaily: { solo: own.solo?.legacyDaily || {}, coop: own.coop?.legacyDaily || {} },
        daily: { solo: own.solo?.daily || {}, coop: own.coop?.daily || {} }, dailyDefinitions: ROTATING_CHALLENGES.map(({ pass, ...c }) => c),
        progress: { solo: own.solo?.progress || {}, coop: own.coop?.progress || {} } });
      res.statusCode = healthy ? 200 : 503;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Length', Buffer.byteLength(body));res.end(req.method === 'HEAD' ? undefined : body);
    },
    async identity(req, res, registry) {
      const reply = (status, value) => {
        const body = JSON.stringify(value);res.statusCode = status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Length', Buffer.byteLength(body));res.end(body);
      };
      if (!healthy) { reply(503, { ok: false });return; }
      if (req.method === 'GET') {
        const id = cookieIdentity(req);
        reply(id ? 200 : 403, id ? { ok: true, recoveryCode: `${id}.${signature(id)}` } : { ok: false });return;
      }
      if (req.method !== 'POST') { reply(405, { ok: false });return; }
      const origin = req.headers.origin;
      if (origin && (() => { try { return new URL(origin).host !== req.headers.host; } catch { return true; } })()) { reply(403, { ok: false });return; }
      const length = Number(req.headers['content-length']);
      if (!Number.isInteger(length) || length <= 0 || length > 512 || !String(req.headers['content-type']).startsWith('application/json')) { reply(400, { ok: false });return; }
      let body = '';
      for await (const chunk of req) { body += chunk; if (Buffer.byteLength(body) > 512) { reply(413, { ok: false });return; } }
      let id;
      try { id = recoveryIdentity(JSON.parse(body).recoveryCode); } catch { /* invalid recovery file */ }
      if (!id) { reply(400, { ok: false });return; }
      setCookie(res, id);
      const session = sessionOf(req, registry);
      if (session?.connected) identities.set(session, id);
      reply(200, { ok: true });
    },
    // Binding requires the existing live session bearer token. The signed HttpOnly cookie survives a restart;
    // same browser shares one ranking identity, while its multiple game sessions cannot accumulate >3/day.
    async handle(req, res, registry) {
      const params = new URL(req.url || '/', 'http://localhost').searchParams;
      const division = params.get('division') || 'solo';
      if (!['solo', 'coop'].includes(division)) {
        res.statusCode = 400;res.setHeader('Content-Type', 'application/json');res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ ok: false, error: 'invalid division' }));return;
      }
      const requested = params.get('version');
      const versionId = requested && versionById(requested) ? requested : readDefault;
      const id = ensureCookie(req, res);
      const session = sessionOf(req, registry);
      if (session?.connected && !identities.has(session)) identities.set(session, id);
      const includeRows = params.get('ranking') !== '0';
      const view = snapshot(id, division, includeRows, versionId);
      if (!includeRows) view.preview = challengePreview(now(), data.rotationStart);
      view.versions = versionChoices();
      const body = JSON.stringify(view);
      res.statusCode = healthy ? 200 : 503;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Length', Buffer.byteLength(body));
      res.end(req.method === 'HEAD' ? undefined : body);
    },
    record(room, result, registry, proof) {
      // 版本桶：房间不带版本（null）就是模型默认的第二期下半；其余按注册表里的版本 id 分桶。
      const raw = result?.version ?? room.version ?? null;
      const versionId = raw == null ? DEFAULT_VERSION : (versionById(raw) ? raw : null);
      if (!versionId) return;
      if (!healthy || result?.difficulty !== 'ABYSS' || room.test === true || result?.test === true || (room.content && room.content.vanilla !== true) || !Array.isArray(result?.players)) return;
      // 记分的首领血量挡位：1× 每目标 1 分，3.25× 每目标 3.25 分；其它值一律拒收。
      const weight = proof ? bossHpScore(proof.bossHp) : 0;
      if (!proof || !/^[a-f0-9]{32}$/.test(proof.runId) || proof.usedAI !== false || proof.difficulty !== 'ABYSS' || !weight || !Array.isArray(proof.participants)) return;
      const { participants, mode: division } = proof;
      const ids = new Set(participants.map(p => p.playerId));
      if (participants.some(p => p.isBot !== false) || ids.size !== participants.length
        || (division === 'solo' ? participants.length !== 1 : division !== 'coop' || participants.length < 2 || participants.length > 6)
        || result.players.length !== participants.length || result.players.some(p => !ids.has(p?.playerId) || p.isBot)) return;
      if (proof.durableRecovery && data.recoveryReceipts?.[proof.runId]) return {};
      const board = boardFor(versionId);
      trim(board);
      const startedAt = Number.isFinite(proof.startedAt) && proof.startedAt > 0 && proof.startedAt <= now() ? proof.startedAt : now();
      const day = challengeDay(startedAt);
      const dailyEligible = day >= challengeDay(now() - (RETAIN_DAYS - 1) * 86400000);
      let changed = false;
      const newlyUnlocked = {};
      Object.defineProperty(newlyUnlocked, 'feedback', { value: {} });
      for (const player of result.players) {
        if (!player?.playerId || player.isBot || player.left) continue;
        const seat = room.seatOf(player.playerId);
        const session = registry.byPlayerId.get(player.playerId);
        const id = session && identities.get(session);
        if (!id || !seat || seat.isBot || seat.left) continue;
        const earned = earnedAchievements(result, player.playerId);
        if (!earned.length) continue;
        if (board.achievements[id]?.[division]?.recent.includes(proof.runId)) continue;
        if (board.achievements[id] || Object.keys(board.achievements).length < 10000) {
          const collection = board.achievements[id] || (board.achievements[id] = {});
          const state = collection[division] || (collection[division] = { progress: {}, unlocked: {}, recent: [], daily: {} });
          state.recent = [...state.recent, proof.runId].slice(-32);
          const added = [], at = now();
          const changes = [];
          newlyUnlocked.feedback[player.playerId] = { day, changes, completed: [], tasks: dailyChallenges([], startedAt, data.rotationStart).challenges };
          for (const key of earned) {
            const target = ACHIEVEMENTS.find(a => a.id === key).target;
            if ((state.progress[key] || 0) >= target) continue;
            const before = state.progress[key] || 0;
            state.progress[key] = before + 1;changed = true;
            changes.push({ id: key, before, after: state.progress[key], target });
            if (state.progress[key] === target) { state.unlocked[key] = at;added.push({ id: key, division, at }); }
          }
          for (const key of updateCollectionAwards(state, at)) { added.push({ id: key, division, at });changed = true; }
          if (added.length) newlyUnlocked[player.playerId] = added;
        }
        const record = { ...result, end: 'settled', t: startedAt, selfId: player.playerId, content: null };
        const done = dailyChallenges([record], record.t, data.rotationStart).challenges.filter(c => c.done).map(c => c.id);
        if (newlyUnlocked.feedback[player.playerId]) newlyUnlocked.feedback[player.playerId].completed = done;
        const state = board.achievements[id]?.[division];
        if (state) for (const key of done) if (!state.daily[key]) { state.daily[key] = now();changed = true; }
        if (!done.length || !dailyEligible) continue;
        const dayBoards = board.days[day] || (board.days[day] = {});
        const dayBoard = dayBoards[division] || (dayBoards[division] = {});
        if (!dayBoard[id] && Object.keys(dayBoard).length >= CAP) continue;
        const totals = board.totals[division];
        if (!totals[id] && Object.keys(totals).length >= TOTAL_CAP) continue;
        const previous = dayBoard[id]?.completed || [];
        const completed = [...new Set([...previous, ...done])].slice(0, 3);
        if (state && day < data.rotationStart && completed.length === 3) {
          state.legacyDaily ||= {};
          if (!state.legacyDaily.collection) { state.legacyDaily.collection = day;changed = true; }
        }
        if (completed.length === previous.length) continue;
        const name = String(session.name || player.name || '').slice(0, 24);
        const gained = completed.length - previous.length;
        // 得分按本局开的挡位加权：1× 每目标 1 分，3.25× 每目标 3.25 分（已换算成存储刻度）。
        const added = gained * weight;
        const points = (totals[id]?.points || 0) + added;
        if (!Number.isSafeInteger(points)) continue;
        // Day receipts and permanent totals share the same atomic snapshot / backup.
        // Trimming old receipts never trims totals; expired runs cannot re-add points.
        totals[id] = { name, points };
        dayBoard[id] = { name, completed, w: (dayBoard[id]?.w || 0) + added };
        if (newlyUnlocked.feedback[player.playerId]) newlyUnlocked.feedback[player.playerId].pointsAdded = added;
        changed = true;
      }
      if (proof.durableRecovery) {
        data.recoveryReceipts ||= {};
        for (const [id, at] of Object.entries(data.recoveryReceipts)) if (at < now() - 8 * 86400000) delete data.recoveryReceipts[id];
        data.recoveryReceipts[proof.runId] = now();
        changed = true;
      }
      if (changed) { resetCache(versionId, division); void persist(); }
      return newlyUnlocked;
    },
    flush: () => writing,
    snapshot: (division = 'solo', versionId = readDefault) => snapshot(null, division, true, versionId),
  };
}
