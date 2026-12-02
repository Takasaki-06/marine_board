"""時間帯別入館者数（Excel）→ js/data-visitors.js に変換する
使い方: python tools/xlsx_to_js.py <Excelファイル>
必要: pip install openpyxl
"""
import json, sys, pathlib, openpyxl

src = sys.argv[1]
wb = openpyxl.load_workbook(src, data_only=True)
ws = wb['時間帯別入館者数']
header = [c.value for c in ws[1]]
hours = [h for h in header if isinstance(h, str) and h.endswith('時台')]
rows = []
for r in ws.iter_rows(min_row=2, values_only=True):
    if not r[0]:
        continue
    rec = dict(zip(header, r))
    rows.append([str(rec['日付'])[:10], rec['区分'], [int(rec[h] or 0) for h in hours]])

out = pathlib.Path(__file__).resolve().parent.parent / 'js' / 'data-visitors.js'
out.write_text(
    '// 自動生成：tools/xlsx_to_js.py で作成（手で編集しない）\n'
    f'// 元データ: {pathlib.Path(src).name} / シート「時間帯別入館者数」\n'
    f'const VISITOR_HOURS = {json.dumps([int(h[:-2]) for h in hours])};\n'
    '// [日付, 区分, 各時台の入館者数]\n'
    'const VISITORS = [\n' + ',\n'.join(json.dumps(x, ensure_ascii=False) for x in rows) + '\n];\n',
    encoding='utf-8')
print(f'{len(rows)}日分を書き出しました → {out}')
