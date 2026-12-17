#!/bin/bash
# get.sh <name> <asset_id> <credits> <sig-query> [label]  — 내려받고 확인용 축소판을 만든다
cd "$(dirname "$0")"
python dl.py "$1" "$2" "$3" "https://api.spritecook.ai/v1/assets/$2/signed-content/raw?$4" "$5"
python - "$1" <<'PY'
import sys
from PIL import Image
n=sys.argv[1]
im=Image.open(f'raw/{n}.png').convert('RGBA')
bg=Image.new('RGBA',im.size,(110,118,135,255)); bg.alpha_composite(im)
import os
os.makedirs('prev',exist_ok=True)
bg.convert('RGB').resize((1100,614)).save(f'prev/{n}.jpg',quality=80)
PY
