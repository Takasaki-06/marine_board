"""地図画像から「歩ける場所」「壁」「通路の幅」を読み取り、js/walkdata.js を作る
使い方: python tools/make_walk.py [--preview 出力フォルダ]   （要 pip install pillow numpy scipy）

やっていること
  1. 壁＝細い灰色の線（太い灰色・白・展示の色は床）。文字の小さな塊は壁にしない
  2. 建物の外＝画像の端から、白い所を塗って届く所（すき間は少し閉じてから塗る）
  3. 水槽・プールの水面など、色では分からない所は OBSTACLES で手で塞ぐ
  4. 歩ける場所の「壁までの距離」から通路の幅を出す
  5. 通路の点（NODES）どうしを、壁を避けて通路の真ん中寄りを通る道でつなぐ
     → 道の形（点列）・各点での壁までの距離・長さ（m）・いちばん狭い所の幅（m）
  6. 立ち寄り先（STOPS）ごとに、人が立つ点と、そこから通路の点までの道（壁を避ける）
座標は地図画像のピクセル。1ピクセル＝M_PER_PX メートルとみなす（仮）
"""
import sys, json, math, pathlib
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra

ROOT = pathlib.Path(__file__).resolve().parent.parent
M_PER_PX = 0.2          # 地図の横 668px ≒ 134m（仮）
FLOORS = ['3F', '2F', '1F']

# ---------- 手で塞ぐ所 ----------
# ('ellipse', cx, cy, rx, ry) / ('poly', [(x,y),...]) / ('white', x0,y0,x1,y1)＝その範囲の白は歩けない（屋外のプール等）
OBSTACLES = {
    '3F': [('ellipse', 75, 148, 62, 50)],                                    # ショープール水面
    '2F': [('ellipse', 80, 190, 62, 50)],                                    # ショープール水面
    '1F': [('ellipse', 70, 140, 45, 45),                                     # ショープール（水中観察の水槽）
           ('white', 500, 175, 668, 448), ('white', 455, 285, 668, 448)],                                   # かいじゅうアイランド：色の付いた道だけ歩ける
}

# ---------- 通路の点 ----------
NODES = {
    '3F': {'pool':(175,262), 'hall':(205,170), 'elw':(240,222), 'mid':(300,128), 'a1w':(262,96), 'a1':(380,92),
           'a1e':(470,118), 'a2':(560,205), 'a2s':(598,292), 'esc':(372,190)},
    '2F': {'inx':(395,428), 'in':(395,392), 'lobby':(385,335), 'sf':(320,325), 'exw':(245,362), 'outx':(238,428),
           'garden':(330,250), 'esc':(372,232), 'a8w':(268,140), 'a8e':(350,132), 'a7':(445,160), 'a3':(398,298),
           'east':(565,300), 'elw':(232,262), 'pool':(120,262), 'a10':(185,292)},
    '1F': {'elw':(218,165), 'w':(185,150), 'a9':(150,100), 'pool':(112,182), 'rest':(108,215),
           'esc':(322,140), 'down':(405,80), 'a6':(350,75), 'a3':(318,175), 'a5':(322,212), 'bot':(380,242),
           'ramp':(440,252), 'stage':(480,272), 'a4':(540,340)},
}
LINES = {
    '3F': ['pool-hall','hall-elw','hall-mid','mid-a1w','a1w-a1','a1-a1e','a1e-a2','a2-a2s','mid-esc','esc-a1'],
    '2F': ['inx-in','in-lobby','lobby-sf','sf-exw','exw-outx','lobby-garden','garden-sf','garden-esc','garden-a8w','a8w-a8e',
           'a8e-a7','a7-esc','esc-a3','a3-east','garden-elw','elw-pool','pool-a10','a10-exw'],
    '1F': ['elw-w','w-a9','w-pool','pool-rest','down-a6','a6-esc','esc-a3','a3-a5','a5-bot','bot-ramp','ramp-stage','stage-a4'],
}
# 点の呼び名（通路の名前に使う）
NAMES = {
    '3F': {'pool':'観覧席', 'hall':'ショープール入口', 'elw':'西エレベーター', 'mid':'3F中央', 'a1w':'近海の入口', 'a1':'近海',
           'a1e':'近海の奥', 'a2':'水の森', 'a2s':'東階段', 'esc':'中央エスカレーター'},
    '2F': {'inx':'入口の外', 'in':'入口', 'lobby':'ロビー', 'sf':'ショップ', 'exw':'出口前', 'outx':'出口の外', 'garden':'センターガーデン',
           'esc':'中央エスカレーター', 'a8w':'奄美（森）', 'a8e':'奄美（海）', 'a7':'クラゲ', 'a3':'大水槽', 'east':'東階段',
           'elw':'西エレベーター', 'pool':'観覧席', 'a10':'水鳥'},
    '1F': {'elw':'西エレベーター', 'w':'1F西', 'a9':'うみのたね', 'pool':'イルカ水中観察', 'rest':'レストラン', 'esc':'中央エスカレーター',
           'down':'東階段', 'a6':'スナメリ', 'a3':'大水槽1F', 'a5':'深海', 'bot':'アイランド入口', 'ramp':'アイランドの坂',
           'stage':'アイランドステージ', 'a4':'アイランド'},
}
# 水族館から「道が狭く、混雑した時に影響がありそう」と聞いた所（名前・幅 m の上書き・雨で狭くなるか）
HOT = {
    '3F:mid-a1w':   {'name':'近海の入口〜開けた所', 'width':2.5},
    '3F:a1w-a1':    {'name':'近海の入口〜開けた所', 'width':3.5},
    '3F:a2-a2s':    {'name':'ブラックライトの通路（森→大水槽）', 'width':2.0},
    '2F:a3-east':   {'name':'大水槽前のスロープ', 'width':2.5},
    '2F:a8e-a7':    {'name':'クラゲエリアの通路', 'width':2.0},
    '2F:a7-esc':    {'name':'クラゲエリアの通路', 'width':2.0},
    '1F:bot-ramp':  {'name':'アイランドの展示前', 'width':2.5, 'rain':True},
    '1F:ramp-stage':{'name':'アイランドの展示前', 'width':2.5, 'rain':True},
    '1F:stage-a4':  {'name':'アイランド（水中水槽までの通路）', 'width':2.0, 'rain':True},
}
# フロアをつなぐ階段・エレベーター（長さ m・幅 m）
LINKS = [
    {'floors': {'3F':'elw', '2F':'elw', '1F':'elw'}, 'len': 20, 'width': 1.6, 'name': '西エレベーター・階段'},
    {'floors': {'3F':'esc', '2F':'esc', '1F':'esc'}, 'len': 20, 'width': 2.4, 'name': '中央エスカレーター'},
    {'floors': {'3F':'a2s', '2F':'east', '1F':'down'}, 'len': 20, 'width': 2.0, 'name': '東階段（ブラックライトの通路）'},
]
# 立ち寄り先：フロア・つながる通路の点・人が立つ範囲（円のリスト）
STOPS = {
    'S':   ('3F', 'hall',  [(200,232,38),(178,282,30),(240,262,28)]),     # 観覧席
    'A1a': ('3F', 'a1w',   [(300,96,42),(352,88,28)]),
    'A1b': ('3F', 'a1e',   [(420,104,34),(478,132,30),(520,168,22)]),
    'A2':  ('3F', 'a2',    [(560,205,40)]),
    'A3':  ('2F', 'a3',    [(398,290,24),(460,322,22),(520,322,20)]),
    'A7':  ('2F', 'a7',    [(445,150,40)]),
    'A8a': ('2F', 'a8e',   [(350,132,30)]),
    'A8b': ('2F', 'a8w',   [(268,140,30)]),
    'A10': ('2F', 'a10',   [(185,295,28)]),
    'L':   ('2F', 'sf',    [(320,322,28),(378,345,22)]),
    'A9':  ('1F', 'a9',    [(150,95,40)]),
    'A6':  ('1F', 'a6',    [(350,70,40)]),
    'A5':  ('1F', 'a5',    [(322,212,22)]),
    'A4':  ('1F', 'a4',    [(540,340,120),(600,240,40)]),
    'R':   ('1F', 'rest',  [(100,215,30)]),
}
N_STAND = 90

def load(f):
    return np.asarray(Image.open(ROOT/'maps'/'original'/f'{f}.jpg').convert('RGB')).astype(int)

def poly_mask(pts, H, W):
    img = Image.new('L', (W, H), 0); ImageDraw.Draw(img).polygon(pts, fill=1)
    return np.asarray(img).astype(bool)

def walkable(f):
    a = load(f); H, W, _ = a.shape
    r, g, b = a[...,0], a[...,1], a[...,2]
    mx, mn = a.max(-1), a.min(-1); sat = mx-mn
    nonwhite = mn < 225
    grayish = nonwhite & (sat < 28)
    thick = nd.binary_opening(grayish, iterations=2)             # 太い灰色＝床の塗り
    gold = (r > 170) & (g > 100) & (g < 170) & (b < 60)            # 外洋大水槽（水槽そのもの）
    gold = nd.binary_fill_holes(nd.binary_closing(gold, iterations=4)) & nd.binary_opening(gold, iterations=3).any()  # 水槽の上の文字も水槽
    wall = grayish & ~thick                                      # 細い灰色の線＝壁
    lab, n = nd.label(wall)
    if n:
        sizes = nd.sum(np.ones_like(lab), lab, range(1, n+1))
        wall &= ~np.isin(lab, [i+1 for i, s in enumerate(sizes) if s < 60])
    obst = np.zeros((H, W), bool)
    yy, xx = np.mgrid[0:H, 0:W]
    for o in OBSTACLES[f]:
        if o[0] == 'ellipse':
            _, cx, cy, rx, ry = o; obst |= ((xx-cx)/rx)**2 + ((yy-cy)/ry)**2 <= 1
        elif o[0] == 'poly':
            obst |= poly_mask(o[1], H, W)
        elif o[0] == 'white':
            _, x0, y0, x1, y1 = o; box = (xx >= x0) & (xx < x1) & (yy >= y0) & (yy < y1); obst |= box & ~nonwhite
    blocked = wall | obst | gold
    closed = nd.binary_dilation(nonwhite, iterations=4)
    lab, n = nd.label(~closed)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:,0], lab[:,-1]]))) - {0}
    outside = nd.binary_dilation(np.isin(lab, list(border)), iterations=5) & ~nonwhite
    ok = ~blocked & ~outside
    ok = nd.binary_opening(ok, iterations=1)
    # 入口・出口の外の点まではつなぐ
    for k in ('inx', 'outx'):
        if k in NODES[f]:
            x, y = NODES[f][k]; ok[y-40:y+6, x-8:x+9] |= ~wall[y-40:y+6, x-8:x+9]
    # 小さな飛び地（アイコンの中など）は除く
    lab, n = nd.label(ok)
    sizes = nd.sum(np.ones_like(lab), lab, range(1, n+1))
    ok = np.isin(lab, [i+1 for i, s in enumerate(sizes) if s >= 1500])
    return ok

def snap(ok, x, y):
    if ok[y, x]: return x, y
    ys, xs = np.nonzero(ok)
    i = np.argmin((xs-x)**2+(ys-y)**2)
    return int(xs[i]), int(ys[i])

def grid_graph(ok, clr):
    """歩ける画素を8方向につないだグラフ。壁ぎわほど通りにくい（真ん中寄りを通る）"""
    H, W = ok.shape
    idx = -np.ones((H, W), np.int64); ys, xs = np.nonzero(ok); idx[ys, xs] = np.arange(len(xs))
    cost = 1 + 6/(1+clr)
    rows, cols, vals = [], [], []
    for dx, dy, d in [(1,0,1),(0,1,1),(1,1,1.4142),(1,-1,1.4142)]:
        u, v = xs+dx, ys+dy
        m = (u >= 0) & (u < W) & (v >= 0) & (v < H)
        m[m] &= ok[v[m], u[m]]
        a, b = idx[ys[m], xs[m]], idx[v[m], u[m]]
        w = d*(cost[ys[m], xs[m]]+cost[v[m], u[m]])/2
        rows += [a, b]; cols += [b, a]; vals += [w, w]
    G = coo_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(len(xs), len(xs))).tocsr()
    return G, idx, xs, ys

def trace(pred, xs, ys, s, t):
    """dijkstra の pred から、t → s の点列（ピクセル）"""
    p = [t]; c = t
    while c != s and c >= 0: c = pred[c]; p.append(c)
    if c != s: return None
    return [(int(xs[k]), int(ys[k])) for k in p]

def simplify(p, eps=1.0):
    if len(p) < 3: return p
    (x0,y0),(x1,y1) = p[0], p[-1]
    dx, dy = x1-x0, y1-y0; L = math.hypot(dx, dy) or 1
    d = [abs(dy*(x-x0)-dx*(y-y0))/L for x, y in p]
    i = int(np.argmax(d))
    if d[i] > eps: return simplify(p[:i+1], eps)[:-1] + simplify(p[i:], eps)
    return [p[0], p[-1]]

def plen(p): return sum(math.hypot(p[i+1][0]-p[i][0], p[i+1][1]-p[i][1]) for i in range(len(p)-1))

def main():
    prev_dir = None
    if '--preview' in sys.argv: prev_dir = pathlib.Path(sys.argv[sys.argv.index('--preview')+1])
    out = {'mPerPx': M_PER_PX, 'floors': {}, 'links': LINKS, 'stops': {}}
    for f in FLOORS:
        ok = walkable(f); H, W = ok.shape
        clr = nd.distance_transform_edt(ok)
        G, idx, xs, ys = grid_graph(ok, clr)
        nodes = {k: snap(ok, *v) for k, v in NODES[f].items()}
        edges = []
        for l in LINES[f]:
            a, b = l.split('-')
            sa, sb = idx[nodes[a][1], nodes[a][0]], idx[nodes[b][1], nodes[b][0]]
            _, pred = dijkstra(G, indices=sa, return_predecessors=True)
            p = trace(pred, xs, ys, sa, sb)
            if p is None: print(f'  !! {f} {l} つながらない'); continue
            p = p[::-1]
            cut = max(1, len(p)//8); mid = p[cut:-cut] or p
            width = max(1.5, 2*min(clr[y, x] for x, y in mid)*M_PER_PX)
            hot = HOT.get(f'{f}:{l}', {})
            sp = simplify(p)
            edges.append({'a': a, 'b': b, 'pts': [list(q) for q in sp], 'cl': [round(float(clr[y, x]), 1) for x, y in sp],
                          'len': round(plen(p)*M_PER_PX, 1), 'width': round(hot.get('width', min(width, 6.0)), 1),
                          'name': hot.get('name', f"{NAMES[f][a]}〜{NAMES[f][b]}"), 'hot': bool(hot), 'rain': bool(hot.get('rain'))})
        # 立ち寄り先：立つ点と、そこから通路の点までの道
        rng = np.random.default_rng(7)
        yy, xx = np.mgrid[0:H, 0:W]
        for key, (sf, anchor, circles) in STOPS.items():
            if sf != f: continue
            m = np.zeros((H, W), bool)
            for cx, cy, r in circles: m |= (xx-cx)**2+(yy-cy)**2 <= r*r
            m &= ok & (clr >= 3)
            cy_, cx_ = np.nonzero(m)
            if not len(cx_): print(f'  !! {key} 立てる場所がない'); continue
            ax, ay = nodes[anchor]; sa = idx[ay, ax]
            _, pred = dijkstra(G, indices=sa, return_predecessors=True)
            pick = rng.choice(len(cx_), size=min(N_STAND, len(cx_)), replace=False)
            pts = []
            for k in pick:
                p = trace(pred, xs, ys, sa, idx[cy_[k], cx_[k]])
                if p is None: continue
                sp = simplify(p)                                   # 立つ点 → 通路の点
                pts.append([v for q in sp for v in q])
            out['stops'][key] = {'f': f, 'anchor': anchor, 'paths': pts}
        out['floors'][f] = {'w': W, 'h': H, 'nodes': {k: list(v) for k, v in nodes.items()}, 'edges': edges}
        print(f, '通路', len(edges), '本', [(e['a']+'-'+e['b'], e['len'], e['width']) for e in edges])
        if prev_dir:
            img = load(f).astype(np.uint8).copy()
            img[~ok] = (img[~ok]*.35 + np.array([40,40,40])*.65).astype(np.uint8)
            pim = Image.fromarray(img).resize((W*2, H*2), Image.NEAREST); d = ImageDraw.Draw(pim)
            for key, s in out['stops'].items():
                if s['f'] != f: continue
                for p in s['paths'][::3]:
                    d.line([(p[i]*2, p[i+1]*2) for i in range(0, len(p), 2)], fill=(80,120,255), width=1)
                    d.ellipse([p[0]*2-2, p[1]*2-2, p[0]*2+2, p[1]*2+2], fill=(0,0,255))
            for e in edges:
                d.line([(x*2, y*2) for x, y in e['pts']], fill=(255,0,0) if e['hot'] else (0,170,60), width=3)
            for k, (x, y) in nodes.items(): d.ellipse([x*2-4,y*2-4,x*2+4,y*2+4], fill=(200,0,0)); d.text((x*2+6,y*2-12), k, fill=(255,255,0))
            pim.save(prev_dir/f'walk_{f}.png')
    js = ('// 自動生成：tools/make_walk.py で作成（手で編集しない）\n'
          '// 地図画像から読み取った通路（道の形・壁までの距離 px・長さ m・幅 m）と、立ち寄り先の立つ点から通路までの道\n'
          'const WALKDATA = ' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n')
    (ROOT/'js'/'walkdata.js').write_text(js, encoding='utf-8')
    print('→ js/walkdata.js', len(js)//1024, 'KB')

if __name__ == '__main__':
    main()
