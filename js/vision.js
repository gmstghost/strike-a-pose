// 포즈 인식 모델 + 웹캠 (게임과 에디터가 같이 쓴다)
import * as pr from "./config.js";

/** MediaPipe Pose Landmarker 를 만든다. GPU 가 안 되면 CPU 로 실행한다. */
export async function createLandmarker() {
  const { FilesetResolver, PoseLandmarker } = await import(`${pr.MEDIAPIPE_BASE}/vision_bundle.mjs`);
  const fileset = await FilesetResolver.forVisionTasks(`${pr.MEDIAPIPE_BASE}/wasm`);

  // 프로젝트 안의 모델 파일을 먼저 쓰고, 없으면 원본 주소에서 받는다
  let modelPath = pr.MODEL_PATH;
  try {
    const res = await fetch(modelPath, { method: "HEAD" });
    if (!res.ok) throw new Error(res.status);
  } catch {
    modelPath = pr.MODEL_URL;
  }

  const make = (delegate) => PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: modelPath, delegate },
    runningMode: "VIDEO",
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  try {
    return await make("GPU");
  } catch (e) {
    console.warn("GPU 사용 불가, CPU 로 실행합니다.", e);
    return await make("CPU");
  }
}

export function cameraSupported() {
  return !!navigator.mediaDevices?.getUserMedia;
}

/** 웹캠 영상을 거울 모드로 캔버스에 그리고, 그 화면에서 포즈를 인식한다. */
export class PoseCamera {
  constructor(video, landmarker) {
    this.video = video;
    this.landmarker = landmarker;
    this.landmarks = null;
    this.deviceId = null;
    this.lastVideoTime = -1;
    this.lastTimestampMs = -1;
  }

  get active() {
    return !!this.video.srcObject;
  }

  /** deviceId 가 없으면 지난번에 고른 카메라, 그것도 없으면 기본 카메라를 연다. */
  async open(deviceId = localStorage.getItem(pr.CAMERA_STORAGE_KEY)) {
    this.stop();
    const constraints = { width: { ideal: pr.CAMERA_WIDTH }, height: { ideal: pr.CAMERA_HEIGHT } };
    if (deviceId) constraints.deviceId = { exact: deviceId };

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false });
    } catch (e) {
      if (deviceId && (e.name === "OverconstrainedError" || e.name === "NotFoundError")) {
        // 저장해 둔 카메라가 빠져 있으면 기본 카메라로
        localStorage.removeItem(pr.CAMERA_STORAGE_KEY);
        return this.open(null);
      }
      throw e;
    }
    this.video.srcObject = stream;
    await this.video.play();
    this.deviceId = stream.getVideoTracks()[0].getSettings().deviceId ?? null;
    if (deviceId) localStorage.setItem(pr.CAMERA_STORAGE_KEY, deviceId);
  }

  stop() {
    const stream = this.video.srcObject;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    this.video.srcObject = null;
    this.landmarks = null;
    this.lastVideoTime = -1;
  }

  /** 연결된 카메라 목록 (권한을 받은 뒤에야 이름이 보인다) */
  static async list() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === "videoinput")
      .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `카메라 ${i + 1}` }));
  }

  /**
   * 캔버스를 영상 크기에 맞추고 거울 모드로 그린 뒤, 새 프레임이면 포즈를 인식한다.
   * 영상이 아직 준비되지 않았으면 false.
   */
  drawAndDetect(canvas, ctx) {
    const v = this.video;
    if (v.readyState < 2 || !v.videoWidth) return false;
    if (canvas.width !== v.videoWidth || canvas.height !== v.videoHeight) {
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
    }
    const { width: w, height: h } = canvas;
    ctx.save();
    ctx.setTransform(-1, 0, 0, 1, w, 0);
    ctx.drawImage(v, 0, 0, w, h);
    ctx.restore();

    // 좌우 반전된 화면 그대로 인식해야 left/right 와 포즈 각도의 기준이 맞는다
    if (v.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = v.currentTime;
      // VIDEO 모드는 타임스탬프가 반드시 증가해야 함
      const ts = Math.max(Math.round(performance.now()), this.lastTimestampMs + 1);
      this.lastTimestampMs = ts;
      const result = this.landmarker.detectForVideo(canvas, ts);
      this.landmarks = result.landmarks?.[0] ?? null;
    }
    return true;
  }
}
