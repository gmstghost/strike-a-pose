// 게임 상태별 화면 그리기. 게임 상태(g)는 읽기만 하고 바꾸지 않는다.
import * as pr from "./config.js";
import * as wg from "./widgets.js";
import { WHITE, GRAY, YELLOW, GREEN, ORANGE, RED, COBALT, INK, SKY } from "./widgets.js";
import * as booth from "./booth.js";

const LEVEL_COLOR = { ok: GREEN, warn: YELLOW, error: RED, muted: GRAY };

/** 왼쪽 아래 DB 상태 (점 + 문구) */
function dbStatus(ctx, y) {
  const s = wg.uiScale(ctx);
  const { text, level } = booth.statusLine();
  const color = LEVEL_COLOR[level];
  const x = 70 * s;
  ctx.fillStyle = wg.rgb(color);
  ctx.beginPath();
  ctx.arc(x, y, 7 * s, 0, Math.PI * 2);
  ctx.fill();
  wg.text(ctx, text, x + 16 * s, y, 20 * s, level === "ok" ? GRAY : color, { anchor: "lm", outline: 2 });
}

/** 학번 확인된 학생 표시 (왼쪽 위 칩) */
function playerChip(ctx, g, y) {
  if (!g.player) return;
  const s = wg.uiScale(ctx);
  const label = g.player.name ? `${g.player.sid}  ${g.player.name}` : g.player.sid;
  ctx.font = `800 ${Math.round(26 * s)}px ${wg.FONT_BODY}`;
  const tw = ctx.measureText(label).width;
  const x = 24 * s, h = 46 * s;
  wg.roundRect(ctx, x, y - h / 2, x + tw + 36 * s, y + h / 2, h / 2, INK, 0.85);
  wg.text(ctx, label, x + 18 * s, y, 26 * s, YELLOW, { anchor: "lm" });
}

function playerStatusLine(ctx, g, y) {
  const w = ctx.canvas.width;
  const s = wg.uiScale(ctx);
  let msg, color;
  if (g.playerStatus === "ok") [msg, color] = ["플레이어 인식됨", GREEN];
  else if (g.playerStatus === "partial") [msg, color] = ["전신이 다 보이도록 한 걸음 뒤로 가주세요", YELLOW];
  else [msg, color] = ["카메라 앞에 서주세요", GRAY];
  wg.text(ctx, msg, w / 2, y, 30 * s, color, { outline: 2 });
}

function drawWait(ctx, g, now) {
  const { width: w, height: h } = ctx.canvas;
  const s = wg.uiScale(ctx);
  wg.dim(ctx, 0.55);

  wg.text(ctx, "포즈를 맞춰라!", w / 2, h * 0.17, 110 * s, YELLOW, { outline: 6 * s, display: true });
  wg.text(ctx, "그림과 똑같은 자세를 잡으면 상품 증정!", w / 2, h * 0.17 + 85 * s, 36 * s, WHITE, { outline: 3 });

  // 포즈 미리보기 (1.5초마다 바뀜)
  const names = g.poseNames;
  if (names.length) {
    const name = names[Math.floor(now / 1.5) % names.length];
    const box = [w / 2 - 170 * s, h * 0.36, w / 2 + 170 * s, h * 0.68];
    wg.roundRect(ctx, ...box, 22 * s, COBALT, 0.85);
    wg.drawPoseFigure(ctx, g.poses[name], box, WHITE);
  }

  const blink = 0.5 + 0.5 * Math.sin(now * 5);
  wg.text(ctx, "SPACE 또는 화면을 눌러 학번 입력!", w / 2, h * 0.83, 54 * s,
    wg.lerpColor(GRAY, YELLOW, blink), { outline: 4 * s, display: true });
  playerStatusLine(ctx, g, h * 0.92);
  dbStatus(ctx, h - 26 * s);
}

function targetPanel(ctx, box, angles, title = "따라하세요") {
  const s = wg.uiScale(ctx);
  const [x1, y1, x2, y2] = box;
  wg.roundRect(ctx, x1, y1, x2, y2, 20 * s, COBALT, 0.85);
  wg.text(ctx, title, (x1 + x2) / 2, y1 + 26 * s, 26 * s, WHITE);
  const pad = 12 * s;
  wg.drawPoseFigure(ctx, angles, [x1 + pad, y1 + 48 * s, x2 - pad, y2 - pad], YELLOW);
}

function topBanner(ctx, g, height) {
  const w = ctx.canvas.width;
  const s = wg.uiScale(ctx);
  wg.blendRect(ctx, 0, 0, w, height, COBALT, 0.9);
  wg.text(ctx, g.currentPoseName, w / 2, height / 2, 54 * s, YELLOW, { outline: 3 * s, display: true });
  playerChip(ctx, g, height / 2);
}

function drawCountdown(ctx, g, now) {
  const { width: w, height: h } = ctx.canvas;
  const s = wg.uiScale(ctx);
  wg.dim(ctx, 0.3);
  topBanner(ctx, g, 100 * s);

  targetPanel(ctx, [w * 0.62, 130 * s, w - 30 * s, h - 40 * s], g.targetAngles, "거울처럼 따라하세요");

  const elapsed = now - g.stateStart;
  const remain = Math.max(1, pr.COUNTDOWN_SEC - Math.floor(elapsed));
  const frac = elapsed % 1.0;
  const size = 260 * s * (1.3 - 0.3 * Math.min(1, frac * 3)); // 숫자가 바뀔 때 '쿵' 하는 느낌
  const cx = w * 0.31;
  wg.text(ctx, String(remain), cx, h * 0.5, size, YELLOW, { outline: 7 * s, display: true });
  wg.text(ctx, "자세를 준비하세요!", cx, h * 0.5 + 170 * s, 42 * s, WHITE, { outline: 3 });
}

function drawPlaying(ctx, g, now) {
  const { width: w, height: h } = ctx.canvas;
  const s = wg.uiScale(ctx);
  const bannerH = 100 * s;
  topBanner(ctx, g, bannerH);

  // 남은 시간 (숫자 + 줄어드는 바). 급할 때는 빨갛게 깜빡임
  const remain = g.remainingTime(now);
  const urgent = remain <= pr.URGENT_TIME;
  const tColor = urgent && (now * 4) % 2 < 1 ? RED : WHITE;
  wg.text(ctx, remain.toFixed(1), w - 40 * s, bannerH / 2 - 4 * s, 56 * s, tColor, { anchor: "rm", outline: 2, display: true });
  wg.text(ctx, "초", w - 16 * s, bannerH / 2 + 8 * s, 24 * s, tColor, { anchor: "rm" });
  wg.progressBar(ctx, 0, bannerH, w, 10 * s, remain / pr.CHALLENGE_TIME, urgent ? RED : YELLOW, false);

  // 목표 포즈 그림
  targetPanel(ctx, [w - 250 * s, bannerH + 30 * s, w - 20 * s, bannerH + 330 * s], g.targetAngles);

  // 플레이어 인식 경고
  if (g.playerStatus !== "ok") {
    const msg = g.playerStatus === "none" ? "카메라 앞에 서주세요!" : "전신이 보이도록 한 걸음 뒤로!";
    wg.roundRect(ctx, w * 0.18, h * 0.42, w * 0.82, h * 0.42 + 80 * s, 20 * s, RED, 0.85);
    wg.text(ctx, msg, w / 2, h * 0.42 + 40 * s, 44 * s, WHITE, { outline: 2 });
  }

  // 촬영 직전에는 가운데에 큰 숫자
  if (remain <= pr.URGENT_TIME && remain > 0) {
    const frac = 1 - (remain % 1);
    const size = 220 * s * (1.3 - 0.3 * Math.min(1, frac * 3));
    wg.text(ctx, String(Math.ceil(remain)), w * 0.4, h * 0.45, size, YELLOW, { outline: 7 * s, display: true });
  }

  // 하단 일치율 게이지
  const panelY = h - 130 * s;
  wg.blendRect(ctx, 0, panelY, w, h, INK, 0.8);
  const good = Math.round(g.score) >= pr.SUCCESS_THRESHOLD;
  const barColor = good ? GREEN : wg.scoreColor(g.score / 100);
  wg.text(ctx, "일치율", 40 * s, panelY + 38 * s, 28 * s, WHITE, { anchor: "lm" });
  wg.text(ctx, `${Math.round(g.score)}%`, 40 * s, panelY + 88 * s, 58 * s, barColor, { anchor: "lm", outline: 2, display: true });

  const bx = 230 * s, bw = w - 400 * s, by = panelY + 62 * s, bh = 40 * s;
  wg.progressBar(ctx, bx, by, bw, bh, g.score / 100, barColor);
  const tx = bx + (bw * pr.SUCCESS_THRESHOLD) / 100;
  wg.line(ctx, tx, by - 10 * s, tx, by + bh + 6 * s, WHITE, Math.max(2, 3 * s));
  wg.text(ctx, `목표 ${pr.SUCCESS_THRESHOLD}%`, tx, by - 26 * s, 24 * s, WHITE);
  if (good) {
    wg.text(ctx, "좋아요! 그대로 유지!", bx + bw / 2 - 120 * s, by - 26 * s, 30 * s, GREEN, { outline: 2 });
  }

  // 촬영까지 남은 시간 링
  const rcx = w - 85 * s, rcy = panelY + 65 * s;
  wg.ring(ctx, rcx, rcy, 45 * s, 1 - remain / pr.CHALLENGE_TIME, urgent ? RED : YELLOW, Math.max(4, 9 * s));
  wg.text(ctx, "촬영", rcx, rcy, 26 * s, urgent ? RED : GRAY);
}

function drawResult(ctx, g, now) {
  const { width: w, height: h } = ctx.canvas;
  const s = wg.uiScale(ctx);
  const elapsed = now - g.stateStart;

  if (elapsed < 0.5) wg.dim(ctx, 0.8 * (1 - elapsed / 0.5), WHITE); // 찰칵! 찍는 순간 번쩍
  wg.dim(ctx, 0.6);
  playerChip(ctx, g, 50 * s);

  const pop = 1 + 0.25 * Math.max(0, 1 - elapsed / 0.3);
  if (g.success) {
    wg.text(ctx, "성공!", w / 2, h * 0.27, 180 * s * pop, GREEN, { outline: 7 * s, display: true });
    wg.text(ctx, `일치율 ${Math.round(g.finalScore)}%`, w / 2, h * 0.27 + 140 * s, 52 * s, WHITE, { outline: 3 });
    wg.text(ctx, "다음 게임을 진행해 주세요!", w / 2, h * 0.27 + 205 * s, 46 * s, YELLOW, { outline: 3 });
  } else {
    wg.text(ctx, "아쉬워요!", w / 2, h * 0.27, 160 * s * pop, ORANGE, { outline: 7 * s, display: true });
    wg.text(ctx, `일치율 ${Math.round(g.finalScore)}%   (목표 ${pr.SUCCESS_THRESHOLD}%)`,
      w / 2, h * 0.27 + 130 * s, 44 * s, WHITE, { outline: 3 });
  }

  // 점수 저장 상태 (티켓 모양 띠)
  if (g.save) {
    const color = { saving: SKY, ok: GREEN, pending: YELLOW, error: RED }[g.save.state] || GRAY;
    const y = h * 0.27 + 290 * s, bh = 64 * s;
    wg.roundRect(ctx, w * 0.2, y - bh / 2, w * 0.8, y + bh / 2, 16 * s, INK, 0.9);
    wg.roundRect(ctx, w * 0.2, y - bh / 2, w * 0.2 + 10 * s, y + bh / 2, 4 * s, color);
    wg.text(ctx, g.save.msg, w / 2, y, 30 * s, color);
  }

  const blink = 0.5 + 0.5 * Math.sin(now * 5);
  wg.text(ctx, "다음 분은 SPACE 또는 화면을 눌러 학번 입력", w / 2, h * 0.82, 38 * s,
    wg.lerpColor(GRAY, WHITE, blink), { outline: 3 });

  const remain = Math.max(0, pr.RESULT_DISPLAY_SEC - elapsed);
  const bw = 360 * s;
  wg.progressBar(ctx, (w - bw) / 2, h * 0.89, bw, 8 * s, remain / pr.RESULT_DISPLAY_SEC, GRAY, false);
  wg.text(ctx, `${Math.ceil(remain)}초 후 처음 화면으로`, w / 2, h * 0.89 + 30 * s, 24 * s, GRAY);
}

export const DRAWERS = {
  [pr.STATE_WAIT]: drawWait,
  [pr.STATE_COUNTDOWN]: drawCountdown,
  [pr.STATE_PLAYING]: drawPlaying,
  [pr.STATE_RESULT]: drawResult,
};
