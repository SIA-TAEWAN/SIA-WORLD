"""캐릭터별 생성 프롬프트.
실행: python art/spritecook/side/tools/prompts.py <id>   → 프롬프트 출력 (generate_game_art 에 그대로 넣음)
설정: model gpt-image-2.5-flare · quality medium · resolution 2K · aspect 16:9 · pixel False · smart_crop False
      style "cute chibi cartoon sticker, thick dark brown outlines, flat cel shading, soft highlights"
      reference_asset_id = raw/refs/ref-<id>.png 를 올린 것 (notes.json 의 refs; make_refs.py 로 다시 만들 수 있음)
쥐(rat)는 자세 기준 그림이라 프롬프트가 따로다 (notes.json 의 rat 항목)."""
import sys

D = {
    'ox': ('brown ox', 'cream curved horns, dark brown hair tuft, golden nose ring, cream muzzle and belly, thin tail with a dark tuft', 'horns'),
    'tiger': ('orange tiger', 'dark brown stripes, cream muzzle and belly, round ears, striped tail', 'ears'),
    'rabbit': ('white rabbit', 'long upright ears with pink insides, tiny round tail, pink blush cheek', 'head (ears folded back so the arms are in front of them)'),
    'dragon': ('green baby dragon', 'yellow antler horns, yellow back spikes, yellow striped belly, small yellow-green wings on the back, short thick green tail with yellow spikes, pink blush cheek', 'horns'),
    'horse': ('brown horse', 'dark brown mane and dark brown bushy tail, pointed ears, cream muzzle and belly', 'ears'),
    'sheep': ('white fluffy sheep', 'curly white wool on head and body, cream face, arms and legs, curled tan ram horn on the side of the head', 'wool'),
    'monkey': ('brown monkey', 'tan face and belly, round ear, long curled brown tail', 'head'),
    'dog': ('tan puppy dog', 'big dark-brown floppy ear, cream muzzle and belly, short tail', 'head'),
    'pig': ('pink pig', 'round snout, floppy pink ear, curly tail, darker pink hooves', 'ears'),
    'cat': ('cream-white fluffy cat', 'small gold crown on the head, purple cape with gold trim on the back, small gold pocket watch pendant on the chest, fluffy cream tail, pink ears', 'crown'),
}

T = """The reference image has two parts. TOP part = the character design to draw: a cute chibi {name} ({feat}); its middle row shows the exact side-profile face to use. BOTTOM part (gray mouse) = POSE GUIDE ONLY: copy its 10 poses and grid layout, but never draw the mouse, its round ears or its thin tail.
Draw a sprite sheet of the {name} doing those same 10 poses in a strict 5 columns x 2 rows grid, evenly spaced, each pose fully separated with wide empty gaps, no overlaps, no text, no labels, no ground, no shadows, no props. FULL SIDE PROFILE facing RIGHT in every pose, only ONE eye visible, same face, same colors, same thick dark brown outline and flat cel shading as the top part. Same character size in every pose, big head chibi proportions, tail kept close to the body.
Row 1 (left to right): 1) idle standing, arms relaxed. 2) run frame A: widest stride, front leg stretched far forward, back leg far back, arms swinging. 3) run frame B: mid-air passing pose, both legs gathered close together under the body with one knee lifted, arms bent close to chest. 4) run frame C: widest stride with the opposite leg forward, leaning forward, arms swapped. 5) run frame D: low push-off pose, both feet close together on the ground under the body, knees bent, body slightly lower, head upright looking right.
Row 2 (left to right): 6) jump going up: body stretched, both arms raised forward-up, legs trailing down. 7) jump falling down: arms spread up, legs bent. 8) hurt, knocked back falling backwards with closed X eye and open mouth. 9) attack: firm stance, one arm thrust straight forward with an EMPTY open hand, no weapon, angry brow. 10) hanging: both arms stretched STRAIGHT UP high above the {top}, two round fists clearly visible at the very top gripping an invisible bar, body dangling straight down, legs hanging loose, nothing drawn in the hands."""

ROOSTER = """The reference image has two parts. TOP part = the character design to draw: a cute chibi white rooster chick (red comb, red wattle, yellow beak, yellow bird feet, small white feathered wings used as arms, short white tail feathers, pink blush cheek); its middle row shows the exact side-profile face to use. BOTTOM part (gray mouse) = POSE GUIDE ONLY: copy its 10 poses and grid layout, but never draw the mouse, its ears or its thin tail.
Draw a sprite sheet of the white rooster doing those same 10 poses in a strict 5 columns x 2 rows grid, evenly spaced, each pose fully separated with wide empty gaps, no overlaps, no text, no labels, no ground, no shadows, no props. FULL SIDE PROFILE facing RIGHT in every pose, only ONE eye visible, same face, same colors, same thick dark brown outline and flat cel shading as the top part. Same character size in every pose, big head chibi proportions, wings small and compact.
Row 1 (left to right): 1) idle standing, wings relaxed. 2) run frame A: widest stride, front yellow leg stretched far forward, back leg far back, wings swinging. 3) run frame B: mid-air passing pose, both legs gathered close together under the body with one knee lifted, wings tucked. 4) run frame C: widest stride with the opposite leg forward, leaning forward, wings swapped. 5) run frame D: low push-off pose, both feet close together on the ground under the body, knees bent, body slightly lower, head upright looking right.
Row 2 (left to right): 6) jump going up: body stretched, both wings raised forward-up, legs trailing down. 7) jump falling down: wings spread up flapping, legs bent. 8) hurt, knocked back falling backwards with closed X eye and open beak. 9) attack: firm stance, one wing thrust straight forward like a punch, EMPTY, no weapon, angry brow. 10) hanging: both wings stretched STRAIGHT UP high above the red comb, two rounded wing tips clearly visible at the very top gripping an invisible bar, body dangling straight down, yellow legs hanging loose, nothing drawn in the wings."""

SNAKE = """The reference image has two parts. TOP part = the character design to draw: a cute chibi green snake (big round head, yellow diamond spots on the back, light yellow-green belly, pink blush cheek, NO arms and NO legs); its middle row shows the exact side-profile face to use. BOTTOM part (gray mouse) = LAYOUT GUIDE ONLY: copy its 5 columns x 2 rows grid and the idea of each action, but never draw the mouse, and never give the snake arms or legs.
Draw a sprite sheet of the green snake with 10 poses in a strict 5 columns x 2 rows grid, evenly spaced, each pose fully separated with wide empty gaps, no overlaps, no text, no labels, no ground, no shadows, no props. FULL SIDE PROFILE facing RIGHT in every pose, only ONE eye visible, same face, same colors, same thick dark brown outline and flat cel shading as the top part. Same head size in every pose, short chubby body, every pose compact and about as tall as it is wide.
Row 1 (left to right): 1) idle: upright on a small coil, head up. 2) slither frame A: head raised and forward, body in one big S-wave hump behind, tail low. 3) slither frame B: body stretched longer and flatter, small hop off the ground, tail tip flicked up. 4) slither frame C: head raised, body in an S-wave with two small humps, tail low. 5) slither frame D: body squeezed short like a compressed spring, head lower, ready to push.
Row 2 (left to right): 6) jump going up: body stretched diagonally upward like a spring, head at the top, tail trailing down. 7) jump falling down: body in a loose C curve, head tilted down, tail up. 8) hurt, knocked back falling backwards with closed X eye and open mouth, body curled. 9) attack: coiled base, neck and head lunging straight forward to the right with an angry brow and mouth slightly open, no weapon. 10) hanging: the tail end stretches STRAIGHT UP above the head and its tip curls into a clear hook gripping an invisible bar at the very top, the body hangs down from it in a J shape with the head at the bottom still upright and facing right."""


def prompt(i):
    if i == 'rooster':
        return ROOSTER
    if i == 'snake':
        return SNAKE
    n, f, t = D[i]
    return T.format(name=n, feat=f, top=t)


if __name__ == '__main__':
    print(prompt(sys.argv[1]))
