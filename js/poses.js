// 목표 포즈 데이터 (assets/poses.json) 읽기 / 쓰기
import * as pr from "./config.js";

export const JOINTS = Object.keys(pr.ANGLE_DEFS);

export async function loadPoses() {
  const res = await fetch(pr.POSES_PATH, { cache: "no-store" });
  if (!res.ok) throw new Error(`${pr.POSES_PATH}: HTTP ${res.status}`);
  return res.json();
}

/** 사람이 읽기 좋은 모양(좌/우 한 줄씩)으로 직렬화한다. */
export function dumpPoses(poses) {
  const blocks = Object.entries(poses).map(([name, angles]) => {
    const keys = [...JOINTS.filter((k) => k in angles), ...Object.keys(angles).filter((k) => !JOINTS.includes(k))];
    const items = keys.map((k) => `${JSON.stringify(k)}: ${Math.round(angles[k])}`);
    const rows = [];
    for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2).join(", "));
    const body = rows.map((r) => "        " + r).join(",\n");
    return `    ${JSON.stringify(name)}: {\n${body}\n    }`;
  });
  return "{\n" + blocks.join(",\n") + "\n}\n";
}
