// 캔버스 그리기 도구 (반투명 패널, 진행 바, 링, 텍스트, 스켈레톤, 포즈 그림)
import * as pr from "./config.js";

// 색상 (RGB) — 축제 중앙 프로그램(festa2026_core)과 같은 색
export const WHITE = [255, 255, 255];
export const GRAY = [160, 168, 204];   // muted (어두운 배경 위 보조 글자)
export const INK = [16, 21, 61];       // --ink
export const INK2 = [43, 49, 99];      // --ink-2
export const BLACK = INK;              // 반투명 패널/어둡게 하기는 검정 대신 ink
export const COBALT = [34, 56, 214];   // --cobalt
export const YELLOW = [255, 216, 58];  // --ticket
export const GREEN = [47, 208, 138];   // --mint
export const ORANGE = [255, 138, 61];
export const RED = [255, 92, 138];     // --pink
export const SKY = [79, 195, 255];

export const FONT_BODY = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';
export const FONT_DISPLAY = `"Black Han Sans", ${FONT_BODY}`;

// 관절 이름 -> 각도의 꼭짓점이 되는 랜드마크 인덱스 (예: left_elbow -> 13)
const JOINT_INDEX = Object.fromEntries(
  Object.entries(pr.ANGLE_DEFS).map(([name, idx]) => [name, idx[1]]),
);

export const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/** 720p 기준 UI 배율. 해상도가 달라도 레이아웃 비율이 유지된다. */
export function uiScale(ctx) {
  return ctx.canvas.height / 720;
}

export function lerpColor(c1, c2, t) {
  t = Math.min(1, Math.max(0, t));
  return c1.map((a, i) => Math.round(a + (c2[i] - a) * t));
}

/** 0~1 유사도 -> 빨강/노랑/초록 */
export function scoreColor(similarity) {
  if (similarity < 0.5) return lerpColor(RED, YELLOW, similarity / 0.5);
  return lerpColor(YELLOW, GREEN, (similarity - 0.5) / 0.5);
}

/** 둥근 사각형 채우기 */
export function roundRect(ctx, x1, y1, x2, y2, r, color, alpha = 1) {
  ctx.fillStyle = rgb(color, alpha);
  ctx.beginPath();
  ctx.roundRect(x1, y1, x2 - x1, y2 - y1, r);
  ctx.fill();
}

/**
 * 캔버스는 웹 글꼴을 스스로 받지 않으므로 화면에 쓸 글자를 미리 불러 둔다.
 * (인터넷이 없으면 맑은 고딕 등 기본 글꼴로 그려진다)
 */
export function preloadFonts(sample) {
  if (!document.fonts?.load) return Promise.resolve();
  const text = sample + "0123456789%:./ ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return Promise.allSettled([
    document.fonts.load(`40px "Black Han Sans"`, text),
    document.fonts.load(`800 40px "Pretendard Variable"`, text),
  ]);
}

/** 반투명 사각형 */
export function blendRect(ctx, x1, y1, x2, y2, color = BLACK, alpha = 0.5) {
  ctx.fillStyle = rgb(color, alpha);
  ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
}

export function dim(ctx, alpha, color = BLACK) {
  blendRect(ctx, 0, 0, ctx.canvas.width, ctx.canvas.height, color, alpha);
}

export function progressBar(ctx, x, y, w, h, ratio, color, border = true) {
  ratio = Math.min(1, Math.max(0, ratio));
  blendRect(ctx, x, y, x + w, y + h, INK2, 0.75);
  if (ratio > 0) {
    ctx.fillStyle = rgb(color);
    ctx.fillRect(x, y, w * ratio, h);
  }
  if (border) {
    ctx.strokeStyle = rgb(WHITE);
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
  }
}

export function ring(ctx, cx, cy, radius, ratio, color, thickness) {
  ctx.lineWidth = thickness;
  ctx.strokeStyle = rgb(INK2);
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  if (ratio > 0) {
    ctx.strokeStyle = rgb(color);
    ctx.beginPath();
    const start = -Math.PI / 2;
    ctx.arc(cx, cy, radius, start, start + Math.PI * 2 * Math.min(1, ratio));
    ctx.stroke();
  }
}

export function line(ctx, x1, y1, x2, y2, color, width) {
  ctx.strokeStyle = rgb(color);
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function circle(ctx, x, y, r, color, fill = true, width = 2) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = rgb(color);
    ctx.fill();
  } else {
    ctx.strokeStyle = rgb(color);
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

const ALIGN = { l: "left", m: "center", r: "right" };

/**
 * 텍스트 그리기. anchor: 'mm'(가운데), 'lm'(왼쪽 가운데), 'rm'(오른쪽 가운데).
 * outline 은 글자 바깥 테두리(ink) 두께(px). display: 제목용 굵은 글꼴(Black Han Sans).
 */
export function text(ctx, str, x, y, size, color = WHITE, { anchor = "mm", bold = true, outline = 0, display = false } = {}) {
  size = Math.max(4, Math.round(size));
  ctx.font = display ? `${size}px ${FONT_DISPLAY}` : `${bold ? "800 " : ""}${size}px ${FONT_BODY}`;
  ctx.textAlign = ALIGN[anchor[0]];
  ctx.textBaseline = "middle";
  if (outline > 0) {
    ctx.lineJoin = "round";
    ctx.lineWidth = outline * 2;
    ctx.strokeStyle = rgb(INK);
    ctx.strokeText(str, x, y);
  }
  ctx.fillStyle = rgb(color);
  ctx.fillText(str, x, y);
}

function isVisible(lm) {
  return lm.visibility == null || lm.visibility >= pr.MIN_VISIBILITY;
}

/** 플레이어 스켈레톤. jointScores 가 있으면 관절별로 맞았는지 색으로 표시한다. */
export function drawSkeleton(ctx, landmarks, jointScores = null) {
  const { width: w, height: h } = ctx.canvas;
  const s = uiScale(ctx);
  const pts = landmarks.map((lm) => [lm.x * w, lm.y * h]);
  const vis = landmarks.map(isVisible);

  for (const [i1, i2] of pr.POSE_CONNECTIONS) {
    if (vis[i1] && vis[i2]) {
      line(ctx, pts[i1][0], pts[i1][1], pts[i2][0], pts[i2][1], [230, 230, 230], Math.max(2, 4 * s));
    }
  }

  if (jointScores && Object.keys(jointScores).length) {
    const r = Math.max(6, 13 * s);
    for (const [name, sim] of Object.entries(jointScores)) {
      const idx = JOINT_INDEX[name];
      if (idx == null || !vis[idx]) continue;
      circle(ctx, pts[idx][0], pts[idx][1], r, scoreColor(sim));
      circle(ctx, pts[idx][0], pts[idx][1], r, WHITE, false, 2);
    }
  } else {
    const used = new Set(pr.POSE_CONNECTIONS.flat());
    for (const i of used) {
      if (vis[i]) circle(ctx, pts[i][0], pts[i][1], Math.max(3, 5 * s), GREEN);
    }
  }
}

/**
 * 목표 관절 각도로 졸라맨 그림을 그린다 (화면은 거울 모드 기준).
 * 팔/다리는 몸 바깥쪽으로 벌어지고 팔꿈치는 안쪽(머리 쪽)으로 굽는다고 가정한다.
 */
export function drawPoseFigure(ctx, angles, box, color = YELLOW) {
  const [x1, y1, x2, y2] = box;
  const L = Math.min((y2 - y1) / 2.4, (x2 - x1) / 1.95); // 기준 길이
  const cx = (x1 + x2) / 2;
  const top = y1 + ((y2 - y1) - 2.36 * L) / 2;            // 세로 가운데 정렬
  const sy = top + 0.72 * L;                               // 어깨 높이
  const th = Math.max(3, Math.floor(L * 0.09));

  const angle = (name, def) => ((angles[name] ?? def) * Math.PI) / 180;
  // a: 아래 방향(0)에서 몸 바깥쪽으로 회전한 각도
  const step = (o, a, len, side) => [o[0] + side * Math.sin(a) * len, o[1] + Math.cos(a) * len];

  const segments = [];
  const joints = [];
  // 거울 화면에서는 MediaPipe 의 right_* 관절이 화면 왼쪽에 나타난다.
  for (const [side, prefix] of [[-1, "right"], [+1, "left"]]) {
    const shoulder = [cx + side * 0.22 * L, sy];
    const hip = [cx + side * 0.13 * L, sy + 0.8 * L];

    const aArm = angle(`${prefix}_shoulder`, 15);
    const elbow = step(shoulder, aArm, 0.36 * L, side);
    const bend = Math.PI - angle(`${prefix}_elbow`, 170);
    // 팔이 아래를 향하면 몸쪽으로, 위를 향하면 머리 쪽으로 굽힌다
    const aFore = aArm > Math.PI / 2 ? aArm + bend : aArm - bend;
    const wrist = step(elbow, aFore, 0.34 * L, side);

    const aThigh = Math.PI - angle(`${prefix}_hip`, 175);
    const knee = step(hip, aThigh, 0.42 * L, side);
    const aShin = aThigh - (Math.PI - angle(`${prefix}_knee`, 175));
    const ankle = step(knee, aShin, 0.42 * L, side);

    segments.push([shoulder, elbow], [elbow, wrist], [shoulder, hip], [hip, knee], [knee, ankle]);
    joints.push(shoulder, elbow, wrist, hip, knee, ankle);
  }
  segments.push(
    [[cx - 0.22 * L, sy], [cx + 0.22 * L, sy]],
    [[cx - 0.13 * L, sy + 0.8 * L], [cx + 0.13 * L, sy + 0.8 * L]],
    [[cx, sy], [cx, sy - 0.11 * L]],
  );

  for (const [a, b] of segments) line(ctx, a[0], a[1], b[0], b[1], color, th);
  for (const p of joints) circle(ctx, p[0], p[1], th * 0.9, color);
  circle(ctx, cx, sy - 0.25 * L, 0.14 * L, color, false, th);
}
