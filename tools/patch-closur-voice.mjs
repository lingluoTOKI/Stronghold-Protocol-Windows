#!/usr/bin/env node
// 把「全能的」可露希尔主题的官方语音补进本地主题包。
//
// 为什么需要这个脚本：官方主题语音在客户端 audio/theme/ac_s_closur/CN_0xx.wav，
// 而 tools/local-extract/autochess_themes.py 只找 voice_cn/<theme>.ab 与
// audio/autochess_skin_se/<theme>.ab，audio/theme/ 这条路径从没扫过，所以导出成
// theme.json 的 voice:{}。上游 docs/THEMES.md 说「可露希尔 publishes none」，
// 那是一句 [ASSUMED] 猜测，实际是有的。
//
// 三步，全部幂等：
//   1. 19 条 wav → public/assets/local/themes/ac_s_closur/voice/cn_0xx.mp3（主题语音只认 ogg/mp3）
//   2. theme.json 的 voice 填 13 个 AUTOCHESS_* 键（编号与 ac_n_iron 同号同义）
//   3. data/local-assets.json 的 themes/ac_s_closur 组补 19 条 AudioClip（漏了主题页拿不到 URL）
//
// 用法：
//   node tools/patch-closur-voice.mjs                       # 从默认分享包读 wav，本机 ffmpeg 转码
//   node tools/patch-closur-voice.mjs --pack "D:/share"     # 指定分享包根目录
//   node tools/patch-closur-voice.mjs --mp3-from "F:/tmp/closur-voice/mp3"   # 已有 mp3，跳过转码
//   node tools/patch-closur-voice.mjs --art-from "F:/tmp/closur-art"        # 顺手换官方预览图/缩略图/背景
//
// 本机没有 ffmpeg 时，把 wav 传服务器转（/usr/bin/ffmpeg），再把 mp3 取回来用 --mp3-from。
// 预览图不在分享包里：用它自己的 thumb 当 preview 会糊（本仓库曾经就是这样）。官方三张图要从
// 客户端 ui/autochess/[uc]autochessouter.ab 取 —— python tools/local-extract/closur-art.py，
// 那份脚本会把 skin_pre_closur / thumbnail_ac_s_closur / background_pre_closur 写成 webp。

import { existsSync, mkdirSync, readdirSync, readFileSync, copyFileSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_PACK = 'F:/github/Stronghold-Protocol/ac-ui-share-20261112/ac-ui-share-20261112';
const THEME_DIR = join(ROOT, 'public/assets/local/themes/ac_s_closur');
const VOICE_DIR = join(THEME_DIR, 'voice');
const THEME_JSON = join(THEME_DIR, 'theme.json');
const MANIFEST = join(ROOT, 'data/local-assets.json');

/** 触发点 → 语音编号。与 ac_n_iron 的 theme.json 同号同义（见分享包 themes/closure/js/ui/acClosureVoice.js）。 */
const VOICE_MAP = {
  AUTOCHESS_GAME_START: ['001', '002', '003'],
  AUTOCHESS_REST_NO_HP_LOSS: ['004', '005'],
  AUTOCHESS_REST_HP_LOSS: ['006', '007'],
  AUTOCHESS_REST_BOSS: ['008'],
  AUTOCHESS_REST_HIDDEN_BOSS: ['009'],
  AUTOCHESS_SAME_OPERATOR: ['010', '011'],
  AUTOCHESS_BUY_OPERATOR_LOW: ['012'],
  AUTOCHESS_BUY_OPERATOR_HIGH: ['013'],
  AUTOCHESS_SHOP_UPGRADE: ['014', '017'],
  AUTOCHESS_COUNTDOWN: ['018'],
  AUTOCHESS_MERGE_TRIPLE: ['019'],
  AUTOCHESS_ALLIANCE_LEVEL: ['020'],
  AUTOCHESS_FREEZE: ['021'],
};
const IDS = Object.values(VOICE_MAP).flat();

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : null;
}

function log(msg) { console.log(`[closur-voice] ${msg}`); }

const pack = arg('pack') || DEFAULT_PACK;
const mp3From = arg('mp3-from');
const packWav = join(pack, 'assets/audio/theme/ac_s_closur');

if (!existsSync(THEME_JSON)) {
  log(`找不到主题包 ${THEME_JSON}：这台机器上没有本地主题素材，先跑 node tools/setup.mjs --local`);
  process.exit(2);
}
mkdirSync(VOICE_DIR, { recursive: true });

// ── 1. 音频 ──────────────────────────────────────────────────
let got = 0;
const missingAudio = IDS.filter((id) => {
  const f = join(VOICE_DIR, `cn_${id}.mp3`);
  return !existsSync(f) || statSync(f).size === 0;
});
if (mp3From) {
  for (const id of IDS) {
    const src = join(mp3From, `cn_${id}.mp3`);
    if (!existsSync(src)) continue;
    copyFileSync(src, join(VOICE_DIR, `cn_${id}.mp3`));
    got++;
  }
  log(`从 ${mp3From} 直接取了 ${got} 条 mp3`);
} else if (!missingAudio.length) {
  log(`19 条 mp3 已在主题包里，跳过转码（要重转加 --mp3-from 或删掉 voice/）`);
} else {
  if (!existsSync(packWav)) {
    log(`分享包里没有 ${packWav}；用 --pack 指定分享包根目录，或 --mp3-from 指定已转好的 mp3 目录`);
    process.exit(2);
  }
  const ffmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  if (ffmpeg.error) {
    log('本机没有 ffmpeg。把 wav 传到服务器转好再取回来：');
    log('  ssh … "cd /tmp/closur-voice && for f in *.wav; do ffmpeg -y -i $f -codec:a libmp3lame -b:a 96k -ar 44100 -ac 1 mp3/${f%.wav}.mp3; done"');
    log('  然后 node tools/patch-closur-voice.mjs --mp3-from <取回的 mp3 目录>');
    process.exit(2);
  }
  for (const id of IDS) {
    const src = join(packWav, `CN_${id}.wav`);
    if (!existsSync(src)) { log(`缺 ${src}`); continue; }
    const out = join(VOICE_DIR, `cn_${id}.mp3`);
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', src,
      '-codec:a', 'libmp3lame', '-b:a', '96k', '-ar', '44100', '-ac', '1', out], { stdio: 'inherit' });
    if (r.status === 0) got++; else log(`转码失败 ${src}`);
  }
  log(`转码完成 ${got} 条`);
}

// ── 1b. 官方预览图 / 缩略图 / 背景（--art-from，见 tools/local-extract/closur-art.py）──────
const ART = { 'preview.webp': 'preview.webp', 'thumb.webp': 'thumb.webp', 'background.webp': 'background.webp' };
const artFrom = arg('art-from');
if (artFrom) {
  let copied = 0;
  for (const name of Object.keys(ART)) {
    const src = join(artFrom, ART[name]);
    if (!existsSync(src)) { log(`没有 ${src}（先跑 python tools/local-extract/closur-art.py）`); continue; }
    copyFileSync(src, join(THEME_DIR, name));
    copied++;
  }
  log(`从 ${artFrom} 换了 ${copied} 张主题图`);
}

// ── 2. theme.json ────────────────────────────────────────────
const theme = JSON.parse(readFileSync(THEME_JSON, 'utf8'));
const want = {};
for (const [key, ids] of Object.entries(VOICE_MAP)) want[key] = ids.map((id) => `voice/cn_${id}.mp3`);
const before = JSON.stringify(theme.voice || {});
theme.voice = want;
writeFileSync(THEME_JSON, `${JSON.stringify(theme, null, 2)}\n`);
log(`theme.json voice ${before === JSON.stringify(want) ? '无变化' : '已更新'}（${Object.keys(want).length} 个触发点 / ${IDS.length} 条）`);

// ── 3. data/local-assets.json ────────────────────────────────
if (!existsSync(MANIFEST)) {
  log('没有 data/local-assets.json，跳过清单（这台机器不用本地素材）');
} else {
  const doc = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  const group = doc.groups?.['themes/ac_s_closur'];
  if (!group) {
    log('清单里没有 themes/ac_s_closur 分组，跳过');
  } else {
    let added = 0;
    for (const id of IDS) {
      const rel = `voice/cn_${id}.mp3`;
      if (group[rel]) continue;
      group[rel] = { path: `/assets/local/themes/ac_s_closur/${rel}`, kind: 'AudioClip' };
      added++;
    }
    // 背景图不写进 theme.json（THEME_KEYS 没有这个键），但和 iron 一样登记进清单
    for (const name of ['background.webp']) {
      if (!existsSync(join(THEME_DIR, name)) || group[name]) continue;
      group[name] = { path: `/assets/local/themes/ac_s_closur/${name}`, kind: 'Sprite' };
      added++;
    }
    doc.count = Object.values(doc.groups).reduce((n, g) => n + Object.keys(g).length, 0);
    writeFileSync(MANIFEST, JSON.stringify(doc));
    log(`清单补 ${added} 条 AudioClip（count=${doc.count}）`);
  }
}

// ── 4. 自检 ─────────────────────────────────────────────────
let missing = 0;
for (const id of IDS) {
  const f = join(VOICE_DIR, `cn_${id}.mp3`);
  if (!existsSync(f) || statSync(f).size === 0) { log(`自检缺文件 cn_${id}.mp3`); missing++; }
}
const extra = readdirSync(VOICE_DIR).filter((n) => !IDS.some((id) => n === `cn_${id}.mp3`));
if (extra.length) log(`voice/ 里还有不属于这套编号的文件：${extra.join(', ')}`);
log(missing ? `完成，但缺 ${missing} 条（补上后重跑）` : '完成。部署：把 public/assets/local/themes/ac_s_closur 与 data/local-assets.json 传上去即可，清单视图按 mtime 失效，不用重启');
process.exit(missing ? 1 : 0);
