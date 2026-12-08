import "./style.css";
import { TurboApexEngine } from "./game/TurboApexEngine";
import { racingAudio } from "./game/audio";

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

const app = document.getElementById("app")!;
app.innerHTML = `
  <div style="position:relative;width:100%;height:100%;">
    <div id="canvas-host" style="position:absolute;inset:0;"></div>

    <div class="top-bar">
      <div class="glass-pill" style="border-radius:999px;padding:8px 16px;display:flex;align-items:center;gap:14px;">
        <div>
          <div style="font-size:12px;font-weight:800;">TURBO APEX</div>
          <div id="race-meta" style="font-size:11px;color:#93c5fd;">Pos 1/4 · Lap 1/3</div>
        </div>
        <div style="text-align:right;">
          <div id="speed-el" style="font-size:16px;font-weight:900;color:#38bdf8;font-variant-numeric:tabular-nums;">0 km/h</div>
          <div id="nitro-el" style="font-size:10px;color:#facc15;">NITRO 100%</div>
        </div>
      </div>

      <div style="display:flex;gap:8px;">
        <button id="mute-btn" class="glass-pill btn-circle" aria-label="Toggle Sound">🔊</button>
        <button id="restart-btn" class="glass-pill btn-circle" aria-label="Restart Race">↺</button>
        <button id="pause-btn" class="glass-pill btn-circle" aria-label="Pause Race">⏸</button>
      </div>
    </div>

    <div id="banner-slot"></div>

    <div class="bottom-controls">
      <div class="steer-pad">
        <button id="left-btn" class="glass-pill touch-btn" aria-label="Steer Left">◀</button>
        <button id="right-btn" class="glass-pill touch-btn" aria-label="Steer Right">▶</button>
      </div>

      <div class="glass-pill" style="padding:6px 12px;border-radius:999px;font-size:11px;color:rgba(255,255,255,0.75);">
        WASD / Arrows · Shift Nitro · Space Drift
      </div>

      <div class="steer-pad">
        <button id="gas-btn" class="glass-pill touch-btn" style="background:rgba(16,185,129,0.85);">GAS</button>
        <button id="nitro-btn" class="glass-pill touch-btn" style="background:rgba(0,122,255,0.9);">NITRO</button>
      </div>
    </div>
  </div>
`;

const raceMeta = document.getElementById("race-meta")!;
const speedEl = document.getElementById("speed-el")!;
const nitroEl = document.getElementById("nitro-el")!;
const bannerSlot = document.getElementById("banner-slot")!;

function showBanner(text: string) {
  const b = document.createElement("div");
  b.className = "banner";
  b.textContent = text;
  bannerSlot.replaceChildren(b);
  setTimeout(() => {
    if (b.parentNode === bannerSlot) bannerSlot.removeChild(b);
  }, 2800);
}

const keys = new Set<string>();
const touch = { left: false, right: false, gas: false, nitro: false };

const engine = new TurboApexEngine(
  document.getElementById("canvas-host")!,
  (hud) => {
    speedEl.textContent = `${hud.speedKmh} km/h`;
    raceMeta.textContent = `Pos ${hud.position}/${hud.totalCars} · Lap ${hud.lap}/${hud.totalLaps} · ${hud.lapTimeSec.toFixed(1)}s`;
    nitroEl.textContent = `NITRO ${hud.nitro}%`;
    racingAudio.updateEngine(hud.speedKmh / 240, engine.input.nitro, engine.paused || hud.finished);
  },
  (msg) => {
    racingAudio.playChime();
    showBanner(msg);
  },
);

function syncInputs() {
  let throttle = touch.gas ? 1 : 0;
  let steer = (touch.left ? 1 : 0) + (touch.right ? -1 : 0);

  if (keys.has("KeyW") || keys.has("ArrowUp")) throttle = 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) throttle = -1;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) steer = 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) steer = -1;

  engine.input.throttle = throttle;
  engine.input.steer = steer;
  engine.input.nitro = touch.nitro || keys.has("ShiftLeft") || keys.has("ShiftRight");
  engine.input.drift = keys.has("Space");
}

window.addEventListener("keydown", (e) => {
  racingAudio.unlock();
  keys.add(e.code);
  syncInputs();
});
window.addEventListener("keyup", (e) => {
  keys.delete(e.code);
  syncInputs();
});

function bindHold(id: string, field: keyof typeof touch) {
  const el = document.getElementById(id)!;
  el.addEventListener("pointerdown", () => {
    racingAudio.unlock();
    touch[field] = true;
    syncInputs();
  });
  const end = () => {
    touch[field] = false;
    syncInputs();
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}

bindHold("left-btn", "left");
bindHold("right-btn", "right");
bindHold("gas-btn", "gas");
bindHold("nitro-btn", "nitro");

document.getElementById("mute-btn")!.addEventListener("click", (e) => {
  const muted = racingAudio.toggleMute();
  (e.currentTarget as HTMLButtonElement).textContent = muted ? "🔇" : "🔊";
});
document.getElementById("restart-btn")!.addEventListener("click", () => {
  engine.restartRace();
  showBanner("Race Restarted!");
});
document.getElementById("pause-btn")!.addEventListener("click", (e) => {
  engine.paused = !engine.paused;
  (e.currentTarget as HTMLButtonElement).textContent = engine.paused ? "▶" : "⏸";
});
