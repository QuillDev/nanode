import { gestures, lengths, clipSeconds } from "./clips.mjs";
import * as T from "three";
const { PI, sin, cos, max, min, abs, sqrt } = Math,
  D = PI / 180,
  tau = 2 * PI;
function smooth(t) {
  t = min(1, max(0, t));
  return t * t * (3 - 2 * t);
}
const ramp = (x, a, b) => smooth((x - a) / (b - a));
const vec = (...a) => new T.Vector3(...a),
  quat = (...a) => new T.Quaternion().setFromEuler(new T.Euler(...a)),
  Y = vec(0, 1, 0),
  X = vec(1, 0, 0),
  Z = vec(0, 0, 1),
  rot = (axis, a) => new T.Quaternion().setFromAxisAngle(axis, a);
// A planted shoe rolls from heel to toe. Use the low points on the sole
// as pivots so the ankle can rise without lifting the whole foot.
function sole(pitch) {
  const c = cos(pitch),
    s = sin(pitch);
  const height = max(
    0.1126 * c - 0.069 * s,
    0.1126 * c + 0.11 * s,
    0.111 * c + 0.128 * s,
    0.106 * c + 0.164 * s,
  );
  const roll = (pitch > 0 ? 0.162 : -0.069) * (1 - c) + 0.11 * s;
  return { height, roll };
}
function sneaker(phase, side, accent) {
  const end = 0.555,
    swing = (phase - end) / (1 - end),
    air = phase > end;
  const push = ramp(phase, 0.438, 0.65) - ramp(phase, 0.65, 0.835);
  const heel = 1 - ramp(phase, 0, 0.115) + ramp(phase, 0.805, 0.966);
  const pitch = (0.415 + 0.085 * accent) * push - 0.115 * heel;
  const { height, roll } = sole(pitch);
  const clearance = air ? (0.047 + 0.021 * accent) * sin(PI * swing) ** 2 : 0;
  const stride = 0.187 - (0.374 * phase) / end + (0.374 * ramp(swing, 0, 1)) / end;
  const foot = vec(
    side * (0.062 + 0.012 * ramp(phase, end, 0.718) * (1 - ramp(phase, 0.718, 0.97))),
    height + clearance,
    0.0933 + stride + roll,
  );
  return { foot, pitch, yaw: side * 0.046, knee: side * 0.036 };
}
function playfulWalk(t) {
  const cycle = t * 4,
    step = cycle * tau,
    beat = sin(step),
    bar = t * tau;
  // One quick look over, not a head turn on every stride.
  const look = ramp(t, 0.17, 0.3) - ramp(t, 0.383, 0.543);
  const accent = 0.5 + 0.5 * cos(bar - 1.8);
  const swing = cos(step - 0.16);
  const bounce = 0.5 - 0.5 * cos(2 * step - 0.65);
  const root = vec(
    0.031 * sin(step - 0.18),
    -0.035 + (0.025 + 0.0015 * accent) * bounce + 0.01 * cos(2 * step + 0.84) + 0.005 * cos(4 * step + 0.18),
    0,
  );
  return {
    root,
    step,
    beat,
    look,
    accent,
    glance: ramp(t, 0.144, 0.196) - ramp(t, 0.39, 0.457),
    targets: [sneaker(cycle % 1, 1, accent), sneaker((cycle + 0.5) % 1, -1, 1 - accent * 0.46)],
    yaw: -0.088 * swing,
    roll: 0.037 * sin(step - 0.18),
    lean: 0.046 + 0.022 * sin(2 * step - 0.75) - 0.026 * look,
    chestYaw: 0.165 * cos(step - 0.33) - 0.055 * look,
    seat: 0,
    dip: 0,
    w: true,
    turn: false,
    playful: true,
  };
}

function gesture(name, t) {
  const hold = (a, b, c, d) => ramp(t, a, b) - ramp(t, c, d);
  const swing = sin(t * tau),
    breath = cos(t * tau * 2);
  const a = {
    gesture: name,
    seat: 0,
    dip: 0,
    yaw: 0,
    roll: 0,
    lean: 0.027,
    chestYaw: 0,
    root: vec(0, -0.009, 0),
    targets: [],
    tilt: 0,
    nod: 0,
    look: 0,
    smile: 0.16,
    squeeze: 0,
    wink: 0,
    flare: 0,
    raise: 0,
    wave: 0,
  };
  let pivot = 0,
    kick = 0,
    push = 0,
    air = 0;
  const center = vec(-0.0032, 0, 0.1062);
  const ball = vec(0.073, 0, 0.2553);
  if (name === "twirl") {
    // Rotate the hips and both ankles around the ball of the planted left foot.
    const wind = hold(0.01, 0.139, 0.139, 0.243);
    const go = ramp(t, 0.185, 0.62);
    const follow = hold(0.51, 0.62, 0.62, 0.76);
    const settle = hold(0.589, 0.68, 0.68, 0.796);
    const balance = hold(0.109, 0.28, 0.565, 0.774);
    pivot = tau * go;
    push = 0.238 * hold(0.136, 0.277, 0.547, 0.689);
    kick = hold(0.163, 0.297, 0.537, 0.666);
    a.yaw = pivot - 0.123 * wind + 0.117 * follow;
    a.roll = 0.036 * balance - 0.026 * wind + 0.015 * swing;
    a.root.set(
      0.061 * balance - 0.019 * wind,
      -0.009 - 0.037 * wind + 0.024 * balance - 0.037 * settle,
      0.079 * balance,
    );
    a.root.add(center).sub(ball).applyAxisAngle(Y, pivot).add(ball).sub(center);
    a.lean += 0.056 * wind - 0.038 * balance + 0.082 * settle;
    a.chestYaw =
      -0.156 * wind + 0.214 * hold(0.14, 0.24, 0.305, 0.47) - 0.122 * hold(0.454, 0.625, 0.625, 0.79);
    a.look =
      0.286 * hold(0.094, 0.216, 0.26, 0.391) + 0.294 * hold(0.399, 0.502, 0.502, 0.621) - 0.123 * follow;
    a.nod = 0.063 * wind - 0.108 * balance + 0.053 * settle;
    a.tilt = 0.088 * wind - 0.066 * balance + 0.171 * hold(0.566, 0.708, 0.81, 1);
    a.flare = hold(0.152, 0.342, 0.487, 0.697);
    a.open = hold(0.131, 0.315, 0.573, 0.812);
    a.wind = wind;
    a.smile += 0.215 * hold(0.13, 0.28, 0.773, 0.973);
    a.squeeze = hold(0.539, 0.611, 0.669, 0.735);
  } else if (name === "hop") {
    const load = hold(0.046, 0.252, 0.252, 0.35);
    const land = hold(0.479, 0.559, 0.559, 0.748);
    const u = min(1, max(0, (t - 0.336) / 0.154));
    air = 0.115 * 4 * u * (1 - u);
    kick = 0.69 * sin(PI * u) ** 2;
    push = 0.31 * hold(0.263, 0.375, 0.46, 0.559);
    a.root.set(
      -0.013 * swing,
      -0.01 + air + 0.026 * sin(PI * u) - 0.089 * load - 0.076 * land,
      -0.044 * (load + land),
    );
    a.yaw = 0.038 * swing;
    a.lean += 0.162 * load + 0.144 * land - 0.069 * kick;
    a.chestYaw = -0.063 * swing;
    a.nod = 0.107 * load + 0.119 * land - 0.091 * kick;
    a.tilt = -0.148 * hold(0.19, 0.38, 0.531, 0.795) + 0.059 * hold(0.56, 0.74, 0.74, 0.98);
    a.open = hold(0.219, 0.41, 0.473, 0.693);
    a.wind = load;
    a.smile += 0.288 * hold(0.22, 0.375, 0.622, 0.94);
    a.squeeze = hold(0.291, 0.362, 0.492, 0.563);
  } else {
    const peace = name === "peace";
    const pose = hold(0.071, 0.347, 0.68, 0.966);
    const accent = hold(0.261, 0.413, 0.512, 0.697);
    a.raise = hold(0.084, 0.304, 0.714, 0.923);
    a.wave = peace ? 0 : sin((t - 0.301) * tau * 5.4) * hold(0.236, 0.34, 0.642, 0.769);
    a.root.set(
      -0.039 * pose + 0.008 * swing,
      -0.011 - 0.003 * breath - 0.019 * hold(0.03, 0.133, 0.133, 0.273) - 0.009 * accent,
      0.006 * pose,
    );
    a.yaw = -0.098 * pose;
    a.roll = -0.041 * pose;
    a.lean += (peace ? 0.119 : 0.048) * pose;
    a.chestYaw = (peace ? -0.171 : -0.082) * pose;
    a.look = -a.yaw - a.chestYaw + 0.023 * swing;
    a.nod = (peace ? 0.047 : -0.028) * pose + 0.046 * accent;
    a.tilt = (peace ? -0.156 : 0.161) * pose - 0.049 * accent + 0.026 * swing;
    a.smile += (peace ? 0.256 : 0.182) * pose;
    a.wink = peace ? hold(0.322, 0.39, 0.548, 0.619) : 0;
    push = (peace ? 0.325 : 0.155) * pose;
  }
  for (const side of [1, -1]) {
    const free = side < 0 ? kick : 0;
    const pitch = side > 0 || name === "hop" ? push + 0.4 * free : 0.59 * free;
    const { height, roll } = sole(pitch);
    const foot = vec(
      side * (name === "hop" ? 0.094 : 0.073) - 0.019 * free,
      height + air + 0.125 * free,
      0.0933 + roll - 0.269 * free,
    );
    foot.sub(ball).applyAxisAngle(Y, pivot).add(ball);
    a.targets.push({ foot, pitch, yaw: pivot, knee: pivot + side * (0.056 + 0.135 * free) });
  }
  return a;
}

function action(name, t) {
  if (gestures[name]) return gesture(name, t);
  if (name === "playful") return playfulWalk(t);
  const w = name === "walk",
    turn = name === "turn",
    bend = name === "bend",
    sit = name === "sit";
  const step = w ? 2 * t * tau : 0,
    beat = sin(step),
    weight = cos(step),
    hold = (a, b, c, d) => ramp(t, a, b) - ramp(t, c, d);
  const dip = bend ? hold(0.08, 0.41, 0.53, 0.9) : 0,
    seat = sit ? hold(0.075, 0.322, 0.64, 0.915) : 0;
  const pivot = turn ? hold(0.085, 0.425, 0.565, 0.915) : 0,
    heading = pivot * 1.35;
  const crouch = dip * 0.123 + seat * 0.243;
  const turnShift = turn
    ? -0.033 *
      (hold(0.025, 0.1, 0.175, 0.25) -
        hold(0.25, 0.325, 0.405, 0.48) -
        hold(0.505, 0.58, 0.655, 0.73) +
        hold(0.735, 0.81, 0.89, 0.965))
    : 0;
  const lift = w ? 0.009 * (1 - cos(2 * step)) : 0;
  const root = vec(
    w ? 0.031 * beat : turnShift,
    -crouch + lift - (w ? 0.022 : 0.004) - 0.006 * sin(PI * pivot),
    -0.318 * seat - 0.082 * dip,
  ).applyAxisAngle(Y, heading);
  if (turn) root.add(vec(0, 0, 0.054).applyAxisAngle(Y, heading)).sub(vec(0, 0, 0.054));
  const targets = [];
  for (let i = 0; i < 2; i++) {
    const sg = i ? -1 : 1,
      phase = (t * 2 + 0.5 * i) % 1,
      pass = ramp(phase, 0.54, 1),
      rise = w && phase > 0.54 ? sin((PI * (phase - 0.54)) / 0.46) ** 2 : 0;
    const stride = w ? 0.156 * (phase < 0.54 ? cos((phase * PI) / 0.54) : 2 * pass - 1) : 0;
    const travel = turn ? (i ? hold(0.265, 0.42, 0.575, 0.73) : hold(0.09, 0.245, 0.75, 0.905)) : 0;
    const foot = vec(
      (i ? -0.0608 : 0.0606) +
        sg * (0.004 + 0.012 * dip + (turn ? 0.019 + 0.028 * sin(PI * travel) ** 2 : 0)),
      0.1126 + rise * 0.064 + 0.083 * sin(PI * travel) ** 2,
      0.0933 + stride,
    );
    if (turn)
      foot
        .sub(vec(-0.0032, 0, 0.052))
        .applyAxisAngle(Y, travel * 1.35)
        .add(vec(-0.0032, 0, 0.052));
    targets.push({
      foot,
      yaw: travel * 1.35,
      knee: travel * 0.53 + heading * 0.61,
      pitch: w ? rise * (0.26 + 0.18 * sin((tau * (phase - 0.54)) / 0.46)) : 0,
    });
  }
  const chestYaw = turn ? 0.151 * sin(tau * t) : w ? 0.079 * weight : 0.045 * sin(tau * t);
  const lean = 0.018 + 0.44 * dip + seat * (0.078 + 0.21 * (1 - seat)) + 0.014 * sin(tau * t);
  const yaw = heading - (w ? 0.049 * weight : 0);
  return { root, targets, step, beat, yaw, lean, chestYaw, seat, dip, w, turn };
}
const world = (o) => o.getWorldPosition(vec());
function reach(top, knee, ankle, goal) {
  const a = world(top),
    b = knee.position,
    c = ankle.position,
    l = b.length(),
    m = c.length();
  const r = goal.foot.clone().sub(a),
    d = min(l + m - 0.00001, r.length());
  r.normalize();
  const along = (l * l + d * d - m * m) / (2 * d),
    out = sqrt(max(0, l * l - along * along)),
    guide = vec(0, 0, 1).applyAxisAngle(Y, goal.knee);
  guide.addScaledVector(r, -guide.dot(r)).normalize();
  const mid = r.clone().multiplyScalar(along).addScaledVector(guide, out);
  const q = rot(Y, goal.yaw);
  q.premultiply(
    new T.Quaternion().setFromUnitVectors(b.clone().normalize().applyQuaternion(q), mid.clone().normalize()),
  );
  top.quaternion.copy(top.parent.getWorldQuaternion(new T.Quaternion()).invert()).multiply(q);
  const q2 = rot(Y, goal.yaw);
  q2.premultiply(
    new T.Quaternion().setFromUnitVectors(
      c.clone().normalize().applyQuaternion(q2),
      r.multiplyScalar(d).sub(mid).normalize(),
    ),
  );
  knee.quaternion.copy(q.clone().invert()).multiply(q2);
  ankle.quaternion.copy(q2.invert()).multiply(rot(Y, goal.yaw)).multiply(rot(X, goal.pitch));
  const thigh = mid.applyQuaternion(top.parent.getWorldQuaternion(new T.Quaternion()).invert());
  return Math.atan2(thigh.z, -thigh.y);
}
// Keep the approved garment separate. Only the viewer's skinning is changed.
function suit(avatar) {
  avatar.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const g = o.geometry,
      { position: p, skinIndex: j, skinWeight: w } = g.attributes;
    const body = o.name === "BaseBody_1",
      shoe = o.name.startsWith("Canvas"),
      sock = o.name === "Opaque_tights",
      skirt = o.name === "Garnet_skirt";
    if (!body && !shoe && !sock && !skirt && o.name !== "Jersey") return;
    const bone = (n) => o.skeleton.bones.findIndex((b) => b.name === n),
      hip = bone("hips"),
      foot = [bone("footR"), bone("footL")];
    if (body) {
      // Don't double-render the skin inside the opaque tights and shoes.
      const keep = [],
        ix = g.index.array;
      for (let i = 0; i < ix.length; i += 3)
        if (min(p.getY(ix[i]), p.getY(ix[i + 1]), p.getY(ix[i + 2])) > 0.88)
          keep.push(ix[i], ix[i + 1], ix[i + 2]);
      g.setIndex(keep);
      for (const group of g.groups) group.count = keep.length;
    }
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        ankle = shoe || (sock && y < 0.18);
      const target = ankle ? foot[+(x > 0)] : hip;
      const blend =
        shoe || skirt
          ? 1
          : ankle
            ? ramp(y, 0.181, 0.107)
            : sock
              ? ramp(y, 0.808, 0.922)
              : ramp(y, 1.092, 0.994);
      if (!blend) continue;
      let at = i * 4;
      for (let k = i * 4; k < i * 4 + 4; k++) {
        if (j.array[k] === target) {
          at = k;
          break;
        }
        if (w.array[k] < w.array[at]) at = k;
      }
      for (let k = i * 4; k < i * 4 + 4; k++) w.array[k] *= 1 - blend;
      w.array[at] += blend;
      j.array[at] = target;
    }
    j.needsUpdate = w.needsUpdate = true;
  });
}

// Prevent a trace of weight from the moving links from dragging fur through
// the fitted vent. Only adjust weights on this viewer's working geometry.
function pinTail(avatar) {
  const tail = avatar.getObjectByName("Spring_03_tail");
  const { position, skinIndex, skinWeight } = tail.geometry.attributes;
  const bones = tail.skeleton.bones;
  const base = bones.findIndex((b) => b.name === "spring_tail_1");
  for (let i = 0; i < position.count; i++) {
    const distance = Math.hypot(position.getX(i) - 0.005, position.getZ(i));
    if (distance >= 0.112) continue;
    const flex = ramp(distance, 0.056, 0.112);
    const start = i * 4;
    const anchor = skinIndex.array.subarray(start, start + 4).indexOf(base);
    if (anchor === -1) continue;
    let removed = 0;
    for (let k = start; k < start + 4; k++) {
      const bone = skinIndex.array[k];
      if (bone !== base && bones[bone].name.startsWith("spring_tail_")) {
        removed += skinWeight.array[k] * (1 - flex);
        skinWeight.array[k] *= flex;
      }
    }
    skinWeight.array[start + anchor] += removed;
  }
  skinWeight.needsUpdate = true;
}
// The base stays seated in the skirt vent. Drive the next joint, then let
// the softer links trail it. Angles are in the bind frame, in radians.
function tailMotion(name, keys, dt) {
  const n = keys.length,
    cycles = { twirl: 3, wave: 3, hop: 3, peace: 3, playful: 4, walk: 2, turn: 3, bend: 3, sit: 4 }[name];
  const drive = keys.map((key, i) => {
    const yaw = key[3],
      prev = keys[(i + n - 1) % n],
      next = keys[(i + 1) % n];
    const accel = (k) => {
      const v = (next[k] + prev[k] - 2 * key[k]) / (dt * dt);
      return gestures[name] ? 4 * Math.tanh(v / 4) : v;
    };
    const delta = next[3] - prev[3];
    const spin =
      name === "twirl" ? 3 * Math.tanh(Math.atan2(sin(delta), cos(delta)) / (6 * dt)) : delta / (2 * dt);
    const side = accel(0) * cos(yaw) - accel(2) * sin(yaw);
    const lift = accel(1),
      forward = accel(2) * cos(yaw) + accel(0) * sin(yaw);
    // A relaxed wag continues through a pause in the body's movement.
    const t = (tau * i) / n,
      phase = cycles * t + 0.29 * sin(t + 0.4) - 0.85;
    const wag = sin(phase) * (0.84 + 0.16 * cos(t - 0.8));
    return [
      -0.052 + 0.102 * cos(phase + 0.52) - 0.04 * forward,
      -0.229 + 0.303 * wag - 0.112 * spin + 0.029 * side,
      -0.069 - 0.177 * cos(phase) - 0.033 * lift + 0.048 * forward,
    ];
  });
  const frequency = [12, 11, 10],
    bend = [1, 0.31, 0.18];
  const angles = Array(9).fill(0),
    speed = angles.slice(),
    cache = [];
  // Warm up twice, then retain one loop so seeking never jolts the tail.
  for (let frame = 0; frame < 3 * n; frame++) {
    const input = drive[frame % n],
      deltas = [];
    for (let link = 0; link < 3; link++) {
      const freq = frequency[link];
      for (let k = 0; k < 3; k++) {
        const j = link * 3 + k,
          goal = link === 0 ? input[k] : angles[j - 3];
        speed[j] += dt * (freq * freq * (goal - angles[j]) - 1.36 * freq * speed[j]);
        angles[j] += dt * speed[j];
        deltas[j] = angles[j] * bend[link];
      }
    }
    if (frame >= 2 * n) cache.push(deltas);
  }
  return (t) => {
    const at = t * n,
      i = Math.floor(at),
      u = at - i;
    return cache[i % n].map((x, k) => x * (1 - u) + cache[(i + 1) % n][k] * u);
  };
}

// Integrate a periodic, damped response on the clip clock. Scrubbing to a
// frame should give exactly the same follow-through as playing through it.
function inertia(name) {
  const n = lengths[name] * 4,
    dt = clipSeconds(name) / n;
  const keys = Array.from({ length: n }, (_, i) => {
    const a = action(name, i / n);
    return [a.root.x, a.root.y, a.root.z, a.yaw, a.yaw + a.chestYaw * (a.turn ? 2.6 : 0.28), a.lean];
  });
  function track(k, f, damp) {
    const a = new Float32Array(n);
    let x = keys[0][k],
      v = 0;
    for (let i = 0; i < 3 * n; i++) {
      const j = i % n;
      // Unwrap the complete revolution when replaying the drive.
      const value = keys[j][k] + (name === "twirl" && (k === 3 || k === 4) ? tau * Math.floor(i / n) : 0);
      v += dt * ((value - x) * f * f - 2 * f * damp * v);
      x += dt * v;
      a[j] = x - value;
    }
    return a;
  }
  const tracks = [
    track(0, 13, 0.52),
    track(1, 14, 0.49),
    track(2, 13, 0.52),
    track(3, 15, 0.55),
    track(4, 10, 0.55),
    track(1, 10, 0.5),
    track(5, 10, 0.6),
    track(0, 9, 0.62),
  ];
  if (gestures[name]) {
    const limits = [0.019, 0.024, 0.019, 0.194, 0.217, 0.039, 0.066, 0.026];
    tracks.forEach((track, i) => {
      for (let j = 0; j < n; j++) track[j] = limits[i] * Math.tanh(track[j] / limits[i]);
    });
  }
  const tail = tailMotion(name, keys, dt);
  return (t) => {
    const at = t * n,
      i = Math.floor(at),
      u = at - i;
    return { sway: tracks.map((a) => a[i % n] * (1 - u) + u * a[(i + 1) % n]), tail: tail(t) };
  };
}
function groom(bones, m, a, tail) {
  const [dx, dy, , , head, bob, nod, flow] = m;
  const swing = (name, x, y, z) => {
    const { o, q, axes } = bones["spring_" + name];
    o.quaternion
      .copy(q)
      .multiply(axes.clone().invert())
      .multiply(quat(x, y, z))
      .multiply(axes);
    o.updateMatrix();
  };
  for (let i = 1; i <= 4; i++) {
    const b = [0, 0.37, 0.46, 0.56, 0.72][i];
    swing(
      "ponytail_" + i,
      b * (bob * 3.1 + nod * 0.24 + a.dip * 0.052 + (a.playful ? 0.086 : a.gesture ? 0.103 : 0)),
      b * head * 0.57,
      b * (flow * 3.1 + head * 0.28),
    );
    if (i > 1) {
      const j = 3 * (i - 2);
      swing("tail_" + i, tail[j], tail[j + 1], tail[j + 2]);
    }
    if (i < 4)
      for (const side of ["L", "R"])
        swing(
          "sidelock_" + side + "_" + i,
          -b *
            (dy * 1.8 +
              abs(nod) +
              (a.playful ? 0.021 + 0.197 * a.look : a.gesture ? 0.127 + 0.26 * abs(a.look) : 0)),
          b * head * 0.28,
          b * (dx * 1.8 - head * 0.27),
        );
  }
}
// An elastic ring around the loose part of the hem. Its nodes are free to
// lag and rebound, but cannot fall back through the supporting thigh.
const hemNodes = 32;
function solveHem(name, sample) {
  const count = hemNodes,
    frames = lengths[name] * 2,
    dt = clipSeconds(name) / frames;
  const targets = Array.from({ length: frames }, (_, i) => {
    const { legs } = sample(name, i / frames),
      high = max(...legs);
    return Float32Array.from({ length: count }, (_, k) => {
      const phi = (k * tau) / count,
        bias = ramp(sin(phi), -0.57, 0.57);
      const lift = legs[0] * bias + legs[1] * (1 - bias);
      return max(0, lift * 0.68 + high * 0.32 - 0.064) * ramp(cos(phi), -0.22, 0.64);
    });
  });
  const x = targets[0].slice(),
    v = new Float32Array(count),
    cache = [];
  for (let i = 0; i < frames * 3; i++) {
    const floor = targets[i % frames];
    for (let k = 0; k < count; k++) {
      const pull = x[(k + 1) % count] + x[(k + count - 1) % count] - 2 * x[k];
      v[k] += dt * (140 * pull - 212 * (x[k] - floor[k]) - 14 * v[k]);
    }
    for (let k = 0; k < count; k++) {
      x[k] += v[k] * dt;
      if (x[k] < floor[k]) {
        x[k] = floor[k];
        v[k] = max(0, v[k]);
      }
    }
    if (i >= frames * 2) cache.push(x.map((a, k) => min(0.175, a - floor[k])));
  }
  return (t) => {
    const at = t * frames,
      i = Math.floor(at),
      u = at - i;
    return cache[i % frames].map((x, k) => x * (1 - u) + u * cache[(i + 1) % frames][k]);
  };
}
// Same arithmetic as computeVertexNormals, without a method call per component.
function normals(geometry) {
  const p = geometry.attributes.position.array,
    normal = geometry.attributes.normal,
    n = normal.array,
    index = geometry.index.array;
  n.fill(0);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3,
      b = index[i + 1] * 3,
      c = index[i + 2] * 3;
    const bx = p[b],
      by = p[b + 1],
      bz = p[b + 2];
    const cx = p[c] - bx,
      cy = p[c + 1] - by,
      cz = p[c + 2] - bz;
    const ax = p[a] - bx,
      ay = p[a + 1] - by,
      az = p[a + 2] - bz;
    const x = cy * az - cz * ay,
      y = cz * ax - cx * az,
      z = cx * ay - cy * ax;
    n[a] += x;
    n[a + 1] += y;
    n[a + 2] += z;
    n[b] += x;
    n[b + 1] += y;
    n[b + 2] += z;
    n[c] += x;
    n[c + 1] += y;
    n[c + 2] += z;
  }
  for (let i = 0; i < n.length; i += 3) {
    const scale = 1 / (sqrt(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2]) || 1);
    n[i] *= scale;
    n[i + 1] *= scale;
    n[i + 2] *= scale;
  }
  normal.needsUpdate = true;
}
function panels(mesh) {
  const g = mesh.geometry,
    p = g.attributes.position;
  p.setUsage(T.DynamicDrawUsage);
  const nodes = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i),
      l = 0.948 - y;
    if (l <= 0) continue;
    const side = Math.atan2(x * 0.73, z - 0.1),
      front = cos(side),
      cross = sin(side);
    const slot = (1 + side / tau) * hemNodes,
      k = Math.floor(slot);
    nodes.push({
      slot: k % hemNodes,
      u: slot - k,
      i,
      x,
      y,
      z,
      l,
      front,
      cross,
      flap: ramp(front, -0.17, 0.57),
      bias: ramp(x, -0.091, 0.091),
      free: ramp(l, 0.055, 0.257),
      hang: ramp(0.855 - y, 0, 0.16),
    });
  }
  return (a, m, hem) => {
    const [dx, dy, dz, twist] = m,
      [left, right] = a.legs;
    const high = max(left, right),
      deep = ramp(high, 0.43, 1.26),
      sitting = ramp(a.seat, 0.64, 1);
    for (const { slot, u, i, x, y, z, l, front, cross, flap, bias, free, hang } of nodes) {
      // The pleats open over the advancing thigh. The center borrows lift
      // from both legs, and the side panels take up the difference.
      const local = left * bias + right * (1 - bias),
        angle = max(0, local * 0.68 + high * 0.32 - 0.064);
      const hip = ramp(l, 0, 0.077),
        wide = ramp(front, -0.22, 0.64),
        thigh = ramp(front, 0.16, 0.75);
      const bounce = hem[slot] * (1 - u) + hem[(slot + 1) % hemNodes] * u;
      const tilt =
        0.74 * free * bounce * (1 - deep) +
        angle * (0.69 + 0.42 * deep - 0.126 * free * deep) * wide * ramp(l, -0.012, 0.034);
      const f = free * flap,
        loose = (1 - sitting) * hang;
      let X = x + cross * ((0.01 * angle + 0.007 * deep) * hip - 0.038 * sitting * free);
      let Y =
        y +
        l * (1 - cos(tilt)) -
        0.033 * deep * free * wide * (1 - thigh) -
        0.009 * deep * free * thigh * ramp(abs(x), 0.067, 0);
      // Relax the span onto the lap without pulling out the pleats around the sides.
      Y -= sitting * thigh * (0.026 * ramp(l, 0.042, 0.14) - 0.013 * ramp(l, 0.188, 0.253));
      let Z = z + l * sin(tilt) - 0.056 * deep * f + (0.007 + (a.turn ? 0.005 : 0)) * wide * hip;
      Z += 0.009 * wide * deep * ramp(l, 0, 0.028) * (1 - free);
      X += loose * (0.84 * dx + twist * (z - 0.1) * 0.77);
      Y += loose * dy * 0.39;
      Z += loose * (dz * 0.46 - twist * x * 0.67) + free * flap * dy * 0.57;
      if (a.flare) {
        const flare = free * a.flare;
        // Keep the center back fitted around the tail vent.
        const clear = ramp(front, -0.99, -0.42);
        X += 0.047 * flare * cross * clear;
        Z += 0.034 * flare * front * clear;
        Y += 0.006 * flare * clear;
      }
      const tuck = sitting * ramp(y, 0.826, 0.687) * ramp(front, 0.08, -0.98);
      Z += 0.109 * tuck;
      Y += sitting * ramp(front, 0.27, -0.34) * ramp(y, 0.83, 0.687) * 0.051;
      p.setXYZ(i, X, Y, Z);
    }
    p.needsUpdate = true;
    normals(g);
  };
}
function stool(scene) {
  const group = new T.Group();
  scene.add(group);
  function disk(top, bottom, h, y, tint) {
    const mesh = new T.Mesh(
      new T.CylinderGeometry(top, bottom, h, 64),
      new T.MeshStandardMaterial({ color: tint }),
    );
    mesh.position.y = y;
    group.add(mesh);
  }
  disk(0.172, 0.169, 0.037, 0.476, 0xa8b2c3);
  disk(0.036, 0.037, 0.46, 0.234, 0x60697a);
  disk(0.139, 0.173, 0.026, 0.013, 0x687585);
  group.position.z = -0.271;
  return group;
}

// On this lock the narrow wisp rolls edge-on above the shirt. Taper the
// tip towards the crossover when viewed edge-on; keep its length in profile.
function taperCurl(material) {
  const varying = "varying float wispCut;\n";
  material.vertexShader =
    varying +
    material.vertexShader.replace(
      "#include <skinning_vertex>",
      `#include <skinning_vertex>
    float curl = smoothstep(0.02, 0.04, position.x) * (1.0 - smoothstep(1.38, 1.43, position.y));
    float trim = 1.0 - curl * (0.75 - 0.51 * smoothstep(1.297, 1.345, position.y));
    wispCut = 1.0;
    // The two UV islands are the front and back of the same strand.
    if (position.x > 0.03 && position.y < 1.4 && (uv.y < 0.06 || (uv.y > 0.18 && uv.y < 0.25))) {
      float turn = abs(normalize((modelViewMatrix * skinMatrix)[0].xyz).z);
      float end = mix(1.346, 1.301, smoothstep(0.08, 0.52, turn));
      wispCut = position.y - end + (position.x - 0.046) * 0.35;
      trim *= smoothstep(1.368, 1.4, position.y);
    }`,
    );
  if (material.isOutline)
    material.vertexShader = material.vertexShader.replace(
      "outlineOffset *= outlineTex;",
      "outlineOffset *= outlineTex * trim;",
    );
  material.fragmentShader =
    varying +
    material.fragmentShader.replace(
      "#include <clipping_planes_fragment>",
      `#include <clipping_planes_fragment>
  if (wispCut < 0.0) discard;`,
    );
}

// Thick MToon outlines can poke through thin locks. Draw the bold stroke
// behind the model, and use a second, finer stroke where strands overlap.
function groomInk(avatar) {
  const ears = "smoothstep(1.536, 1.56, position.y)";
  const fringe = "smoothstep(1.445, 1.525, position.y)";
  function pushBack(material, depth) {
    material.vertexShader = material.vertexShader.replace(
      "#include <worldpos_vertex>",
      `gl_Position.z -= projectionMatrix[2].z * (${depth});\n  #include <worldpos_vertex>`,
    );
  }
  for (const name of ["Head", "Hair", "Spring_01_ponytail"]) {
    const mesh = avatar.getObjectByName(name);
    const ink = mesh.material.find((m) => m.isOutline);
    const fine = ink.clone();
    const head = name === "Head";
    // Taper in the rest pose so the lines follow the hair, not the camera.
    // Keep the second pass on the ears only, away from the jaw and eyes.
    const width = head ? ears : `mix(1.0, 0.8, ${fringe})`;
    fine.outlineWidthFactor = head ? 0.00186 : 0.00225;
    fine.vertexShader = fine.vertexShader.replace(
      "outlineOffset + transformed",
      `outlineOffset * ${width} + transformed`,
    );
    pushBack(ink, head ? `0.45 * ${ears}` : "0.45");
    pushBack(fine, head ? "0.003" : `mix(0.006, 0.016, ${fringe})`);
    if (head) {
      // The smile already has its own animated line. Exclude the lip crease
      // from the face outline so it can't draw a second mouth under it.
      ink.vertexShader = ink.vertexShader.replace(
        "vec3 outlineOffset =",
        `float lip = length((position - vec3(0.0085, 1.439, 0.176)) / vec3(0.026, 0.013, 0.023));
      vec3 outlineOffset = smoothstep(0.8, 1.14, lip) *`,
      );
    } else if (name === "Hair") {
      for (const m of [mesh.material[0], ink, fine]) taperCurl(m);
    }
    mesh.geometry.addGroup(0, mesh.geometry.index.count, mesh.material.length);
    mesh.material.push(fine);
  }
}

export function setup(vrm, scene) {
  groomInk(vrm.scene);
  const h = vrm.humanoid,
    get = (n) => h.getNormalizedBoneNode(n),
    hips = get("hips"),
    start = hips.position.clone();
  const skirt = vrm.scene.getObjectByName("Garnet_skirt");
  const bones = {};
  vrm.scene.traverse((o) => {
    if (o.isBone)
      bones[o.name] = { o, q: o.quaternion.clone(), axes: o.getWorldQuaternion(new T.Quaternion()) };
    o.frustumCulled = false;
  });
  suit(vrm.scene);
  pinTail(vrm.scene);
  const dress = panels(skirt),
    seatProp = stool(scene),
    lag = Object.fromEntries(Object.keys(lengths).map((key) => [key, inertia(key)]));
  function gesturePose(a, t) {
    const { gesture, lean, chestYaw, raise, wave, tilt, look, nod } = a;
    const hop = gesture === "hop",
      peace = gesture === "peace";
    const sway = sin(t * tau),
      accent = sin((t - 0.18) * tau * 2);
    get("spine").rotation.set(lean * 0.34, chestYaw * 0.34, -a.roll * 0.71);
    get("chest").rotation.set(lean * 0.66, chestYaw * 0.66, tilt * 0.28 - a.roll * 0.54);
    get("neck").rotation.set(-lean * 0.42 + nod * 0.3, look * 0.38, tilt * 0.26);
    get("head").rotation.set(-lean * 0.58 + nod * 0.7, look * 0.62, tilt * 0.74);
    for (const [i, s] of ["left", "right"].entries()) {
      const sg = i ? -1 : 1,
        lift = i ? 0 : raise;
      const spread = a.open ?? 0,
        wind = a.wind ?? 0;
      const up = get(s + "UpperArm"),
        elbow = get(s + "LowerArm"),
        wrist = get(s + "Hand");
      const angle = 65.3 - (hop ? 79 + sg * 6 : 46 + sg * accent * 11) * spread - 6 * wind - 5 * raise;
      get(s + "Shoulder").rotation.z = sg * (-0.086 + 0.123 * spread + 0.097 * lift);
      up.quaternion
        .copy(rot(X, -0.089 + sg * 0.062 * sway + (hop ? 0.23 : sg * 0.2) * wind))
        .multiply(rot(Z, -sg * angle * D))
        .multiply(rot(Y, sg * (0.24 - 0.21 * spread)));
      elbow.rotation.set(
        0,
        -sg * (0.47 + 0.085 * sway - (hop ? 0.068 : 0.13 + 0.094 * sg * sway) * spread),
        sg * (0.019 + (hop ? 0.58 + sg * 0.103 : 0.097 + 0.113 * sg * sway) * spread),
      );
      wrist.rotation.set(
        0.055 * sg,
        sg * (0.065 + 0.08 * sway),
        -sg * (0.101 + spread * (0.138 + 0.163 * accent + 0.061 * sg * sway)),
      );
      if (lift) {
        // Lead with the elbow, then roll the palm toward the viewer. The
        // wrist swings a little farther than the forearm on each wave.
        up.quaternion.slerp(quat(peace ? -1.19 : -0.87, -0.048, peace ? -0.78 : -0.67), lift);
        const arc = lift * (2.62 + (peace ? 0.06 : 0)) + 0.31;
        const fore = rot(X, -arc)
          .multiply(rot(Z, -1.37 - lift * (peace ? 0.271 : 0.197) + wave * 0.165))
          .multiply(rot(X, 1.51 * lift));
        elbow.quaternion.slerp(up.quaternion.clone().invert().multiply(fore), ramp(lift, 0, 0.31));
        const fingers = vec(peace ? -0.186 : wave * 0.414 + 0.065, 1, 0.017).normalize();
        const across = Z.clone().cross(fingers).normalize();
        const palm = new T.Quaternion().setFromRotationMatrix(
          new T.Matrix4().makeBasis(fingers, across.clone().cross(fingers), across),
        );
        wrist.quaternion.slerp(
          elbow.getWorldQuaternion(new T.Quaternion()).invert().multiply(palm),
          ramp(lift, 0.31, 1),
        );
        if (peace) {
          get("leftThumbMetacarpal").rotation.set(0.316 * lift, 0.761 * lift, -0.831 * lift);
          get("leftThumbProximal").rotation.y = 0.898 * lift;
          get("leftThumbDistal").rotation.y = 0.681 * lift;
        }
      }
      for (const [j, key] of ["Index", "Middle", "Ring", "Little"].entries()) {
        const apart = peace ? [0.252, -0.224, 0, -0.035][j] : (1.5 - j) * 0.133;
        const curl =
          (0.207 + 0.044 * j - spread * 0.114) * (1 - lift) + (peace && j > 1 ? 1.025 : 0.092) * lift;
        for (const [k, joint] of ["Proximal", "Intermediate", "Distal"].entries())
          get(s + key + joint).rotation.set(
            0,
            k === 0 ? -sg * ((1.5 - j) * 0.062 * (1 - lift) + apart * lift) : 0,
            -sg * curl * [1, 1.231, 0.749][k],
          );
      }
    }
    return a;
  }
  function body(name, t) {
    h.resetNormalizedPose();
    const a = sample(name, t),
      { step, beat, lean, chestYaw, seat, dip, turn, w } = a;
    if (a.gesture) return gesturePose(a, t);
    get("spine").rotation.set(lean * 0.32, chestYaw * 0.36, 0);
    get("chest").rotation.set(lean * 0.53, chestYaw * 0.64, w ? 0.031 * beat : 0);
    get("upperChest").rotation.x = lean * 0.15;
    get("neck").rotation.set(-lean * 0.37, turn ? 0.13 * sin(tau * t) : -chestYaw * 0.35, 0);
    if (a.playful) {
      const { look } = a;
      const bob = cos(2 * step - 0.94);
      get("chest").rotation.z = -0.068 * sin(step - 0.46);
      get("upperChest").rotation.z = 0.011 * cos(step);
      get("neck").rotation.y = -0.22 * chestYaw - 0.087 * look;
      get("head").rotation.set(
        -lean * 0.51 + 0.029 * bob - 0.058 * look,
        -0.14 * chestYaw - 0.213 * look + 0.082 * sin(tau * t + 0.6),
        0.048 * sin(step - 0.71) + 0.114 * look - 0.022 * cos(tau * t),
      );
      for (const side of ["left", "right"])
        get(side + "Eye").rotation.y = -0.127 * a.glance + 0.03 * sin(t * tau + 0.86);
    } else {
      get("head").rotation.set(
        -lean * 0.45 + 0.017 * sin(tau * t),
        turn ? 0.151 * sin(tau * t) : -chestYaw * 0.42,
        0.015 * cos(tau * t),
      );
    }
    for (const [i, s] of ["left", "right"].entries()) {
      const sg = i ? -1 : 1,
        sw = w ? sg * cos(step - 0.2) : 0,
        hand = seat * 0.468 + dip * 0.31 + 0.16 * sin(PI * (seat + dip));
      const forward = ramp(seat + dip, 0.03, 0.68),
        inward = ramp(seat + dip, 0.46, 0.96);
      const up = get(s + "UpperArm"),
        elbow = get(s + "LowerArm"),
        wrist = get(s + "Hand");
      if (a.playful) {
        const sweep = sg * cos(step - 0.33),
          carry = sg * cos(step - 0.67);
        const light = a.accent * (i ? 0.24 : 1);
        const reach = (1 - sweep) * 0.5;
        get(s + "Shoulder").rotation.set(0, -0.036 * cos(step - 0.3), -sg * (0.092 + 0.015 * sweep));
        up.quaternion
          .copy(rot(X, 0.174 * sweep - 0.131 - 0.046 * light * reach))
          .multiply(rot(Z, -sg * (66.6 + 0.3 * carry) * D))
          .multiply(rot(Y, sg * 0.29));
        elbow.rotation.set(
          0,
          -sg * (0.563 - 0.135 * carry + 0.14 * light * reach),
          sg * (0.002 + 0.113 * ramp(abs(sweep), 0.88, 0.16)),
        );
        wrist.rotation.set(
          sg * 0.066 * sin(step - 0.81),
          sg * (0.106 + 0.127 * carry),
          -sg * (0.1 + 0.04 * reach),
        );
      } else {
        get(s + "Shoulder").rotation.z = -sg * 5 * D;
        up.quaternion
          .copy(rot(X, 0.207 * sw - hand - 0.083))
          .multiply(rot(Z, -sg * (68.1 - 2.6 * forward) * D))
          .multiply(rot(Y, sg * 0.24));
        elbow.rotation.set(0, -sg * (0.42 - 0.086 * sw), sg * 0.017);
        wrist.rotation.set(0, sg * 0.015, -sg * 0.093);
      }
      if (forward) {
        // Swing forward from the elbow and relax both hands over the lap.
        function aim(o, local, dir, t) {
          const inv = o.parent.getWorldQuaternion(new T.Quaternion()).invert();
          const delta = new T.Quaternion().setFromUnitVectors(
            local.normalize().applyQuaternion(o.quaternion),
            dir.normalize().applyQuaternion(inv),
          );
          o.quaternion.premultiply(new T.Quaternion().slerp(delta, t));
        }
        aim(
          elbow,
          wrist.position.clone(),
          vec(
            -sg * 0.32 * inward,
            -0.55 - 0.4 * dip - 0.19 * seat ** 3 - (0.042 * seat * (1 + sg)) / 2,
            0.92,
          ),
          forward,
        );
        aim(
          wrist,
          vec(sg, 0, 0),
          vec(-sg * 0.21 * inward, -0.49 - 0.17 * dip + 0.096 * seat ** 3, 0.89),
          forward,
        );
        const dir = vec(1, 0, 0).applyQuaternion(wrist.getWorldQuaternion(new T.Quaternion()));
        const normal = Y.clone().addScaledVector(dir, -dir.y).normalize();
        const target = new T.Quaternion().setFromRotationMatrix(
          new T.Matrix4().makeBasis(dir, normal, dir.clone().cross(normal)),
        );
        wrist.quaternion.slerp(
          elbow.getWorldQuaternion(new T.Quaternion()).invert().multiply(target),
          forward * 0.98,
        );
      }
      for (const [j, key] of ["Index", "Middle", "Ring", "Little"].entries())
        for (const [k, f] of ["Proximal", "Intermediate", "Distal"].entries()) {
          get(s + key + f).rotation.set(
            0,
            k === 0 ? sg * (1.5 - j) * (a.playful ? 0.074 : 0.053) : 0,
            -sg *
              (0.15 + 0.035 * j + (a.playful ? 0.087 + 0.032 * sg * cos(step - 0.85) : 0)) *
              (1 - 0.53 * forward) *
              [1, 1.4, 0.68][k],
          );
        }
    }
    return a;
  }
  // Sample just the leg chains when fitting each new loop, not the mesh.
  const hems = {};
  function sample(name, t) {
    const a = action(name, t);
    hips.position.copy(start).add(a.root);
    hips.rotation.set(0, a.yaw, a.roll ?? 0);
    a.legs = ["left", "right"].map((s, i) =>
      reach(get(s + "UpperLeg"), get(s + "LowerLeg"), get(s + "Foot"), a.targets[i]),
    );
    return a;
  }
  function pose(name, t) {
    if (!hems[name]) {
      h.resetNormalizedPose();
      hems[name] = solveHem(name, sample);
    }
    const a = body(name, t);
    const blink = a.playful ? min(abs(t - 0.134), abs(t - 0.741)) : abs(t - (a.gesture ? 0.104 : 0.37));
    const smile = a.playful ? 0.144 + 0.121 * a.look : (a.smile ?? 0);
    vrm.expressionManager.setValue("blink_smile", a.squeeze ?? 0);
    vrm.expressionManager.setValue("blink_smile_L", a.wink ?? 0);
    vrm.expressionManager.setValue("happy_mouth", smile);
    vrm.expressionManager.setValue("brow_happy", smile * 0.83);
    vrm.expressionManager.setValue("happy_eye", smile * 0.29 * (1 - (a.squeeze || a.wink || 0)));
    vrm.expressionManager.setValue(
      "blink",
      max(0, 1 - ((blink * lengths[name]) / (a.playful ? 3.1 : 2.15)) ** 2) ** 2,
    );
    vrm.expressionManager.update();
    h.update();
    seatProp.visible = name === "sit";
    const { sway, tail } = lag[name](t);
    dress(a, sway, hems[name](t));
    groom(bones, sway, a, tail);
    vrm.scene.updateMatrixWorld(true);
    return a;
  }
  return { pose };
}
