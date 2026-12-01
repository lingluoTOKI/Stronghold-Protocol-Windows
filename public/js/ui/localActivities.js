import { subscribeAchievements } from './achievementNotices.js';
import { useEffect, useState } from '../../vendor/hooks.module.js';
import { html, Button } from './components.js';
import { t, N_, tName } from '../../../shared/i18n.js';
import { challengeDay } from './dailyChallenges.js';
import { identity } from '../net.js';
import { useStore } from '../store.js';
import { shownVersion } from '../versions.js';
import { MedalBoard } from './medalBoard.js';
import { ChallengeMedal } from './challengeMedal.js';
import { ChallengeIdentity } from './challengeIdentity.js';
import { CovenantRequirement } from './covenantRequirement.js';
import { scoreText } from '../../../shared/constants.js';
const LEVELS = [N_('基础挑战'), N_('进阶挑战'), N_('高阶挑战')];
export function DailyActivities() {
  const [showBoard, setShowBoard] = useState(false);
  const [now, setNow] = useState(Date.now), [board, setBoard] = useState(null), [failed, setFailed] = useState(false);
  const [division, setDivision] = useState('solo'), [revision, setRevision] = useState(0), [ranking, setRanking] = useState(false);
  const [lastRefresh, setLastRefresh] = useState(0), [collection, setCollection] = useState(null), [showCollection, setShowCollection] = useState(false);
  const [visible, setVisible] = useState(() => !globalThis.document?.hidden);
  // 榜单按官方版本分开：默认跟随大厅/房间当前显示的版本，也可以就地切到别的版本看旧榜。
  const shown = useStore(shownVersion);
  const [pickedVersion, setPickedVersion] = useState(null);
  const version = pickedVersion || shown;
  useEffect(() => { setPickedVersion(null); }, [shown]);
  const day = challengeDay(now);
  useEffect(() => subscribeAchievements(kind => { if (kind === 'settlement') setRevision(v => v + 1); }), []);
  useEffect(() => {
    const tick = () => { setNow(Date.now());setVisible(!document.hidden); };
    const timer = setInterval(tick, 15000);document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer);document.removeEventListener('visibilitychange', tick); };
  }, []);
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController(), token = identity.getToken();setFailed(false);setBoard(null);
    fetch(`/api/daily-challenges?division=${division}&ranking=${ranking ? 1 : 0}&version=${encodeURIComponent(version)}`, { credentials: 'same-origin', signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(async r => { if (!r.ok) throw new Error('unavailable');return r.json(); })
      .then(v => { if (!v.ok || v.division !== division || v.version !== version || !Array.isArray(v.challenges)) throw new Error('invalid');if (!controller.signal.aborted) setBoard(v); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [day, revision, division, ranking, visible, version]);
  useEffect(() => {
    if ((!showCollection && !showBoard) || !visible) return;
    const controller = new AbortController(), token = identity.getToken();
    fetch(`/api/achievements?version=${encodeURIComponent(version)}`, { credentials: 'same-origin', signal: controller.signal, headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(async r => { if (!r.ok) throw new Error('unavailable');return r.json(); })
      .then(v => { if (!controller.signal.aborted) setCollection(v); }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [showCollection, showBoard, revision, visible, version]);
  const completed = new Set(board?.self?.completed || []);
  const seconds = Math.ceil((Date.parse(day + 'T00:00:00+08:00') + 86400000 - now) / 1000);
  const refresh = () => { if (Date.now() - lastRefresh < 15000) return;setLastRefresh(Date.now());setRevision(v => v + 1); };
  return html`<div data-testid="daily-activities"><section class="local-activities">
    <h2>${t('每日挑战')} <small>${day} · ${t('北京时间')} · ${t('距换日：{time}', { time: `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds % 3600 / 60)).padStart(2,'0')}` })}${board?.versionLabel ? ' · ' + t(board.versionLabel) : ''}</small></h2>
    ${(board?.versions || []).filter(v => v.hasData || v.id === version).length > 1 ? html`<div class="daily-division" role="group" aria-label=${t('统计版本')}>
      ${(board.versions || []).filter(v => v.hasData || v.id === version).map(v => html`<${Button} key=${v.id} size="sm" variant=${v.id === version ? 'primary' : 'secondary'} aria-pressed=${v.id === version} onClick=${() => setPickedVersion(v.id)}>${t(v.label)}<//>`)}
    </div>` : null}
    <div class="daily-division" role="group" aria-label=${t('榜单分组')}>
      <${Button} variant=${division === 'solo' ? 'primary' : 'secondary'} aria-pressed=${division === 'solo'} onClick=${() => setDivision('solo')}>${t('单人榜')}<//>
      <${Button} variant=${division === 'coop' ? 'primary' : 'secondary'} aria-pressed=${division === 'coop'} onClick=${() => setDivision('coop')}>${t('多人榜（2–6 真人）')}<//>
      <${Button} class="medal-showcase-entry" variant="secondary" aria-haspopup="dialog" onClick=${() => setShowBoard(true)}>${t('奖章背景板')}<//>
    </div>
    ${showBoard ? html`<${MedalBoard} data=${collection} division=${division} daily=${true} failed=${failed} onClose=${() => setShowBoard(false)} />` : null}
    <p><strong>${t('入榜要求：终极模拟、首领血量 1× 或 3.25×（3.25× 每项目标记 3.25 分）、全程无 AI 队友及 AI 托管。')}</strong></p>
    <div class="permanent-tools"><details class="medal-preview"><summary>${t('获得规则与计次说明')}</summary>
      <p>${t('积分长期累计，每天每项目标首次完成加 1 分；3.25 倍首领血量的对局该项记 3.25 分，每榜每天最多 9.75 分。七天轮换重复后仍可获取新一天的积分。单人、多人分榜，同分并列。')}</p>
      <p>${t('21 个目标分成七天，每天三项，周内目标不重复，第八天重复第一天。每项 1 分（3.25 倍记 3.25 分），同分并列。')}</p>
      <p>${t('单人榜仅收独立模拟；多人榜仅收开局 2–6 名真人的同盟模拟。开局人数决定分组，不按结算剩余人数改组。')}</p>
      <p>${t('任意队友开启过 AI 托管，整局不计分，关闭托管也不恢复资格；普通掉线重连不会直接取消资格。')}</p>
      <p>${t('开局锁定当天目标，跨零点仍计入开局日期；超过 8 天的对局不补入已清理的日榜。已获得的每日章永久收藏。')}</p>
      <p>${t('不同盟约目标可分不同对局完成，不要求同一局同时激活。全部目标要求本人存活通关。')}</p>
      <p>${t('旧成绩和旧章保留，轮换从更新后的新一天开始。本地导入不能增加服务器积分。')}</p>
    </details>
    <${ChallengeIdentity} onRestored=${() => { setCollection(null);setRevision(v => v + 1); }} /></div>
    ${failed ? html`<p role="alert">${t('排行榜暂不可用，未用本地战绩替代服务器积分。')}</p>` : null}
    ${!board && !failed ? html`<p role="status">${t('正在读取服务器挑战档案…')}</p>` : null}
    <div class="local-activities__grid">${(board?.challenges || []).map(c => html`<article key=${c.id} class=${completed.has(c.id) ? 'is-complete' : ''}>
      <span class="local-activities__state">${t(LEVELS[c.tier])} · 1 ${t('积分')}</span><${ChallengeMedal} kind=${c.id} earned=${completed.has(c.id)} label=${t(c.name)} />
      <h3>${t(c.name)}</h3><p>${t(c.goal)}</p><${CovenantRequirement} covenant=${c.covenant} />
      <strong class="local-activities__state">${completed.has(c.id) ? t('已完成') : t('待挑战')}</strong>
    </article>`)}</div>
    <p>${t('本榜累计积分：{n}', { n: scoreText(board?.self?.totalPoints) })}</p>
    <p>${t('本榜今日积分：{n} 分（{done}/3 个目标）', { n: scoreText(board?.self?.points), done: completed.size })} ${completed.size === 3 ? '✓' : ''}</p>
    ${board?.preview ? html`<details class="medal-preview"><summary>${t('未来七天目标')}</summary>${board.preview.map(p => html`<p key=${p.day}><strong>${p.day}</strong> · ${p.challenges.map(c => `${t(c.name)}${c.covenant ? ' · ' + tName(c.covenant.bondName) : ''}`).join(' / ')}</p>`)}</details>` : null}
    <details class="medal-preview" onToggle=${e => setShowCollection(e.currentTarget.open)}><summary>${t('每日章收藏')}</summary>
      ${showCollection && collection?.legacyDaily?.[division]?.collection ? html`<div class="daily-collection"><${ChallengeMedal} kind="legacy-collection" earned=${true} label=${t('协约履行章')} /><p>${t('协约履行章')} · ${t('旧章')} · ${t('已获得')}</p></div>` : null}
      ${showCollection ? html`<div class="local-activities__grid">${(collection?.dailyDefinitions || []).map(c => html`<article key=${c.id}>
        <${ChallengeMedal} kind=${c.id} earned=${!!collection?.daily?.[division]?.[c.id]} label=${t(c.name)} /><h3>${t(c.name)} ${tName(c.covenant?.bondName || '')}</h3><p>${t(c.goal)}</p><${CovenantRequirement} covenant=${c.covenant} />
        <p>${collection?.daily?.[division]?.[c.id] ? t('已获得') : t('未获得')}</p></article>`)}</div>` : null}
    </details>
  </section>
  <section class="local-activities daily-ranking" data-testid="daily-ranking"><h2>${t('每日挑战累计积分榜')}</h2>
    <${Button} variant="secondary" onClick=${() => setRanking(v => !v)}>${ranking ? t('收起排行榜') : t('查看排行榜')}<//>
    ${ranking ? html`<${Button} variant="secondary" disabled=${now - lastRefresh < 15000} onClick=${refresh}>${t('刷新榜单')}<//>
      <p>${t('本服累计榜 · 展示前 100 条，个人名次单独显示 · 同分并列')}</p>
      ${board?.self?.rank ? html`<p>${t('我的名次：{rank} · 积分：{points}', { rank: board.self.rank, points: scoreText(board.self.totalPoints) })}</p>` : null}
      ${board?.rows?.length ? html`<table><thead><tr><th>${t('名次')}</th><th>${t('博士代号')}</th><th>${t('积分')}</th></tr></thead><tbody>${board.rows.map((r,i) => html`<tr key=${i} class=${r.mine ? 'is-self' : ''}><td>${r.rank}</td><td>${r.name}</td><td>${scoreText(r.points)}</td></tr>`)}</tbody></table>` : html`<p>${t('暂无累计积分记录。')}</p>`}` : null}
  </section></div>`;
}
