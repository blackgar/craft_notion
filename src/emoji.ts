// Emoji for page icons, in groups, each with a few Korean words to search by.
// Written as "emoji words…" separated by "|", so the list stays easy to read and extend.
const RAW: [string, string][] = [
  ['표정·사람', '😀 웃음 기쁨 행복|😄 웃음 즐거움|😂 눈물 웃김|🥹 감동 울컥|😊 미소 행복|😍 사랑 하트 좋아|🥰 사랑 애정|😎 멋짐 선글라스|🤓 공부 안경 똑똑|🧐 관찰 탐구 돋보기|🤔 생각 고민|😴 잠 수면 피곤|😮‍💨 한숨 휴|🥳 축하 파티 생일|😇 천사 착함|🤯 놀람 충격|😭 슬픔 울음|😡 화남 분노|🤗 포옹 반가움|🙏 감사 부탁 기도|👍 좋아 최고 따봉|👏 박수 칭찬|💪 힘 운동 근육|🙌 만세 기쁨|👀 보기 관심|🧠 뇌 생각 지식|❤️ 하트 사랑 빨강|🧡 하트 주황|💛 하트 노랑|💚 하트 초록|💙 하트 파랑|💜 하트 보라|🖤 하트 검정|🤍 하트 흰색|👶 아기 육아|🧒 아이 어린이|👨‍👩‍👧‍👦 가족 식구|👫 커플 친구|🧑‍💻 개발 코딩 컴퓨터 일|🧑‍🍳 요리 셰프|🧑‍🏫 선생님 수업 강의|🧑‍⚕️ 의사 병원 건강|🧑‍🎓 졸업 학생 공부'],
  ['동물·자연', '🐶 강아지 개|🐱 고양이|🐭 쥐|🐹 햄스터|🐰 토끼|🦊 여우|🐻 곰|🐼 판다|🐨 코알라|🐯 호랑이|🦁 사자|🐮 소|🐷 돼지|🐸 개구리|🐵 원숭이|🐔 닭|🐧 펭귄|🐦 새|🦆 오리|🦉 부엉이 올빼미|🐝 벌 꿀벌|🦋 나비|🐢 거북이|🐟 물고기|🐳 고래|🐬 돌고래|🦄 유니콘|🦖 공룡|🌱 새싹 시작 성장|🌿 풀 허브|🍀 네잎클로버 행운|🌵 선인장|🌲 나무 숲|🌴 야자수 휴가|🌸 벚꽃 봄 꽃|🌷 튤립 꽃|🌻 해바라기 여름|🍁 단풍 가을|❄️ 눈 겨울|☀️ 해 맑음 날씨|🌤️ 구름 날씨|🌧️ 비 날씨|⛈️ 천둥 폭풍|🌈 무지개|🌙 달 밤|⭐ 별|🌟 반짝 별|🔥 불 열정 인기|💧 물 방울|🌊 파도 바다|🌍 지구 세계'],
  ['음식', '🍎 사과 과일|🍊 귤 오렌지|🍋 레몬|🍌 바나나|🍉 수박|🍇 포도|🍓 딸기|🍑 복숭아|🥝 키위|🍅 토마토|🥑 아보카도|🥕 당근 채소|🌽 옥수수|🥦 브로콜리 채소|🧄 마늘|🍞 빵|🥐 크루아상 빵|🧀 치즈|🍳 계란 요리 아침|🥓 베이컨|🍔 햄버거|🍟 감자튀김|🍕 피자|🌭 핫도그|🥪 샌드위치|🌮 타코|🍝 파스타|🍜 라면 국수|🍲 찌개 국|🍛 카레|🍣 초밥|🍱 도시락|🍚 밥|🍙 주먹밥|🥟 만두|🍗 치킨 닭|🥩 고기|🍰 케이크|🎂 생일 케이크|🍪 쿠키|🍩 도넛|🍫 초콜릿|🍦 아이스크림|☕ 커피 카페|🍵 차 녹차|🧋 버블티|🥤 음료|🍺 맥주|🍷 와인|🛒 장보기 쇼핑 마트'],
  ['활동·운동', '⚽ 축구|🏀 농구|⚾ 야구|🎾 테니스|🏐 배구|🏓 탁구|🏸 배드민턴|⛳ 골프|🎳 볼링|🥊 권투|🏃 달리기 러닝|🚴 자전거|🏊 수영|🧘 요가 명상|🏋️ 헬스 운동|🧗 클라이밍 등산|⛷️ 스키|🏄 서핑|🎣 낚시|🏕️ 캠핑|🎮 게임|🧩 퍼즐|♟️ 체스 전략|🎲 주사위 보드게임|🎯 목표 과녁|🎨 그림 미술 디자인|🎬 영화|🎤 노래 마이크|🎧 음악 헤드폰|🎵 음악 음표|🎸 기타|🎹 피아노|🥁 드럼|📸 사진 촬영|🎭 연극 공연|🎪 서커스 축제|🎉 축하 파티|🎊 축하|🎁 선물|🏆 트로피 우승|🥇 금메달 1등|🎖️ 훈장 성과'],
  ['여행·장소', '🏠 집 가정|🏡 집 정원|🏢 회사 사무실 빌딩|🏫 학교|🏥 병원|🏦 은행|🏪 편의점 가게|🏬 백화점|🏛️ 박물관 기관|⛪ 교회|🏰 성|🗼 탑|🗽 자유의여신상|🗻 산|🏖️ 해변 휴가|🏝️ 섬|⛺ 텐트 캠핑|🌆 도시|🌃 야경 밤|🚗 자동차|🚕 택시|🚌 버스|🚇 지하철|🚆 기차|🚄 KTX 고속열차|✈️ 비행기 여행|🚀 로켓 출시 시작|🛳️ 배 크루즈|🚲 자전거|🛵 스쿠터|⛽ 주유|🗺️ 지도 여행|🧭 나침반 방향|🧳 여행가방 짐|🎫 티켓|🏨 호텔 숙소|📍 위치 장소|🚩 깃발 표시'],
  ['사물', '📄 문서 페이지|📝 메모 글쓰기|📒 노트|📓 공책|📔 일기|📕 책 빨강|📗 책 초록|📘 책 파랑|📚 책 독서 공부|📖 읽기 책|🔖 책갈피|📎 클립 첨부|📌 핀 고정|✂️ 가위|🖊️ 펜|✏️ 연필|🖍️ 크레용|📏 자|📐 삼각자 설계|🗂️ 분류 폴더|📁 폴더|🗃️ 서랍 보관|🗄️ 보관함|📋 클립보드 목록|📅 달력 일정|📆 일정 캘린더|🗓️ 계획 일정|⏰ 알람 시간|⏳ 모래시계 기다림|⌛ 시간|💻 노트북 컴퓨터|🖥️ 컴퓨터 모니터|⌨️ 키보드|🖱️ 마우스|📱 휴대폰|☎️ 전화|📷 카메라|📺 텔레비전|🔦 손전등|💡 아이디어 전구|🔋 배터리|🔌 플러그 전기|🔧 공구 수리 설정|🔨 망치 만들기|🛠️ 도구 작업|⚙️ 설정 톱니바퀴|🧰 공구함|🧪 실험 과학|🔬 현미경 연구|🔭 망원경|💊 약 건강|🩺 청진기 건강|🧹 청소 빗자루|🧺 빨래 바구니|🧼 비누 청소|🛏️ 침대 잠|🛋️ 소파 거실|🚪 문|🪴 화분 식물|🧸 곰인형 장난감|🎈 풍선|✉️ 편지 메일|📦 상자 택배|🏷️ 태그 라벨|💰 돈 저축|💳 카드 결제|🧾 영수증 가계부|📈 상승 그래프 성장|📉 하락 그래프|📊 차트 통계|💼 서류가방 일 업무|🔑 열쇠|🔒 잠금 보안|🔓 열림|🔔 알림 종|📢 공지 확성기|💬 대화 말풍선|💭 생각 말풍선|🎓 졸업 학사|👑 왕관|💎 보석 다이아몬드|⚖️ 저울 법|🧭 나침반'],
  ['기호', '✅ 완료 체크|☑️ 체크|✔️ 확인|❌ 아니오 취소|⭕ 동그라미|❗ 느낌표 중요|❓ 물음표 질문|⚠️ 경고 주의|🚫 금지|⛔ 진입금지|💯 백점 완벽|🔴 빨강 원|🟠 주황 원|🟡 노랑 원|🟢 초록 원|🔵 파랑 원|🟣 보라 원|⚫ 검정 원|⚪ 흰색 원|🟥 빨강 네모|🟧 주황 네모|🟨 노랑 네모|🟩 초록 네모|🟦 파랑 네모|🟪 보라 네모|⬛ 검정 네모|⬜ 흰색 네모|🔶 주황 마름모|🔷 파랑 마름모|♻️ 재활용|🔁 반복|🔄 새로고침 순환|➕ 더하기|➖ 빼기|✖️ 곱하기|➗ 나누기|♾️ 무한|💲 달러 돈|#️⃣ 샵 번호|*️⃣ 별표|0️⃣ 숫자 0|1️⃣ 숫자 1 하나|2️⃣ 숫자 2 둘|3️⃣ 숫자 3 셋|4️⃣ 숫자 4|5️⃣ 숫자 5|🆕 새로운 NEW|🆗 OK 좋아|🆙 업|🔝 TOP 최고|⬆️ 위|⬇️ 아래|➡️ 오른쪽 다음|⬅️ 왼쪽 이전|💤 잠|🎵 음표|☮️ 평화|☯️ 음양'],
]

export interface EmojiGroup { name: string; items: { e: string; words: string }[] }
export const EMOJI_GROUPS: EmojiGroup[] = RAW.map(([name, s]) => ({
  name,
  items: s.split('|').map((x) => { const i = x.indexOf(' '); return { e: x.slice(0, i), words: x.slice(i + 1) } }),
}))
export const ALL_EMOJI = EMOJI_GROUPS.flatMap((g) => g.items)

/** A page icon is either an emoji or a picture: a small image kept inside the page, or an https address. */
export const isImageIcon = (v?: string) => !!v && (/^data:image\/(png|jpeg|webp|gif);base64,/.test(v) || /^https:\/\/\S+$/.test(v))

const RECENT = 'recent-icons'
export function recentIcons(): string[] {
  try { return (JSON.parse(localStorage.getItem(RECENT) ?? '[]') as string[]).filter((x) => typeof x === 'string') } catch { return [] }
}
export function rememberIcon(v: string) {
  if (!v) return
  // Pictures are large: keep at most a few of them among the recent ones.
  let list = [v, ...recentIcons().filter((x) => x !== v)]
  let pics = 0
  list = list.filter((x) => !isImageIcon(x) || ++pics <= 6).slice(0, 18)
  try { localStorage.setItem(RECENT, JSON.stringify(list)) } catch { /* full: not worth an error */ }
}

/** Turns a picked image file into a square icon: the middle of the picture, 160×160, kept small enough to live in the page. */
export async function imageToIcon(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.decoding = 'async'
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error('이미지를 열 수 없어요. PNG, JPG, GIF, WebP, SVG 파일을 골라 주세요.')); img.src = url })
    const w = img.naturalWidth || 160, h = img.naturalHeight || 160
    const side = Math.min(w, h)
    const c = document.createElement('canvas')
    c.width = c.height = 160
    const g = c.getContext('2d')!
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 160, 160)
    let out = c.toDataURL('image/webp', 0.86)
    if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/png')
    if (out.length > 90_000) out = c.toDataURL('image/jpeg', 0.8)
    return out
  } finally {
    URL.revokeObjectURL(url)
  }
}
