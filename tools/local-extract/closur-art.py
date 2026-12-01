"""可露希尔主题的官方预览图 / 缩略图 / 背景，从本机客户端 ui/autochess/[uc]autochessouter.ab 里取。

为什么需要它：打包时 `ac_s_closur/preview.webp` 被写成了 `thumb.webp`（同一张 512×512 方图），
换上后「更换主题」左侧预览糊成一团、上下留黑。官方数据里这三张是分开的
（activity_table.json 的 autoChessData.skinDataDict.ac_s_closur）：
    thumbnailPicId            thumbnail_ac_s_closur   284 × 114   → thumb.webp
    previewPicId              skin_pre_closur          923 × 562   → preview.webp
    backgroundPreviewPicId    background_pre_closur   1039 × 487   → background.webp（主题包目前不引用，可选）

用法（Windows，本机装了舟客户端 + UnityPy）：
    python tools/local-extract/closur-art.py
    python tools/local-extract/closur-art.py --game "D:/Other/Arknights_Data" --out "F:/tmp/closur-art"

输出默认写到 public/assets/local/themes/ac_s_closur/（这三个文件 git 忽略，换机器要重跑）。
写完把 preview.webp / thumb.webp 传到服务器的同名目录即可，静态文件、不用重启。
"""

import argparse
import sys
from pathlib import Path

WANT = {
    'skin_pre_closur': 'preview.webp',
    'thumbnail_ac_s_closur': 'thumb.webp',
    'background_pre_closur': 'background.webp',
}

DEFAULT_GAMES = [
    Path(r'F:\Source\Hypergryph Launcher\games\Arknights\Arknights_Data'),
]


def find_bundles(game: Path):
    """热更新的包在前（新），客户端自带的包在后（旧）。"""
    return [
        game / 'PersistentData' / 'Bundles' / 'ui' / 'autochess' / '[uc]autochessouter.ab',
        game / 'StreamingAssets' / 'AB' / 'Windows' / 'ui' / 'autochess' / '[uc]autochessouter.ab',
    ]


def save_webp(image, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if getattr(image, 'mode', None) != 'RGBA' and hasattr(image, 'convert'):
        image = image.convert('RGBA')
    buf = __import__('io').BytesIO()
    image.save(buf, 'WEBP', lossless=True, quality=100, method=6)
    dest.write_bytes(buf.getvalue())


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--game', help='Arknights_Data 目录')
    ap.add_argument('--out', default=str(Path(__file__).resolve().parents[2] /
                                         'public/assets/local/themes/ac_s_closur'))
    args = ap.parse_args()

    game = Path(args.game) if args.game else next((p for p in DEFAULT_GAMES if p.is_dir()), None)
    if not game:
        print('没找到客户端，用 --game 指定 Arknights_Data 目录')
        return 2

    import aklz4  # noqa: F401  注册 LZ4AK 解码器，必须在 UnityPy.load 之前
    import UnityPy

    out = Path(args.out)
    for bundle in find_bundles(game):
        if not bundle.is_file():
            continue
        env = UnityPy.load(str(bundle))
        found = {}
        for obj in env.objects:
            if obj.type.name != 'Sprite':
                continue
            try:
                sprite = obj.read()
            except Exception:
                continue
            if sprite.m_Name in WANT:
                found[sprite.m_Name] = sprite
        if not found:
            continue
        print(f'{bundle.name}: {len(found)}/{len(WANT)}')
        for name, sprite in found.items():
            dest = out / WANT[name]
            save_webp(sprite.image, dest)
            print(f'  {name:24} {sprite.image.size} → {dest}')
        if len(found) == len(WANT):
            return 0
    print('包里没凑齐三张图；换个 --game 试试')
    return 1


if __name__ == '__main__':
    sys.exit(main())
