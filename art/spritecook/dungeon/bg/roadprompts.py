"""시아던전 길 배경 (2026-12-04) 프롬프트: road-<theme> 4 + floors-d (띠 4개). manifest.py 가 읽어 spritecook-assets.json 의 road 부분을 쓴다."""
ROAD = ("Wide side-view 2D game background for a long walking corridor of a side-scrolling beat-em-up dungeon. Same art style as the reference picture (only the style, a different place): "
        "cute hand-painted storybook style, thin soft brown outlines, flat soft colors, gentle shading, Korean folk-tale mood, dark and moody but cozy and child-friendly, not scary, calm and low-contrast because gameplay is drawn on top. {scene} "
        "The scenery is spread evenly across the whole width like a repeating frieze, with no single big centerpiece; the far left edge and the far right edge both show the same plain {edge} with no object cut by the edge, so the picture can be repeated side by side and mirrored. "
        "No characters, no people, no animals, no creatures, no faces, no text, no letters, no writing, no signs, no symbols. "
        "The bottom 22% of the image is a plain flat empty band of {ground} with no details at all, nothing sticking up into it.")
SCENES = {
 'cave': dict(edge='dark cave rock wall', ground='dark purple-grey cave rock floor',
   scene='Inside a deep underground cavern: a continuous rounded dark purple-grey rock wall closes the whole background from left to right with no sky at all, rows of stalactites hang from the rock ceiling along the top, a few stalagmites and boulders stand at the foot of the wall, clusters of softly glowing blue and teal crystals and small glowing mushrooms are scattered along the wall, a few wooden wall torches with small warm orange flames, a dark side tunnel opening or two, thin blue mist near the ground. Muted purple-grey, deep blue and teal with small warm orange accents.'),
 'ruin': dict(edge='dark stone brick wall', ground='dark blue-grey stone slab floor',
   scene='Inside the great hall of a ruined old Korean stone fortress at night: a continuous wall of big dark grey-blue stone blocks closes the background from left to right, partly crumbled at the top so that a little deep navy night sky with a few stars shows through the gaps, thick broken stone pillars standing at regular intervals, heaps of fallen stone blocks at the foot of the wall, rusty iron chains hanging down, plain tattered dark red cloth banners without any marks, iron braziers on stands with warm orange fires, moss and creeping vines in the cracks. Muted slate blue, grey and dusky violet with warm orange fire glow.'),
 'shrine': dict(edge='dark wooden plank wall', ground='dark worn brown-violet wooden floorboards',
   scene='Inside a long corridor of an abandoned underground Korean shrine: a continuous wall of dark old wooden planks and latticed paper doors closes the background from left to right with no sky at all, round dark red wooden pillars standing at regular intervals, heavy wooden ceiling beams with faded painted eaves along the top, blank faded yellow paper talisman strips without any writing hanging on the wall and pillars, straw ropes with plain white paper tassels, small stone lanterns and low candle stands with tiny warm flames along the foot of the wall, cobwebs in the corners, drifting purple-blue mist. Muted dark brown, faded red, indigo and violet with small warm candle glows.'),
 'forest': dict(edge='dark tree trunks and fog', ground='dark blue-green forest earth',
   scene='Deep inside a dark haunted forest at night: thick twisted old tree trunks with gnarled bare branches standing at regular intervals from left to right, their dark canopy closing the whole top of the picture so only small patches of deep navy sky and a faint moon glow show through, layers of paler misty tree silhouettes behind, pale blue-green fog between the trunks, small floating blue-green will-o-wisp lights, glowing mushrooms on roots, old mossy stone markers and a low broken stone wall along an old path, hanging vines. Muted dark teal, navy and violet with pale blue-green glows.'),
}
FLOOR_BANDS = ('Band 1 (top): dark purple-grey cave rock floor of flat worn rock plates with small pebbles and a few tiny faint teal crystal chips. '
               'Band 2: dark blue-grey fortress floor of large old cracked rectangular stone slabs with thin moss in the joints. '
               'Band 3: dark brown-violet old wooden floorboards running left to right, worn, with soft wood grain and a few small knots. '
               'Band 4 (bottom): dark blue-green forest earth with half-buried flat mossy stones, small roots and a few fallen dark leaves. '
               'All four bands are dark and moody, in muted night colors.')
REF = ('boss-dog', 'be3dbf21-75d4-402c-98af-86d9ec93aa64')
def road(t): return ROAD.format(**SCENES[t])
IDS = {'road-cave': '8133f4f8-acfc-4d0d-a256-ba5670914f9c', 'road-ruin': '07831dc8-9870-44a9-b4c9-81feb3c0eb88', 'road-shrine': 'e80a7f9f-a650-489b-a414-798840f03734',
       'road-forest': 'c004bac0-32ec-46ab-8302-a809b0d2d203', 'floors-d': '95a72b96-d9a0-4c88-a9f7-4b99bc5a21ec'}

if __name__ == '__main__':
    # python roadprompts.py          -> 프롬프트 보기
    # python roadprompts.py write    -> games/dungeon/spritecook-assets.json 의 road 부분만 쓰기
    import sys, re, os, json, hashlib
    HERE = os.path.dirname(os.path.abspath(__file__))
    src = open(os.path.join(HERE, 'manifest.py'), encoding='utf-8').read()
    FLOOR = eval(re.search(r'^FLOOR = (\(.*?\))\n\n', src, re.S | re.M).group(1))      # 바닥 띠 틀은 manifest.py 것을 그대로
    items = [('road-' + t, 22, REF, [f'road-{t}.webp'], road(t)) for t in SCENES]
    items.append(('floors-d', 14, None, [f'floor-{t}.webp' for t in SCENES], FLOOR.format(bands=FLOOR_BANDS)))
    if 'write' not in sys.argv[1:]:
        for name, _, _, _, prompt in items: print('==', name); print(prompt)
        sys.exit()

    def sha12(name):
        p = os.path.join(HERE, 'raw', name + '-raw.png')
        return hashlib.sha256(open(p, 'rb').read()).hexdigest()[:12] if os.path.exists(p) else None
    assets = [{'asset_id': IDS[name], 'sha12': sha12(name), 'label': name, 'raw': f'art/spritecook/dungeon/bg/raw/{name}-raw.png', 'files': [f'public/art/bg/{f}' for f in files],
               'credits': cr, 'reference': ({'what': ref[0], 'asset_id': ref[1]} if ref else None), 'prompt': prompt} for name, cr, ref, files, prompt in items]
    doc = {
        'purpose': '시아던전 던전풍 길 배경 4 (동굴 cave · 무너진 성터 ruin · 지하 사당 shrine · 어두운 숲 forest) + 그 바닥 띠 4 — 마을 같던 공용 지역 그림 (shared/images/regions) 대신 이 게임만 쓴다',
        'date': '2026-12-04',
        'model': 'gpt-image-2.5-flare', 'quality': 'medium', 'resolution': '2K (16:9 = 2048x1152)', 'pixel': False, 'bg_mode': 'include', 'smart_crop': False,
        'cost': '글만 14 크레딧 (바닥 띠 시트, mode texture), 참고 그림 1장 붙이면 22 크레딧 (길 그림)',
        'reference_note': '참고 그림 = 이 게임 보스방 boss-dog (그림체만 맞추려고)',
        'build': 'art/spritecook/dungeon/bg/build.py road (자르기 · 이음선 · webp · bg.json), dl.py (내려받기), roadprompts.py write (이 부분)',
        'credits_spent': sum(a['credits'] for a in assets), 'jobs': len(assets), 'redone': 0,
        'assets': assets,
    }
    OUT = os.path.normpath(os.path.join(HERE, '..', '..', '..', '..', 'games', 'dungeon', 'spritecook-assets.json'))
    whole = json.load(open(OUT, encoding='utf-8'))
    whole['road'] = doc
    json.dump(whole, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    print(OUT, doc['credits_spent'], len(assets))
