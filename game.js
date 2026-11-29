// ============================================================
// NEON CLASH — a complete two-player local fighting game.
// HTML5 Canvas + vanilla JS. No external assets: all art is
// drawn in code, all sound is WebAudio synthesis.
// P1: WASD move, F punch, G special. P2: Arrows move, K punch,
// L special. P pause, R rematch. 1 = vs CPU, 2 = 2 players.
// ============================================================

"use strict";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const W = 960, H = 540;
const GROUND_Y = 470;
const GRAVITY = 0.85;
const ROUND_TIME = 60;
const ROUNDS_TO_WIN = 2;

// ---------- utils ----------
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function rand(lo, hi) { return lo + Math.random() * (hi - lo); }
function randInt(lo, hi) { return Math.floor(rand(lo, hi + 1)); }
function choice(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// ---------- audio: tiny synth, no assets ----------
const AudioSys = {
  ctx: null,
  master: null,
  enabled: true,
  ensure() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.32;
        this.master.connect(this.ctx.destination);
        this.startMusic();
      }
      if (this.ctx.state === "suspended") this.ctx.resume();
    } catch (e) { /* headless or blocked: stay silent */ }
  },
  tone(freq, dur, type, vol, slideTo) {
    if (!this.ctx || !this.enabled) return;
    try {
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type || "square";
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      g.gain.setValueAtTime(vol || 0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* ignore */ }
  },
  noise(dur, vol, low) {
    if (!this.ctx || !this.enabled) return;
    try {
      const t = this.ctx.currentTime;
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const f = this.ctx.createBiquadFilter();
      f.type = low ? "lowpass" : "highpass";
      f.frequency.value = low ? 900 : 1200;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol || 0.25, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t);
    } catch (e) { /* ignore */ }
  },
  punch() { this.noise(0.09, 0.5, true); this.tone(160, 0.12, "sine", 0.5, 50); },
  block() { this.tone(220, 0.06, "square", 0.12, 180); },
  whoosh() { this.noise(0.14, 0.12, false); },
  jump() { this.tone(280, 0.14, "sine", 0.14, 620); },
  bell() { this.tone(880, 0.5, "sine", 0.25); this.tone(1320, 0.4, "sine", 0.12); },
  ko() { this.noise(0.5, 0.5, true); this.tone(90, 0.6, "sine", 0.5, 30); },
  special() { this.tone(520, 0.25, "sawtooth", 0.2, 1560); this.noise(0.2, 0.15, false); },
  denied() { this.tone(140, 0.12, "square", 0.14, 110); },
  select() { this.tone(660, 0.07, "square", 0.16); this.tone(990, 0.09, "square", 0.16); },
  countTick() { this.tone(440, 0.08, "square", 0.14); },
  // Simple bass pulse loop: a quiet 112 BPM heartbeat under the fight.
  musicTimer: null,
  startMusic() {
    if (this.musicTimer) return;
    let step = 0;
    const notes = [55, 0, 55, 65.4, 55, 0, 82.4, 73.4];
    this.musicTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== "running") return;
      if (Game.state !== "fight" && Game.state !== "intro") { step++; return; }
      const n = notes[step % notes.length];
      if (n) this.tone(n, 0.22, "triangle", 0.10);
      if (step % 4 === 2) this.noise(0.05, 0.05, true);
      step++;
    }, 268);
  },
};

// ---------- fighter roster ----------
const FIGHTERS = [
  {
    id: "volt", name: "VOLT", title: "Storm Striker",
    color: "#ffe14d", dark: "#c9a400", accent: "#00e5ff",
    speed: 3.6, jump: 14.5, jabDmg: 5, jabRange: 62, jabSpeed: 9,
    specialName: "THUNDER DASH", specialDmg: 14,
    desc: "Fastest fists in the city. Dashes through rivals like lightning.",
    draw: "volt",
  },
  {
    id: "ember", name: "EMBER", title: "Fire Dancer",
    color: "#ff7a1a", dark: "#b33c00", accent: "#ffd23f",
    speed: 2.9, jump: 13.5, jabDmg: 7, jabRange: 58, jabSpeed: 11,
    specialName: "FIREBALL", specialDmg: 12,
    desc: "Balanced brawler. Throws a blazing fireball down the lane.",
    draw: "ember",
  },
  {
    id: "iron", name: "IRON", title: "Mountain Fist",
    color: "#9fb4d8", dark: "#4a5a78", accent: "#ff2a6d",
    speed: 2.3, jump: 12.5, jabDmg: 10, jabRange: 66, jabSpeed: 14,
    specialName: "GROUND SLAM", specialDmg: 16,
    desc: "Slow, heavy, unstoppable. Slams the ground and shakes the stage.",
    draw: "iron",
  },
];

// ---------- input ----------
const keys = {};
const GAME_KEYS = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD", "KeyF", "KeyG",
  "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight", "KeyK", "KeyL",
  "Enter", "KeyP", "KeyR", "KeyT", "Digit1", "Digit2", "Escape", "Space",
]);
const P1_KEYS = { left: "KeyA", right: "KeyD", up: "KeyW", down: "KeyS", jab: "KeyF", special: "KeyG" };
const P2_KEYS = { left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown", jab: "KeyK", special: "KeyL" };

// Edge-triggered presses (consumed once per keydown).
const pressed = {};
function consumePress(code) {
  if (pressed[code]) { pressed[code] = false; return true; }
  return false;
}

// ---------- projectiles & particles ----------
const projectiles = [];
const particles = [];
const floaters = []; // damage numbers / floating text

function spawnParticles(x, y, color, n, speed, up) {
  for (let i = 0; i < n; i++) {
    particles.push({
      x, y,
      vx: rand(-speed, speed),
      vy: rand(-speed, up ? speed : speed * 0.4),
      life: rand(14, 30), maxLife: 30,
      size: rand(2, 6), color,
    });
  }
}
function spawnFloater(x, y, text, color, big) {
  floaters.push({ x, y, text, color, life: 45, big: !!big });
}
function spawnHitSparks(x, y, color, heavy) {
  spawnParticles(x, y, color, heavy ? 22 : 12, heavy ? 7 : 5, true);
  spawnParticles(x, y, "#ffffff", heavy ? 6 : 3, 4, true);
}

// ---------- Fighter ----------
class Fighter {
  constructor(def, x, facing, playerIndex) {
    this.def = def;
    this.name = def.name;
    this.x = x; this.y = GROUND_Y;
    this.vx = 0; this.vy = 0;
    this.w = 46; this.h = 92;
    this.facing = facing; // 1 right, -1 left
    this.player = playerIndex; // 0 = P1, 1 = P2
    this.hp = 100;
    this.meter = 0;
    this.state = "idle"; // idle | walk | jump | jab | special | hurt | block | ko | win
    this.stateT = 0;
    this.attackCd = 0;
    this.attackHitDone = false;
    this.blocking = false;
    this.onGround = true;
    this.flash = 0; // white hit flash frames
    this.walkPhase = 0;
    this.specialFx = 0;
  }

  reset(x, facing) {
    this.x = x; this.y = GROUND_Y;
    this.vx = 0; this.vy = 0;
    this.hp = 100; this.meter = 0;
    this.state = "idle"; this.stateT = 0;
    this.attackCd = 0; this.attackHitDone = false;
    this.blocking = false; this.onGround = true;
    this.flash = 0; this.facing = facing;
  }

  get cx() { return this.x; }
  get top() { return this.y - this.h; }

  canAct() {
    return this.state === "idle" || this.state === "walk" || this.state === "jump";
  }

  startJab() {
    if (!this.canAct() || this.attackCd > 0) return false;
    this.state = "jab";
    this.stateT = 0;
    this.attackCd = this.def.jabSpeed + 6;
    this.attackHitDone = false;
    AudioSys.whoosh();
    return true;
  }

  startSpecial() {
    if (!this.canAct() || this.meter < 50) {
      if (this.canAct()) AudioSys.denied();
      return false;
    }
    this.meter -= 50;
    this.state = "special";
    this.stateT = 0;
    this.attackCd = 26;
    this.attackHitDone = false;
    this.specialFx = 12;
    AudioSys.special();
    return true;
  }

  takeHit(dmg, fromX, opts) {
    opts = opts || {};
    if (this.state === "ko") return 0;
    let real = dmg;
    let blocked = false;
    if (this.blocking && this.onGround && Math.sign(fromX - this.x) === this.facing) {
      real = Math.max(1, Math.round(dmg * 0.3));
      blocked = true;
    }
    this.hp = Math.max(0, this.hp - real);
    this.meter = Math.min(100, this.meter + 5);
    this.flash = 6;
    if (blocked) {
      AudioSys.block();
      spawnParticles(this.x + this.facing * 24, this.y - 55, "#9fd8ff", 6, 3, true);
    } else {
      this.state = "hurt";
      this.stateT = 0;
      this.vx = (this.x < fromX ? -1 : 1) * (opts.heavy ? 5.5 : 3.2);
      this.vy = opts.heavy ? -4 : 0;
      if (this.vy !== 0) this.onGround = false;
      spawnHitSparks(this.x + (this.x < fromX ? 1 : -1) * -20, this.y - 55, opts.color || "#ffd23f", opts.heavy);
    }
    spawnFloater(this.x + rand(-8, 8), this.y - 108, String(real), blocked ? "#9fd8ff" : "#ffffff", opts.heavy);
    return real;
  }

  update(opponent) {
    this.stateT++;
    if (this.flash > 0) this.flash--;
    if (this.specialFx > 0) this.specialFx--;
    if (this.attackCd > 0) this.attackCd--;

    // Face the opponent while free.
    if (this.canAct() && opponent) {
      this.facing = opponent.x >= this.x ? 1 : -1;
    }

    const ctl = this.player === 0 ? P1_KEYS : P2_KEYS;
    const isCPU = Game.mode === "cpu" && this.player === 1;
    let move = 0, wantJump = false, wantBlock = false, wantJab = false, wantSpecial = false;

    if (Game.state === "fight" && this.state !== "ko") {
      if (isCPU) {
        const ai = cpuThink(this, opponent);
        move = ai.move; wantJump = ai.jump; wantBlock = ai.block;
        wantJab = ai.jab; wantSpecial = ai.special;
      } else {
        if (keys[ctl.left]) move -= 1;
        if (keys[ctl.right]) move += 1;
        wantJump = !!keys[ctl.up];
        wantBlock = !!keys[ctl.down];
        if (consumePress(ctl.jab)) wantJab = true;
        if (consumePress(ctl.special)) wantSpecial = true;
      }
    }

    // Blocking (hold down while grounded and free).
    this.blocking = !!(wantBlock && this.onGround && this.canAct());
    if (this.blocking) {
      this.state = "block";
      this.vx = 0;
    } else if (this.state === "block") {
      this.state = "idle";
    }

    if (this.canAct() && !this.blocking) {
      if (wantJab) this.startJab();
      else if (wantSpecial) this.startSpecial();
      else if (wantJump && this.onGround) {
        this.vy = -this.def.jump;
        this.onGround = false;
        this.state = "jump";
        AudioSys.jump();
      }
    }

    // Horizontal movement.
    if (this.state === "idle" || this.state === "walk" || this.state === "jump") {
      if (move !== 0 && !this.blocking) {
        this.vx = move * this.def.speed;
        if (this.onGround) {
          this.state = "walk";
          this.walkPhase += 0.35;
        }
      } else {
        this.vx = 0;
        if (this.onGround && this.state === "walk") this.state = "idle";
      }
    }

    // Attack active window: resolve hits once, mid-swing.
    if (this.state === "jab" && this.stateT === 4 && !this.attackHitDone) {
      this.attackHitDone = true;
      resolveMelee(this, opponent, this.def.jabDmg, this.def.jabRange, false);
    }
    if (this.state === "special" && this.stateT === 6 && !this.attackHitDone) {
      this.attackHitDone = true;
      fireSpecial(this, opponent);
    }

    // Attack state ends.
    if (this.state === "jab" && this.stateT >= this.def.jabSpeed) this.state = "idle";
    if (this.state === "special" && this.stateT >= 18) this.state = "idle";
    if (this.state === "hurt" && this.stateT >= 12) this.state = "idle";

    // Physics.
    this.vy += GRAVITY;
    this.x += this.vx;
    this.y += this.vy;
    if (this.y >= GROUND_Y) {
      this.y = GROUND_Y; this.vy = 0;
      if (!this.onGround) {
        this.onGround = true;
        if (this.state === "jump") this.state = "idle";
        spawnParticles(this.x, GROUND_Y, "#5a5a8a", 4, 2, false);
      }
    }
    this.x = clamp(this.x, 44, W - 44);

    // Meter trickle while fighting.
    if (Game.state === "fight" && this.state !== "ko") {
      this.meter = Math.min(100, this.meter + 0.02);
    }
  }
}

// Melee hit resolution: range + vertical overlap + facing.
function resolveMelee(att, def, dmg, range, heavy) {
  if (!def || def.state === "ko") return;
  const dx = def.x - att.x;
  if (Math.sign(dx) !== att.facing && Math.abs(dx) > 10) return;
  if (Math.abs(dx) > range + def.w / 2) return;
  if (Math.abs(def.y - att.y) > 110) return;
  const dealt = def.takeHit(dmg, att.x, { heavy, color: att.def.accent });
  if (dealt > 0) {
    att.meter = Math.min(100, att.meter + 9);
    Game.hitStop = heavy ? 9 : 5;
    Game.shake = Math.max(Game.shake, heavy ? 9 : 5);
    AudioSys.punch();
  }
}

// Special moves per fighter.
function fireSpecial(att, def) {
  const d = att.def;
  if (d.id === "ember") {
    projectiles.push({
      x: att.x + att.facing * 30, y: att.y - 58,
      vx: att.facing * 8, dmg: d.specialDmg, color: "#ff7a1a",
      from: att.player, r: 12, life: 90, kind: "fire",
    });
    spawnParticles(att.x + att.facing * 30, att.y - 58, "#ff7a1a", 10, 4, true);
  } else if (d.id === "volt") {
    // Thunder dash: surge forward with an active hitbox.
    att.vx = att.facing * 13;
    att.dashHit = { done: false, dmg: d.specialDmg };
    spawnParticles(att.x, att.y - 50, "#ffe14d", 16, 6, true);
    Game.shake = Math.max(Game.shake, 6);
  } else if (d.id === "iron") {
    // Ground slam: shockwave ripples forward along the floor.
    projectiles.push({
      x: att.x + att.facing * 34, y: GROUND_Y - 10,
      vx: att.facing * 6.5, dmg: d.specialDmg, color: "#9fb4d8",
      from: att.player, r: 16, life: 70, kind: "wave",
    });
    Game.shake = Math.max(Game.shake, 10);
    spawnParticles(att.x, GROUND_Y, "#9fb4d8", 18, 6, true);
  }
}

// CPU opponent: simple, fair, beatable brain.
function cpuThink(me, opp) {
  const out = { move: 0, jump: false, block: false, jab: false, special: false };
  const dist = Math.abs(opp.x - me.x);
  const dir = opp.x > me.x ? 1 : -1;
  const now = Game.frame;
  if (!me._aiNext || now >= me._aiNext) {
    me._aiNext = now + randInt(9, 18);
    me._aiPlan = {};
    const r = Math.random();
    if (opp.state === "jab" || opp.state === "special") {
      if (r < 0.45) me._aiPlan.block = true;
      else if (r < 0.7) me._aiPlan.retreat = true;
    } else if (dist > 90) {
      me._aiPlan.approach = true;
      if (r < 0.12) me._aiPlan.jump = true;
    } else {
      if (r < 0.55) me._aiPlan.jab = true;
      else if (r < 0.7 && me.meter >= 50) me._aiPlan.special = true;
      else if (r < 0.8) me._aiPlan.jump = true;
      else me._aiPlan.approach = true;
    }
  }
  const p = me._aiPlan || {};
  if (p.block) out.block = true;
  else if (p.retreat) out.move = -dir;
  else if (p.approach) out.move = dir;
  out.jump = !!p.jump;
  out.jab = !!p.jab;
  out.special = !!p.special;
  if (out.jab || out.special) me._aiPlan = {};
  return out;
}

// ---------- drawing: fighters ----------
function drawFighter(f) {
  const d = f.def;
  const x = f.x, y = f.y;
  const dir = f.facing;
  const bob = f.state === "walk" ? Math.sin(f.walkPhase) * 2 : 0;
  const ko = f.state === "ko";
  const win = f.state === "win";

  ctx.save();
  ctx.translate(x, y);
  if (ko) {
    ctx.rotate(dir * 1.35);
    ctx.globalAlpha = 0.85;
  }

  // Shadow.
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.beginPath();
  ctx.ellipse(0, 2, 30, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  const flash = f.flash > 0;
  const body = flash ? "#ffffff" : d.color;
  const dark = flash ? "#dddddd" : d.dark;
  const accent = flash ? "#ffffff" : d.accent;

  const legSwing = f.state === "walk" ? Math.sin(f.walkPhase) * 10 : 0;
  const crouch = f.state === "block" ? 8 : 0;
  const hipY = -46 + crouch + bob;

  // Legs.
  ctx.strokeStyle = dark;
  ctx.lineWidth = 9;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, hipY);
  ctx.lineTo(-8 + legSwing, -2);
  ctx.moveTo(0, hipY);
  ctx.lineTo(8 - legSwing, -2);
  ctx.stroke();
  // Boots.
  ctx.fillStyle = "#14141f";
  ctx.fillRect(-14 + legSwing, -6, 13, 6);
  ctx.fillRect(2 - legSwing, -6, 13, 6);

  // Torso.
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(-16, hipY - 34, 32, 36, 7);
  ctx.fill();
  // Belt + emblem.
  ctx.fillStyle = accent;
  ctx.fillRect(-16, hipY - 6, 32, 5);
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.arc(0, hipY - 20, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(0, hipY - 20, 3, 0, Math.PI * 2);
  ctx.fill();

  // Head.
  const headY = hipY - 44;
  ctx.fillStyle = "#f2c89b";
  ctx.beginPath();
  ctx.arc(0, headY, 12, 0, Math.PI * 2);
  ctx.fill();
  // Eyes (angry, facing direction).
  ctx.fillStyle = "#14141f";
  ctx.fillRect(dir * 3 - 2, headY - 2, 5, 3);
  ctx.fillRect(dir * 8 - 2, headY - 2, 5, 3);

  // Hair / helmet per fighter.
  if (d.draw === "volt") {
    ctx.fillStyle = "#ffe14d";
    ctx.beginPath();
    ctx.moveTo(-12, headY - 6);
    ctx.lineTo(-16, headY - 20); ctx.lineTo(-7, headY - 12);
    ctx.lineTo(-2, headY - 22); ctx.lineTo(4, headY - 12);
    ctx.lineTo(11, headY - 20); ctx.lineTo(12, headY - 6);
    ctx.closePath(); ctx.fill();
  } else if (d.draw === "ember") {
    ctx.fillStyle = "#ff5a1a";
    ctx.beginPath();
    ctx.arc(0, headY - 4, 12, Math.PI, 0);
    ctx.quadraticCurveTo(10, headY - 24, 0, headY - 20);
    ctx.quadraticCurveTo(-10, headY - 24, -12, headY - 4);
    ctx.closePath(); ctx.fill();
    // Scarf.
    ctx.strokeStyle = "#ffd23f";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-10, headY + 8);
    ctx.quadraticCurveTo(-dir * 18, headY + 12, -dir * 24, headY + 4);
    ctx.stroke();
  } else {
    // Iron: flat-top + shoulder pads.
    ctx.fillStyle = "#3c4a66";
    ctx.fillRect(-12, headY - 16, 24, 8);
    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.arc(-16, hipY - 28, 8, 0, Math.PI * 2);
    ctx.arc(16, hipY - 28, 8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Arms.
  const jabbing = f.state === "jab" && f.stateT < f.def.jabSpeed;
  const specialing = f.state === "special";
  ctx.strokeStyle = body;
  ctx.lineWidth = 8;
  if (win) {
    // Victory: one arm raised.
    ctx.beginPath();
    ctx.moveTo(0, hipY - 28);
    ctx.lineTo(dir * 6, hipY - 52);
    ctx.moveTo(0, hipY - 28);
    ctx.lineTo(-dir * 12, hipY - 14);
    ctx.stroke();
  } else if (f.state === "block") {
    // Guard up.
    ctx.beginPath();
    ctx.moveTo(0, hipY - 28);
    ctx.lineTo(dir * 16, hipY - 40);
    ctx.moveTo(0, hipY - 28);
    ctx.lineTo(dir * 14, hipY - 20);
    ctx.stroke();
  } else if (jabbing) {
    const reach = 14 + Math.sin((f.stateT / f.def.jabSpeed) * Math.PI) * 26;
    ctx.beginPath();
    ctx.moveTo(0, hipY - 28);
    ctx.lineTo(dir * reach, hipY - 30);
    ctx.moveTo(0, hipY - 28);
    ctx.lineTo(-dir * 10, hipY - 16);
    ctx.stroke();
    // Fist.
    ctx.fillStyle = flash ? "#fff" : "#f2c89b";
    ctx.beginPath();
    ctx.arc(dir * reach, hipY - 30, 6, 0, Math.PI * 2);
    ctx.fill();
  } else if (specialing) {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(0, hipY - 28);
    ctx.lineTo(dir * 26, hipY - 34);
    ctx.moveTo(0, hipY - 28);
    ctx.lineTo(-dir * 12, hipY - 14);
    ctx.stroke();
    // Glow orb in hand.
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(dir * 28, hipY - 34, 7 + Math.sin(f.stateT) * 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const swing = f.state === "walk" ? Math.sin(f.walkPhase) * 6 : 0;
    ctx.beginPath();
    ctx.moveTo(0, hipY - 28);
    ctx.lineTo(dir * 12, hipY - 14 + swing);
    ctx.moveTo(0, hipY - 28);
    ctx.lineTo(-dir * 10, hipY - 16 - swing);
    ctx.stroke();
  }

  // Special charge glow.
  if (f.specialFx > 0) {
    ctx.globalAlpha = clamp(f.specialFx / 12, 0, 1) * 0.7;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, hipY - 22, 34 + (12 - f.specialFx), 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.restore();

  // Name tag (skipped for decorative demo fighters).
  if (!f.hideTag) {
    ctx.save();
    ctx.font = "bold 11px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = f.player === 0 ? "#7dd8ff" : "#ff9ecf";
    ctx.fillText(f.name, x, y - 108);
    ctx.restore();
  }
}

// ---------- drawing: stage ----------
function drawStage(camX, t) {
  // Dusk sky.
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#1b1035");
  sky.addColorStop(0.45, "#4a1e5c");
  sky.addColorStop(0.75, "#a83a5e");
  sky.addColorStop(1, "#1b1035");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Sun.
  ctx.fillStyle = "#ffb347";
  ctx.beginPath();
  ctx.arc(760, 150, 42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,179,71,0.25)";
  ctx.beginPath();
  ctx.arc(760, 150, 62, 0, Math.PI * 2);
  ctx.fill();

  drawSkyline(camX * 0.25, 330, "#2a1a4a", 90, 42, 1);
  drawSkyline(camX * 0.55, 380, "#1c1038", 70, 60, 2);

  // Neon signs on the near skyline.
  ctx.font = "bold 13px 'Segoe UI', sans-serif";
  ctx.textAlign = "left";
  const signs = [
    { x: 120, c: "#00e5ff", s: "NEON" },
    { x: 420, c: "#ff2a6d", s: "CLASH" },
    { x: 700, c: "#ffe14d", s: "ARENA" },
  ];
  for (const sg of signs) {
    const sx = ((sg.x - camX * 0.55) % (W + 240) + W + 240) % (W + 240) - 120;
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = sg.c;
    ctx.fillText(sg.s, sx, 312 + Math.sin(t * 0.05 + sg.x) * 2);
  }
  ctx.globalAlpha = 1;

  // Ground.
  const g = ctx.createLinearGradient(0, GROUND_Y, 0, H);
  g.addColorStop(0, "#241a3d");
  g.addColorStop(1, "#0d0a1a");
  ctx.fillStyle = g;
  ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
  // Neon floor strip.
  ctx.fillStyle = "#ff2a6d";
  ctx.fillRect(0, GROUND_Y, W, 3);
  ctx.fillStyle = "rgba(255,42,109,0.25)";
  ctx.fillRect(0, GROUND_Y + 3, W, 8);
  // Floor reflections.
  ctx.fillStyle = "rgba(0,229,255,0.08)";
  ctx.fillRect(0, GROUND_Y + 24, W, 2);

  // Floating embers.
  for (let i = 0; i < 14; i++) {
    const ex = (i * 137 + t * 12) % (W + 40) - 20;
    const ey = GROUND_Y - 20 - ((i * 53 + t * 20) % 220);
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = i % 2 ? "#ff7a1a" : "#ffe14d";
    ctx.fillRect(ex, ey, 3, 3);
  }
  ctx.globalAlpha = 1;
}

function drawSkyline(off, baseY, color, wMin, hMax, seed) {
  ctx.fillStyle = color;
  const step = 46;
  for (let i = -1; i < W / step + 2; i++) {
    const bx = i * step - (off % step);
    const h = 40 + ((i * 37 + seed * 91) % hMax);
    ctx.fillRect(bx, baseY - h, step - 8, h + 60);
    // Windows.
    ctx.fillStyle = "rgba(255,220,120,0.5)";
    for (let wy = baseY - h + 8; wy < baseY - 8; wy += 14) {
      if ((i * 7 + wy) % 3 === 0) ctx.fillRect(bx + 8, wy, 5, 7);
    }
    ctx.fillStyle = color;
  }
}

// ---------- drawing: HUD ----------
function drawHealthBar(x, y, w, hp, color, flip, label, trailing) {
  ctx.save();
  // Frame.
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fillRect(x - 3, y - 3, w + 6, 22);
  // Trailing damage (white) then red missing then hp.
  ctx.fillStyle = "#3a0d1e";
  ctx.fillRect(x, y, w, 16);
  const tw = w * clamp(trailing / 100, 0, 1);
  const hw = w * clamp(hp / 100, 0, 1);
  ctx.fillStyle = "#ffffff";
  if (flip) ctx.fillRect(x + w - tw, y, tw, 16);
  else ctx.fillRect(x, y, tw, 16);
  const grad = ctx.createLinearGradient(x, y, x + w, y);
  if (flip) { grad.addColorStop(0, color); grad.addColorStop(1, "#ff5a5a"); }
  else { grad.addColorStop(0, "#ff5a5a"); grad.addColorStop(1, color); }
  ctx.fillStyle = grad;
  if (flip) ctx.fillRect(x + w - hw, y, hw, 16);
  else ctx.fillRect(x, y, hw, 16);
  // Name.
  ctx.font = "bold 13px 'Segoe UI', sans-serif";
  ctx.textAlign = flip ? "right" : "left";
  ctx.fillStyle = "#e8e8ff";
  ctx.fillText(label, flip ? x + w : x, y + 34);
  ctx.restore();
}

function drawMeter(x, y, w, meter, color, flip, label) {
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fillRect(x - 2, y - 2, w + 4, 12);
  ctx.fillStyle = "#101024";
  ctx.fillRect(x, y, w, 8);
  const mw = w * clamp(meter / 100, 0, 1);
  const ready = meter >= 50;
  ctx.fillStyle = ready ? color : "#5a5a8a";
  if (flip) ctx.fillRect(x + w - mw, y, mw, 8);
  else ctx.fillRect(x, y, mw, 8);
  if (ready) {
    ctx.globalAlpha = 0.6 + Math.sin(Game.frame * 0.2) * 0.4;
    ctx.font = "bold 10px 'Segoe UI', sans-serif";
    ctx.textAlign = flip ? "right" : "left";
    ctx.fillStyle = color;
    ctx.fillText("SPECIAL READY", flip ? x + w : x, y + 22);
    ctx.globalAlpha = 1;
  }
  ctx.font = "bold 10px 'Segoe UI', sans-serif";
  ctx.textAlign = flip ? "right" : "left";
  ctx.fillStyle = "#8b8bb0";
  ctx.fillText(label, flip ? x + w : x, y - 6);
  ctx.restore();
}

function drawRoundPips(x, y, wins, flip) {
  for (let i = 0; i < ROUNDS_TO_WIN; i++) {
    const px = flip ? x - i * 18 : x + i * 18;
    ctx.beginPath();
    ctx.arc(px, y, 6, 0, Math.PI * 2);
    ctx.fillStyle = i < wins ? "#ffd23f" : "rgba(255,255,255,0.18)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.4)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

// ---------- Game ----------
const Game = {
  state: "title",
  prevState: "title",
  mode: "2p",
  frame: 0,
  fighters: [null, null],
  wins: [0, 0],
  round: 1,
  timerFrames: ROUND_TIME * 60,
  introT: 0,
  roundEndT: 0,
  matchEndT: 0,
  hitStop: 0,
  shake: 0,
  slowmo: 0,
  camX: 0,
  banner: "",
  bannerT: 0,
  sel: [0, 1],
  confirmed: [false, false],
  cpuPickT: 0,
  roundWinner: -1,
  matchWinner: -1,
  drawRound: false,

  startSelect(mode) {
    this.mode = mode;
    this.state = "select";
    this.sel = [0, 1];
    this.confirmed = [false, false];
    this.cpuPickT = 0;
    AudioSys.ensure();
    AudioSys.select();
  },

  beginMatch() {
    const d1 = FIGHTERS[this.sel[0]];
    const d2 = FIGHTERS[this.sel[1]];
    this.fighters = [
      new Fighter(d1, 380, 1, 0),
      new Fighter(d2, 580, -1, 1),
    ];
    this.wins = [0, 0];
    this.round = 1;
    this.startRound();
  },

  startRound() {
    this.fighters[0].reset(380, 1);
    this.fighters[1].reset(580, -1);
    projectiles.length = 0;
    particles.length = 0;
    floaters.length = 0;
    this.timerFrames = ROUND_TIME * 60;
    this.state = "intro";
    this.introT = 0;
    this.roundWinner = -1;
    this.drawRound = false;
    this.banner = "ROUND " + this.round;
    this.bannerT = 0;
  },

  endRound(winner, how) {
    this.roundWinner = winner;
    this.state = "roundEnd";
    this.roundEndT = 0;
    this.slowmo = 70;
    this.banner = how === "ko" ? "K.O." : "TIME UP";
    this.bannerT = 0;
    AudioSys.ko();
    Game.shake = 14;
    if (winner >= 0) {
      this.wins[winner]++;
      this.fighters[winner].state = "win";
      this.fighters[winner].stateT = 0;
      this.fighters[1 - winner].state = "ko";
      this.fighters[1 - winner].stateT = 0;
    }
  },

  endMatch() {
    this.state = "matchEnd";
    this.matchEndT = 0;
    this.matchWinner = this.wins[0] >= ROUNDS_TO_WIN ? 0 : 1;
  },

  rematch() {
    this.wins = [0, 0];
    this.round = 1;
    this.startRound();
  },

  toTitle() {
    this.state = "title";
    this.fighters = [null, null];
  },

  update() {
    this.frame++;
    if (this.bannerT < 999) this.bannerT++;
    if (this.shake > 0) this.shake *= 0.88;
    if (this.slowmo > 0) this.slowmo--;

    // Hit-stop freezes the world briefly.
    if (this.hitStop > 0) {
      this.hitStop--;
      return;
    }

    switch (this.state) {
      case "title": {
        if (consumePress("Digit1") || consumePress("Numpad1")) this.startSelect("cpu");
        else if (consumePress("Digit2") || consumePress("Numpad2")) this.startSelect("2p");
        else if (consumePress("Enter")) this.startSelect("2p");
        break;
      }
      case "select": {
        // P1 cursor.
        if (!this.confirmed[0]) {
          if (consumePress("KeyA")) { this.sel[0] = (this.sel[0] + 2) % 3; AudioSys.select(); }
          if (consumePress("KeyD")) { this.sel[0] = (this.sel[0] + 1) % 3; AudioSys.select(); }
          if (consumePress("KeyF")) { this.confirmed[0] = true; AudioSys.select(); }
        }
        // P2 cursor (human only in 2p mode).
        if (this.mode === "2p" && !this.confirmed[1]) {
          if (consumePress("ArrowLeft")) { this.sel[1] = (this.sel[1] + 2) % 3; AudioSys.select(); }
          if (consumePress("ArrowRight")) { this.sel[1] = (this.sel[1] + 1) % 3; AudioSys.select(); }
          if (consumePress("KeyK")) { this.confirmed[1] = true; AudioSys.select(); }
        }
        if (consumePress("Escape")) { this.toTitle(); break; }
        // CPU picks after P1 locks in.
        if (this.mode === "cpu" && this.confirmed[0] && !this.confirmed[1]) {
          this.cpuPickT++;
          if (this.cpuPickT > 45) {
            this.sel[1] = randInt(0, 2);
            this.confirmed[1] = true;
            AudioSys.select();
          }
        }
        if (this.confirmed[0] && this.confirmed[1]) this.beginMatch();
        break;
      }
      case "intro": {
        this.introT++;
        if (this.introT === 55) { this.banner = "FIGHT!"; this.bannerT = 0; AudioSys.bell(); }
        if (this.introT >= 90) { this.state = "fight"; this.banner = ""; }
        break;
      }
      case "fight": {
        if (consumePress("KeyP")) { this.prevState = "fight"; this.state = "paused"; break; }
        const [a, b] = this.fighters;
        a.update(b);
        b.update(a);
        this.separate(a, b);
        this.updateProjectiles();
        // Volt dash hitbox.
        for (const f of this.fighters) {
          if (f.dashHit && !f.dashHit.done && f.state === "special") {
            const o = f === a ? b : a;
            if (Math.abs(o.x - f.x) < 52 && Math.abs(o.y - f.y) < 120 && o.state !== "ko") {
              f.dashHit.done = true;
              const dealt = o.takeHit(f.dashHit.dmg, f.x, { heavy: true, color: f.def.accent });
              if (dealt > 0) { f.meter = Math.min(100, f.meter + 9); this.hitStop = 8; this.shake = 9; AudioSys.punch(); }
            }
          }
          if (f.state !== "special") f.dashHit = null;
        }
        // Timer.
        this.timerFrames--;
        if (this.timerFrames <= 0) {
          this.timerFrames = 0;
          if (a.hp === b.hp) {
            this.drawRound = true;
            this.endRound(-1, "time");
          } else {
            this.endRound(a.hp > b.hp ? 0 : 1, "time");
          }
          break;
        }
        // KO check.
        if (a.hp <= 0 || b.hp <= 0) {
          const w = a.hp <= 0 && b.hp <= 0 ? (a.hp === b.hp ? -1 : (a.hp > b.hp ? 0 : 1)) : (a.hp <= 0 ? 1 : 0);
          if (w === -1) { this.drawRound = true; this.endRound(-1, "ko"); }
          else this.endRound(w, "ko");
        }
        break;
      }
      case "roundEnd": {
        this.roundEndT++;
        // Particles keep animating during slow-mo.
        this.updateParticles();
        if (this.roundEndT > 130) {
          if (this.drawRound) { this.startRound(); break; }
          if (this.wins[this.roundWinner] >= ROUNDS_TO_WIN) this.endMatch();
          else { this.round++; this.startRound(); }
        }
        break;
      }
      case "matchEnd": {
        this.matchEndT++;
        this.updateParticles();
        if (consumePress("KeyR")) this.rematch();
        else if (consumePress("KeyT") || consumePress("Escape")) this.toTitle();
        break;
      }
      case "paused": {
        if (consumePress("KeyP") || consumePress("Escape")) this.state = this.prevState;
        break;
      }
    }

    this.updateParticles();
    this.updateFloaters();
    // Camera follows the midpoint gently.
    if (this.fighters[0] && this.fighters[1]) {
      const mid = (this.fighters[0].x + this.fighters[1].x) / 2;
      this.camX = lerp(this.camX, clamp(mid - W / 2, -60, 60), 0.06);
    }
  },

  separate(a, b) {
    const dx = b.x - a.x;
    const min = 44;
    if (Math.abs(dx) < min && Math.abs(a.y - b.y) < 80) {
      const push = (min - Math.abs(dx)) / 2;
      const s = dx >= 0 ? 1 : -1;
      a.x = clamp(a.x - push * s, 44, W - 44);
      b.x = clamp(b.x + push * s, 44, W - 44);
    }
  },

  updateProjectiles() {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.x += p.vx;
      p.life--;
      if (p.kind === "fire") {
        particles.push({ x: p.x + rand(-6, 6), y: p.y + rand(-6, 6), vx: rand(-1, 1), vy: rand(-2, 0), life: 12, maxLife: 12, size: rand(2, 4), color: "#ff7a1a" });
      } else {
        particles.push({ x: p.x, y: p.y + rand(-4, 4), vx: 0, vy: rand(-1, 1), life: 10, maxLife: 10, size: rand(2, 5), color: "#cfe6ff" });
      }
      let hit = false;
      for (const f of this.fighters) {
        if (f.player === p.from || f.state === "ko") continue;
        if (Math.abs(f.x - p.x) < 30 + p.r && Math.abs((f.y - 50) - p.y) < 70) {
          const dealt = f.takeHit(p.dmg, p.x, { heavy: true, color: p.color });
          if (dealt > 0) {
            const att = this.fighters[p.from];
            att.meter = Math.min(100, att.meter + 9);
            this.hitStop = 8;
            this.shake = 9;
            AudioSys.punch();
          }
          hit = true;
          break;
        }
      }
      if (hit || p.life <= 0 || p.x < -30 || p.x > W + 30) projectiles.splice(i, 1);
    }
  },

  updateParticles() {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx; p.y += p.vy; p.vy += 0.12; p.life--;
      if (p.life <= 0) particles.splice(i, 1);
    }
  },

  updateFloaters() {
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      f.y -= 1.2; f.life--;
      if (f.life <= 0) floaters.splice(i, 1);
    }
  },
};

// ---------- rendering ----------
function drawProjectiles() {
  for (const p of projectiles) {
    ctx.save();
    if (p.kind === "fire") {
      ctx.fillStyle = "#ff7a1a";
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffd23f";
      ctx.beginPath();
      ctx.arc(p.x - Math.sign(p.vx) * 4, p.y, p.r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = "#cfe6ff";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(p.x - Math.sign(p.vx) * 22, p.y);
      ctx.lineTo(p.x, p.y - 8);
      ctx.lineTo(p.x + Math.sign(p.vx) * 6, p.y);
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(p.x, p.y - 4, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawParticles() {
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function drawFloaters() {
  for (const f of floaters) {
    ctx.globalAlpha = clamp(f.life / 30, 0, 1);
    ctx.font = (f.big ? "bold 26px" : "bold 16px") + " 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(0,0,0,0.7)";
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
}

function drawBanner(text, sub) {
  const t = Game.bannerT;
  const scale = t < 12 ? 0.6 + (t / 12) * 0.4 : 1;
  ctx.save();
  ctx.translate(W / 2, 190);
  ctx.scale(scale, scale);
  ctx.globalAlpha = t < 8 ? t / 8 : 1;
  ctx.font = "bold 72px 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.lineWidth = 10;
  ctx.strokeStyle = "rgba(0,0,0,0.8)";
  ctx.strokeText(text, 0, 0);
  const grad = ctx.createLinearGradient(0, -50, 0, 10);
  grad.addColorStop(0, "#ffe14d");
  grad.addColorStop(0.5, "#ff2a6d");
  grad.addColorStop(1, "#00e5ff");
  ctx.fillStyle = grad;
  ctx.fillText(text, 0, 0);
  if (sub) {
    ctx.font = "bold 20px 'Segoe UI', sans-serif";
    ctx.fillStyle = "#e8e8ff";
    ctx.fillText(sub, 0, 40);
  }
  ctx.restore();
}

function drawTitle() {
  drawStage(0, Game.frame);
  // Two fighters posing on the flanks, clear of the center text.
  const demo = [
    new Fighter(FIGHTERS[0], 150, 1, 0),
    new Fighter(FIGHTERS[2], 810, -1, 1),
  ];
  for (const f of demo) { f.state = "idle"; f.hideTag = true; drawFighter(f); }

  ctx.save();
  ctx.textAlign = "center";
  // Logo.
  ctx.font = "bold 84px 'Segoe UI', sans-serif";
  ctx.lineWidth = 12;
  ctx.strokeStyle = "rgba(0,0,0,0.85)";
  ctx.strokeText("NEON CLASH", W / 2, 130);
  const grad = ctx.createLinearGradient(0, 60, 0, 130);
  grad.addColorStop(0, "#00e5ff");
  grad.addColorStop(0.5, "#ff2a6d");
  grad.addColorStop(1, "#ffe14d");
  ctx.fillStyle = grad;
  ctx.fillText("NEON CLASH", W / 2, 130);
  ctx.font = "bold 18px 'Segoe UI', sans-serif";
  ctx.fillStyle = "#e8e8ff";
  ctx.fillText("T W O - P L A Y E R   F I G H T I N G", W / 2, 162);

  // Mode options.
  const blink = Math.sin(Game.frame * 0.08) > -0.2;
  ctx.font = "bold 24px 'Segoe UI', sans-serif";
  ctx.fillStyle = blink ? "#ffffff" : "#8b8bb0";
  ctx.fillText("PRESS  1 — VS CPU      2 — TWO PLAYERS", W / 2, 300);
  ctx.font = "16px 'Segoe UI', sans-serif";
  ctx.fillStyle = "#b9b9d9";
  ctx.fillText("Best of 3 rounds  ·  60 seconds  ·  First to 2 round wins", W / 2, 332);

  // Controls panel.
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(180, 360, 600, 130);
  ctx.strokeStyle = "#2a2a4a";
  ctx.lineWidth = 1;
  ctx.strokeRect(180, 360, 600, 130);
  ctx.font = "bold 15px 'Segoe UI', sans-serif";
  ctx.fillStyle = "#7dd8ff";
  ctx.fillText("PLAYER 1", 300, 390);
  ctx.fillStyle = "#ff9ecf";
  ctx.fillText("PLAYER 2", 660, 390);
  ctx.font = "14px 'Segoe UI', sans-serif";
  ctx.fillStyle = "#e8e8ff";
  ctx.fillText("WASD — move / jump / block", 300, 416);
  ctx.fillText("F — punch    G — special", 300, 440);
  ctx.fillText("Arrows — move / jump / block", 660, 416);
  ctx.fillText("K — punch    L — special", 660, 440);
  ctx.fillStyle = "#8b8bb0";
  ctx.font = "13px 'Segoe UI', sans-serif";
  ctx.fillText("P — pause      R — rematch      Block by holding Down / S", W / 2, 474);
  ctx.restore();
}

function drawSelect() {
  drawStage(0, Game.frame);
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "bold 40px 'Segoe UI', sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.lineWidth = 8;
  ctx.strokeStyle = "rgba(0,0,0,0.8)";
  ctx.strokeText("CHOOSE YOUR FIGHTER", W / 2, 64);
  ctx.fillText("CHOOSE YOUR FIGHTER", W / 2, 64);

  const cardW = 260, cardH = 380, gap = 30;
  const x0 = (W - (cardW * 3 + gap * 2)) / 2;
  for (let i = 0; i < 3; i++) {
    const d = FIGHTERS[i];
    const cx = x0 + i * (cardW + gap);
    const cy = 90;
    // Card.
    ctx.fillStyle = "rgba(8,8,24,0.94)";
    ctx.fillRect(cx, cy, cardW, cardH);
    ctx.strokeStyle = d.color;
    ctx.lineWidth = 2;
    ctx.strokeRect(cx, cy, cardW, cardH);
    // Fighter preview, feet at cy+210 so it clears the text below.
    const demo = new Fighter(d, cx + cardW / 2, 1, 0);
    demo.state = "idle";
    demo.hideTag = true;
    demo.y = cy + 210;
    ctx.save();
    ctx.translate(0, 0);
    drawFighter(demo);
    ctx.restore();
    // Name + title.
    ctx.font = "bold 26px 'Segoe UI', sans-serif";
    ctx.fillStyle = d.color;
    ctx.fillText(d.name, cx + cardW / 2, cy + 250);
    ctx.font = "italic 14px 'Segoe UI', sans-serif";
    ctx.fillStyle = "#b9b9d9";
    ctx.fillText(d.title, cx + cardW / 2, cy + 274);
    // Stat bars.
    const stats = [
      { label: "SPD", v: d.speed / 3.6 },
      { label: "PWR", v: d.jabDmg / 10 },
    ];
    stats.forEach((s, si) => {
      const by = cy + 296 + si * 22;
      ctx.font = "bold 11px 'Segoe UI', sans-serif";
      ctx.textAlign = "left";
      ctx.fillStyle = "#8b8bb0";
      ctx.fillText(s.label, cx + 18, by);
      ctx.fillStyle = "#1c1c38";
      ctx.fillRect(cx + 58, by - 9, 150, 9);
      ctx.fillStyle = d.accent;
      ctx.fillRect(cx + 58, by - 9, 150 * s.v, 9);
    });
    // Special.
    ctx.font = "bold 13px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = d.accent;
    ctx.fillText("★ " + d.specialName, cx + cardW / 2, cy + 356);
    // Cursors.
    for (let p = 0; p < 2; p++) {
      if (Game.sel[p] !== i) continue;
      const col = p === 0 ? "#7dd8ff" : "#ff9ecf";
      ctx.strokeStyle = col;
      ctx.lineWidth = Game.confirmed[p] ? 5 : 3;
      ctx.setLineDash(Game.confirmed[p] ? [] : [8, 6]);
      ctx.strokeRect(cx - 6, cy - 6, cardW + 12, cardH + 12);
      ctx.setLineDash([]);
      ctx.font = "bold 14px 'Segoe UI', sans-serif";
      ctx.fillStyle = col;
      ctx.fillText(p === 0 ? "P1" : (Game.mode === "cpu" ? "CPU" : "P2"), cx + cardW / 2, cy - 14);
      if (Game.confirmed[p]) {
        ctx.fillStyle = "rgba(0,0,0,0.45)";
        ctx.fillRect(cx, cy, cardW, cardH);
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 24px 'Segoe UI', sans-serif";
        ctx.fillText("LOCKED", cx + cardW / 2, cy + cardH / 2);
      }
    }
  }
  ctx.font = "15px 'Segoe UI', sans-serif";
  ctx.fillStyle = "#b9b9d9";
  const hint = Game.mode === "cpu"
    ? "P1: A / D to pick, F to lock in — the CPU picks after you"
    : "P1: A / D to pick, F to lock in      P2: ← / → to pick, K to lock in";
  ctx.fillText(hint, W / 2, 505);
  ctx.fillStyle = "#8b8bb0";
  ctx.font = "13px 'Segoe UI', sans-serif";
  ctx.fillText("ESC — back to title", W / 2, 528);
  ctx.restore();
}

function drawFight() {
  const [a, b] = Game.fighters;
  const shX = Game.shake > 0.3 ? rand(-Game.shake, Game.shake) : 0;
  const shY = Game.shake > 0.3 ? rand(-Game.shake, Game.shake) : 0;
  ctx.save();
  ctx.translate(-Game.camX * 0.4 + shX, shY);
  drawStage(Game.camX, Game.frame);
  drawProjectiles();
  if (a) drawFighter(a);
  if (b) drawFighter(b);
  drawParticles();
  drawFloaters();
  ctx.restore();

  // HUD.
  ctx.save();
  drawHealthBar(30, 22, 380, a.hp, "#00e5ff", false, "P1 · " + a.name, a._trail ?? a.hp);
  drawHealthBar(W - 410, 22, 380, b.hp, "#ff2a6d", true, "P2 · " + b.name, b._trail ?? b.hp);
  drawRoundPips(30, 66, Game.wins[0], false);
  drawRoundPips(W - 30, 66, Game.wins[1], true);
  // Timer.
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.beginPath();
  ctx.arc(W / 2, 34, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffd23f";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = "bold 26px 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(String(Math.ceil(Game.timerFrames / 60)), W / 2, 43);
  ctx.font = "bold 11px 'Segoe UI', sans-serif";
  ctx.fillStyle = "#8b8bb0";
  ctx.fillText("ROUND " + Game.round, W / 2, 78);
  // Meters.
  drawMeter(30, H - 44, 220, a.meter, "#00e5ff", false, "P1 SUPER  (G)");
  drawMeter(W - 250, H - 44, 220, b.meter, "#ff2a6d", true, "P2 SUPER  (L)");
  ctx.font = "12px 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = "#8b8bb0";
  ctx.fillText("P1: WASD + F punch + G special      P2: Arrows + K punch + L special      P pause", W / 2, H - 12);
  ctx.restore();

  // Banners.
  if (Game.state === "intro" && Game.banner) drawBanner(Game.banner, Game.introT < 55 ? "Best of 3 — first to 2 rounds" : "");
  if (Game.state === "fight" && Game.banner && Game.bannerT < 40) drawBanner(Game.banner, "");
  if (Game.state === "roundEnd") {
    drawBanner(Game.banner, Game.drawRound
      ? "Draw — round replayed"
      : (Game.roundWinner >= 0 ? Game.fighters[Game.roundWinner].name + " takes round " + Game.round : ""));
  }
  if (Game.state === "matchEnd") {
    const w = Game.fighters[Game.matchWinner];
    drawBanner(w.name + " WINS!", "R — rematch      T — title screen");
  }
  if (Game.state === "paused") {
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(0, 0, W, H);
    ctx.font = "bold 56px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("PAUSED", W / 2, H / 2 - 10);
    ctx.font = "18px 'Segoe UI', sans-serif";
    ctx.fillStyle = "#b9b9d9";
    ctx.fillText("Press P to resume", W / 2, H / 2 + 30);
    ctx.restore();
  }
}

function render() {
  ctx.clearRect(0, 0, W, H);
  switch (Game.state) {
    case "title": drawTitle(); break;
    case "select": drawSelect(); break;
    default: drawFight(); break;
  }
}

// ---------- main loop ----------
let lastT = 0;
let acc = 0;
function loop(t) {
  requestAnimationFrame(loop);
  if (!lastT) lastT = t;
  let dt = Math.min(100, t - lastT);
  lastT = t;
  acc += dt;
  let steps = 0;
  while (acc >= 1000 / 60 && steps < 3) {
    Game.update();
    acc -= 1000 / 60;
    steps++;
  }
  // Smooth trailing health bars toward real HP.
  for (const f of Game.fighters) {
    if (!f) continue;
    f._trail = f._trail === undefined ? f.hp : lerp(f._trail, f.hp, 0.06);
    if (Math.abs(f._trail - f.hp) < 0.4) f._trail = f.hp;
  }
  render();
}

// ---------- input listeners ----------
window.addEventListener("keydown", (e) => {
  if (GAME_KEYS.has(e.code)) e.preventDefault();
  if (!e.repeat) {
    keys[e.code] = true;
    pressed[e.code] = true;
    AudioSys.ensure();
  }
});
window.addEventListener("keyup", (e) => { keys[e.code] = false; });
window.addEventListener("mousedown", () => AudioSys.ensure());
window.addEventListener("blur", () => {
  for (const k in keys) keys[k] = false;
});

// Playtest hook: lets automated tests read the live game state.
window.NEON_CLASH = { Game, FIGHTERS };

requestAnimationFrame(loop);
