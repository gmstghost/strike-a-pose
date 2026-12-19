// 게임 진행 (상태 관리 + 메인 루프)
import * as pr from "./config.js";
import * as ut from "./calc.js";
import * as wg from "./widgets.js";
import { DRAWERS } from "./screens.js";
import { loadPoses } from "./poses.js";
import { createLandmarker, cameraSupported, PoseCamera } from "./vision.js";

const canvas = document.getElementById("screen");
const ctx = canvas.getContext("2d");
const video = document.getElementById("video");
const overlay = document.getElementById("overlay");
const overlayMsg = document.getElementById("overlay-msg");
const settings = document.getElementById("settings");
const cameraSelect = document.getElementById("camera-select");

function showMessage(msg, isError = false) {
  overlay.hidden = false;
  overlay.classList.toggle("error", isError);
  overlayMsg.textContent = msg;
}

// ----------------------------------------------------------------------
// 게임 상태
// ----------------------------------------------------------------------
class PoseGame {
  constructor(poses) {
    this.poses = poses;
    this.poseNames = Object.keys(poses);

    // 상태 변수들 (screens.js 가 읽어서 화면을 그림)
    this.state = pr.STATE_WAIT;
    this.stateStart = performance.now() / 1000;
    this.currentPoseName = null;
    this.targetAngles = {};
    this.jointScores = {};
    this.score = 0;          // 평활화된 현재 일치율
    this.bestScore = 0;
    this.holdStart = null;   // 성공 기준 이상을 유지하기 시작한 시각
    this.success = false;
    this.finalScore = 0;
    this.playerStatus = "none"; // none / partial / ok
  }

  setState(state, now) {
    this.state = state;
    this.stateStart = now;
  }

  remainingTime(now) {
    return Math.max(0, pr.CHALLENGE_TIME - (now - this.stateStart));
  }

  holdRatio(now) {
    if (this.holdStart == null) return 0;
    return Math.min(1, (now - this.holdStart) / pr.HOLD_SEC);
  }

  canStart() {
    return this.state === pr.STATE_WAIT || this.state === pr.STATE_RESULT;
  }

  startChallenge(now) {
    if (!this.poseNames.length) {
      console.warn("불러올 포즈 데이터가 없습니다.");
      return;
    }
    this.currentPoseName = this.poseNames[Math.floor(Math.random() * this.poseNames.length)];
    this.targetAngles = this.poses[this.currentPoseName];
    this.jointScores = {};
    this.setState(pr.STATE_COUNTDOWN, now);
  }

  finish(now, success) {
    this.success = success;
    this.finalScore = success ? this.score : this.bestScore;
    this.setState(pr.STATE_RESULT, now);
  }

  update(now, currentAngles) {
    // 카운트다운 중에도 관절 색 피드백을 보여주기 위해 미리 계산
    if (this.state === pr.STATE_COUNTDOWN || this.state === pr.STATE_PLAYING) {
      this.jointScores = currentAngles ? ut.calcJointScores(currentAngles, this.targetAngles) : {};
    }

    if (this.state === pr.STATE_COUNTDOWN) {
      if (now - this.stateStart >= pr.COUNTDOWN_SEC) {
        this.score = this.bestScore = 0;
        this.holdStart = null;
        this.setState(pr.STATE_PLAYING, now);
      }
    } else if (this.state === pr.STATE_PLAYING) {
      const raw = Object.keys(this.jointScores).length ? ut.calcMatchScore(this.jointScores) : 0;
      const a = pr.SCORE_SMOOTHING;
      this.score = a * raw + (1 - a) * this.score;
      this.bestScore = Math.max(this.bestScore, this.score);

      if (this.score >= pr.SUCCESS_THRESHOLD) {
        if (this.holdStart == null) this.holdStart = now;
        if (now - this.holdStart >= pr.HOLD_SEC) {
          this.finish(now, true);
          return;
        }
      } else {
        this.holdStart = null;
      }

      if (this.remainingTime(now) <= 0) this.finish(now, false);
    } else if (this.state === pr.STATE_RESULT) {
      if (now - this.stateStart > pr.RESULT_DISPLAY_SEC) this.setState(pr.STATE_WAIT, now);
    }
  }

  render(now, landmarks) {
    if (landmarks) {
      const showFeedback = this.state === pr.STATE_COUNTDOWN || this.state === pr.STATE_PLAYING;
      wg.drawSkeleton(ctx, landmarks, showFeedback ? this.jointScores : null);
    }
    DRAWERS[this.state](ctx, this, now);
  }
}

// ----------------------------------------------------------------------
// 카메라 선택
// ----------------------------------------------------------------------
let camera = null;

async function refreshCameraList() {
  const cams = await PoseCamera.list();
  cameraSelect.replaceChildren(...cams.map((c) => {
    const opt = document.createElement("option");
    opt.value = c.deviceId;
    opt.textContent = c.label;
    opt.selected = c.deviceId === camera?.deviceId;
    return opt;
  }));
}

cameraSelect.addEventListener("change", async () => {
  try {
    await camera.open(cameraSelect.value);
    await refreshCameraList();
  } catch (e) {
    showMessage(`카메라를 열 수 없습니다: ${e.message}`, true);
  }
});

// ----------------------------------------------------------------------
// 입력
// ----------------------------------------------------------------------
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}

function toggleSettings(show = settings.hidden) {
  settings.hidden = !show;
}

document.getElementById("settings-btn").addEventListener("click", () => toggleSettings());
document.getElementById("settings-close").addEventListener("click", () => toggleSettings(false));
document.getElementById("fullscreen-btn").addEventListener("click", toggleFullscreen);

// ----------------------------------------------------------------------
// 메인
// ----------------------------------------------------------------------
async function main() {
  if (!cameraSupported()) {
    showMessage("이 브라우저에서는 카메라를 쓸 수 없습니다.\nstart.bat 으로 실행해 주세요.", true);
    return;
  }

  showMessage("포즈 데이터 불러오는 중...");
  let poses;
  try {
    poses = await loadPoses();
  } catch (e) {
    showMessage(`포즈 데이터를 불러오지 못했습니다.\n${e.message}`, true);
    return;
  }

  showMessage("포즈 인식 모델 준비 중...");
  let landmarker;
  try {
    landmarker = await createLandmarker();
  } catch (e) {
    showMessage(`포즈 인식 모델을 불러오지 못했습니다.\n${e.message}`, true);
    return;
  }

  showMessage("카메라 연결 중...");
  camera = new PoseCamera(video, landmarker);
  try {
    await camera.open();
    await refreshCameraList();
  } catch (e) {
    showMessage(`카메라를 열 수 없습니다. 카메라 연결과 권한을 확인하세요.\n${e.name}: ${e.message}`, true);
    return;
  }
  overlay.hidden = true;

  const game = new PoseGame(poses);

  const tryStart = () => {
    if (game.canStart()) game.startChallenge(performance.now() / 1000);
  };
  canvas.addEventListener("pointerdown", tryStart);
  window.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLSelectElement) return;
    if (e.code === "Space") {
      e.preventDefault();
      tryStart();
    } else if (e.code === "KeyF") {
      toggleFullscreen();
    } else if (e.code === "KeyC") {
      toggleSettings();
    } else if (e.code === "Escape") {
      toggleSettings(false);
    }
  });

  function frame() {
    requestAnimationFrame(frame);
    if (!camera.drawAndDetect(canvas, ctx)) return;

    const now = performance.now() / 1000;
    const landmarks = camera.landmarks;
    let currentAngles = null;
    if (landmarks) {
      currentAngles = ut.extractAngles(landmarks, canvas.width, canvas.height);
      game.playerStatus = Object.keys(currentAngles).length === pr.ANGLE_COUNT ? "ok" : "partial";
    } else {
      game.playerStatus = "none";
    }

    game.update(now, currentAngles);
    game.render(now, landmarks);
  }
  requestAnimationFrame(frame);
}

main();
