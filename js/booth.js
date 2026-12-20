// 축제 중앙 DB 연동 (festa2026_core 의 booth-sdk.js 사용)
// index.html 에서 booth/config.js, booth/booth-sdk.js 를 먼저 불러 window.BoothSDK 가 있어야 한다.

export const GAME_ID = "pose";          // booth/config.js 의 games 에 있는 id
const DEVICE = "자세 따라하기";          // 관리자 → 기록에 남는 기기 이름 (기기 이름을 따로 저장했으면 그게 우선)

// 화면이 읽는 연동 상태
export const status = {
  ready: false,       // DB 연결 준비 끝
  connected: false,   // 지금 인터넷(DB) 연결됨
  demo: false,        // booth/config.js 의 firebase 가 null 이면 데모 모드(이 브라우저에만 저장)
  error: null,        // 시작 실패 문구
  asking: false,      // 학번 입력 창이 열려 있음
  account: "",        // 로그인한 계정 아이디 (예: booth). 데모 모드는 빈 값
};

const sdk = () => window.BoothSDK;

export async function init() {
  if (!sdk()) {
    status.error = "DB 연동 파일(booth/booth-sdk.js)을 불러오지 못했어요.";
    return;
  }
  try {
    await sdk().init({ game: GAME_ID, by: DEVICE });
    const core = window.BoothCore;
    status.ready = true;
    status.demo = core.mode === "demo";
    status.account = core.accountName?.() || "";
    core.onConnection((c) => { status.connected = c; });
  } catch (e) {
    status.error = e?.message || String(e);
    console.error("[booth] 시작 실패", e);
  }
}

/** 학번 입력 창 → 입장 등록/1인 1회 확인 → 시도 1회 차감. 확인되면 { sid, name }, 닫으면 null */
export async function askStudent() {
  if (!status.ready) return null;
  status.asking = true;
  try {
    return await sdk().askStudentId({
      title: "학번을 입력하세요",
      hint: "1인 1회 · 확인되면 바로 카운트다운이 시작돼요.",
      okDelay: 700,
    });
  } catch (e) {
    console.error("[booth] 학번 확인 실패", e);
    return null;
  } finally {
    status.asking = false;
  }
}

/**
 * 점수(일치율 0~100, 정수로 반올림) 저장. 화면에 보여줄 { state, msg } 를 돌려준다.
 * 인터넷이 끊겨 있으면 SDK 가 이 브라우저에 보관했다가 연결되면 다시 보낸다.
 */
export async function submit(score) {
  try {
    const r = await sdk().submitScore(Math.round(score), { toast: false });
    if (r.ok) return { state: "ok", msg: `${r.score}점 저장됐어요` };
    if (r.code === "pending") return { state: "pending", msg: "점수를 아직 못 보냈어요. 연결되면 자동으로 다시 보냅니다." };
    return { state: "error", msg: r.msg };
  } catch (e) {
    return { state: "error", msg: e?.message || String(e) };
  }
}

/** 도전 도중 끝내지 못했을 때 차감한 시도를 되돌린다 */
export function release() {
  try { sdk()?.releaseAttempt(); } catch { /* 무시 */ }
}

/** 이 기기의 DB 로그인 해제 (새로고침되며 로그인 창이 다시 뜬다) */
export function signOut() {
  window.BoothCore?.signOut();
}

/** 대기 화면 아래에 보여줄 DB 상태 한 줄 */
export function statusLine() {
  if (status.error) return { text: `DB 연결 실패: ${status.error}  (F5로 새로고침)`, level: "error" };
  if (!status.ready) return { text: "DB 연결 중... (처음이면 로그인 창에서 부스 계정으로 로그인)", level: "muted" };
  if (status.demo) return { text: "데모 모드: 점수가 이 컴퓨터에만 저장돼요", level: "warn" };
  if (!status.connected) return { text: "DB 연결 끊김: 와이파이를 확인하세요", level: "error" };
  return { text: status.account ? `DB 연결됨 · ${status.account} 계정` : "DB 연결됨", level: "ok" };
}
