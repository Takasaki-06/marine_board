"""検証用：Excel「日別来館者数」シートのメモ（祝日・年末年始・お盆）を tools/memo.json に書き出す
使い方: python tools/xlsx_memo.py <Excelファイル>   （要 pip install openpyxl）
"""
import json, sys, pathlib, openpyxl
wb = openpyxl.load_workbook(sys.argv[1], data_only=True)
m = {str(r[0])[:10]: r[3] for r in wb['日別来館者数'].iter_rows(min_row=5, values_only=True) if r[0] and r[3]}
out = pathlib.Path(__file__).resolve().parent / 'memo.json'
out.write_text(json.dumps(m, ensure_ascii=False), encoding='utf-8')
print(f'{len(m)}件のメモを書き出しました → {out}')
