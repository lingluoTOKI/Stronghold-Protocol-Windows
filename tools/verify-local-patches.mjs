#!/usr/bin/env node
// 改编版独有资产校验器
//
// 用途：每次从上游同步（merge / cherry-pick）之后跑一遍，逐项确认
//      「本改编版独有功能与补丁」一个都没丢。
//
// 用法：node tools/verify-local-patches.mjs
//      退出码 0 = 全部保留；1 = 有缺失项（表格里标 FAIL / MISSING）
//
// 说明：这份清单与 docs/1UPSTREAM-SYNC-PROMPT.md 的「附·第五节」一一对应。
//      新增独有功能时，请同步在这里加一条检查。

import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** 账号子系统的锚点文件：它不在时整组标 SKIP（账号代码在 local/account-binding） */
const ACCOUNT_ANCHOR = 'server/accounts/client.js';

/** 读取文件内容；不存在返回 null */
function read(rel) {
  const abs = join(ROOT, rel);
  try {
    if (!existsSync(abs) || statSync(abs).isDirectory()) return null;
    return readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

/**
 * 检查项：
 *   group   分组（对应文档里的功能编号）
 *   label   人类可读的说明
 *   file    相对路径（单文件检查）
 *   files   多文件存在性检查
 *   pattern 必须出现的内容（正则）
 *   absent  必须不出现的内容（正则）
 *   count   精确计数：{ pattern, expect }
 */
const CHECKS = [
  // ── 1. 六人房全套 ─────────────────────────────────────────────
  { group: '1 六人房', label: 'MAX_SEATS = 6', file: 'shared/constants.js', pattern: /MAX_SEATS\s*=\s*6/ },
  { group: '1 六人房', label: 'largeRoomBountyCards（九张悬赏）', file: 'server/match/choices.js', pattern: /largeRoomBountyCards/ },
  { group: '1 六人房', label: 'SIX_PLAYER_BEACON_ROUNDS', file: 'server/match/match/phases.js', pattern: /SIX_PLAYER_BEACON_ROUNDS/ },
  { group: '1 六人房', label: 'openingBans.js 存在', file: 'shared/openingBans.js', pattern: /BAN/ },
  { group: '1 六人房', label: 'bossHpOverride（六人血池 ×200%）', file: 'server/match/gamedata.js', pattern: /bossHpOverride/ },
  { group: '1 六人房', label: 'startingSeatCount（Match 构造）', file: 'server/match/Match.js', pattern: /startingSeatCount/ },

  // ── 2/4. 倍速与跳过本场 ───────────────────────────────────────
  { group: '2 倍速', label: 'cycleSpeed', file: 'public/js/battle/runner.js', pattern: /cycleSpeed/ },
  { group: '2 倍速', label: 'SpeedButton', file: 'public/js/ui/hud.js', pattern: /SpeedButton/ },
  { group: '4 跳过', label: 'skipBattle', file: 'public/js/battle/runner.js', pattern: /skipBattle/ },
  { group: '4 跳过', label: 'skipReady', file: 'public/js/battle/runner.js', pattern: /skipReady/ },
  { group: '4 跳过', label: 'SkipButton', file: 'public/js/ui/hud.js', pattern: /SkipButton/ },

  // ── 5. 聊天 ──────────────────────────────────────────────────
  { group: '5 聊天', label: 'chat.js 存在', file: 'public/js/ui/chat.js', pattern: /chat/ },
  { group: '5 聊天', label: 'g.chat 协议', file: 'shared/protocol.js', pattern: /chat/ },
  { group: '5 聊天', label: 'CHAT_COOLDOWN_MS', file: 'shared/constants.js', pattern: /CHAT_COOLDOWN_MS/ },
  { group: '5 聊天', label: 'intents 处理 chat', file: 'server/match/match/intents.js', pattern: /chat/ },

  // ── 6. 公告栏 ────────────────────────────────────────────────
  { group: '6 公告', label: 'announcements.json 存在', file: 'announcements.json', pattern: /updatedAt/ },
  { group: '6 公告', label: 'announcements.js 服务端', file: 'server/http/announcements.js', pattern: /.+/ },
  { group: '6 公告', label: 'GET /api/announcements', file: 'server/http/routes.js', pattern: /api\/announcements/ },
  { group: '6 公告', label: '公告轮询 60 秒', file: 'public/js/screens/title.js', pattern: /60000/ },

  // ── 7. 在线人数 ──────────────────────────────────────────────
  { group: '7 在线人数', label: 'GET /api/online', file: 'server/http/routes.js', pattern: /api\/online/ },

  // ── 8. 公共匹配 ──────────────────────────────────────────────
  { group: '8 匹配', label: 'MATCH_TARGET', file: 'server/lobby.js', pattern: /MATCH_TARGET/ },
  { group: '8 匹配', label: 'setBossHp（房间设置）', file: 'server/lobby.js', pattern: /setBossHp/ },

  // ── 9. 监控大屏 ──────────────────────────────────────────────
  { group: '9 监控', label: 'monitor.html 存在', file: 'public/monitor.html', pattern: /monitor/ },
  { group: '9 监控', label: 'monitor.html 无内联 onclick（应为 0）', file: 'public/monitor.html', count: { pattern: /onclick=/g, expect: 0 } },
  { group: '9 监控', label: 'monitor.js 存在', file: 'public/js/monitor.js', pattern: /.+/ },
  { group: '9 监控', label: 'api/admin/restart（应为 1）', file: 'server/http/routes.js', count: { pattern: /api\/admin\/restart/g, expect: 1 } },
  { group: '9 监控', label: 'api/admin/kickall', file: 'server/http/routes.js', pattern: /kickall/ },

  // ── 10. 本机/PC/安卓联机 ─────────────────────────────────────
  { group: '10 联机', label: '3 个 bat 齐全', files: ['本机当服务器.bat', '启动游戏.bat', '连接服务器.bat'] },
  { group: '10 联机', label: "launch.mjs 监听 '::'", file: 'scripts/launch.mjs', pattern: /env\.HOST\s*\|\|\s*'::'/ },
  { group: '10 联机', label: "DEFAULT_BIND_HOST = '::'", file: 'server/http/config.js', pattern: /DEFAULT_BIND_HOST\s*=\s*'::'/ },
  { group: '10 联机', label: 'proxy.js proxyTo', file: 'server/http/proxy.js', pattern: /proxyTo/ },

  // ── 补丁：首领血量 / 部署位 ──────────────────────────────────
  { group: '补丁', label: 'BOSS_HP_OPTIONS [1, 3.25]', file: 'shared/constants.js', pattern: /BOSS_HP_OPTIONS\s*=\s*Object\.freeze\(\s*\[1,\s*3\.25\]\s*\)/ },
  { group: '补丁', label: 'BossHpPicker（房间 UI）', file: 'public/js/screens/room.js', pattern: /BossHpPicker/ },
  { group: '补丁', label: '.bosshp 样式', file: 'public/css/screens/room.css', pattern: /bosshp/ },
  { group: '补丁', label: 'deployCap = 8', file: 'data/config.json', pattern: /"deployCap"\s*:\s*8/ },

  // ── 补丁：素材守卫 / BGM / 长缓存 ────────────────────────────
  { group: '补丁', label: '素材守卫（≥10 人才拦，title.js）', file: 'public/js/screens/title.js', pattern: /humans\s*>=\s*10/ },
  { group: '补丁', label: 'countImportedFiles（素材导入计数）', file: 'public/js/screens/title.js', pattern: /countImportedFiles/ },
  { group: '补丁', label: 'BGM 启动时强制关', file: 'public/js/ui/settings.js', pattern: /bgm\s*:\s*0/ },
  { group: '补丁', label: 'BGM 默认值 = 0', file: 'public/js/ui/gameLogic/settings.js', pattern: /bgm\s*:\s*0/ },
  { group: '补丁', label: 'IMMUTABLE_JSON（/data/ 长缓存）', file: 'server/http/static.js', pattern: /IMMUTABLE_JSON/ },

  // ── 账号绑定子系统（2026-11-14 移入独立分支 local/account-binding）──
  // 这一组代码已提交在 local/account-binding（fcfdb83a），同步分支上有意不含它。
  // 所以用 optional 锚点：锚点文件不在本分支时整组标 SKIP，不算失败。
  // 合回账号分支后锚点存在，整组自动恢复逐项校验。
  { group: '账号', optional: ACCOUNT_ANCHOR, label: 'challenges.js', file: 'server/accounts/challenges.js', pattern: /.+/ },
  { group: '账号', optional: ACCOUNT_ANCHOR, label: 'client.js', file: 'server/accounts/client.js', pattern: /.+/ },
  { group: '账号', optional: ACCOUNT_ANCHOR, label: 'store.js', file: 'server/accounts/store.js', pattern: /.+/ },
  { group: '账号', optional: ACCOUNT_ANCHOR, label: 'worker.js', file: 'server/accounts/worker.js', pattern: /.+/ },
  // http.js 早就随 718ee7f4 进了同步分支，所以它不带锚点、单独校验
  { group: '账号', label: 'http.js createAccounts', file: 'server/accounts/http.js', pattern: /createAccounts|createAccountStore/ },
  { group: '账号', optional: ACCOUNT_ANCHOR, label: 'index.js 接线 createAccounts', file: 'server/index.js', pattern: /createAccounts/ },
  { group: '账号', optional: ACCOUNT_ANCHOR, label: 'ACCOUNT-BINDING-PLAN.md', file: 'docs/ACCOUNT-BINDING-PLAN.md', pattern: /.+/ },
  { group: '账号', optional: ACCOUNT_ANCHOR, label: '5 个 account 测试', files: [
    'test/account-browser-e2e.test.js', 'test/account-challenges.test.js',
    'test/account-e2e-live.test.js', 'test/account-http.test.js', 'test/account-store.test.js',
  ] },
  { group: '账号', optional: ACCOUNT_ANCHOR, label: 'test/bot/ 账号桥接脚本', file: 'test/bot/README.md', pattern: /.+/ },

  // ── 未提交：其他新增 ────────────────────────────────────────
  { group: '新增', label: 'dailyChallenges.js', file: 'server/dailyChallenges.js', pattern: /.+/ },
  { group: '新增', label: 'recovery/service.js', file: 'server/recovery/service.js', pattern: /.+/ },
  { group: '新增', label: 'achievementCollection.js', file: 'public/js/ui/achievementCollection.js', pattern: /.+/ },
  { group: '新增', label: 'funReport.js', file: 'public/js/ui/funReport.js', pattern: /.+/ },
  { group: '新增', label: 'localActivities.js', file: 'public/js/ui/localActivities.js', pattern: /.+/ },
  { group: '新增', label: 'assetImport.js', file: 'public/js/ui/assetImport.js', pattern: /.+/ },
  // ── 12. 盐坨子炮素材提取（上游 11-23 同步时新增）───────────────
  { group: '12 盐坨子炮素材', label: 'extract.py 提取 trap_196_cnnon（trap_19.ab）', file: 'tools/local-extract/extract.py', pattern: /trap_196_cnnon/ },
  // ── 13. 战场预览分片场景（v0.4.1 起上游原生实现 stagePreviewField(seat)，本地补丁已下线）──
  { group: '13 战场预览', label: 'stagePreviewField 走 arenaField normal + seat', file: 'public/js/ui/stagePreview.js', pattern: /arenaField\(stage, 'normal'/ },
  { group: '13 战场预览', label: 'stageThumb 用折算后的棋盘 setStage', file: 'public/js/ui/stageThumb.js', pattern: /board\.setStage\(stagePreviewField\(/ },
  // ── 14. 塔露拉 S3 特效（v0.4.1 起为上游原生实现 §37.354，本地补丁已下线；这里只确认上游绑定没被自研覆盖）──
  { group: '14 塔露拉S3特效', label: '上游 FX_BINDINGS 的 skchr_oxi_3 在', file: 'public/js/render/vfx/skills.js', pattern: /skchr_oxi_3: Object\.freeze\(\{/ },
  { group: '14 塔露拉S3特效', label: 'heatwave 走 lanes 弹道', file: 'public/js/render/vfx/skills.js', pattern: /lanes: true, projectile: 'projectile_chr_oxi_s_3_heatwave'/ },
  { group: '14 塔露拉S3特效', label: 'blast 以 heatwave 收尾', file: 'public/js/render/vfx/skills.js', pattern: /ends: 'heatwave'/ },
  { group: '14 塔露拉S3特效', label: 'lanes.js heatwaveLanes 渲染', file: 'public/js/render/vfx/lanes.js', pattern: /export function heatwaveLanes/ },
  // ── 15. 播报到 QQ 群开关（自研，2026-11-16 首次上线；0.4.1 同步时整块丢失，2026-12-01 重新补回）──
  { group: '15 群播报开关', label: 'Room 的 announceGroup 字段（默认关，2026-12-01）', file: 'server/lobby.js', pattern: /this\.announceGroup = false/ },
  { group: '15 群播报开关', label: 'C2S room.setAnnounceGroup 分发', file: 'server/lobby.js', pattern: /case 'room\.setAnnounceGroup'/ },
  { group: '15 群播报开关', label: 'toState 打开时才带 announceGroup', file: 'server/lobby.js', pattern: /this\.announceGroup === true \? \{ announceGroup: true \}/ },
  { group: '15 群播报开关', label: '/api/admin/rooms 暴露 announceGroup（默认 false）', file: 'server/http/routes.js', pattern: /announceGroup: r\.announceGroup === true/ },
  { group: '15 群播报开关', label: '房间 ⚙ 同盟设置里的开关组件', file: 'public/js/screens/room.js', pattern: /AnnounceGroupToggle/ },
  { group: '15 群播报开关', label: '客户端发 room.setAnnounceGroup', file: 'public/js/screens/room.js', pattern: /request\('room\.setAnnounceGroup'/ },
  { group: '15 群播报开关', label: '协议放行 room.setAnnounceGroup（{on: bool}）', file: 'shared/protocol.js', pattern: /'room\.setAnnounceGroup': \{ on: isBool \}/ },
  { group: '15 群播报开关', label: '行为测试 test/lobby-announce-group.test.js 在', files: ['test/lobby-announce-group.test.js'] },
  // 2026-12-01：自研的短屏三栏（375d8e240）把左栏放回来了，于是上游那条「小牌子短屏显示、大黄牌从不隐藏」的漏成了两个入口。
  // 上游若自己补了这两条，这里照样 PASS；被整份覆盖（同步时 lobby.css / protocol-db.css 取 theirs）则 FAIL。
  { group: '16 小屏大厅去重', label: '短屏隐藏左列大黄牌（protocol-db.css）', file: 'public/css/screens/protocol-db.css', pattern: /\.lobby-hub \.hub-db \{ display: none; \}/ },
  { group: '16 小屏大厅去重', label: '短屏隐藏盟约的 db tile', file: 'public/css/screens/lobby.css', pattern: /\.lobby-hub \.hub-tile--db \{ display: none; \}/ },
  { group: '16 小屏大厅去重', label: '左列子项不再被 flex 压扁', file: 'public/css/screens/lobby.css', pattern: /\.lobby-hub \.hub-side > \* \{ flex: 0 0 auto; \}/ },

  // ── 17. 可露希尔主题语音（2026-12-01） ───────────────────────────
  // 官方主题语音在 audio/theme/ac_s_closur/CN_0xx.wav，提取器只扫 voice_cn/*.ab，所以导出成 voice:{}。
  // 我们从 ac-ui-share-20261112 分享包补了 19 条。上游的 autochess_themes.py / data/local-assets.json
  // 一旦整份取 theirs，这一组会 FAIL —— 那时要重新补文件与清单，别当噪音跳过。
  { group: '17 可露希尔主题语音', label: '19 条语音在主题包里', files: [
    'public/assets/local/themes/ac_s_closur/voice/cn_001.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_002.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_003.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_004.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_005.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_006.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_007.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_008.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_009.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_010.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_011.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_012.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_013.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_014.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_017.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_018.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_019.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_020.mp3',
    'public/assets/local/themes/ac_s_closur/voice/cn_021.mp3',
  ] },
  { group: '17 可露希尔主题语音', label: 'theme.json 有 voice 映射（13 键）', file: 'public/assets/local/themes/ac_s_closur/theme.json', count: { pattern: /"AUTOCHESS_[A-Z_]+":\s*\[/g, expect: 13 } },
  { group: '17 可露希尔主题语音', label: '清单登记 AudioClip', file: 'data/local-assets.json', count: { pattern: /themes\/ac_s_closur\/voice\/cn_0\d\d\.mp3/g, expect: 19 } },

  // ── 18. 每日挑战 / 永久成就按版本分账（2026-12-01） ──────────────
  // 上游的 server/dailyChallenges.js 只收 DEFAULT_VERSION（第二期下半）的结算，规程·序列Ⅰ 的局记不上分。
  // 我们把日榜 / 累计 / 永久成就改成按官方版本分桶（v5 存储）。上游整份覆盖时这一组会 FAIL。
  { group: '18 每日挑战按版本分账', label: '存档格式 v5（boards 分桶）', file: 'server/dailyChallenges.js', pattern: /STORAGE_VERSION\s*=\s*5/ },
  { group: '18 每日挑战按版本分账', label: '记录按房间版本分桶', file: 'server/dailyChallenges.js', pattern: /const raw = result\?\.version \?\? room\.version \?\? null;/ },
  { group: '18 每日挑战按版本分账', label: '目标集版本 5', file: 'shared/dailyChallenges.js', pattern: /DAILY_VERSION\s*=\s*5/ },
  { group: '18 每日挑战按版本分账', label: '服务端注入默认/启用版本', file: 'server/index.js', pattern: /defaultVersion: versionCfg\.default, enabledVersions: versions\.ids/ },
  { group: '18 每日挑战按版本分账', label: '每日挑战页按版本请求', file: 'public/js/ui/localActivities.js', pattern: /api\/daily-challenges\?division=\$\{division\}&ranking=\$\{ranking \? 1 : 0\}&version=/ },
  { group: '18 每日挑战按版本分账', label: '永久成就册按版本请求', file: 'public/js/ui/achievementCollection.js', pattern: /api\/achievements\?version=\$\{encodeURIComponent\(version\)\}/ },
  { group: '18 每日挑战按版本分账', label: '离线巡检/迁移工具', files: ['tools/daily-store.mjs'] },

  // ── 19. 官方干员皮肤清单（2026-12-01 补） ───────────────────────
  // data/assets.json 由上游 tools/fetch-assets.mjs 整份重生成时会丢掉我们叠的官方皮肤 overlay
  // （223 名干员 / 345 套），干员调配里的「皮肤」区块随之整段消失。同步后必须重跑 apply-official-skins。
  { group: '19 官方皮肤清单', label: 'official-skins.json 在（223 名 / 345 套）', file: 'tools/assets/official-skins.json', pattern: /"skins"\s*:\s*\{/ },
  { group: '19 官方皮肤清单', label: 'assets.json 已注入官方皮肤（char_109_fmout_epoque_2）', file: 'data/assets.json', pattern: /char_109_fmout_epoque_2/ },
  { group: '19 官方皮肤清单', label: 'assets.json 皮肤模型指向 official-skins', file: 'data/assets.json', pattern: /"skel":"\/assets\/local\/official-skins\/spine\// },
  { group: '19 官方皮肤清单', label: '皮肤区块判定 hasAnySkinChoices', file: 'public/js/ui/skins.js', pattern: /export function hasAnySkinChoices/ },

  // ── 20. 主题盟约环与自制界面（0.4.2 起改由上游内部实现） ──────────
  // 2026-12-01 我们自己的 applyBondRings/bondRingTint 已在 0.4.2 同步时退役（owner 2026-12-05：完全走上游）：
  // 上游 shared/uiTheme.js 的 ownUiTint 把薄荷图按 skinLightColor 算成 CSS filter（--sp-own-tint），
  // bond.css 在 html[data-sp-match] 下作用于全部盟约圆盘；规程顶部那排用主题自己的 bg_active/bg_inactive。
  // 这一组改为「上游机制还在」的守卫，防止下次同步把它们整段取旧。
  { group: '20 主题盟约环', label: '上游 ownUiTint（由 skinLightColor 算 filter）', file: 'shared/uiTheme.js', pattern: /export function ownUiTint/ },
  { group: '20 主题盟约环', label: '对局内盟约圆盘按主题调色', file: 'public/css/screens/bond.css', pattern: /html\[data-sp-match\] \.bond\.is-sprite \.bond__disc::before,/ },
  { group: '20 主题盟约环', label: '调色用 --sp-own-tint 变量', file: 'public/css/screens/bond.css', pattern: /filter: var\(--sp-own-tint, none\)/ },
  { group: '20 主题盟约环', label: '规程顶部用主题自己的环图', file: 'public/js/screens/game.js', pattern: /'--pf-bond-on'/ },
  // 2026-12-05：上游 0.4.2 的 .gm__bonds--pf 四条规则曾被误当旧自研层删掉，规程盟约环退回薄荷六边形底图（用户截图）。
  { group: '20 主题盟约环', label: '规程盟约环穿上主题的 bg_active/bg_inactive', file: 'public/css/screens/game-reghud.css', pattern: /\.gm__bonds--pf \.bond__core \{ background: var\(--pf-bond-off\)/ },
  { group: '20 主题盟约环', label: '主题颜色令牌层（data-sp-color）', file: 'public/css/ui-theme.css', pattern: /html\[data-sp-color~="skinLight"\]/ },
  { group: '20 主题盟约环', label: '自制界面的六个主题槽', file: 'public/js/ui/ownUi.js', pattern: /'own_dialog', 'own_panel', 'own_team_row', 'own_avatar_frame', 'own_side_button', 'own_menu_button'/ },
  { group: '20 主题盟约环', label: '设置项 themeOwnUi（自制界面跟随主题）', file: 'public/js/ui/gameLogic/settings.js', pattern: /themeOwnUi: true/ },

  // ── 21. 官方主题配色（2026-12-01 补） ─────────────────────────
  // 主题包的 theme.json 只抽了图和预制，colors 是空的，颜色令牌（skinLightColor / bondColor / bondIconColor …）全没生效。
  // public/assets 不进仓库，所以配色表单独留一份；重新抽主题后要按它把 colors 写回 theme.json。
  { group: '21 官方主题配色', label: '配色表在（三套官方主题）', file: 'tools/assets/official-theme-colors.json', pattern: /"ac_s_closur"/ },
  { group: '21 官方主题配色', label: '可露希尔亮色（#00D2FF）', file: 'tools/assets/official-theme-colors.json', pattern: /"skinLightColor": "#00D2FF"/ },
  { group: '21 官方主题配色', label: 'theme.json 已写入官方配色', file: 'public/assets/local/themes/ac_s_closur/theme.json', pattern: /"skinLightColor": "#00D2FF"/, optional: 'public/assets/local/themes/ac_s_closur/theme.json' },
];

function runOne(c) {
  // 条件分组：锚点文件不在本分支 → 整组跳过（不算失败）
  if (c.optional && !existsSync(join(ROOT, c.optional))) {
    return { skip: true, note: '未合入本分支（已提交在 local/account-binding）' };
  }

  // 多文件存在性
  if (c.files) {
    const missing = c.files.filter((f) => !existsSync(join(ROOT, f)));
    return missing.length === 0
      ? { ok: true, note: '全部存在' }
      : { ok: false, note: '缺: ' + missing.join(', ') };
  }

  const text = read(c.file);
  if (text == null) return { ok: false, note: '文件不存在' };

  if (c.count) {
    const n = (text.match(c.count.pattern) || []).length;
    return n === c.count.expect
      ? { ok: true, note: `计数 ${n}` }
      : { ok: false, note: `计数 ${n}，应为 ${c.count.expect}` };
  }

  if (c.absent) {
    return c.absent.test(text)
      ? { ok: false, note: '出现了不该有的内容' }
      : { ok: true, note: '已确认不含' };
  }

  if (c.pattern) {
    return c.pattern.test(text)
      ? { ok: true, note: '命中' }
      : { ok: false, note: '未命中' };
  }

  return { ok: true, note: '存在' };
}

// ── 执行 ──────────────────────────────────────────────────────
const rows = [];
let failed = 0;
let skipped = 0;

for (const c of CHECKS) {
  const r = runOne(c);
  if (r.skip) skipped++;
  else if (!r.ok) failed++;
  rows.push({ ...c, ...r });
}

const groups = [...new Set(rows.map((r) => r.group))];
const width = Math.max(...rows.map((r) => r.label.length));

console.log('');
console.log('改编版独有资产校验 — ' + ROOT);
console.log('='.repeat(78));

for (const g of groups) {
  console.log('\n【' + g + '】');
  for (const r of rows.filter((x) => x.group === g)) {
    const mark = r.skip ? 'SKIP' : r.ok ? 'PASS' : 'FAIL';
    console.log(
      `  ${mark}  ${r.label.padEnd(width)}  ${(r.file || (r.files || []).join(', '))}` +
      (r.skip || !r.ok ? `   ← ${r.note}` : '')
    );
  }
}

console.log('\n' + '='.repeat(78));
console.log(`合计 ${rows.length} 项：通过 ${rows.length - failed - skipped}，跳过 ${skipped}，失败 ${failed}`);
if (failed) {
  console.log('\n有独有资产缺失，先别提交/部署。对照 docs/1UPSTREAM-SYNC-PROMPT.md 第五节逐项修回。');
  process.exit(1);
}
if (skipped) {
  console.log(`\n跳过 ${skipped} 项：账号子系统未合入当前分支（已在 local/account-binding 的 fcfdb83a 提交）。`);
  console.log('合回账号分支后这些会逐项恢复校验；在 local/account-binding 上跑可确认它们仍在。');
}
console.log('\n全部保留。');
