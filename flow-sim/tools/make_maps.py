"""フロアマップの色調補正：maps/original/*.jpg → maps/*.png
人の点（青・橙・赤）が見やすいよう、地図を淡い青灰色の濃淡だけにする。
  ・色を抜いて濃さだけにする（エリアの色分けやアイコンの色は消える）
  ・白地は薄い青灰色、いちばん濃い線でも中くらいの灰色にする（コントラストを下げる）
  ・細い線が消えないよう、薄いところを少し持ち上げる（ガンマ 0.8）
使い方: python tools/make_maps.py   （要 pip install pillow）
"""
import pathlib
from PIL import Image

root = pathlib.Path(__file__).resolve().parent.parent / 'maps'
BG    = (238, 242, 246)   # 白地の色
INK   = (140, 154, 170)   # いちばん濃いところの色
GAMMA = 0.8

lut = []
for ch in range(3):
    for v in range(256):
        d = ((255 - v) / 255) ** GAMMA                 # 0=白 … 1=黒
        lut.append(round(BG[ch] + (INK[ch] - BG[ch]) * d))

for src in sorted((root / 'original').glob('*.jpg')):
    g = Image.open(src).convert('L')
    out = Image.merge('RGB', [g.point(lut[i*256:(i+1)*256]) for i in range(3)])
    dst = root / (src.stem + '.png')
    out.save(dst, optimize=True)
    print(f'{src.name} → {dst.name} {out.size}')
