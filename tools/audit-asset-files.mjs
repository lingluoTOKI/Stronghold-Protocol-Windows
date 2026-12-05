#!/usr/bin/env node
// 只读审计：data/assets.json 里每个 /assets/... 路径是否在 public/ 下真的存在。
// 用来回答「还有没有皮肤/立绘/语音没导入完全」——清单声明了但盘上没有 = 会让前端走占位或静默 404。
//
// 用法：node tools/audit-asset-files.mjs [--json]
// 退出码：有缺失时 1。

import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const doc = JSON.parse(readFileSync(join(ROOT, 'data/assets.json'), 'utf8'));

const missing = [];
let checked = 0;

function walk(node, trail) {
  if (typeof node === 'string') {
    if (!node.startsWith('/assets/')) return;
    checked++;
    const rel = node.slice(1).replace(/\//g, '\\');
    if (!existsSync(join(PUBLIC, rel))) missing.push({ path: node, at: trail });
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

// 按顶层归属归类，便于看出是哪一类缺
const byTop = new Map();
for (const m of missing) {
  const top = (m.at.split('.')[0] || '(root)').replace(/\[\d+\]/g, '');
  byTop.set(top, (byTop.get(top) || 0) + 1);
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ checked, missing }, null, 2));
} else {
  console.log(`assets.json 引用的本地路径：${checked} 条，缺失 ${missing.length} 条`);
  for (const [top, n] of [...byTop].sort((a, b) => b[1] - a[1])) console.log(`  ${top}: ${n}`);
  for (const m of missing.slice(0, 40)) console.log(`  - ${m.path}  (${m.at})`);
  if (missing.length > 40) console.log(`  … 另有 ${missing.length - 40} 条`);
}
process.exit(missing.length ? 1 : 0);