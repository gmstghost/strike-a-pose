// 목표 포즈 에디터 (assets/poses.json 편집기)
//  - 왼쪽: 포즈 목록 (추가 / 복제 / 이름 변경 / 삭제)
//  - 가운데: 관절별 목표 각도 슬라이더 (좌우 대칭 편집 지원)
//  - 오른쪽: 게임과 같은 졸라맨 미리보기, 또는 웹캠 화면
//    · 카메라를 켜면 지금 편집 중인 포즈로 일치율을 바로 테스트할 수 있고
//    · '캡처' 버튼으로 실제 자세의 각도를 그대로 가져올 수 있다.
//  - Ctrl+S 저장 (처음 한 번 assets/poses.json 을 골라 두면 그 뒤로는 바로 덮어쓴다)
import * as pr from "./config.js";
import * as ut from "./calc.js";
import * as wg from "./widgets.js";
import { JOINTS, loadPoses, dumpPoses } from "./poses.js";
import { createLandmarker, cameraSupported, PoseCamera } from "./vision.js";

const JOINT_LABELS = {
  left_elbow: "왼쪽 팔꿈치", right_elbow: "오른쪽 팔꿈치",
  left_shoulder: "왼쪽 어깨", right_shoulder: "오른쪽 어깨",
  left_hip: "왼쪽 골반", right_hip: "오른쪽 골반",
  left_knee: "왼쪽 무릎", right_knee: "오른쪽 무릎",
};
const DEFAULT_POSE = { // 새 포즈 기본값 = 차렷
  left_elbow: 170, right_elbow: 170,
  left_shoulder: 15, right_shoulder: 15,
  left_hip: 175, right_hip: 175,
  left_knee: 175, right_knee: 175,
};
const PREVIEW_W = 640, PREVIEW_H = 480;
const CAPTURE_DELAY = 10; // 캡처 버튼을 누르고 실제로 찍기까지 (자리 잡을 시간). 이 시점의 자세를 1번만 찍는다

const $ = (id) => document.getElementById(id);
const canvas = $("preview");
const ctx = canvas.getContext("2d");

const mirrorName = (j) => (j.startsWith("left_") ? "right_" + j.slice(5) : "left_" + j.slice(6));

// ----------------------------------------------------------------------
// 상태
// ----------------------------------------------------------------------
let poses = {};
let current = null;     // 선택된 포즈 이름
let dirty = false;
let camera = null;      // PoseCamera (카메라를 켤 때 만든다)
let landmarker = null;
let liveAngles = {};
let captureAt = null;   // 캡처 예정 시각(ms)
let flashUntil = 0;     // 캡처 직후 번쩍이는 효과 끝 시각(ms)
let fileHandle = null;  // 저장할 파일 (File System Access API)

function setStatus(msg, kind = "") {
  const el = $("status");
  el.textContent = msg;
  el.className = kind;
}

function setDirty(d) {
  dirty = d;
  document.title = "포즈 에디터" + (d ? " *" : "");
}

window.addEventListener("beforeunload", (e) => {
  if (dirty) e.preventDefault();
});

// ----------------------------------------------------------------------
// 슬라이더 UI 만들기
// ----------------------------------------------------------------------
const controls = {};
for (const joint of JOINTS) {
  const label = document.createElement("label");
  label.textContent = JOINT_LABELS[joint] ?? joint;
  label.htmlFor = `range-${joint}`;

  const range = document.createElement("input");
  range.type = "range";
  range.id = `range-${joint}`;
  range.min = 0;
  range.max = joint in pr.SIGNED_JOINTS ? 359 : 180;
  range.step = 1;

  const num = document.createElement("input");
  num.type = "number";
  num.min = range.min;
  num.max = range.max;
  num.setAttribute("aria-label", `${label.textContent} 각도`);

  const live = document.createElement("span");
  live.className = "live";

  range.addEventListener("input", () => onAngleInput(joint, range.valueAsNumber));
  num.addEventListener("change", () => {
    const v = Math.min(+num.max, Math.max(0, Math.round(num.valueAsNumber || 0)));
    onAngleInput(joint, v);
  });

  $("sliders").append(label, range, num, live);
  controls[joint] = { range, num, live };
}

function setControl(joint, value) {
  controls[joint].range.value = value;
  controls[joint].num.value = value;
}

// ----------------------------------------------------------------------
// 목록
// ----------------------------------------------------------------------
function refreshList() {
  const list = $("pose-list");
  list.replaceChildren(...Object.keys(poses).map((name) => {
    const li = document.createElement("li");
    li.textContent = name;
    li.title = name;
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", String(name === current));
    li.addEventListener("click", () => select(name));
    li.addEventListener("dblclick", renamePose);
    return li;
  }));
}

function select(name) {
  current = name;
  for (const li of $("pose-list").children) {
    const on = li.textContent === name;
    li.setAttribute("aria-selected", String(on));
    if (on) li.scrollIntoView({ block: "nearest" });
  }
  $("pose-title").textContent = name ?? "(포즈 없음)";
  for (const joint of JOINTS) {
    setControl(joint, name ? Math.round(poses[name][joint] ?? 0) : 0);
    controls[joint].range.disabled = controls[joint].num.disabled = !name;
  }
  for (const id of ["dup-btn", "rename-btn", "delete-btn", "copy-left-btn", "copy-right-btn"]) {
    $(id).disabled = !name;
  }
}

function askName(title, initial = "") {
  let name = prompt(`${title}\n포즈 이름:`, initial);
  if (name == null) return null;
  name = name.trim();
  if (!name) return null;
  if (name in poses && name !== initial) {
    alert(`'${name}' 은(는) 이미 있는 이름입니다.`);
    return null;
  }
  return name;
}

function afterListChange(selectName) {
  setDirty(true);
  current = selectName;
  refreshList();
  select(selectName);
}

function addPose() {
  const name = askName("새 포즈");
  if (name) {
    poses[name] = { ...DEFAULT_POSE };
    afterListChange(name);
  }
}

function duplicatePose() {
  if (!current) return;
  const name = askName("포즈 복제", current + " (복사본)");
  if (name) {
    poses[name] = { ...poses[current] };
    afterListChange(name);
  }
}

function renamePose() {
  if (!current) return;
  const old = current;
  const name = askName("이름 변경", old);
  if (name && name !== old) {
    // 순서를 유지한 채 키만 바꾼다
    poses = Object.fromEntries(Object.entries(poses).map(([k, v]) => [k === old ? name : k, v]));
    afterListChange(name);
  }
}

function deletePose() {
  if (!current || !confirm(`'${current}' 포즈를 삭제할까요?`)) return;
  const idx = Object.keys(poses).indexOf(current);
  delete poses[current];
  const rest = Object.keys(poses);
  afterListChange(rest.length ? rest[Math.min(idx, rest.length - 1)] : null);
}

// ----------------------------------------------------------------------
// 각도 편집
// ----------------------------------------------------------------------
function onAngleInput(joint, value) {
  if (!current) return;
  poses[current][joint] = value;
  setControl(joint, value);
  if ($("mirror-check").checked) {
    const other = mirrorName(joint);
    if (other in controls) {
      poses[current][other] = value;
      setControl(other, value);
    }
  }
  setDirty(true);
}

function copySide(src) {
  if (!current) return;
  const pose = poses[current];
  for (const joint of JOINTS) {
    if (joint.startsWith(src + "_")) pose[mirrorName(joint)] = pose[joint] ?? 0;
  }
  setDirty(true);
  select(current);
}

function applyAngles(angles) {
  if (!current) return;
  for (const [joint, value] of Object.entries(angles)) poses[current][joint] = Math.round(value);
  setDirty(true);
  select(current);
}

// ----------------------------------------------------------------------
// 불러오기 / 저장
// ----------------------------------------------------------------------
async function reload() {
  poses = await loadPoses();
  setDirty(false);
  refreshList();
  select(current in poses ? current : Object.keys(poses)[0] ?? null);
}

async function revert() {
  if (dirty && !confirm("저장하지 않은 변경 사항을 버리고 파일에서 다시 불러올까요?")) return;
  try {
    await reload();
    setStatus("파일에서 다시 불러왔습니다.");
  } catch (e) {
    setStatus(`불러오기 실패: ${e.message}`, "error");
  }
}

// 고른 저장 파일을 브라우저(IndexedDB)에 기억해 두어 다음에도 바로 저장되게 한다
const HANDLE_DB = "poseEditor", HANDLE_KEY = "posesFile";
function idbRequest(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(HANDLE_DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("kv");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = fn(open.result.transaction("kv", mode).objectStore("kv"));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    };
  });
}
const loadHandle = () => idbRequest("readonly", (s) => s.get(HANDLE_KEY)).catch(() => null);
const storeHandle = (h) => idbRequest("readwrite", (s) => s.put(h, HANDLE_KEY)).catch(() => {});

async function pickFile() {
  const handle = await window.showSaveFilePicker({
    suggestedName: "poses.json",
    types: [{ description: "포즈 데이터", accept: { "application/json": [".json"] } }],
  });
  await storeHandle(handle);
  return handle;
}

function download(text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = "poses.json";
  a.click();
  URL.revokeObjectURL(a.href);
}

async function save(chooseNew = false) {
  const text = dumpPoses(poses);
  const count = Object.keys(poses).length;

  // 파일 직접 쓰기를 지원하지 않는 브라우저: 다운로드로 대신한다
  if (!window.showSaveFilePicker) {
    download(text);
    setDirty(false);
    setStatus(`poses.json 을 다운로드했습니다. 프로젝트의 assets/poses.json 을 이 파일로 바꿔야 게임에 반영됩니다.`);
    return;
  }

  try {
    let handle = chooseNew ? null : fileHandle ?? await loadHandle();
    if (handle && (await handle.requestPermission({ mode: "readwrite" })) !== "granted") handle = null;
    if (!handle) {
      setStatus("저장할 파일을 고르세요. 게임에 반영하려면 프로젝트의 assets/poses.json 을 고르면 됩니다.");
      handle = await pickFile();
    }
    fileHandle = handle;
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
    setDirty(false);
    setStatus(`저장 완료: ${handle.name} (${count}개 포즈)`, "ok");
  } catch (e) {
    if (e.name === "AbortError") {
      setStatus("저장을 취소했습니다.");
      return;
    }
    setStatus(`저장 실패: ${e.message}`, "error");
  }
}

// ----------------------------------------------------------------------
// 미리보기 / 카메라
// ----------------------------------------------------------------------
const currentAngles = () => (current ? poses[current] : {});

function renderPreview() {
  if (canvas.width !== PREVIEW_W || canvas.height !== PREVIEW_H) {
    canvas.width = PREVIEW_W;
    canvas.height = PREVIEW_H;
  }
  ctx.fillStyle = "rgb(30,30,30)";
  ctx.fillRect(0, 0, PREVIEW_W, PREVIEW_H);
  if (current) {
    wg.drawPoseFigure(ctx, currentAngles(), [40, 30, PREVIEW_W - 40, PREVIEW_H - 50]);
    wg.text(ctx, "거울 모드 기준 (화면 왼쪽 = 플레이어 오른쪽)", PREVIEW_W / 2, PREVIEW_H - 22, 16, wg.GRAY, { bold: false });
  }
}

let lastLive = {};
function showLiveAngles() {
  for (const joint of JOINTS) {
    const v = liveAngles[joint];
    const txt = !camera?.active ? "" : v == null ? "현재 -" : `현재 ${Math.round(v)}°`;
    if (lastLive[joint] !== txt) controls[joint].live.textContent = lastLive[joint] = txt;
  }
}

function renderCamera() {
  if (!camera.drawAndDetect(canvas, ctx)) return;
  const { width: w, height: h } = canvas;
  const s = wg.uiScale(ctx);
  const target = currentAngles();
  const landmarks = camera.landmarks;
  liveAngles = landmarks ? ut.extractAngles(landmarks, w, h) : {};
  const scores = current && landmarks ? ut.calcJointScores(liveAngles, target) : null;
  if (landmarks) wg.drawSkeleton(ctx, landmarks, scores);

  // 오른쪽 위에 목표 포즈 그림, 왼쪽 위에 일치율
  const bw = 220 * s, bh = 260 * s;
  wg.blendRect(ctx, w - bw - 20, 20, w - 20, 20 + bh, wg.BLACK, 0.55);
  wg.drawPoseFigure(ctx, target, [w - bw - 10, 30, w - 30, 10 + bh]);
  if (scores) {
    const match = ut.calcMatchScore(scores);
    const color = match >= pr.SUCCESS_THRESHOLD ? wg.GREEN : wg.WHITE;
    wg.text(ctx, `일치율 ${Math.round(match)}%`, 30, 50 * s, 44 * s, color, { anchor: "lm", outline: 3 });
  } else if (!landmarks) {
    wg.text(ctx, "사람이 안 보여요", 30, 50 * s, 36 * s, wg.ORANGE, { anchor: "lm", outline: 3 });
  }

  // 캡처 카운트다운
  const now = performance.now();
  if (captureAt != null) {
    const left = (captureAt - now) / 1000;
    if (left > 0) {
      wg.text(ctx, String(Math.floor(left) + 1), w / 2, h / 2, 200 * s, wg.YELLOW, { outline: 6 });
    } else {
      captureAt = null;
      $("capture-btn").disabled = false;
      doCapture(); // 10초가 된 바로 이 프레임의 자세만 1번 찍는다
      flashUntil = now + 300;
    }
  }
  if (now < flashUntil) wg.dim(ctx, 0.6 * ((flashUntil - now) / 300), wg.WHITE); // 플래시
}

function doCapture() {
  if (!Object.keys(liveAngles).length) {
    setStatus("캡처 실패: 사람이 인식되지 않았습니다.", "error");
    return;
  }
  const missing = JOINTS.filter((j) => !(j in liveAngles)).map((j) => JOINT_LABELS[j] ?? j);
  applyAngles(liveAngles);
  let msg = `'${current}' 에 현재 자세를 캡처했습니다.`;
  if (missing.length) msg += `  (안 보여서 기존 값 유지: ${missing.join(", ")})`;
  setStatus(msg, "ok");
}

async function refreshCameraList() {
  const select = $("camera-select");
  const cams = await PoseCamera.list();
  select.replaceChildren(...cams.map((c) => {
    const opt = document.createElement("option");
    opt.value = c.deviceId;
    opt.textContent = c.label;
    opt.selected = c.deviceId === camera?.deviceId;
    return opt;
  }));
  select.hidden = cams.length < 2;
}

async function toggleCamera() {
  const btn = $("cam-btn");
  if (camera?.active) {
    stopCamera();
    return;
  }
  if (!cameraSupported()) {
    setStatus("이 브라우저에서는 카메라를 쓸 수 없습니다. start.bat 으로 실행해 주세요.", "error");
    return;
  }
  btn.disabled = true;
  try {
    if (!landmarker) {
      setStatus("포즈 인식 모델 준비 중...");
      landmarker = await createLandmarker();
    }
    setStatus("카메라 연결 중...");
    camera ??= new PoseCamera($("video"), landmarker);
    await camera.open();
    await refreshCameraList();
  } catch (e) {
    setStatus(`카메라를 열지 못했습니다: ${e.message}`, "error");
    btn.disabled = false;
    return;
  }
  btn.disabled = false;
  btn.textContent = "카메라 끄기";
  $("capture-btn").disabled = false;
  setStatus("카메라 켜짐: 편집 중인 포즈로 일치율을 테스트할 수 있습니다.");
}

function stopCamera() {
  camera?.stop();
  captureAt = null;
  liveAngles = {};
  $("cam-btn").textContent = "카메라 켜기";
  $("capture-btn").disabled = true;
  $("camera-select").hidden = true;
}

function loop() {
  requestAnimationFrame(loop);
  if (camera?.active) renderCamera();
  else renderPreview();
  showLiveAngles();
}

// ----------------------------------------------------------------------
// 이벤트 연결 & 시작
// ----------------------------------------------------------------------
$("add-btn").addEventListener("click", addPose);
$("dup-btn").addEventListener("click", duplicatePose);
$("rename-btn").addEventListener("click", renamePose);
$("delete-btn").addEventListener("click", deletePose);
$("copy-left-btn").addEventListener("click", () => copySide("left"));
$("copy-right-btn").addEventListener("click", () => copySide("right"));
$("cam-btn").addEventListener("click", toggleCamera);
$("capture-btn").addEventListener("click", () => {
  if (captureAt != null) return; // 카운트다운 중이면 무시 (한 번만 캡처)
  captureAt = performance.now() + CAPTURE_DELAY * 1000;
  $("capture-btn").disabled = true;
});
$("camera-select").addEventListener("change", async (e) => {
  try {
    await camera.open(e.target.value);
  } catch (err) {
    setStatus(`카메라를 열지 못했습니다: ${err.message}`, "error");
  }
});
$("revert-btn").addEventListener("click", revert);
$("save-btn").addEventListener("click", () => save());
$("save-as-btn").addEventListener("click", () => save(true));
window.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.code === "KeyS") {
    e.preventDefault();
    save();
  }
});

async function main() {
  if (location.protocol === "file:") return;
  select(null);
  try {
    await reload();
    setStatus(`${pr.POSES_PATH} (${Object.keys(poses).length}개 포즈)`);
  } catch (e) {
    setStatus(`포즈 데이터를 불러오지 못했습니다: ${e.message}`, "error");
  }
  requestAnimationFrame(loop);
}

main();
