"""SpriteCook 그림 내려받기 + 기록: python art/spritecook/yokai/dl.py <name> <asset_id> <credits> <url> [label]
raw/<name>.png 에 받고 (git 에 넣지 않음) log.jsonl 에 한 줄 적는다."""
import hashlib, json, sys, urllib.request
from pathlib import Path
HERE = Path(__file__).resolve().parent
name, aid, credits, url = sys.argv[1:5]
label = sys.argv[5] if len(sys.argv) > 5 else ''
req = urllib.request.Request(url, headers={'User-Agent': 'art-dl'})
data = urllib.request.urlopen(req, timeout=120).read()
(HERE / 'raw').mkdir(exist_ok=True)
(HERE / 'raw' / f'{name}.png').write_bytes(data)
with open(HERE / 'log.jsonl', 'a', encoding='utf-8') as f:
    f.write(json.dumps({'name': name, 'asset_id': aid, 'sha12': hashlib.sha256(data).hexdigest()[:12], 'credits': int(credits), 'label': label}, ensure_ascii=False) + '\n')
print(name, len(data) // 1024, 'KB')
