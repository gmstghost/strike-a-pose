// 관절 각도 / 일치율 계산
import * as pr from "./config.js";

const DEG = 180 / Math.PI;

export function calcAngle(a, b, c) {
  const ba = [a[0] - b[0], a[1] - b[1]];
  const bc = [c[0] - b[0], c[1] - b[1]];
  const dot = ba[0] * bc[0] + ba[1] * bc[1];
  const norm = Math.hypot(...ba) * Math.hypot(...bc) + 1e-9;
  const cos = Math.min(1, Math.max(-1, dot / norm));
  return Math.acos(cos) * DEG;
}

/** b 에서 ba -> bc 로 회전한 각도 (0~360). sign 으로 회전 방향을 뒤집는다. */
export function calcSignedAngle(a, b, c, sign = 1) {
  const ba = [a[0] - b[0], a[1] - b[1]];
  const bc = [c[0] - b[0], c[1] - b[1]];
  const cross = ba[0] * bc[1] - ba[1] * bc[0];
  const dot = ba[0] * bc[0] + ba[1] * bc[1];
  return mod(sign * Math.atan2(cross, dot) * DEG, 360);
}

// 파이썬의 % 처럼 항상 0 이상을 돌려준다
function mod(n, m) {
  return ((n % m) + m) % m;
}

/** 방향 있는 관절은 0/360 경계를 넘어가는 차이를 짧은 쪽으로 계산한다. */
export function angleDiff(name, current, target) {
  let d = Math.abs(current - target);
  if (name in pr.SIGNED_JOINTS) {
    d = mod(d, 360);
    d = Math.min(d, 360 - d);
  }
  return d;
}

export function visibility(lm) {
  return lm.visibility == null ? 1.0 : lm.visibility;
}

/** 화면에 보이는 관절의 각도만 계산한다 (정규화 좌표를 픽셀 좌표로 되돌려서). */
export function extractAngles(landmarks, width, height) {
  const angles = {};
  for (const [name, idxs] of Object.entries(pr.ANGLE_DEFS)) {
    const pts = idxs.map((i) => landmarks[i]);
    if (Math.min(...pts.map(visibility)) < pr.MIN_VISIBILITY) continue;
    const [a, b, c] = pts.map((p) => [p.x * width, p.y * height]);
    const sign = pr.SIGNED_JOINTS[name];
    angles[name] = sign ? calcSignedAngle(a, b, c, sign) : calcAngle(a, b, c);
  }
  return angles;
}

/** 관절별 유사도(0~1). 화면에 안 보이는 관절은 0점 처리한다. */
export function calcJointScores(currentAngles, targetAngles) {
  const scores = {};
  for (const [name, target] of Object.entries(targetAngles)) {
    const current = currentAngles[name];
    scores[name] = current == null
      ? 0.0
      : Math.max(0, 1 - angleDiff(name, current, target) / pr.ANGLE_TOLERANCE);
  }
  return scores;
}

/** 관절별 유사도의 가중 평균 (0~100) */
export function calcMatchScore(jointScores) {
  let totalWeight = 0, total = 0;
  for (const [name, s] of Object.entries(jointScores)) {
    const w = pr.WEIGHTS[name] ?? 1.0;
    totalWeight += w;
    total += s * w;
  }
  return totalWeight ? (total / totalWeight) * 100 : 0;
}
