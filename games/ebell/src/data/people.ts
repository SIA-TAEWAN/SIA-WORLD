/**
 * 인물 도감 (메뉴 '도감' 의 '만난 사람들'): 이름과 한 줄 소개.
 * 소개는 그 사람이 이야기 안에서 하는 말 · 하는 일에서 그대로 옮겼다 (새 설정을 만들지 않는다). 아직 모르는 일은 적지 않는다.
 *
 * at — 이 가운데 하나라도 맞으면 만난 것으로 친다:
 *  '<구역 id>'          그 구역에 가 봤다 (그 사람이 서 있는 곳)
 *  'k:<기사>'           기사가 합류했다
 *  'foe:<적 · 보스 id>'  싸워 봤다
 *  'side:<서브 이야기 id>:<n>'  그 이야기의 n 번째 단계(0부터)를 지났다 (이야기를 끝냈어도)
 * pic — 대화 그림 (src/art/face/<pic>.webp). 도감에는 그 얼굴만 오린 작은 그림(src/art/mug/who-<id>.webp)을 쓴다
 */
export interface Person { id: string; name: string; text: string; pic: string; at: string[] }

export const PEOPLE: Person[] = [
  // 기사 여섯 · 잿빛 기사
  { id: 'kai', name: '카이', text: '생각보다 몸이 먼저 나가는 견습기사. 누구도 두고 가지 않으려 한다.', pic: 'kai-calm', at: ['k:kai'] },
  { id: 'rina', name: '리나', text: '침착한 정식 기사. 긴 창을 쓰고, 다친 동료를 먼저 살핀다.', pic: 'rina-calm', at: ['k:rina'] },
  { id: 'silphy', name: '실피', text: '농담으로 슬픔을 덮는 비공정 배달부. 에어린의 동생.', pic: 'silphy-calm', at: ['k:silphy'] },
  { id: 'gron', name: '그론', text: '잿더미 세상의 마지막 대장장이. 말이 짧고 손이 따뜻하다.', pic: 'gron-calm', at: ['k:gron'] },
  { id: 'belion', name: '벨리온', text: '금지된 기록을 읽다 갇힌 어둠 법사. 비꼬지만 거짓말은 하지 않는다.', pic: 'belion-calm', at: ['k:belion'] },
  { id: 'serael', name: '세라엘', text: '종에 묶여 늙지 않는 번개 궁수. 100년마다 제물을 골라 온 봉인의 관리자.', pic: 'serael-calm', at: ['k:serael'] },
  { id: 'ashen', name: '잿빛 기사', text: '재의 시대를 혼자 걷는 검은 갑옷의 기사. 새벽마다 같은 베기를 연습한다.', pic: 'ashen-helm', at: ['foe:ashen'] },
  // 지금의 루멘
  { id: 'mira', name: '접수원 미라', text: '기사단 접수대를 지킨다. 카이의 늦잠을 해마다 세고 있다.', pic: 'npc-mira-calm', at: ['1-1'] },
  { id: 'harmon', name: '대장장이 하몬', text: '루멘의 대장장이. 날이 나간 카이의 검을 또 고쳐 놓았다.', pic: 'npc-harmon-calm', at: ['1-1'] },
  { id: 'oren', name: '꽃집 할머니 오렌', text: '축제날이면 지나가는 사람마다 꽃을 하나씩 꽂아 준다.', pic: 'npc-oren-calm', at: ['1-1'] },
  { id: 'toto', name: '후배 토토', text: '카이를 선배라 부르는 견습. 리나에게 찌르기를 배웠다.', pic: 'npc-toto-calm', at: ['1-1'] },
  { id: 'cat', name: '고양이 종이', text: '광장의 고양이. 무슨 말을 걸어도 야옹, 하고 만다.', pic: 'npc-cat', at: ['1-1'] },
  { id: 'toben', name: '종지기 토벤', text: '종탑의 종지기. 날마다 일기를 쓰고, 아주 많은 계단을 오른다.', pic: 'npc-toben-calm', at: ['1-1'] },
  { id: 'born', name: '생선 장수 보른', text: '시장 골목의 생선 장수. 얼음 밑에 해장약을 숨겨 둔다.', pic: 'npc-born-calm', at: ['2-2'] },
  { id: 'bakery', name: '빵집 주인', text: '배고픈 사람은 먼저 먹이고 나중에 묻는다. 빵집의 가훈이다.', pic: 'npc-bakery-calm', at: ['side:e_bread:3'] },
  { id: 'daren', name: '경비병 다렌', text: '근무 중에 꼬치를 먹다가 그대로 멈춘 경비병.', pic: 'npc-daren-calm', at: ['2-2'] },
  { id: 'nino', name: '숨은 아이 니노', text: '숨바꼭질을 하다 멈췄다. 술래는 아직 찾지 못했다.', pic: 'npc-nino-calm', at: ['2-2'] },
  { id: 'besa', name: '여관 주인 베사', text: '루멘의 여관 주인. 늘 금고를 깔고 앉아 있다.', pic: 'npc-besa-calm', at: ['2-2'] },
  { id: 'coach', name: '대련 교관', text: '기사단의 대련 교관. 카이의 왼발이 고쳐진 것을 한눈에 알아본다.', pic: 'npc-coach-calm', at: ['8-1'] },
  // 100년 전
  { id: 'fiddler', name: '거리 악사', text: '마지막 가락을 잊어버려서 앞부분만 계속 돌려 켠다.', pic: 'npc-fiddler-calm', at: ['6-1'] },
  { id: 'aerin', name: '에어린', text: '실피의 언니. 축제날, 한 바퀴를 다 돌며 인사를 한다.', pic: 'npc-aerin', at: ['3-1'] },
  { id: 'dock', name: '부두 접수원', text: '비공정 부두의 접수대. 군용은 저쪽, 배달은 이쪽.', pic: 'npc-dock-calm', at: ['3-1'] },
  { id: 'baker', name: '빵 굽는 사람', text: '얼굴만 보고 빵을 내민다. 싸운 얼굴에는 단 것을 준다.', pic: 'npc-baker-calm', at: ['6-1'] },
  { id: 'tea', name: '찻집 할머니', text: '에어린이 쓰던, 이가 나간 잔을 아직 간직하고 있다.', pic: 'npc-tea-calm', at: ['side:k_silphy:1'] },
  { id: 'gardener', name: '루멘의 정원사', text: '참나무는 그늘을 만들려면 백 년이라며 웃는다.', pic: 'npc-gardener-calm', at: ['side:k_gron:2'] },
  { id: 'orwin', name: '서기관 오르윈', text: '왕성의 서기관. 시키는 대로 했다고 말하는, 벨리온의 옛 친구.', pic: 'npc-orwin-calm', at: ['side:k_belion:4'] },
  { id: 'mason', name: '늙은 석공', text: '이름 칸 없는 축제 기념비를 세웠다. 깊게 파야 비가 못 지운다고 한다.', pic: 'npc-mason-calm', at: ['side:k_serael:2'] },
  { id: 'hart', name: '조종사 하르트', text: '불타는 배가 마을에 떨어지지 않게 키를 놓지 않는 조종사.', pic: 'npc-hart-calm', at: ['side:e_pilot:1'] },
  { id: 'digger', name: '우물 파는 노인', text: '석 달째 혼자 우물을 판다. 배가 뜨지 않는 날을 걱정한다.', pic: 'npc-digger-calm', at: ['side:e_well:0'] },
  { id: 'maren', name: '다리 기술자 마렌', text: '아무도 살지 않는 동쪽 절벽으로 삼 년째 다리를 놓는다.', pic: 'npc-maren-calm', at: ['side:e_bridge:0'] },
  { id: 'miro', name: '미로', text: '이틀 굶은 동생에게 줄 빵 한 덩이를 들고 달리는 아이.', pic: 'npc-miro-calm', at: ['side:e_bread:1'] },
  { id: 'dana', name: '다나', text: '번호로만 불리던 감방의 여자. 이름을 물어 준 사람이 처음이라고 한다.', pic: 'npc-dana-calm', at: ['side:e_prison:0'] },
  { id: 'heron', name: '헤론', text: '축제 연설 중에 기침을 했다가 갇힌 노인.', pic: 'npc-heron-calm', at: ['side:e_prison:2'] },
  { id: 'fin', name: '핀', text: '잡혀가는 아저씨 옆에 서 있다가 함께 갇힌 소년.', pic: 'npc-fin-calm', at: ['side:e_prison:2'] },
  // 재의 시대
  { id: 'chief', name: '촌장 할머니', text: '재의 마을의 촌장. 손님 몫의 한 그릇은 늘 남겨 둔다.', pic: 'npc-chief-calm', at: ['4-2'] },
  { id: 'wallkid', name: '벽 마을 아이', text: '나무를 그림으로만 본 아이. 그론이 늘 만지는 주머니를 궁금해한다.', pic: 'npc-wallkid-calm', at: ['side:k_gron:0'] },
  { id: 'watch', name: '망루 할아버지', text: '꼬마 때부터 검은 갑옷의 새벽 연습을 지켜봐 왔다.', pic: 'npc-watch-calm', at: ['side:k_kai:1'] },
];
