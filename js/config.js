// 게임 설정값 (모든 화면이 공유)

// ==================================================================
// 0. 파일 경로
// ==================================================================
export const POSES_PATH = "assets/poses.json";
export const MODEL_PATH = "assets/pose_landmarker_lite.task";
export const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/" +
  "pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
export const MEDIAPIPE_VERSION = "0.10.14";
export const MEDIAPIPE_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`;

// ==================================================================
// 1. 게임 설정값
// ==================================================================
export const CHALLENGE_TIME = 8;       // 도전 제한시간(초)
export const SUCCESS_THRESHOLD = 90;   // 성공 기준 일치율(%)
export const COUNTDOWN_SEC = 3;        // 시작 전 카운트다운(초)
export const RESULT_DISPLAY_SEC = 4;   // 결과 화면 유지 시간(초)
export const HOLD_SEC = 0.5;           // 성공 기준 이상을 이 시간만큼 유지해야 성공(초)
export const URGENT_TIME = 3;          // 남은 시간이 이 이하면 타이머가 빨갛게 깜빡임(초)

// 점수 판정
export const SCORE_SMOOTHING = 0.35;   // 일치율 지수이동평균 계수
export const MIN_VISIBILITY = 0.5;     // 이보다 가시성이 낮은 관절은 '안 보임'으로 처리
export const ANGLE_TOLERANCE = 90.0;   // 목표 각도와 이만큼 차이 나면 해당 관절 0점

// 카메라
export const CAMERA_STORAGE_KEY = "poseGame.cameraId"; // 고른 카메라를 브라우저에 저장하는 키
export const CAMERA_WIDTH = 1280;
export const CAMERA_HEIGHT = 720;

// ==================================================================
// 2. 랜드마크 인덱스 & 관절 각도 정의
// ==================================================================
const LEFT_SHOULDER = 11, RIGHT_SHOULDER = 12;
const LEFT_ELBOW = 13, RIGHT_ELBOW = 14;
const LEFT_WRIST = 15, RIGHT_WRIST = 16;
const LEFT_HIP = 23, RIGHT_HIP = 24;
const LEFT_KNEE = 25, RIGHT_KNEE = 26;
const LEFT_ANKLE = 27, RIGHT_ANKLE = 28;

export const ANGLE_DEFS = {
  left_elbow:     [LEFT_SHOULDER,  LEFT_ELBOW,     LEFT_WRIST],
  right_elbow:    [RIGHT_SHOULDER, RIGHT_ELBOW,    RIGHT_WRIST],
  left_shoulder:  [LEFT_HIP,       LEFT_SHOULDER,  LEFT_ELBOW],
  right_shoulder: [RIGHT_HIP,      RIGHT_SHOULDER, RIGHT_ELBOW],
  left_hip:       [LEFT_SHOULDER,  LEFT_HIP,       LEFT_KNEE],
  right_hip:      [RIGHT_SHOULDER, RIGHT_HIP,      RIGHT_KNEE],
  left_knee:      [LEFT_HIP,       LEFT_KNEE,      LEFT_ANKLE],
  right_knee:     [RIGHT_HIP,      RIGHT_KNEE,     RIGHT_ANKLE],
};
export const ANGLE_COUNT = Object.keys(ANGLE_DEFS).length;
export const WEIGHTS = Object.fromEntries(Object.keys(ANGLE_DEFS).map((k) => [k, 1.0]));

// 0~360도로 방향까지 구분하는 관절 (나머지는 0~180도). 값은 회전 방향 보정 부호.
export const SIGNED_JOINTS = {
  left_shoulder: -1, right_shoulder: +1,
  left_hip: +1, right_hip: -1,
};

// 스켈레톤 그리기용 연결선
export const POSE_CONNECTIONS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 29], [27, 31], [29, 31],
  [24, 26], [26, 28], [28, 30], [28, 32], [30, 32],
];

// ==================================================================
// 3. 게임 상태
// ==================================================================
export const STATE_WAIT = "WAIT";
export const STATE_COUNTDOWN = "COUNTDOWN";
export const STATE_PLAYING = "PLAYING";
export const STATE_RESULT = "RESULT";
