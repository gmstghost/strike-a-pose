/* =====================================================================
   축제 부스 관리 프로그램 — 설정 파일
   이 파일 하나만 고치면 모든 화면(키오스크, 부스, 관리자, 게임)에 적용됩니다.
   ===================================================================== */

window.BOOTH_CONFIG = {

  /* 1) Firebase 연결 설정
     - null 로 두면 '데모 모드': 이 컴퓨터의 브라우저 안에서만 저장됩니다(테스트용).
     - 실제 축제에서는 Firebase 콘솔의 firebaseConfig 를 그대로 붙여넣으세요.
       databaseURL 이 꼭 들어 있어야 합니다. (README.md 의 '1. Firebase 준비' 참고)
  */
  firebase: {
    apiKey: "AIzaSyDDLY6FI-_-XF6yE0a3SWFWP4dmHxlOKhs",
    authDomain: "card2026-festa.firebaseapp.com",
    databaseURL: "https://card2026-festa-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "card2026-festa",
    storageBucket: "card2026-festa.firebasestorage.app",
    messagingSenderId: "630808400448",
    appId: "1:630808400448:web:47448aeade3877b847c5a5",
    measurementId: "G-45702RFYWB"
  },

  /* 로그인 아이디 뒤에 자동으로 붙는 도메인.
     로그인 화면에 "booth" 라고 치면 Firebase 계정 "booth@card2026-festa.app" 으로 로그인합니다.
     Firebase 콘솔에서 계정을 만들 때 이 도메인을 붙여서 만드세요. (실제 메일 주소가 아니어도 됨)
  */
  loginDomain: "card2026-festa.app",

  /* 2) 게임 목록
     - id    : 영어 소문자/숫자/밑줄만. 게임 프로그램에서 이 id 로 점수를 보냅니다. (축제 시작 후에는 바꾸지 마세요)
     - name  : 화면에 보이는 이름
     - input : "manual" = 부스 관리자가 휴대폰/노트북으로 점수 입력
               "auto"   = 게임 프로그램이 DB에 직접 저장 (비상시 수동 입력도 가능)
     순서대로 화면에 표시됩니다. 총점 = 모든 게임 점수의 합.
  */
  games: [
    { id: "laser",   name: "레이저총",      input: "auto"   },
    { id: "pose",    name: "자세 따라하기", input: "auto"   },
    { id: "oddeven", name: "홀짝",          input: "auto"   },
    { id: "bullet",  name: "탄막 피하기",   input: "auto"   },
    { id: "rps",     name: "가위바위보",    input: "manual" }
  ]
};
