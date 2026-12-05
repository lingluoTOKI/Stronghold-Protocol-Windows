#!/usr/bin/env node
// 把 public/assets/local/themes/<id> 目录里「盘上有、data/local-assets.json 的 themes/<id> 组里没有」
// 的文件补进清单（幂等）。场景：整包替换某套官方主题（如 0.4.2 的可露希尔包带来 trap/ 与 voice/jp/）
// 之后，清单不会自己长出来 —— 而 render/vfx/boardTrap.js 与主题语音解析都靠组里的条目拿 URL
// （shared/uiTheme.js officialAssetUrl：组里没有 = 拿不到 URL = 资源不加载）。
//
// 用法：
//   node tools/sync-theme-group.mjs                    # 所有已安装主题
//   node tools/sync-theme-group.mjs --theme ac_s_closur
//   node tools/sync-theme-group.mjs --dry              # 只报不写
//
// 只增不删：清单里有、盘上没有的条目保留（可能来自未解压的素材包），由调用方自行判断。

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const THEMES = join(ROOT, 'public/assets/local/themes');
const MANIFEST = join(ROOT, 'data/local-assets.json');

/** 扩展名 → 清单 kind（与 tools/local-extract 写出的同名扩展一致）。 */
const KIND = Object.freeze({
  '.webp': 'Texture',
  '.png': 'Texture2D',
  '.jpg': 'Texture2D',
  '.json': 'TextAsset',
  '.atlas': 'TextAsset',
  '.txt': 'TextAsset',
  '.mp3': 'AudioClip',
  '.ogg': 'AudioClip',
  '.wav': 'AudioClip',
});

const args = process.argv.slice(2);
const onlyTheme = (() => {
  const i = args.indexOf('--theme');
  return i >= 0 ? args[i + 1] : null;
})();
const dry = args.includes('--dry');

function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, base, out);
    else out.push(relative(base, full).split(sep).join('/'));
  }
  return out;
}

if (!existsSync(MANIFEST)) {
  console.error('data/local-assets.json 不存在');
  process.exit(1);
}
const doc = JSON.parse(readFileSync(MANIFEST, 'utf8'));
doc.groups = doc.groups && typeof doc.groups === 'object' ? doc.groups : {};

const ids = existsSync(THEMES)
  ? readdirSync(THEMES).filter((n) => statSync(join(THEMES, n)).isDirectory() && (!onlyTheme || n === onlyTheme))
  : [];
if (!ids.length) {
  console.error('没有可同步的主题目录');
  process.exit(1);
}

let grand = 0;
for (const id of ids) {
  const group = `themes/${id}`;
  const entries = doc.groups[group] && typeof doc.groups[group] === 'object' ? doc.groups[group] : (doc.groups[group] = {});
  const files = walk(join(THEMES, id));
  const added = [];
  for (const rel of files) {
    if (entries[rel]) continue;
    const ext = rel.slice(rel.lastIndexOf('.')).toLowerCase();
    const kind = KIND[ext];
    if (!kind) continue;
    entries[rel] = { path: `/assets/local/${group}/${rel}`, kind };
    added.push(rel);
  }
  grand += added.length;
  console.log(`${group}: 盘上 ${files.length} 个文件，补入 ${added.length} 条`);
  for (const rel of added.slice(0, 8)) console.log(`  + ${rel}`);
  if (added.length > 8) console.log(`  … 另有 ${added.length - 8} 条`);
}

if (dry) {
  console.log('--dry：未写入');
  process.exit(0);
}

// 顶层 count = 所有组的条目总数（与文件原有约定一致）
doc.count = Object.values(doc.groups).reduce((n, g) => n + (g && typeof g === 'object' ? Object.keys(g).length : 0), 0);
writeFileSync(MANIFEST, JSON.stringify(doc), 'utf8');
console.log(`写入 data/local-assets.json：新增 ${grand} 条，count=${doc.count}`);