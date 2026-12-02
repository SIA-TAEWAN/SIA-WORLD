"""notes.json 의 설명 · 에셋 id · 크레딧 부분을 적는다 (sheets 는 build.py 가 채운다).
실행: python art/spritecook/side/tools/write_notes.py"""
import hashlib
import json
import os

SIDE = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))


def sha12(rel):
    p = os.path.join(SIDE, rel)
    return hashlib.sha256(open(p, 'rb').read()).hexdigest()[:12] if os.path.exists(p) else None


SHEETS = {   # 최종으로 쓴 원본 시트: id → (asset_id, 참고 그림 asset_id, 크레딧)
    'rat': ('25cfeab2-1ba5-4928-b459-78bf7395a737', '776d0d78-4f1c-41bd-81c6-059fa53447c1', 30),
    'ox': ('794dbf4d-58d5-4428-8c54-41fd6136cdb6', '1a5cec48-7220-4fa1-92d1-bb08d5ff3249', 22),
    'tiger': ('7cf5eede-88ab-41a7-94d7-5df4e1fa239d', 'c775d4f7-67f6-4e1a-a487-f73b23652f70', 22),
    'rabbit': ('310b37f4-9da9-403a-bad1-12099ba94323', '50f9534a-2fb6-4f7a-b36f-8c6fd1aaed0c', 22),
    'dragon': ('b1c327f8-28b0-492f-a0d7-911121fa08a1', 'fb00db52-cdb8-466f-bc62-957346ea4fb5', 22),
    'snake': ('01b6a00d-056a-4063-a685-f0f99fd6c5ca', '0fbd2eb0-f661-4011-b01b-3319c9be4d02', 22),
    'horse': ('e4c1176f-5700-4670-9bb5-4b2586769952', 'fd646cb4-0575-40c2-a764-77047c699ee3', 22),
    'sheep': ('c3415ea7-fd23-4a80-b78d-ec7fe86b6525', 'dd97b2ab-16e6-46da-a580-0bd58ab568ca', 22),
    'monkey': ('616c4f22-5416-4645-984c-44e66086bf39', '8a75f77b-1055-44e9-b496-7cca1b47a5e8', 22),
    'rooster': ('7eaeb082-f90c-4693-88f9-45c13eb39ba4', 'c488c24c-46de-42c4-8bb6-8ee1989008b1', 22),
    'dog': ('6da30d04-0544-4240-bd8b-b382ab87b823', 'ac7f1429-0dee-4e31-bd91-ee462e406766', 22),
    'pig': ('c3da451b-cfb3-4ab4-8715-e5cc8b95647a', '93a3496e-14db-48bd-a9bf-85709c5da66c', 22),
    'cat': ('7c983630-e97e-4a31-9082-efd9f34d3e5c', '6c6b5ed9-6253-4b51-ba82-59dd374e0041', 22),
}

head = {
    'purpose': '공용 옆모습 동작 시트 13마리 (시아보글 · 시아산책 · 시아대전). 승인된 B안(완전 옆모습, 눈 하나) 최종 그림',
    'date': '2026-12-02',
    'output': 'shared/images/side/<id>.png — 960x384, 192px 칸 5x2, 투명, 256색 팔레트 PNG',
    'frames': ['idle', 'run1', 'run2', 'run3', 'run4', 'jumpUp', 'jumpDown', 'hurt', 'attack', 'hang'],
    'layout': {
        'cell': 192, 'cols': 5, 'rows': 2, 'baselineY': 186,
        'ground': 'idle · run1 · run3 · run4 · attack 는 발끝 y=186',
        'run2': '공중 자세. 땅에서 6~20px 떠 있음',
        'air': 'jumpUp · jumpDown · hurt 는 원본 시트에서 공격 칸 발끝과의 높이 차이를 유지 (칸 안에 들어가게만 자름)',
        'hang': '맨 위(손)가 y=2~4 가 되게 붙임 → 덩굴 끝을 칸 위쪽에 맞추면 됨',
        'x': '알파 무게중심을 칸 가운데(96)에 맞춤',
        'scale': '서 있는 키 = 168 x (열두길 옆모습 서기 키 / 186). 닭 152 (열두길에서도 0.90 배), 뱀 151 (달리기 칸 폭이 칸에 들어가야 해서)',
    },
    'generation': {
        'model': 'gpt-image-2.5-flare', 'quality': 'medium', 'resolution': '2K 16:9 (2048x1152)', 'pixel': False,
        'smart_crop': False, 'style': 'cute chibi cartoon sticker, thick dark brown outlines, flat cel shading, soft highlights',
        'method': '한 장에 10자세(5x2) 정지 그림 → tools/build.py 로 알파 정리 · 자르기 · 배치. animate_game_art 는 쓰지 않음',
        'reference': '쥐: 열두길 hero-rat 업로드 + 미리보기 B 시트(711793be-…)를 style 로 (참고 2장 = 30크레딧). '
                     '나머지: raw/refs/ref-<id>.png 한 장(위 = 열두길 hero-<id>.png, 아래 = 새 쥐 시트를 자세 안내로) = 22크레딧',
        'prompts': 'tools/prompts.py (쥐와 매달리기 시트의 프롬프트는 SpriteCook 에셋 메타데이터에 남아 있음)',
        'hang': '첫 시트의 매달리기는 머리 큰 캐릭터의 팔이 머리 뒤에 숨어 주먹만 뿔처럼 보여서, 10마리(HANG_IDS)는 '
                '매달리기 칸만 한 장(raw/hang-a.png)에 다시 그림: 가까운 팔이 얼굴 앞으로 지나감. 토끼 · 닭 · 뱀은 첫 시트 그대로',
    },
    'alpha': '원본 투명 배경의 옅은 갈색 안개(알파 1~60)는 알파 60 이하 → 0, 190 이상 → 255 로 다시 펴서 지움. '
             '몸에서 떨어진 작은 점도 지움. 줄일 때 알파를 미리 곱해 어두운 테가 생기지 않음',
    'credits': {
        'spent': 338,
        'detail': '쥐 30 + 12마리 x 22 = 264 + 용 다시 22 + 매달리기 시트 22',
        'balanceBefore': 4154, 'balanceAfter': 3322,
        'note': '작업하는 동안 같은 계정의 다른 세션도 크레딧을 썼다 (잔액 차이 832 가운데 이 작업은 338)',
    },
    'assets': (
        [dict(id=k, asset_id=a, ref_asset_id=r, credits=c, sha12=sha12(f'raw/{k}.png'),
              label=f'{k} 동작 시트 → raw/{k}.png → shared/images/side/{k}.png') for k, (a, r, c) in SHEETS.items()]
        + [
            dict(id='hang', asset_id='e50b8a23-be98-4453-8b64-d551edc31137', ref_asset_id='033b5ebf-8088-4ba8-9e69-4498d499582a',
                 credits=22, sha12=sha12('raw/hang-a.png'), label='매달리기 10마리 시트 → raw/hang-a.png (순서: build.py HANG_IDS)'),
            dict(id='dragon-v1', asset_id='336e4f38-a346-4d96-b67e-2307a9dcd4cc', ref_asset_id='fb00db52-cdb8-466f-bc62-957346ea4fb5',
                 credits=22, sha12=sha12('raw/dragon-v1.png'), label='용 첫 시트 (달리기4 가 겹쳐 보여 버림) → raw/dragon-v1.png'),
            dict(id='rat-preview-B', asset_id='711793be-4067-4aaa-98d5-b0a83f5c5fc3', credits=0,
                 label='미리보기 때 승인된 쥐 B 시트 (shared-preview, 쥐 새 시트의 style 참고)'),
        ]),
    'weak': [
        '달리기4(낮게 웅크린 자세)는 머리가 달리기1·3보다 30~40px 낮다 → 4칸을 그대로 돌리면 통통 튀는 달리기. 덜 튀게 하려면 run1→run2→run3→run2 순서도 가능',
        '달리기1과 달리기3은 다리 색이 같아 서로 비슷하다 (팔 위치만 다름)',
        '다시 그린 매달리기(10마리)는 몸이 길게 늘어난 그림이라 머리가 서기보다 6~8% 작다. 돼지는 세로로 12%, 개 4%, 호랑이 2.5% 더 눌렀다',
        '뱀: 팔다리가 없어 달리기 = 기어가기, 공격 = 머리 내밀기, 매달리기 = 꼬리 끝 고리. 달리기 칸이 넓어(190px) 다른 캐릭터보다 작게 들어감',
        '닭: 서 있는 키 152 (열두길 비율 그대로). 공격 = 날개 내밀기',
        '고양이: 회중시계가 칸마다 조금씩 다른 위치에 달려 있다',
        '256색 팔레트로 줄여 볼 터치 가장자리에 옅은 색 띠가 보일 수 있다 (평균 색 차이 1.8~2.5/255)',
    ],
    'tools': {
        'tools/make_refs.py': '참고 그림(열두길 시트 + 쥐 자세) 만들기',
        'tools/prompts.py': '캐릭터별 프롬프트',
        'tools/make_hang_ref.py': '매달리기 다시 그리기용 참고 그림',
        'tools/fetch.py': '원본 내려받기',
        'tools/build.py': 'raw → shared/images/side + all.png + run.png/run.gif + notes.json sheets',
        'tools/view.py': '원본 확인용 그림',
        'tools/write_notes.py': '이 파일의 설명 부분',
    },
}

path = os.path.join(SIDE, 'notes.json')
old = json.load(open(path, encoding='utf-8')) if os.path.exists(path) else {}
head['sheets'] = old.get('sheets', {})
json.dump(head, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ok', len(head['sheets']), 'sheets')
