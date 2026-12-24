import * as T from "./vendor/three.module.js";
import { GLTFLoader } from "./vendor/GLTFLoader.js";
import { VRMLoaderPlugin } from "./vendor/three-vrm.module.js";
import { setup } from "./motion.js";
import { lengths, clipSeconds, validFrame } from "./clips.mjs";

export function validate({ id, lease, clip, frame }) {
  if (
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    typeof lease !== "string" ||
    !/^[0-9a-f]{48}$/.test(lease) ||
    !validFrame(clip, frame)
  )
    throw Error("Invalid render");
  return frame === null ? Math.round(clipSeconds(clip) * 24) : 1;
}

export async function createScene(canvas, ready) {
  const res = await fetch("/render/v1/model.vrm", {
    headers: { "X-Render-Client": "1" },
    redirect: "error",
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw Object.assign(Error("Cannot load model"), { code: res.status });
  if (Number(res.headers.get("Content-Length")) !== MODEL_SIZE) throw Error("Wrong model size");
  const bytes = await res.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join("") !== MODEL_SHA256)
    throw Error("Wrong model");
  await ready();
  const loader = new GLTFLoader();
  loader.register((p) => new VRMLoaderPlugin(p));
  const {
    userData: { vrm },
  } = await loader.parseAsync(bytes, "");
  await ready();
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 16);
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: "high-performance",
  });
  const gl = renderer.getContext(),
    ext = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = gl
    .getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
    .replace(/[^ -~]/g, "")
    .slice(0, 96);
  scene.background = new T.Color(0xe5e8ee);
  const sun = new T.DirectionalLight(0xffffff, 2.99);
  scene.add(sun, sun.target, new T.HemisphereLight(0xfff9ee, 0xadbed4, 0.29));
  scene.add(vrm.scene);
  const textures = new Set();
  vrm.scene.traverse((o) => {
    if (o.isMesh)
      for (const mat of [o.material].flat())
        for (const t of [mat.map, mat.shadeMultiplyTexture, mat.shadingShiftTexture]) if (t) textures.add(t);
  });
  for (const tex of textures) {
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    tex.minFilter = T.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
  }
  const lab = setup(vrm, scene);
  // Soft contact on the studio floor follows each planted foot, not the hips.
  const shade = document.createElement("canvas");
  shade.width = shade.height = 128;
  const ctx = shade.getContext("2d"),
    fade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, "#263047");
  fade.addColorStop(1, "#26304700");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new T.CanvasTexture(shade);
  texture.colorSpace = T.SRGBColorSpace;
  function shadow(w, h, opacity) {
    const o = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, opacity }),
    );
    o.rotation.order = "YXZ";
    o.rotation.x = -Math.PI / 2;
    scene.add(o);
    return o;
  }
  const feet = [shadow(0.26, 0.48, 0.24), shadow(0.26, 0.48, 0.24)],
    base = shadow(0.63, 0.63, 0.21);
  base.position.z = -0.271;
  const angles = {
    twirl: 7,
    wave: -7,
    hop: -20,
    peace: -5,
    playful: -30,
    walk: -30,
    turn: 20,
    bend: 53,
    sit: 55,
  };
  function draw(clip, phase) {
    if (gl.isContextLost()) throw Error("GPU disconnected");
    const angle = (angles[clip] * Math.PI) / 180,
      z = clip === "sit" ? -0.065 : 0.04,
      x = clip === "twirl" ? 0.044 : 0;
    const height = clip === "hop" ? 1.99 : 1.845;
    camera.top = camera.right = height / 2;
    camera.bottom = camera.left = -height / 2;
    camera.position.set(x + 4 * Math.sin(angle), 1.21, z + 4 * Math.cos(angle));
    camera.lookAt(x, clip === "hop" ? 0.917 : 0.847, z);
    camera.updateProjectionMatrix();
    sun.position.set(Math.sin(angle - 0.72), 1.24, Math.cos(angle - 0.72));
    const pose = lab.pose(clip, phase);
    base.visible = clip === "sit";
    pose.targets.forEach(({ foot, yaw }, i) => {
      const o = feet[i];
      o.rotation.y = yaw;
      o.position.set(foot.x + 0.045 * Math.sin(yaw), 0, foot.z + 0.045 * Math.cos(yaw));
      o.material.opacity = 0.24 * Math.exp(-24 * Math.max(0, foot.y - 0.1126));
    });
    renderer.render(scene, camera);
    if (gl.isContextLost()) throw Error("GPU disconnected");
  }
  // Let the driver build shaders in parallel, then upload textures before the first job needs them.
  await renderer.compileAsync(scene, camera);
  await ready();
  draw("wave", 0);
  return { gpu, draw, tick: (clip, frame) => draw(clip, frame / lengths[clip]) };
}
