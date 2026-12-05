# 上游同步提示词（每次上游更新时，把 `✂` 之间的内容整段发给 AI）

> **本文件只放「提示词本体」**。服务器运维、部署流程、坑、历史同步记录一律在仓库外的
> `F:\github\Stronghold-Protocol\交接文档-卫戍协议服务器.md`（唯一交接文档），不要在这里重复。
>
> 用法：复制下面 `✂` 分隔线之间的全部内容，发给接手的 AI；它缺上下文时再去读交接文档。
>
> 最后更新：**2026-12-05**（基线对齐上游 `v0.4.2` = `41776f6cc`，分支 `sync/upstream-20261204`；独有功能 **16 项**，其中第 13、16 项自 0.4.2 起改由上游实现，校验器仍 **97 项**）

---

## ✂ ───── 复制以下提示词 ─────

我在维护《卫戍协议：盟约》（明日方舟同人网页联机自走棋，Node 原生 http/WebSocket + Preact + PixiJS/Spine/three.js）的**个人改编版**。现在官服上游发布了新版本，请把上游更新**完整同步**进来，同时**一个不丢地保留**我的独有功能。

**仓库与路径**

- 改编版工作目录（就在这里改）：`F:\github\Stronghold-Protocol\sp-clean-Stronghold-Protocol`
- 当前活跃分支 `sync/upstream-20261204`，基线 `v0.4.2`，`package.json` = **0.4.2**
- 官服上游：`https://github.com/sganggs/Stronghold-Protocol`，**分支 `dev`**（不要拉 `master`）
- 我的远程 origin：`https://github.com/lingluoTOKI/Stronghold-Protocol-Windows.git`
- 两个 remote 都已配好，`git fetch upstream dev` 直连成功，**不需要镜像**；失败时才退回 `git -c http.sslVerify=false fetch https://ghfast.top/https://github.com/sganggs/Stronghold-Protocol.git dev`（ghfast.top 不通换 gh-proxy.com）
- Node ≥ 22，ESM（`"type":"module"`），npm
- **`git` / `ssh` / `scp` / `robocopy` 都不在 PATH**，必须全路径：`C:\Program Files\Git\cmd\git.exe`、`C:\Windows\System32\OpenSSH\ssh.exe`
- **别把 `data/config.json` 整份 print 出来**：上游压成单行 JSON，会吐出几万字符淹没上下文。核对字段用 `Select-String` 正则抽取
- **`sp-clean-Stronghold-Protocol` 是 git worktree**，其主仓是同级的 `Stronghold-Protocol-Windows-v0.1.0`。**不要移动/改名/删除那个目录**，否则 git 立刻失效

**动手前的前置条件（不满足别 merge）**

- **A. 先把未提交的改动落袋**：当前工作区还有 `M announcements.json`（0.4.0 更新公告，已实测生效）+ 若干未跟踪残留（`.playwright-cli/` 约 71 个、`output/` 约 40 个、`.tmp-server-assetImport.js`、`data/local-assets.backup.json`）。merge 前先确认 `git status --porcelain` 只剩这些可忽略项。
- **B. 账号绑定子系统走独立分支**：`local/account-binding`（`fcfdb83a`）。它包含 `server/accounts/{challenges,client,store,worker}.js`、`server/index.js` 的 `createAccounts` 接线、`docs/ACCOUNT-BINDING-PLAN.md`、`test/account-*.test.js` ×5。**不要在 sync 分支上继续加账号提交**，做完同步再合回去。
- **C. `.gitignore` 仍然缺两条**：`.playwright-cli/`、`/output/` 没有被忽略（实测残留 71 / 40 个）。`data/assets.json` 被 git 跟踪且是冲突候选，**不要 `git rm --cached` 脱管**（`server/http/static.js` 的 assetViews 要用它）。

**最高原则（冲突时的取舍顺序）**

1. **上游内容全量同步、零遗漏**：上游 `dev` 的每一个 commit、每一处机制/数据/渲染/修复都要合进来。`server/sim/**`、`tools/build-data.mjs`、`data/**`、`public/js/render/**` 一律**以上游为准**，不得用旧实现覆盖上游新逻辑。
2. **我的独有功能一个都不能丢、不能被改坏**（清单见下，共 **16 项**）。它们以外挂/补丁方式叠在上游上，冲突时要把「钩子调用点」重新接回上游新代码，而不是删掉。
3. **零莱茵生命资料片**：判据是搜代码符号 `rhineEnabled` / `dataProfile`，应为**零命中**。**不要**搜 `rhine` 关键词——上游官方干员 kit 里大量出现「莱茵生命」groupId（`op-slent2.js`、`op-ifrit.js`、`chess_char_6_11-mlyss.js` 等），那不是要剥离的东西。
4. **锁定数值不要动**：`data/config.json` 的 `economy.deployCap = 8`；开局 BAN 用官服基础值（FUNNY 0/1，NORMAL/HARD/ABYSS 3/4，TRAINING 0/0），五人核心少 1、六人核心少 2（`shared/openingBans.js`，训练不减、最低 0）。
5. **别擅自提交或部署**：做完 `node --check`、`npm run check:imports`、本地起服冒烟即可；`npm run ci` 与 `npm run golden` 可以跑（结果我会看），但**不要**擅自 `commit`、`push`，改完把报告给我，我验收后再统一提交部署。
6. **部署铁律**（供判断，本轮不执行）：绝不动服务器 `node_modules` 和 `public/assets`；改了 `server/` 或 `shared/` 需 `systemctl restart stronghold`。

**我必须保留的 16 项独有功能及代码落点（合并后逐项 grep 自检）**

1. **六人房全套**：`shared/constants.js` `MAX_SEATS=6`；`server/match/choices.js` `largeRoomBountyCards`（≥5 人悬赏在基础 6 张上补 I/II/II 三档凑 **9 张**）；`shared/openingBans.js` + `server/match/gamedata.js`（五人少 1 / 六人少 2 BAN；六人 Boss 共享血池 = 四人基准 ×200%，并与上游按存活人数缩放叠加）；`server/match/match/phases.js` `SIX_PLAYER_BEACON_ROUNDS={10,12,14}`（R10/R12/R14 每位存活玩家发信标，R14 领完立即转干员并进商店）。
2. **1×/2×/4× 战斗倍速**：`public/js/battle/runner.js`（`cycleSpeed`）+ `public/js/ui/hud.js` `SpeedButton`（非默认 2× 时高亮）。要求切换丝滑。
3. **倒计时流动**：倍速下战斗倒计时按真实时钟平滑走（`public/js/screens/game.js` countdown 相关）。
4. **跳过本场**：`runner.js` 的 `skipBattle`/`skipReady`（**敌人全部出场后**才能跳；单人+多人都可跳；联防/Boss 关不可用；单人长时间未结束按残存怪冲家扣血直接进下一轮）。按钮与二次确认在 `hud.js`。
5. **可拖拽聊天 + 表情**：`public/js/ui/chat.js`（左下角单个绿色「交流」按钮，可拖拽）、协议 `g.chat`、`shared/constants.js` 的 `CHAT_COOLDOWN_MS/EMOTE_COOLDOWN_MS/CHAT_MAX_LEN`、`server/match/match/intents.js`。
6. **公告栏（热加载）**：根 `announcements.json`（`{updatedAt,items[]}`，支持 `force`/`forceId`/`startAt`/`expireAt`）、`server/http/announcements.js`（mtime 懒热更新）、`server/index.js` announceApi、`server/http/routes.js` 的 `GET /api/announcements` + 管理接口、`public/js/screens/title.js` 公告弹窗与信封按钮（`public/js/ui/components.js` 的 `ICONS.mail`）。
   - **每次同步顺手更新公告**：在 `items[0]` 用新版本号插一条（沿用「【本次重点】/【官服同步（x.y.z）】/【进入游戏 & 说明】」结构，内容照上游 `CHANGELOG.md` 提炼），旧条目往后留，并更新顶层 `updatedAt`；末尾固定「本作非官方同人作品，与鹰角 / Yostar 无关，仅供学习交流，严禁商用。」。改完用 `GET /api/announcements` 确认能解析多条。
7. **在线人数**：`server/http/routes.js` `GET /api/online`，前端 5 秒轮询。
8. **公共/快速匹配**：`server/lobby.js` 匹配队列（`MATCH_TARGET=6`、`MATCH_TIMEOUT_MS=30000`，凑满即开；超时三选一：继续等待 / 用 AI 补满 / 按当前人数直接开），协议 `match.enqueue` 等。
9. **监控大屏**：`public/monitor.html` + `public/js/monitor.js`（**CSP 要求 JS 外部化**，且 `onclick=` 计数必须为 0，事件在 `bindUi()` 里 `addEventListener`）；服务端 `routes.js` 的 `/api/admin/*`（players/rooms/kick/kickall/room/close/announce/announce-clear，`SP_ADMIN_TOKEN` 鉴权，**走 query `?token=` 不是 header**）+ `/healthz` CORS + **`GET /api/admin/restart`**（需 `SP_ALLOW_RESTART=1`，合并后 grep 应为 1，历史上被整份覆盖丢过一次）。
   - **运行保护面板不在项目里**：数据来自服务器 `/opt/stronghold-stability/control.py`（127.0.0.1:31998），nginx 精确匹配转发。**不要在 `routes.js` 重复实现**。
10. **本机/PC/安卓联机**：3 个 bat（`本机当服务器.bat`、`启动游戏.bat`、`连接服务器.bat`，含便携 node 探测）、`scripts/launcher.mjs`、`launch.mjs`、`make-windows-bundle.mjs`、`zipdir.mjs`、`tools/dist.mjs`、`scripts/launcher.config.json`。**联机模式** = `server/http/proxy.js`（`SP_PROXY_TO`，反代 `/ws` 与 `/api/*`，页面与素材走本机磁盘，`/healthz` 不转发）+ `server/index.js` 接线 + `routes.js`/`websocket.js` 两条转发 + `launcher.mjs --mode proxy`。
    - **监听地址铁律**：`scripts/launch.mjs` 必须保持 `host: process.env.HOST || '::'`，`server/http/config.js` 的 `DEFAULT_BIND_HOST = '::'`。**`'::'` 是双栈**，改成 `'0.0.0.0'` 会只收 IPv4、IPv6 玩家连不上。
11. **Boss 关卡地形补齐（0.4.0 期间新增，上游没有）**：Boss 回合用的地形原本从未生成，导致 Boss 站在 m 系列地形的空中平台层上。
    - `tools/build-data.mjs` 的 `buildStages` 里增加了 h07/h08 模板遍历（从 `ctx.templateIds` 取，**不能取 `act.battleDataDict` 的键**、**不能塞进 `ctx.stageIds`**——后者会走 `composeRegulationStage` 三块拼接路线）。
    - `server/match/match/bossRounds.js` 的 `stageId` 改为 `(wave.templateId && this.gd.stage(wave.templateId)) ? wave.templateId : this.stageId`。
    - 结果：`data/versions/act3autochess-v3_1/stages.json` 从 12 键扩到 **44 键**（12 m + 20 h07 + 12 h08，全 19×21）。
    - **重建命令**：`node tools/build-data.mjs --version "act3autochess@V3_1"`（**必须带 `@`**，写成 `act3autochess-v3_1` 报 `unknown version`）。
    - 合并 `tools/build-data.mjs` 时若上游重写了 `buildStages`，**必须把 h07/h08 遍历接回去**，否则重新构建会退回 12 键、Boss 再次站到错误地形上。
12. **「播报到 QQ 群」房间开关（2026-12-01 补实现，务必逐个落点对）**：同盟房 ⚙ 同盟设置里的房主开关，**默认关**，只有房主手动打开后群机器人才会播报这间房。**它不是被上游合并吞掉的，是历史上只写过公告、代码从来没实现过**（`git log -S "播报到 QQ 群" --all` 只有公告提交命中），所以同步时没有任何上游冲突会提醒你，只能靠这份清单和校验器第 15 组。
    - 八个落点：`shared/protocol.js` `'room.setAnnounceGroup': { on: isBool }`（**漏这里客户端直接被 `BAD_MSG` 拒**）→ `server/lobby.js` `this.announceGroup = false` / `toState()` 的 `this.announceGroup === true ? { announceGroup: true } : {}` / `setAnnounceGroup()` / dispatch 的 `case 'room.setAnnounceGroup'` → `server/http/routes.js` `/api/admin/rooms` 的 `announceGroup: r.announceGroup === true` → `public/js/screens/room.js` 的 `announceGroupOption()` + `AnnounceGroupToggle` + `RoomOptions` 两个 prop → 四个语言包的 `播报到 QQ 群` 与提示文案。
    - 语义：默认关（默认 `room.state` 不变，打开时才带 `announceGroup: true`）、solo 房 `BAD_TARGET`、房主专属、开局后 `ROOM_STARTED`、改完**不重置他人 ready**。
    - 测试 `test/lobby-announce-group.test.js`（5 项）与校验器第 15 组（8 项）都在，**别删**。
13. **主题语音（2026-12-01 补；2026-12-05 起改由上游实现）**：0.4.2 的上游提取器已经支持 4 个语种（`voice_cn/<id>.ab` + `voice/<id>.ab` 日文 + `voice_en` + `voice_kr`），写到 `voice/`、`voice/<dub>/`，并把 `voiceLangs`（dub → 触发点 → 文件）写进 `theme.json`；播放时按「设置 → 声音 → 语音语言」选 dub（`themeVoiceDub` / `themeVoiceLines`）。我们 2026-12-01 手工补的那套（19 条 mp3 + 13 个 `AUTOCHESS_*` 键 + `tools/patch-closur-voice.mjs`）**已退役**，只在重抽前临时保留。
    - 现状：本机主题包仍是旧的 19 条 `voice/cn_0xx.mp3`、没有 `voiceLangs`；上游会走 `derivedVoiceLangs()` 的兼容路径，中文照常播，日文暂时没有。
    - 重抽命令（需要 12 月更新后的官方客户端；§37.417 已支持带哈希的包名）：`python tools/local-extract/autochess_themes.py --themes <客户端路径> --out <输出目录>`，然后按 `docs/THEMES.md` 导入；抽完核对 `voice/` ≥19 条、`voice/jp/` ≥19 条、`theme.json.voiceLangs` 存在、`sprites/` 340 张。
    - 校验器第 17 组（3 项）仍查 `data/local-assets.json` 里的 19 条 AudioClip 与主题目录；`data/local-assets.json` 或主题目录被整份取 theirs 时会 FAIL。
    - **同一主题的预览图也错过**：`ac_s_closur/preview.webp` 曾与 `thumb.webp` 是同一个文件（512×512 方图），「更换主题」左侧因此糊成一团、上下留黑。官方三张图分开：`thumbnail_ac_s_closur` 284×114 / `skin_pre_closur` 923×562 / `background_pre_closur` 1039×487，都在客户端 `ui/autochess/[uc]autochessouter.ab`（热更新那份更新），用 `python tools/local-extract/closur-art.py` 取。判断有没有错：`preview.webp` 与 `thumb.webp` 的 SHA256 相同就是错的。

14. **每日挑战 / 永久成就按官方版本分账（2026-12-01 补）**：这两页是**我们自己加的功能**，但上游 `server/dailyChallenges.js` 的记账门禁写死成 `room.version !== DEFAULT_VERSION`，也就是**只收第二期下半（`act2autochess`）的结算**；大厅默认早已是规程·序列Ⅰ（`act3autochess@V3_1`），于是规程局打完既不上榜也不发成就，界面看起来"内容还停在二期"。
    - 存储改成 v5：`{ version:5, rules:DAILY_VERSION, secret, rotationStart, recoveryReceipts, boards: { <版本 id>: { days, totals, achievements } } }`，各版本一张表，互不混排；二期旧数据整体落进 `boards['act2autochess']`（页面显示「第二期下半」）。迁移在 `load()` 里内联做（v4 顶层三张表 → 桶），动文件前留 `<file>.pre-seasons` 备份。
    - `record()` 的版本解析：`result.version ?? room.version ?? null`，`null` 就是模型默认（第二期下半，`Match` 对默认版本写 null），其余按注册表 `versionById()` 认；**未注册的版本一律拒收**。
    - 读取：`/api/daily-challenges?version=<id>`、`/api/achievements?version=<id>`，不带参数用大厅默认版本（`versionCfg.default`，由 `server/index.js` 注入 `defaultVersion` / `enabledVersions`）；响应带 `version`、`versionLabel`、`versions:[{id,label,hasData}]`。
    - 前端：`public/js/ui/localActivities.js`（每日挑战）与 `public/js/ui/achievementCollection.js`（永久成就收藏册）按 `shownVersion` 请求，页面上多一排版本按钮（只显示有数据的版本 + 当前版本），切过去就能看旧榜。
    - 校验与工具：校验器第 18 组（7 项）；`node tools/daily-store.mjs <runtime/daily-challenges.json> [--migrate]` 可离线巡检/迁移存档；`test/daily-challenges.test.js` 含版本分桶用例（28 项）。
    - 上游整份取 theirs 时，`server/dailyChallenges.js`、`shared/dailyChallenges.js`、两页前端、`server/index.js` 的那一行注入都会被打回去，第 18 组会 FAIL。

15. **官方干员皮肤清单（2026-12-01 补）**：干员调配 / 自选编队详情里的「皮肤」区块是**外挂**，它显示的前提不是某个文件存在，而是组合后的资产清单 `data/assets.json` 里 `chars[<干员>].skins` 有可穿的外观（`public/js/ui/skins.js` 的 `hasAnySkinChoices`，全局判定：只要有任意一名干员有皮肤，所有干员都显示这一栏）。**同步时上游 `tools/fetch-assets.mjs` 会把 `data/assets.json` 整份重生成，我们叠在上面的官方皮肤 overlay 就没了**——`skins` 键一条不剩，皮肤区块整段消失，看起来像"皮肤功能被删了"。
    - 数据源：`tools/assets/official-skins.json`（223 名干员 / 345 套，`skins[<id>] = { name, group, avatar, portrait, illust, spine }`，图片在 `public/assets/local/official-skins/{avatar,portrait,spine}`，线上 2736 个文件）。
    - 重建：`node -e "import('./tools/assets/apply-official-skins.mjs').then(m=>m.applyOfficialSkins(process.cwd()))"`（在仓库根执行；会校验每个引用文件存在，重算 `hash` 与 `stats`）。之后 `data/assets.json` 的 `hash` 应从上游的 `9c9a6836a9e1` 变成注入后的 `d6f1cbd11bd3`（数字随皮肤增删会变，认 `skins` 条数即可）。
    - 部署：`data/assets.json` 是启动时读进内存的（`server/http/assetViews.js` 的视图），换文件后**必须重启 `stronghold`** 才生效。
    - 校验器第 19 组（4 项）把关；`data/assets.json` 被整份取 theirs 时会 FAIL。

16. **官方主题配色表（2026-12-01 补；盟约环部分 2026-12-05 起改由上游实现）**：主题包 `themes/ac_s_closur` 的 `theme.json` 只抽了图和预制，`colors` 一直是空 `{}`，于是主题的**颜色令牌一个都没生效**（`skinLightColor`/`skinDarkColor`/`bondColor`/`bondIconColor`/`chessNameColor`/sale/destroy/`countdownHintColor` 等）。0.4.2 的上游已经把这些令牌接成 `data-sp-color` → `--sp-c-*`（`public/css/ui-theme.css`），所以**只要 `theme.json.colors` 有值就生效**，这一项从"改代码"退化成"保数据"。
    - 配色来源：**不在 UI 包（`[uc]ac_s_closur.ab` 里只有 `skin_config`/`effect_preview_config` 两个 TextAsset，没有颜色）**，而在 `.cache/gamedata@<pin>/excel/activity_table.json` → `autoChessData.skinColorDataDict['ac_s_closur']`（14 个键）。抽出来的三套官方配色留档在 `tools/assets/official-theme-colors.json`（`public/assets` 被 `.gitignore` 排除，主题包本身不进仓库）。
    - **盟约圆盘自 0.4.2 起走上游**：`shared/uiTheme.js` 的 `ownUiTint()` 把薄荷图按 `skinLightColor` 算成 CSS filter 写成 `--sp-own-tint`，`public/css/screens/bond.css` 在 `html[data-sp-match]` 下作用于 `.bond__disc::before` 与 `.bond__core::before`（顶栏、盟约弹窗、本局信息、队伍面板、编队页全覆盖）；规程顶部那排直接用主题包自己的 `bg_active`/`bg_inactive`（`game.js` 写 `--pf-bond-on/off`）。**我们自己的 `applyBondRings()` / `bondRingTint()` / `data-pf-bonds` 已删除**，别再往回加——加了会和上游 `data-sp-match` 那套打架。
    - 代价（owner 2026-12-05 知情并选择）：上游只区分「到没到第一档」（`is-empty-progress` 灰度）与「激活/未激活」，**不表达 1/2、3/5 这种按层数的分段提示**；原来那条按层数着色的 `--bond-frame` 规则随之退场。
    - 校验器第 20 组（7 项，已改写为守卫上游机制：`ownUiTint`、`data-sp-match`、`--sp-own-tint`、`--pf-bond-on`、`data-sp-color`、`OWN_UI_SLOTS`、`themeOwnUi`）+ 第 21 组（3 项配色）把关；`shared/uiTheme.js`、`public/css/screens/bond.css`、`public/css/ui-theme.css` 被整份取旧版时会 FAIL。

**执行流程（一步步来，每步给我看结果）**

0. **先满足前置条件 A/B/C**，确认 `git status --porcelain` 只剩可忽略项。
1. `git fetch upstream dev`，记录上游最新 commit；用 `git merge-base --is-ancestor <上游最新> HEAD` 和 `git log --oneline HEAD..<上游最新>` 确认**哪些是上游新 commit**（同步前先告诉我数量和标题）。**不要拉 master。**
   - 2026-12-05 基线：`v0.4.2` = `41776f6cc`（上游 `dev` 已到 `8c3c66960`，那是 0.4.3 的活儿，不拉），本地分支 `sync/upstream-20261204` 已合入，**零遗漏**。下次同步从 0 个待合提交起步。
   - 上一次：2026-12-01 对齐 `v0.4.1` = `3af8a386`（合并提交 `d31a3fbbd`）。
   - **自动同步脚本**（Windows 本机，在仓库根执行）：
     - 只看有没有更新：`pwsh -NoProfile -File deploy\auto-sync-upstream.ps1 -DryRun`
     - 同步到新分支并自检（冲突即停、不自动解）：`pwsh -NoProfile -File deploy\auto-sync-upstream.ps1`
     - 同步 + 自检 + 部署上线 + 推 GitHub：`... -Deploy -Push`（部署前后自动备份，健康检查失败自动回滚）
     - 只发布一条公告：`... -AnnounceFile docs\announcements\<日期>.json`
     - 脚本仍要求工作区干净、冲突为零、97 项校验全过、golden 全绿才部署；任何一步失败都会停在原地并保留分支。
2. 从当前分支新建同步分支（如 `sync/upstream-<版本号>`），不要直接在 `sync/upstream-0.4.0` 上动。
3. 合入上游（merge 或按 commit cherry-pick）。**先打备份标签**（`git tag -f pre-sync-<版本> HEAD`），建议 `git merge --no-commit --no-ff <上游最新>` 先看冲突面。逐文件解决：
   - `server/sim/**`、`tools/**`、`public/js/render/**`、官方数据 → 采用上游，再把独有钩子接上；
   - 独有文件（`chat.js`、`openingBans.js`、`monitor.html`/`monitor.js`、`announcements*`、`server/http/proxy.js`、launcher/打包脚本、3 个 bat）→ 保留本地；
   - 交叠文件 → 以上游新逻辑为底，把 16 项补丁重新合入（第 13、16 项自 0.4.2 起已改由上游实现，只需保数据、别加代码）。
   - 实操提示：冲突多半是**双方各自新增**（`.gitignore` 各加一条、`protocol.js` 各加消息名），**两边都保留**，不要二选一。
   - 解决完必须全局搜残留：`git grep -n -E "^(<<<<<<<|>>>>>>>)"`（应为空）。**只 `git add` 不等于解干净。**
   - **自动合并 ≠ 没被吞**：两边改同一文件不同区域时 Git 会静默合并，可能把钩子挤掉。每个交叠文件都要人工确认「上游新逻辑」和「我的钩子」都在（`gamedata.js` 我的 BAN 与上游新方法并存、`phases.js` 我的信标与上游 `bossPairs` 并存）。
4. 上游若改了数据结构/字段，运行 `node tools/build-data.mjs --version "act3autochess@V3_1_1"` 重建 `data/**`，再确认独有数值（deployCap=8、BAN）还在。**重建后若 `git status` 无 diff，说明数据结构没变，不必提交 data**；`data/**` 应与上游逐字节一致（`git diff --stat v0.4.2 HEAD -- data/` 只应剩 `data/assets.json` 的皮肤注入）。
   - Boss 关卡地形（第 11 项的 h07/h08 遍历）：**2026-12-05 起维持与上游一致（12 键）**，`tools/build-data.mjs` 里那段 TEMP 补丁不再启用，别在重建后偷偷把 44 键弄回来。
5. **美术资源不入库**：`public/assets/**`、`public/fonts/**`、`public/vendor/**`、`data/local-assets.json`、`data/local-fx.json`、`runtime/` 在 `.gitignore` 内，属于部署/本地资源，**不要提交、不要删**。
   - 例外：`data/assets.json` **不在 `.gitignore` 且被跟踪**，merge 时按上游版本处理。
   - 3D 棋盘靠 `data/local-assets.json` + `public/assets/local/`；0.3.0 起官方战斗特效靠 `data/local-fx.json` + `public/assets/local/fx/`（缺失会静默回退 2D 原版特效、没有橙色栏杆）。
6. 自检：改动过的 js 跑 `node --check`、`npm run check:imports`；本地 `PORT=31xx SP_ADMIN_TOKEN=test` 起服，curl 冒烟 `/healthz`（版本号应为新版本）、`/api/online`、`/api/announcements`、admin 鉴权（无 token 403 / `?token=` 200）。浏览器侧由我本人验证。
   - `check:imports` 有 3 条 `server/sim/nodeData.js` 的 `[sim-node]` 违规是**上游既有、被上游白名单认可的**，退出码 0，不是合并引入的问题。
   - **强烈建议跑 `npm run golden`**：全绿是「上游战斗改动没被六人房补丁改坏」的最有力证据。有场景变动必须能说清是上游有意改动还是误伤。
7. 合并后**先跑独有资产校验器**：`node tools/verify-local-patches.mjs`（当前 **87 项**，退出码 0 才算全保住）。FAIL 项逐条修回、重跑直到全 PASS。
   - 它只是**符号级**检查，确认不了「钩子接对了」。还要人工确认 `git diff --diff-filter=D upstream/dev HEAD` 没删上游文件、没混入莱茵/双档案。
   - **新增独有功能时，同步往校验器里加一条检查**，否则下次同步没人替它把关。
   - 另确认 `git merge-base --is-ancestor <上游最新> HEAD` 返回 0、`git rev-list --count HEAD..<上游最新>` 为 0。
8. 给我一份「上游同步了什么 + 冲突怎么解的 + 15 项功能自检结果 + 待我实测清单」的报告，**先不要提交/部署**，等我跑对局验收。报告请说明：跑过的自检命令与结果、`npm run ci` 的失败项判定（真失败还是机器满载抖动——性能/时序类断言单跑就过）。

**注意**：如果上游某个改动和我的独有功能在设计上直接冲突（无法同时满足），不要自己拍板，列清两种取舍给我决定。

## ✂ ───── 复制到此结束 ─────
