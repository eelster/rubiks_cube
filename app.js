const FACE_COLORS = {
  U: "#ffffff",
  D: "#f4d000",
  F: "#1c8b3f",
  B: "#2b5cb8",
  L: "#f26a1b",
  R: "#b61721",
};

const FACE_ORDER = ["U", "R", "F", "D", "L", "B"];

const FACE_CONFIG = {
  U: { normal: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1], offset: [3, 0] },
  L: { normal: [-1, 0, 0], u: [0, 0, 1], v: [0, -1, 0], offset: [0, 3] },
  F: { normal: [0, 0, 1], u: [1, 0, 0], v: [0, -1, 0], offset: [3, 3] },
  R: { normal: [1, 0, 0], u: [0, 0, -1], v: [0, -1, 0], offset: [6, 3] },
  B: { normal: [0, 0, -1], u: [-1, 0, 0], v: [0, -1, 0], offset: [9, 3] },
  D: { normal: [0, -1, 0], u: [1, 0, 0], v: [0, 0, -1], offset: [3, 6] },
};

const MOVE_MAP = {
  U: { axis: "y", layer: 1, dir: -1 },
  D: { axis: "y", layer: -1, dir: 1 },
  R: { axis: "x", layer: 1, dir: -1 },
  L: { axis: "x", layer: -1, dir: 1 },
  F: { axis: "z", layer: 1, dir: -1 },
  B: { axis: "z", layer: -1, dir: 1 },
};

const cubeNet = document.getElementById("cubeNet");
const cube3d = document.getElementById("cube3d");
const cube3dScene = document.getElementById("cube3dScene");
const timeValue = document.getElementById("timeValue");
const movesValue = document.getElementById("movesValue");
const statusValue = document.getElementById("statusValue");
const scrambleText = document.getElementById("scrambleText");
const moveButtons = document.getElementById("moveButtons");

let stickers = [];
let elapsedMs = 0;
let solveStartedAt = null;
let timerHandle = null;
let moves = 0;
let solving = false;
let lastScramble = [];
let viewRotX = -28;
let viewRotY = -38;

const FACE_CLASS = {
  U: "up",
  D: "down",
  F: "front",
  B: "back",
  L: "left",
  R: "right",
};

const OPPOSITE_FACE = {
  U: "D",
  D: "U",
  F: "B",
  B: "F",
  L: "R",
  R: "L",
};

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function rotateVec([x, y, z], axis, dir) {
  if (axis === "x") {
    return dir === 1 ? [x, -z, y] : [x, z, -y];
  }
  if (axis === "y") {
    return dir === 1 ? [z, y, -x] : [-z, y, x];
  }
  return dir === 1 ? [-y, x, z] : [y, -x, z];
}

function rotateByAngle(vec, axis, angleDeg) {
  const [x, y, z] = vec;
  const r = (angleDeg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  if (axis === "x") {
    return [x, y * c - z * s, y * s + z * c];
  }
  if (axis === "y") {
    return [x * c + z * s, y, -x * s + z * c];
  }
  return [x * c - y * s, x * s + y * c, z];
}

function getViewFaceMapping() {
  const normals = FACE_ORDER.map((face) => {
    const n = FACE_CONFIG[face].normal;
    // Matches CSS order: rotateY(...) then rotateX(...)
    const yRot = rotateByAngle(n, "y", viewRotY);
    const transformed = rotateByAngle(yRot, "x", viewRotX);
    return { face, v: transformed };
  });

  const front = normals.reduce((best, cur) => (cur.v[2] > best.v[2] ? cur : best)).face;
  const back = OPPOSITE_FACE[front];
  const up = normals
    .filter((n) => n.face !== front && n.face !== back)
    .reduce((best, cur) => (cur.v[1] < best.v[1] ? cur : best)).face;
  const down = OPPOSITE_FACE[up];
  const right = normals
    .filter((n) => ![front, back, up, down].includes(n.face))
    .reduce((best, cur) => (cur.v[0] > best.v[0] ? cur : best)).face;
  const left = OPPOSITE_FACE[right];

  return { F: front, B: back, U: up, D: down, R: right, L: left };
}

function applyViewRelativeMove(move, trackStats = true) {
  const base = move[0];
  if (!MOVE_MAP[base]) {
    return;
  }
  const mapping = getViewFaceMapping();
  const mappedBase = mapping[base];
  const translated = move.endsWith("'") ? `${mappedBase}'` : mappedBase;
  applyMove(translated, trackStats);
}

function createSolvedCube() {
  const out = [];
  for (const face of FACE_ORDER) {
    const cfg = FACE_CONFIG[face];
    const [nx, ny, nz] = cfg.normal;
    for (let r = -1; r <= 1; r += 1) {
      for (let c = -1; c <= 1; c += 1) {
        const pos = [
          nx !== 0 ? nx : cfg.u[0] * c + cfg.v[0] * r,
          ny !== 0 ? ny : cfg.u[1] * c + cfg.v[1] * r,
          nz !== 0 ? nz : cfg.u[2] * c + cfg.v[2] * r,
        ];
        out.push({
          color: FACE_COLORS[face],
          normal: [...cfg.normal],
          pos,
        });
      }
    }
  }
  return out;
}

function applyMove(move, trackStats = true) {
  const base = move[0];
  const inverse = move.endsWith("'");
  const m = MOVE_MAP[base];
  const dir = inverse ? -m.dir : m.dir;

  for (const sticker of stickers) {
    const idx = m.axis === "x" ? 0 : m.axis === "y" ? 1 : 2;
    if (sticker.pos[idx] === m.layer) {
      sticker.pos = rotateVec(sticker.pos, m.axis, dir);
      sticker.normal = rotateVec(sticker.normal, m.axis, dir);
    }
  }

  if (trackStats) {
    if (solving && solveStartedAt === null) {
      solveStartedAt = performance.now();
      startTimer();
    }
    moves += 1;
    updateStatsUI();
    checkSolved();
  }
}

function isSolved() {
  for (const face of FACE_ORDER) {
    const cfg = FACE_CONFIG[face];
    const faceStickers = stickers.filter((s) => dot(s.normal, cfg.normal) === 1);
    if (!faceStickers.length) {
      return false;
    }
    const first = faceStickers[0].color;
    if (!faceStickers.every((s) => s.color === first)) {
      return false;
    }
  }
  return true;
}

function formatTime(ms) {
  const totalSec = ms / 1000;
  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(hundredths).padStart(2, "0")}`;
}

function startTimer() {
  if (timerHandle) {
    return;
  }
  timerHandle = setInterval(() => {
    if (solveStartedAt !== null) {
      elapsedMs = performance.now() - solveStartedAt;
      timeValue.textContent = formatTime(elapsedMs);
    }
  }, 30);
}

function stopTimer() {
  if (timerHandle) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
}

function updateStatsUI() {
  movesValue.textContent = String(moves);
  if (!solving) {
    statusValue.textContent = "Ready";
  } else if (isSolved()) {
    statusValue.textContent = "Solved";
  } else if (solveStartedAt === null) {
    statusValue.textContent = "Scrambled";
  } else {
    statusValue.textContent = "Solving";
  }
}

function checkSolved() {
  if (solving && isSolved()) {
    if (solveStartedAt !== null) {
      elapsedMs = performance.now() - solveStartedAt;
      timeValue.textContent = formatTime(elapsedMs);
    }
    stopTimer();
    solving = false;
    updateStatsUI();
  }
}

function renderCube() {
  cubeNet.innerHTML = "";
  const cells = [];
  for (let i = 0; i < 12 * 9; i += 1) {
    const el = document.createElement("div");
    el.className = "cell";
    cells.push(el);
    cubeNet.appendChild(el);
  }

  for (const face of FACE_ORDER) {
    const cfg = FACE_CONFIG[face];
    const [offX, offY] = cfg.offset;
    const faceStickers = stickers.filter((s) => dot(s.normal, cfg.normal) === 1);
    for (const sticker of faceStickers) {
      const col = dot(sticker.pos, cfg.u) + 1;
      const row = dot(sticker.pos, cfg.v) + 1;
      const x = offX + col;
      const y = offY + row;
      const idx = y * 12 + x;
      const sq = document.createElement("div");
      sq.className = "sticker";
      sq.style.backgroundColor = sticker.color;
      cubeNet.replaceChild(sq, cells[idx]);
    }
  }

  renderCube3D();
}

function renderCube3D() {
  cube3d.innerHTML = "";
  cube3d.style.transform = `rotateX(${viewRotX}deg) rotateY(${viewRotY}deg)`;
  for (const face of FACE_ORDER) {
    const cfg = FACE_CONFIG[face];
    const panel = document.createElement("div");
    panel.className = `cube-face ${FACE_CLASS[face]}`;
    const faceStickers = stickers.filter((s) => dot(s.normal, cfg.normal) === 1);
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 3; col += 1) {
        const targetC = col - 1;
        const targetR = row - 1;
        const sticker = faceStickers.find(
          (s) => dot(s.pos, cfg.u) === targetC && dot(s.pos, cfg.v) === targetR
        );
        const sq = document.createElement("div");
        sq.className = "sticker";
        sq.style.backgroundColor = sticker ? sticker.color : "#222";
        panel.appendChild(sq);
      }
    }
    cube3d.appendChild(panel);
  }
}

function resetForSolve() {
  stopTimer();
  elapsedMs = 0;
  solveStartedAt = null;
  moves = 0;
  solving = true;
  timeValue.textContent = "00:00.00";
  updateStatsUI();
}

function randomScramble(len = 24) {
  const faces = ["U", "D", "L", "R", "F", "B"];
  const seq = [];
  let prev = null;
  for (let i = 0; i < len; i += 1) {
    let face = faces[Math.floor(Math.random() * faces.length)];
    while (face === prev) {
      face = faces[Math.floor(Math.random() * faces.length)];
    }
    prev = face;
    const suffix = Math.random() < 0.5 ? "" : "'";
    seq.push(`${face}${suffix}`);
  }
  return seq;
}

function scramble() {
  stickers = createSolvedCube();
  lastScramble = randomScramble();
  for (const move of lastScramble) {
    applyMove(move, false);
  }
  scrambleText.textContent = lastScramble.join(" ");
  resetForSolve();
  renderCube();
}

function resetCube() {
  stickers = createSolvedCube();
  lastScramble = [];
  scrambleText.textContent = "None";
  stopTimer();
  elapsedMs = 0;
  solveStartedAt = null;
  moves = 0;
  solving = false;
  timeValue.textContent = "00:00.00";
  updateStatsUI();
  renderCube();
}

function addMoveButtons() {
  const controls = ["U", "U'", "D", "D'", "L", "L'", "R", "R'", "F", "F'", "B", "B'"];
  for (const move of controls) {
    const btn = document.createElement("button");
    btn.className = "move-btn";
    btn.textContent = move;
    btn.addEventListener("click", () => {
      applyViewRelativeMove(move, true);
      renderCube();
    });
    moveButtons.appendChild(btn);
  }
}

function bindEvents() {
  document.getElementById("scrambleBtn").addEventListener("click", scramble);
  document.getElementById("resetBtn").addEventListener("click", resetCube);
  document.addEventListener("keydown", (e) => {
    const key = e.key.toUpperCase();
    if (!MOVE_MAP[key]) {
      return;
    }
    const move = e.shiftKey ? `${key}'` : key;
    applyViewRelativeMove(move, true);
    renderCube();
  });

  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  cube3dScene.addEventListener("pointerdown", (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    cube3dScene.setPointerCapture(e.pointerId);
  });

  cube3dScene.addEventListener("pointermove", (e) => {
    if (!dragging) {
      return;
    }
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    viewRotY += dx * 0.45;
    viewRotX -= dy * 0.45;
    viewRotX = Math.max(-89, Math.min(89, viewRotX));
    renderCube3D();
  });

  cube3dScene.addEventListener("pointerup", () => {
    dragging = false;
  });

  cube3dScene.addEventListener("pointercancel", () => {
    dragging = false;
  });
}

function init() {
  stickers = createSolvedCube();
  addMoveButtons();
  bindEvents();
  updateStatsUI();
  renderCube();
}

init();
