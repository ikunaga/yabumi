# yabumi のキャラクター B（伝書鳩）の仕上げの見本。大きさごとの描き分け・表情 7 つ・色の見本 4 つを書き出す
#   python3 gen-hato.py <docs/design/character> <見本の HTML> [src/components/ui/hato-shapes.ts]
# 3 つ目を渡すと、アプリの部品（src/components/ui/hato.tsx）が使う形のデータも書き出す（手で直さず、ここを直して書き出し直す）
# 体は var(--chara-ink)、目・抜きの線は var(--chara-k)（置く面の色）。2 色だけで、ライト・ダークで値を替える
import os, sys, math
OUT, HTML = sys.argv[1], sys.argv[2]
TS = sys.argv[3] if len(sys.argv) > 3 else None
INK = "var(--chara-ink, #2c4170)"
K = "var(--chara-k, #ffffff)"

def pill(x, y, w, h):
    return f'<rect x="{x-w/2:g}" y="{y-h/2:g}" width="{w:g}" height="{h:g}" rx="{w/2:g}" fill="{K}"/>'
def stroke(d, w, c=K):
    return f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w:g}" stroke-linecap="round" stroke-linejoin="round"/>'
def arc_up(x, y, s, w):    # ∩ 喜ぶ目
    return stroke(f"M{x-s:g},{y+s*0.45:g} Q{x:g},{y-s*1.05:g} {x+s:g},{y+s*0.45:g}", w)
def arc_down(x, y, s, w):  # ∪ 閉じた目（待つ）
    return stroke(f"M{x-s:g},{y-s*0.3:g} Q{x:g},{y+s*0.9:g} {x+s:g},{y-s*0.3:g}", w)

EXPRS = [("normal", "ふつう"), ("happy", "喜ぶ"), ("thinking", "考える"), ("trouble", "困る"),
         ("teaching", "教える"), ("fly", "飛ぶ"), ("wait", "待つ")]

# ---------- 48px 以上: 羽・ひも・筒・足のある形（viewBox 96）
def full(expr):
    s = ''
    fly = expr == "fly"
    if fly:   # 羽を上へ広げる
        s += f'<path d="M28,66 C14,64 4,54 2,36 C12,40 24,46 32,54 Z" fill="{INK}"/><path d="M68,66 C82,64 92,54 94,36 C84,40 72,46 64,54 Z" fill="{INK}"/>'
    else:
        s += f'<ellipse cx="20" cy="60" rx="7" ry="12" transform="rotate(20 20 60)" fill="{INK}"/><ellipse cx="76" cy="60" rx="7" ry="12" transform="rotate(-20 76 60)" fill="{INK}"/>'
    s += f'<ellipse cx="48" cy="62" rx="27" ry="23" fill="{INK}"/><circle cx="48" cy="38" r="20" fill="{INK}"/>'
    s += f'<path d="M44.5,45 L51.5,45 L48,50.5 Z" fill="{K}"/>'                      # くちばし
    s += stroke("M33,55 Q48,62 63,55", 2.6)                                         # 首のひも
    s += f'<rect x="54" y="58" width="9" height="17" rx="4.5" transform="rotate(-12 58.5 66.5)" fill="{K}"/>'  # 手紙の筒（右にずらし、縦にさげる。口に見えないように）
    s += f'<rect x="54" y="66" width="9" height="2.4" transform="rotate(-12 58.5 66.5)" fill="{INK}"/>'  # 筒を結んだ帯
    if not fly:   # 飛ぶときは足をたたむ
        s += stroke("M41,85 L41,91", 3.5, INK) + stroke("M55,85 L55,91", 3.5, INK)
    s += eyes(expr, 48, 35, 8.5, 6.5, 12, 4.6, accessories=True)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">{s}</svg>'

def eyes(expr, ex, ey, d, w, h, lw, accessories):
    L, R = ex - d, ex + d
    if expr in ("normal", "fly"):
        return pill(L, ey, w, h) + pill(R, ey, w, h)
    if expr == "happy":
        return arc_up(L, ey + 1, w * 0.85, lw) + arc_up(R, ey + 1, w * 0.85, lw)
    if expr == "wait":
        return arc_down(L, ey, w * 0.85, lw) + arc_down(R, ey, w * 0.85, lw)
    if expr == "thinking":
        t = pill(L + w * 0.45, ey - h * 0.2, w, h * 0.8) + pill(R + w * 0.45, ey - h * 0.2, w, h * 0.8)
        if accessories:
            t += f'<circle cx="72" cy="22" r="2.6" fill="{INK}"/><circle cx="78" cy="15" r="3.4" fill="{INK}"/><circle cx="85" cy="7" r="4.4" fill="{INK}"/>'
        return t
    if expr == "trouble":
        # 困る: 眉は目の上で内側を上げる短い線。目は小さめで少し下。汗は体の外
        t = pill(L, ey + h * 0.15, w, h * 0.72) + pill(R, ey + h * 0.15, w, h * 0.72)
        t += stroke(f"M{L-w*0.8:g},{ey-h*0.5:g} L{L+w*0.5:g},{ey-h*0.78:g}", lw * 0.7)
        t += stroke(f"M{R+w*0.8:g},{ey-h*0.5:g} L{R-w*0.5:g},{ey-h*0.78:g}", lw * 0.7)
        if accessories:
            t += f'<path d="M76,15 C81,22 82,25 82,27 A6,6 0 0 1 70,27 C70,25 71,22 76,15 Z" fill="{INK}"/>'
        return t
    if expr == "teaching":
        t = pill(L, ey, w, h) + arc_up(R, ey + 1, w * 0.85, lw)
        if accessories:
            t += stroke("M80,50 L91,34", 3.5, INK) + f'<circle cx="91" cy="34" r="4" fill="{INK}"/>'
        return t
    raise ValueError(expr)

# ---------- 24px: ひも・筒・足と、体の外の小物を省く。目を大きく（viewBox 48 に描き直す）
def mid(expr):
    s = ''
    if expr == "fly":
        s += f'<path d="M14,34 C7,33 2,28 1,18 C6,20 12,23 16,27 Z" fill="{INK}"/><path d="M34,34 C41,33 46,28 47,18 C42,20 36,23 32,27 Z" fill="{INK}"/>'
    else:
        s += f'<ellipse cx="10" cy="31" rx="4" ry="6.5" transform="rotate(20 10 31)" fill="{INK}"/><ellipse cx="38" cy="31" rx="4" ry="6.5" transform="rotate(-20 38 31)" fill="{INK}"/>'
    s += f'<ellipse cx="24" cy="32" rx="14" ry="13" fill="{INK}"/><circle cx="24" cy="20" r="11.5" fill="{INK}"/>'
    s += f'<path d="M21.5,25.5 L26.5,25.5 L24,29.5 Z" fill="{K}"/>'
    s += eyes(expr, 24, 18.5, 5, 4.4, 7.4, 3, accessories=False)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">{s}</svg>'

# ---------- 16〜20px: 顔だけ（頭と肩）。目とくちばしだけ（viewBox 20）
def tiny(expr="normal"):
    s = f'<ellipse cx="10" cy="17" rx="9" ry="5" fill="{INK}"/><circle cx="10" cy="9.5" r="8" fill="{INK}"/>'
    s += f'<path d="M8.6,12.4 L11.4,12.4 L10,14.6 Z" fill="{K}"/>'
    if expr == "happy":
        s += arc_up(6.6, 8.8, 2.1, 1.7) + arc_up(13.4, 8.8, 2.1, 1.7)
    else:
        s += pill(6.6, 8.8, 2.6, 4.4) + pill(13.4, 8.8, 2.6, 4.4)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">{s}</svg>'

def sized(svg, px, label=""):
    return svg.replace("<svg ", f'<svg width="{px}" height="{px}" role="img" aria-label="{label}" ', 1)

# ---------- ファイル
d = os.path.join(OUT, "b-hato"); os.makedirs(d, exist_ok=True)
for f in os.listdir(d):
    if f.endswith(".svg"): os.remove(os.path.join(d, f))
for e, ja in EXPRS:
    open(os.path.join(d, f"{e}.svg"), "w").write(full(e) + "\n")
    open(os.path.join(d, f"{e}-24.svg"), "w").write(mid(e) + "\n")
open(os.path.join(d, "face-16.svg"), "w").write(tiny() + "\n")
open(os.path.join(d, "face-16-happy.svg"), "w").write(tiny("happy") + "\n")

# ---------- 色の見本と、地との差
def lin(c):
    c = c / 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
def rgb(h): h = h.lstrip("#"); return [int(h[i:i+2], 16) for i in (0, 2, 4)]
def lum(h): r, g, b = map(lin, rgb(h)); return 0.2126*r + 0.7152*g + 0.0722*b
def cr(a, b):
    x, y = sorted([lum(a), lum(b)], reverse=True); return (x + 0.05) / (y + 0.05)
def oklab(h):
    r, g, b = map(lin, rgb(h))
    l = (0.4122214708*r + 0.5363325363*g + 0.0514459929*b) ** (1/3)
    m = (0.2119034982*r + 0.6806995451*g + 0.1073969566*b) ** (1/3)
    s = (0.0883024619*r + 0.2817188376*g + 0.6299787005*b) ** (1/3)
    return (0.2104542553*l + 0.7936177850*m - 0.0040720468*s, 1.9779984951*l - 2.4285922050*m + 0.4505937099*s, 0.0259040371*l + 0.7827717662*m - 0.8086757660*s)
def de(a, b): return math.dist(oklab(a), oklab(b)) * 100

SNS = {"light": dict(X="#0f7fff", Instagram="#db2777", Threads="#0d9488", Facebook="#1d4ed8", TikTok="#7c3aed", YouTube="#dc2626", note="#059669", Substack="#ea580c", 朱="#b45309"),
       "dark":  dict(X="#60a5fa", Instagram="#f472b6", Threads="#2dd4bf", Facebook="#818cf8", TikTok="#a78bfa", YouTube="#f87171", note="#34d399", Substack="#fb923c", 朱="#fbbf24")}
THEMES = {"light": dict(bg="#f3f3f4", surface="#ffffff", border="#e3e3e6", fg="#232425", muted="#606366", soft="#f8f8f9"),
          "dark":  dict(bg="#161718", surface="#1e1f20", border="#2f3032", fg="#f2f2f3", muted="#b8bbbf", soft="#26272a")}
COLORS = [
  ("p", "① 今の一色（primary）", "押すものと同じ黒／白。画面に一番なじむ", dict(light="#232425", dark="#ececed")),
  ("ai", "② 藍", "落ち着いた藍。Facebook・X の青より暗く、くすませた", dict(light="#2c4170", dark="#aab3cf")),
  ("umi", "③ Umi の青", "ddy の Umi の明るい青。地との差のため、ライトは一段濃く", dict(light="#0278b8", dark="#5cc3f2")),
  ("hato", "④ 鳩羽色（はとばいろ）", "鳩の羽の色という名の、灰がかった紫。黒白の画面に色を足しすぎない", dict(light="#6b5d78", dark="#b4a6c2")),
]
report = []
for key, name, note, val in COLORS:
    for t in ("light", "dark"):
        c = val[t]; th = THEMES[t]
        near = min(SNS[t].items(), key=lambda kv: de(c, kv[1]))
        report.append(dict(key=key, theme=t, color=c, bg=cr(c, th["bg"]), surface=cr(c, th["surface"]), near=near[0], de=de(c, near[1])))

# ---------- HTML
def num(key, t):
    r = next(x for x in report if x["key"] == key and x["theme"] == t)
    ok = "" if min(r["bg"], r["surface"]) >= 3 else " ng"
    return (f'<div class="nums{ok}">{r["color"]} ・ 地 {r["bg"]:.1f}:1 ・ カード {r["surface"]:.1f}:1<br>'
            f'いちばん近い色 {r["near"]}（色の差 {r["de"]:.0f}）</div>')

def scenes(theme):
    return (f'<div class="scene"><div class="h">今すること <span>0 件</span></div>'
            f'<div class="empty">{sized(full("normal"), 48)}<p>今することはありません。</p></div></div>'
            f'<div class="scene chat"><div class="me">月曜の投稿、何を書けばいい？</div>'
            f'<div class="ai">{sized(mid("normal"), 24)}<div class="bubble">新しい機能を 1 つ選んで、使う前と後を短く比べると伝わります。</div></div>'
            f'<div class="ai">{sized(mid("thinking"), 24)}<div class="bubble wait">考えています…</div></div></div>'
            f'<div class="scene sent">{sized(full("happy"), 48)}<div><b>投稿を送りました</b><p>X・Threads に 2 本</p></div></div>')

def section(theme):
    th = THEMES[theme]
    base = ";".join(f"--{k}:{v}" for k, v in th.items())
    p = COLORS[0][3][theme]
    exprs = "".join(f'<figure>{sized(full(e), 72, ja)}<figcaption>{ja}</figcaption></figure>' for e, ja in EXPRS)
    ex48 = "".join(f'<figure>{sized(full(e), 48, ja)}</figure>' for e, ja in EXPRS)
    ex24 = "".join(f'<figure>{sized(mid(e), 24, ja)}</figure>' for e, ja in EXPRS)
    old24 = "".join(f'<figure>{sized(full(e), 24, ja)}</figure>' for e, ja in EXPRS)
    tinyrow = "".join(f'<figure>{sized(tiny(x), px)}<figcaption>{px}</figcaption></figure>' for x, px in (("normal", 20), ("normal", 16), ("happy", 20), ("happy", 16)))
    top = (f'<div class="card" style="--chara-ink:{p};--chara-k:var(--surface)"><h2>B. 伝書鳩の仕上げ（① の色で）</h2>'
           f'<div class="lbl">48px 以上の形・表情 7 つ（72px）</div><div class="row">{exprs}</div>'
           f'<div class="lbl">48px</div><div class="row g">{ex48}</div>'
           f'<div class="grid2"><div><div class="lbl">24px: 部品を減らした形</div><div class="row g">{ex24}</div></div>'
           f'<div><div class="lbl">参考: 前の形をそのまま 24px にしたもの</div><div class="row g">{old24}</div></div></div>'
           f'<div class="lbl">16〜20px: 顔だけ（上の帯・通知）</div><div class="row g">{tinyrow}</div></div>')
    cols = ""
    for key, name, note, val in COLORS:
        c = val[theme]
        trio = "".join(f'<figure>{sized(full(e), 64)}</figure>' for e in ("normal", "happy", "fly", "wait"))
        small = sized(mid("normal"), 24) + sized(tiny(), 20) + sized(tiny(), 16)
        cols += (f'<div class="card" style="--chara-ink:{c};--chara-k:var(--surface)"><h2>{name}</h2><p class="note">{note}</p>{num(key, theme)}'
                 f'<div class="row">{trio}</div><div class="row g small">{small}</div>{scenes(theme)}</div>')
    return (f'<section id="{theme}" style="{base}"><h1>キャラクター B（伝書鳩）の仕上げと色（{"ライト" if theme == "light" else "ダーク"}）</h1>'
            f'{top}<div class="cols">{cols}</div></section>')

css = """
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,'Hiragino Sans',sans-serif}
section{background:var(--bg);color:var(--fg);padding:28px 32px 36px}
h1{font-size:18px;margin:0 0 16px}h2{font-size:15px;margin:0 0 6px}
.card{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:18px}
section>.card{margin-bottom:20px}
.cols{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:24px}
.lbl{font-size:11px;color:var(--muted);margin:12px 0 4px}
.row{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap}.row.g{gap:18px}.row figure{margin:0;text-align:center}
.row svg{display:block}figcaption{font-size:11px;color:var(--muted);margin-top:2px}
.small{align-items:center;margin-top:8px}
.note{font-size:12px;color:var(--muted);margin:0 0 6px;min-height:34px}
.nums{font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums;margin-bottom:8px}.nums.ng{color:#b45309}
.scene{border:1px solid var(--border);border-radius:10px;padding:12px;margin-top:12px;font-size:13px}
.scene .h{font-weight:700}.scene .h span{font-weight:400;color:var(--muted);font-size:12px;margin-left:4px}
.empty{display:flex;align-items:center;gap:10px;margin-top:8px}.empty p{margin:0;color:var(--muted)}
.chat{display:flex;flex-direction:column;gap:8px}.me{align-self:flex-end;background:var(--soft);border-radius:10px;padding:6px 10px;max-width:85%}
.ai{display:flex;gap:8px;align-items:flex-start}.ai svg{flex:none;margin-top:2px}.bubble{line-height:1.6}.bubble.wait{color:var(--muted)}
.sent{display:flex;align-items:center;gap:10px}.sent p{margin:2px 0 0;color:var(--muted);font-size:12px}
body.only-light #dark,body.only-dark #light{display:none}
"""
open(HTML, "w").write(f'<!doctype html><html lang="ja"><meta charset="utf-8"><title>キャラクター B の仕上げと色</title><style>{css}</style><body>'
                      f'<script>if(location.hash)document.body.className="only-"+location.hash.slice(1)</script>{section("light")}{section("dark")}</body></html>')
for r in report:
    print(f'{r["key"]:5} {r["theme"]:5} {r["color"]}  bg {r["bg"]:.2f}  card {r["surface"]:.2f}  near {r["near"]} dE {r["de"]:.1f}')

# ---------- アプリの部品が使う形のデータ
if TS:
    import re, json
    inner = lambda svg: re.sub(r"^<svg[^>]*>|</svg>$", "", svg)
    data = {
        "full": {e: inner(full(e)) for e, _ in EXPRS},
        "mid": {e: inner(mid(e)) for e, _ in EXPRS},
        "tiny": {e: inner(tiny("happy" if e in ("happy", "fly") else "normal")) for e, _ in EXPRS},
    }
    body = ",\n".join(f"  {k}: {json.dumps(v, ensure_ascii=False, indent=4)}" for k, v in data.items())
    open(TS, "w").write(
        "// このファイルは docs/design/character/gen-hato.py が書き出す。手で直さない\n"
        "// 伝書鳩の形（SVG の中身）。full は 48px 以上（viewBox 96）、mid は 24px（viewBox 48）、tiny は 16〜20px の顔だけ（viewBox 20）\n"
        f"export const HATO_SHAPES = {{\n{body},\n}} as const;\n"
        "export const HATO_VIEWBOX = { full: 96, mid: 48, tiny: 20 } as const;\n")
