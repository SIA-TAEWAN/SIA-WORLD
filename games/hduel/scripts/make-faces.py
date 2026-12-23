"""새 기사 뼈대의 표정 머리 만들기: 표정 시트(머리 6개, 3 × 2)에서 달라진 눈 · 입만 head.png 위에 옮겨 그린다.
  python scripts/make-faces.py <elemental-knights 폴더> <표정 시트 폴더> [키 ...]
도구는 원작의 tools/gen/face_cut.py (읽기만, 원작 docs/ART.md 16절). 먼저 make-rigs.py 로 art/rigs/out/<키>/head.png 가 있어야 한다.
  <표정 시트 폴더>/<키>_1.png   Scenario 로 뽑은 1024 px 시트 (문구 · asset id 는 ASSETS.md)
  art/rigs/faces.json           키마다 고칠 값 (skip · thr · grow · shift · scale · box · ear · mouth, 없어도 된다)
  → art/rigs/faces/<키>/head_<blink|attack|hurt|happy|dead>.png   (그다음 make-rigs.py 가 한 장에 함께 모은다)"""
import json, shutil, sys, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
ek, raw, only = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), sys.argv[3:]
sys.path.insert(0, str(ek / 'tools' / 'gen'))
import face_cut  # noqa: E402

ORDER = ['normal', 'blink', 'attack', 'hurt', 'happy', 'dead']
cfg_path = HERE / 'art' / 'rigs' / 'faces.json'
cfg = json.load(open(cfg_path, encoding='utf-8')) if cfg_path.exists() else {}
with tempfile.TemporaryDirectory() as tmp:
    face_cut.ROOT = tmp  # 원작 저장소에는 쓰지 않는다
    face_cut.PAD = 800   # 긴 머리(빛 기사)는 머리 그림이 커서 시트 둘레 여백이 더 필요하다
    for spec in sorted((HERE / 'art' / 'rigs' / 'specs').glob('*.json')):
        key = spec.stem
        if (only and key not in only) or not (raw / f'{key}_1.png').exists(): continue
        work = Path(tmp) / 'game' / 'art' / 'rigs' / key
        work.mkdir(parents=True)
        shutil.copy(HERE / 'art' / 'rigs' / 'out' / key / 'head.png', work / 'head.png')
        c = cfg.get(key, {})
        info = face_cut.cut(key, c, ORDER, str(raw), str(HERE / 'art' / 'rigs' / 'out' / '_faces'))
        dst = HERE / 'art' / 'rigs' / 'faces' / key
        if dst.exists(): shutil.rmtree(dst)
        dst.mkdir(parents=True)
        for f in work.glob('head_*.png'):
            if f.stem[5:] not in c.get('skip', []): shutil.copy(f, dst / f.name)
        print(key, json.dumps(info, ensure_ascii=False))
