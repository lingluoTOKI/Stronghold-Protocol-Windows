#!/usr/bin/env node
// 只读审计：assets.json / local-assets.json 声明的东西，在 public/ 下是否真的存在。
// 用来回答「还有没有素材没导入完全」——清单声明了但盘上没有 = 前端走占位或静默 404。
//
// 查三件事（早期版本只查第 1 件，所以把「声明了 spineLocal 但清单没有该组」这类漏检漏掉了）：
//   1. assets.json 里的 /assets/... 绝对路径（立绘、语音、头像、模型）
//   2. local-assets.json 的 group → path（Spine 分组：召唤物、敌人、主题素材）
//   3. 交叉：assets.json 声明了 spineLocal.group 的，local-assets.json 必须有该组，且组里得
//      同时有它声明的 skel / atlas / textures —— 缺任一项，前端 localSpineEntry() 都会返回 null，
//      静默退回「头像嵌进菱形」的静态合图（莫菲丝召唤物就是这样消失的）。
//
// 用法：node tools/audit-asset-files.mjs [--json]
// 退出码：有缺失时 1。

import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const doc = JSON.parse(readFileSync(join(ROOT, 'data/assets.json'), 'utf8'));
const local = JSON.parse(readFileSync(join(ROOT, 'data/local-assets.json'), 'utf8'));

const missing = [];
let checked = 0;

const at = (rel) => join(PUBLIC, rel.replace(/^\//, '').replace(/\//g, '\\'));

// ——— 1. assets.json 的绝对路径 ———
function walk(node, trail) {
  if (typeof node === 'string') {
    if (!node.startsWith('/assets/')) return;
    checked++;
    if (!existsSync(at(node))) missing.push({ kind: 'assets', path: node, at: trail });
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((v, i) => walk(v, `${trail}[${i}]`));
    return;
  }
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) walk(v, trail ? `${trail}.${k}` : k);
  }
}

walk(doc, '');

// ——— 2. local-assets.json 的 group → path ———
const groups = (local && local.groups) || {};
for (const [name, entries] of Object.entries(groups)) {
  for (const [file, meta] of Object.entries(entries)) {
    const p = meta && meta.path;
    checked++;
    if (!p || !existsSync(at(p))) missing.push({ kind: 'local', path: p || `${name}/${file}`, at: `groups.${name}.${file}` });
  }
}

// ——— 3. spineLocal 交叉核对 ———
const spineLocal = [];
(function collect(node, trail) {
  if (!node || typeof node !== 'object') return;
  for (const [k, v] of Object.entries(node)) {
    const t = trail ? `${trail}.${k}` : k;
    if (k === 'spineLocal' && v && typeof v === 'object' && typeof v.group === 'string') spineLocal.push({ sl: v, at: t });
    else collect(v, t);
  }
})(doc, '');

for (const { sl, at: trail } of spineLocal) {
  checked++;
  const g = groups[sl.group];
  if (!g) {
    missing.push({ kind: 'spineLocal', path: sl.group, at: `${trail} (清单里没有这个组)` });
    continue;
  }
  const need = [sl.skel, sl.atlas, ...(Array.isArray(sl.textures) ? sl.textures : [])].filter(Boolean);
  for (const f of need) {
    if (!g[f]) missing.push({ kind: 'spineLocal', path: `${sl.group}/${f}`, at: `${trail} (组里没有这个文件)` });
  }
}

// ——— 汇总 ———
const byKind = new Map();
for (const m of missing) byKind.set(m.kind, (byKind.get(m.kind) || 0) + 1);

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ checked, missing }, null, 2));
} else {
  const tag = { assets: 'assets.json 绝对路径', local: 'local-assets 分组文件', spineLocal: 'spineLocal 交叉' };
  console.log(`共校验 ${checked} 项，缺失 ${missing.length} 项`);
  for (const [k, n] of [...byKind].sort((a, b) => b[1] - a[1])) console.log(`  ${tag[k] || k}: ${n}`);
  for (const m of missing.slice(0, 40)) console.log(`  - [${m.kind}] ${m.path}  (${m.at})`);
  if (missing.length > 40) console.log(`  … 另有 ${missing.length - 40} 条`);
}
process.exit(missing.length ? 1 : 0);