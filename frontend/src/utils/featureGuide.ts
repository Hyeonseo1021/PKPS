// The feature guide: every feature, where to find it, and (for ones that open from anywhere) a way
// to open it straight from the guide. Kept as data so it can be searched and tested.

export type GuideAction = 'search' | 'focus' | 'radio' | 'badges' | 'weekly' | 'constellation' | 'capsules' | 'sidebar';
export interface GuideItem { name: string; where: string; what: string; action?: GuideAction; keys?: string[] }
export interface GuideSection { title: string; items: GuideItem[] }

export const GUIDE: GuideSection[] = [
  {
    title: '우주 화면',
    items: [
      { name: '전체 검색', where: '오른쪽 위 · Ctrl+K', what: '기록·용어·위성을 뜻으로 찾아요.', action: 'search' },
      { name: '집중 항해', where: '오른쪽 위 · 둘러보기', what: '목적지와 시간을 정하고 별 사이를 나는 집중 타이머. 끝나면 공부 시간에 더해져요.', action: 'focus', keys: ['타이머', '뽀모도로'] },
      { name: '우주 라디오', where: '오른쪽 위 · 둘러보기', what: '오늘 복습할 기록과 용어를 라디오 방송처럼 읽어 줘요. 질문 뒤에는 속으로 답할 시간을 줘요. 작게 줄여 두고 다른 일을 해도 돼요.', action: 'radio', keys: ['듣기', '음성', '귀로'] },
      { name: '항해 훈장', where: '오른쪽 위 · 기록실', what: '기록·항해·별자리·훈련 훈장 진열장.', action: 'badges', keys: ['업적', '배지'] },
      { name: '주간 관제 보고서', where: '오른쪽 위 · 기록실 · 매주 처음 켤 때 저절로', what: '지난 7일 요약과 다음 주 추천 항로.', action: 'weekly' },
      { name: '지식 별자리', where: '오른쪽 위 · 둘러보기', what: '개념 지도. 별을 누르면 개념 페이지, 왼쪽 위에서 별 찾기·행성 직렬 관측.', action: 'constellation', keys: ['개념 지도', '온톨로지'] },
      { name: '태양 = 오늘의 복습', where: '가운데 태양', what: '오늘 복습할 기록과 용어를 한 번에 연습해요.' },
      { name: '사이드바', where: '왼쪽 위 메뉴', what: '오늘 할 일, 시험 D-day, 학습 기록·통계, 7일 예보, 약점, 진도.', action: 'sidebar', keys: ['통계', '약점'] },
      { name: '설정', where: '오른쪽 위', what: '복습 알림 시각, 연결 상태, 백업·되살리기, 우주 이벤트 켜고 끄기.' },
    ],
  },
  {
    title: '행성 화면',
    items: [
      { name: '탐사선 보내기', where: '행성 화면', what: '미개척 위성 찾기, 공부 자료(보급품) 찾기, 약점 보강 메모.', keys: ['보급품', '약점 탐사'] },
      { name: '소행성 방어전', where: '행성 화면', what: '용어 뜻이 붙은 소행성을 용어를 쳐서 격추하는 게임.', keys: ['게임'] },
      { name: '시험 대비', where: '행성 화면 · 시험 날짜', what: '시험일까지 복습을 앞당겨 하루 몫을 알려 줘요.' },
      { name: '용어장 · 표현 노트', where: '행성 화면 · 단어 버튼(창으로 열림)', what: '용어 카드 관리. 외국어 행성은 외계인 전화에서 고친 표현을 모아 줘요.' },
    ],
  },
  {
    title: '위성 첫 화면',
    items: [
      { name: '이 위성 연습하기', where: '오른쪽', what: '섞어서·플래시카드·빈칸·퀴즈·따라 말하기 등.' },
      { name: '실전 문제', where: '오른쪽 · 기록 화면에도', what: '그 과목에서 실제로 마주칠 상황에 기록의 개념을 적용해 답을 써요. 응용문제 연습이에요.', keys: ['응용', '적용', '문제 해결', '실전'] },
      { name: '시뮬레이션 실험실', where: '메인 화면 오른쪽 위 · 위성과 기록 화면에도', what: '과학, 자연, 컴퓨터, 사회, 역사, 수학, 영어의 실험실에서 직접 움직여 보거나, 내 기록으로 AI가 만든 실험을 해요.', keys: ['시뮬레이터', '공식', '온도', '전력', '메모리', '페이지 폴트', '스레드', '운영체제', '생태계', '먹이 사슬', '자연 선택', '진화', '패킷', 'TCP', '중력', '마찰', '운동량', '회로', '합선', '기체', '압력', '궤도', '백신', '수요', '공급', '가격', '네트워크', '시장', '우주', '물질', '감염병', '확률', '정규 분포', '문명', '도시', '영어 회화', '주문'] },
      { name: '훈련 로봇 교정', where: '오른쪽 · 기록 화면에도', what: '내 기록을 설명하는 로봇의 오작동(틀린 문장)을 찾아 고쳐요.', keys: ['오류 찾기'] },
      { name: '발표 연습', where: '오른쪽', what: '혼자 발표하고 청중 질문에 답한 뒤 평가받아요.' },
      { name: 'PDF·웹·글에서 기록 만들기', where: '오른쪽', what: '자료를 넣으면 기록으로 정리해 줘요.', keys: ['가져오기'] },
      { name: '보급품 자료함', where: '아래쪽', what: '탐사선이 가져온 공부 자료.' },
      { name: '위성 성장', where: '이름 아래', what: '미개척 → 착륙 → 기지 → 도시. 오래 안 보면 식어 가요.' },
    ],
  },
  {
    title: '기록 화면',
    items: [
      { name: '표 · 스케치', where: '편집 도구 막대', what: '표 넣기(Tab으로 칸 이동), 손그림 넣기.' },
      { name: '개념 · AI로 개념 뽑기', where: '오른쪽 개념', what: '기록의 개념을 별자리에 이어요. 먼저 다질 개념도 알려 줘요.' },
      { name: '용어 뽑기', where: '오른쪽', what: '기록에서 용어 카드를 만들어요.' },
      { name: '시간 캡슐', where: '오른쪽 · 시간 캡슐 묻기', what: '미래의 나에게 질문을 묻고, 도착하면 그때의 나와 비교해요.', action: 'capsules' },
      { name: '외계인 전화', where: '연습 화면 · 말로 설명하기', what: '외계인에게 전화로 설명하고 꼬리 질문에 답해요. 행성마다 성격이 다른 외계인이 살고, 지난번에 막힌 부분을 기억했다가 다시 물어요.', keys: ['성격', '기억'] },
    ],
  },
  {
    title: '연습할 때',
    items: [
      { name: '확신도 계기판', where: '카드 위 · 키 1·2·3', what: '답하기 전에 확실·아마·모름. 자신 있게 틀린 건 약점 앞쪽으로.' },
      { name: '과거의 나와 레이스', where: '진행 막대 아래', what: '같은 범위·방식이면 지난번의 내가 유령으로 함께 달려요.' },
      { name: '백지 회상', where: '연습 방식', what: '주제만 보고 3분 동안 기억나는 대로 써요.' },
    ],
  },
  {
    title: '저절로 생기는 것',
    items: [
      { name: '우주 이벤트', where: '우주 화면', what: '혜성(돌발 퀴즈), 블랙홀(잊혀가는 기록), 유성우(틀린 문제), 일식(행성 집중).' },
      { name: '행성 직렬', where: '우주 화면 위쪽 알림', what: '개념으로 이어진 두 과목을 잇는 질문, 하루 한 번.' },
      { name: '시간 캡슐 도착', where: '왼쪽 위 알림 · Windows 알림', what: '묻어 둔 캡슐이 도착하면 알려 줘요.' },
      { name: '복습 알림', where: 'Windows 알림', what: '정한 시각에 오늘 복습 수, 시험 D-day, 연속 공부일.' },
    ],
  },
];

/** Sections with only the items matching the words (name, place, description or extra keys). */
export function searchGuide(query: string, sections: GuideSection[] = GUIDE): GuideSection[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return sections;
  return sections
    .map(s => ({ ...s, items: s.items.filter(i => {
      const hay = [s.title, i.name, i.where, i.what, ...(i.keys ?? [])].join(' ').toLowerCase();
      return words.every(w => hay.includes(w));
    }) }))
    .filter(s => s.items.length > 0);
}
