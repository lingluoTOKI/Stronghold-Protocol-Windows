#!/usr/bin/env node
// 每日挑战 / 永久成就存档的离线巡检与 v4→v5 迁移。
//
// v5 起，日榜、累计积分、永久成就按官方版本分桶：boards['act2autochess']（第二期下半）、
// boards['act3autochess@V3_1']（规程·序列Ⅰ）…… 同一份文件里各版本互不混排。
//
// 用法：
//   node tools/daily-store.mjs runtime/daily-challenges.json            # 只读巡检
//   node tools/daily-store.mjs runtime/daily-challenges.json --migrate  # 写回（先备份 <file>.pre-seasons）
//
// 服务端启动时也会自动做同样的迁移，并在动文件前留 .pre-seasons 备份；本脚本用于上线前后核对，
// 或者在不启动服务的情况下先把存档迁好。

import fs from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_VERSION = 'act2autochess';
const STORAGE_VERSION = 5;

const [, , target, ...flags] = process.argv;
if (!target) {
  console.error('用法: node tools/daily-store.mjs <runtime/daily-challenges.json> [--migrate]');
  process.exit(2);
}
const shouldMigrate = flags.includes('--migrate');
const file = path.resolve(target);
const raw = JSON.parse(await fs.readFile(file, 'utf8'));

const points = (value) => `${((Number(value) || 0) / 100).toFixed(2).replace(/\.00$/, '')} 分`;

function describe(board) {
  const divisions = ['solo', 'coop'];
  return {
    days: Object.keys(board.days || {}).length,
    boards: divisions.map((div) => {
      const rows = board.totals?.[div] || {};
      const points_ = Object.values(rows).reduce((sum, row) => sum + (Number(row?.points) || 0), 0);
      return `${div} ${Object.keys(rows).length} 人 / ${points(points_)}`;
    }).join(' · '),
    achievements: Object.keys(board.achievements || {}).length,
  };
}

function printBoard(id, board) {
  const info = describe(board);
  console.log(`  ${id.padEnd(22)} 日榜 ${info.days} 天 · ${info.boards} · 永久成就 ${info.achievements} 人`);
}

console.log(`存档 ${file}`);
console.log(`  version=${raw.version} rules=${raw.rules} secret=${String(raw.secret || '').slice(0, 8)}… rotationStart=${raw.rotationStart}`);

if (raw.version === STORAGE_VERSION) {
  const ids = Object.keys(raw.boards || {});
  console.log(`  已按版本分桶（${ids.length} 张）：`);
  for (const id of ids) printBoard(id, raw.boards[id]);
  if (shouldMigrate) console.log('  已是 v5，无需迁移。');
} else if (raw.version === 4) {
  console.log('  仍是 v4 顶层布局（日榜 / 累计 / 永久成就未分版本）：');
  printBoard(`（整体 → ${DEFAULT_VERSION}）`, raw);
  if (!shouldMigrate) {
    console.log('  只读巡检结束；加 --migrate 才会写回（先备份 .pre-seasons）。');
  } else {
    const migrated = { ...raw, version: STORAGE_VERSION, boards: { [DEFAULT_VERSION]: { days: raw.days, totals: raw.totals, achievements: raw.achievements } } };
    delete migrated.days;delete migrated.totals;delete migrated.achievements;
    const backup = file + '.pre-seasons';
    await fs.copyFile(file, backup, 1 /* COPYFILE_EXCL：已有备份就不覆盖 */).catch((e) => { if (e.code !== 'EEXIST') throw e; });
    const out = file + '.tmp';
    await fs.writeFile(out, JSON.stringify(migrated));
    await fs.rename(out, file);
    console.log(`  已迁移到 v5；迁移前存档保留在 ${path.basename(backup)}。`);
    for (const id of Object.keys(migrated.boards)) printBoard(id, migrated.boards[id]);
  }
} else {
  console.error(`  version=${raw.version} 需要服务端逐级迁移（v1→v2→v3→v4→v5），本脚本只处理 v4→v5。先启动一次服务端再巡检。`);
  process.exit(1);
}
