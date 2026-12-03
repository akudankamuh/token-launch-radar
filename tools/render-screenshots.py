#!/usr/bin/env python3
"""Render the three required screenshots (board / detail / filtered) from a program
output directory, using PIL, in the dashboard's own dark styling.

Why PIL: the build machine for this entry has no usable general-purpose browser
binary, so the dashboard cannot be photographed with one. These images render the
entry's real board data (the output of `node main.ts` on the sealed snapshot) with
the same layout and colors as dashboard/index.html + app.css + app.js. At submission
time they can be re-shot from a real browser (the bounty prerequisite) with:
  <browser> --screenshot screenshots/board.png    dashboard/index.html#/board
  <browser> --screenshot screenshots/detail.png   dashboard/index.html#/protocol/<top-slug>
  <browser> --screenshot screenshots/filtered.png dashboard/index.html#/board/farm

Usage:
  MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
  python3 tools/render-screenshots.py [output-dir]   (default: out)
"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), "..")
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "out")
W, H = 1440, 1100
BG = (11, 15, 20); CARD = (18, 24, 31); LINE = (34, 48, 61)
TXT = (230, 237, 243); DIM = (139, 152, 165); ACC = (76, 194, 255)
VERDICT = {"farm": (63, 185, 80), "watch": (210, 153, 34), "skip": (248, 81, 73)}
FD = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FB = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
def font(sz, bold=False): return ImageFont.truetype(FB if bold else FD, sz)
def money(n): return "$" + format(int(round(n)), ",")

board = json.load(open(os.path.join(OUT, "board.json")))["rows"]
data_js = open(os.path.join(OUT, "data.js")).read()
radar = json.loads(data_js[len("window.RADAR="):].rstrip().rstrip(";"))
totals = radar["totals"]

def base(title, sub):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.text((40, 30), title, font=font(30, True), fill=TXT)
    d.text((40, 72), sub, font=font(16), fill=DIM)
    cards = [("Snapshot protocols", totals["snapshot_protocols"]),
             ("Already have a token", totals["with_token"]),
             ("Derivatives set aside", totals["derivatives_excluded"]),
             ("On the board", totals["board_rows"])]
    x = 40
    for k, v in cards:
        d.rounded_rectangle([x, 110, x + 250, 180], 10, fill=CARD, outline=LINE)
        d.text((x + 16, 122), k, font=font(14), fill=DIM)
        d.text((x + 16, 146), str(v), font=font(24, True), fill=TXT)
        x += 270
    return img, d

def table(d, rows, y0=220):
    cols = [(40, "#"), (80, "Protocol"), (330, "Category"), (500, "TVL"),
            (680, "Implied value"), (900, "Odds"), (1010, "Expected value"), (1250, "Verdict")]
    for x, h in cols:
        d.text((x, y0), h, font=font(15, True), fill=DIM)
    y = y0 + 34
    for r in rows:
        vals = [str(r["rank"]), r["name"], r["category"] or "-", money(r["tvl_usd"]),
                money(r["implied_value_usd"]), f'{round(r["launch_odds"]*100)}%',
                money(r["expected_value_usd"]), r["verdict"]]
        for (x, _), v in zip(cols, vals):
            fill = VERDICT.get(v, TXT) if x == 1250 else TXT
            d.text((x, y), v, font=font(16, x in (80, 1010)), fill=fill)
        y += 38
        d.line([40, y - 8, W - 40, y - 8], fill=LINE)
        if y > H - 60: break

img, d = base("Token Launch Radar", "Pre-token protocols from a sealed DefiLlama snapshot, ranked by implied launch value - board view")
table(d, board[:20])
img.save(os.path.join(ROOT, "screenshots", "board.png"))

farm = [r for r in board if r["verdict"] == "farm"]
img, d = base("Token Launch Radar", "Filtered view: verdict = farm only")
table(d, farm[:20])
img.save(os.path.join(ROOT, "screenshots", "filtered.png"))

r = board[0]
img, d = base("Token Launch Radar", "Detail view")
y = 220
d.text((40, y), f'{r["name"]}   [{r["verdict"]}]', font=font(26, True), fill=TXT); y += 44
line = r["why"]
while line:
    d.text((40, y), line[:118], font=font(16), fill=TXT); y += 26
    line = line[118:]
y += 14
stats = [("TVL", money(r["tvl_usd"])), ("Implied launch value", money(r["implied_value_usd"])),
         ("80% interval", f'{money(r["implied_low_usd"])} - {money(r["implied_high_usd"])}'),
         ("Launch odds", f'{round(r["launch_odds"]*100)}%'), ("Expected value", money(r["expected_value_usd"])),
         ("Category", r["category"] or "-"), ("Chains", ", ".join(r["chains"])), ("Value model", r["model_used"])]
for k, v in stats:
    d.text((40, y), k, font=font(16), fill=DIM); d.text((380, y), v, font=font(16, True), fill=TXT); y += 32
y += 16
d.text((40, y), "Farm plan", font=font(20, True), fill=ACC); y += 36
for i, s in enumerate(r["farm_steps"]):
    text = f"{i + 1}. {s}"
    while text:
        d.text((40, y), text[:112], font=font(15), fill=TXT); y += 26
        text = text[112:]
    y += 8
img.save(os.path.join(ROOT, "screenshots", "detail.png"))
print("wrote screenshots/board.png, screenshots/detail.png, screenshots/filtered.png")
