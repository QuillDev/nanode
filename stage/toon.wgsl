// The avatar's toon shading, outlines and floor shadows.
// Rewritten from the MToon shader in @pixiv/three-vrm (MIT), plus our hair, ear and lip edits.
struct Light {
    sun: vec4f, sun_color: vec4f, up: vec4f, sky: vec4f, ground: vec4f, clear: vec4f,
}
struct Draw {
    view: mat4x4f, projection: mat4x4f,
    lit: vec3f, shift: f32,
    shade: vec3f, toony: f32,
    rim: vec3f, rim_power: f32,
    ink: vec3f, ink_light: f32,
    rim_lift: f32, rim_light: f32, shift_scale: f32,
    // Outline width in meters, or a shadow's opacity.
    width: f32,
    kind: u32, wisp: u32, lip: u32, fine: u32,
    back: u32, bones: u32, pad0: u32, pad1: u32,
}
@group(0) @binding(0) var<uniform> light: Light;
@group(0) @binding(1) var<storage, read> bones: array<mat4x4f>;
@group(0) @binding(2) var smooth_repeat: sampler;
@group(1) @binding(0) var<uniform> draw: Draw;
@group(2) @binding(0) var lit_map: texture_2d<f32>;
@group(2) @binding(1) var shade_map: texture_2d<f32>;
@group(2) @binding(2) var shift_map: texture_2d<f32>;
@group(2) @binding(3) var width_map: texture_2d<f32>;

const PI = 3.141592653589793;
const OUTLINE = 1u;

struct Vertex {
    @location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f,
    @location(3) morph: vec3f, @location(4) weights: vec4f, @location(5) joints: vec4u,
}
struct Point {
    @builtin(position) at: vec4f,
    @location(0) normal: vec3f, @location(1) toward: vec3f, @location(2) uv: vec2f, @location(3) cut: f32,
}

@vertex fn vertex(v: Vertex) -> Point {
    let p = v.position;
    let j = v.joints + draw.bones;
    let skin = v.weights.x * bones[j.x] + v.weights.y * bones[j.y] + v.weights.z * bones[j.z] + v.weights.w * bones[j.w];
    let normal = normalize((skin * vec4f(v.normal, 0)).xyz);
    var body = (skin * vec4f(p + v.morph, 1)).xyz;
    var out: Point;
    out.uv = v.uv;
    out.normal = normalize((draw.view * vec4f(normal, 0)).xyz);
    out.toward = -(draw.view * vec4f(body, 1)).xyz;
    out.cut = 1;

    // The narrow wisp rolls edge-on above the shirt. Taper its tip there, and keep its length in profile.
    var trim = 1.0;
    if draw.wisp != 0 {
        let curl = smoothstep(0.02, 0.04, p.x) * (1 - smoothstep(1.38, 1.43, p.y));
        trim = 1 - curl * (0.75 - 0.51 * smoothstep(1.297, 1.345, p.y));
        if p.x > 0.03 && p.y < 1.4 && (v.uv.y < 0.06 || (v.uv.y > 0.18 && v.uv.y < 0.25)) {
            let turn = abs(normalize((draw.view * skin)[0].xyz).z);
            out.cut = p.y - mix(1.346, 1.301, smoothstep(0.08, 0.52, turn)) + (p.x - 0.046) * 0.35;
            trim *= smoothstep(1.368, 1.4, p.y);
        }
    }
    let ears = smoothstep(1.536, 1.56, p.y);
    let fringe = smoothstep(1.445, 1.525, p.y);
    if draw.kind == OUTLINE {
        var width = draw.width * textureSampleLevel(width_map, smooth_repeat, v.uv, 0).g * trim;
        // The smile draws its own line, so leave the lip crease out of the face outline.
        if draw.lip != 0 { width *= smoothstep(0.8, 1.14, length((p - vec3f(0.0085, 1.439, 0.176)) / vec3f(0.026, 0.013, 0.023))); }
        if draw.fine == 1 { width *= ears; }
        if draw.fine == 2 { width *= mix(1.0, 0.8, fringe); }
        body += normal * width;
    }
    var at = draw.projection * draw.view * vec4f(body, 1);
    if draw.kind == OUTLINE { at.z += 1e-6 * at.w; }
    // Push the bold strokes behind the model, and the fine ones just off the surface.
    var back = 0.0;
    switch draw.back {
        case 1u: { back = 0.45 * ears; }
        case 2u: { back = 0.45; }
        case 3u: { back = 0.003; }
        case 4u: { back = mix(0.006, 0.016, fringe); }
        default: {}
    }
    at.z -= draw.projection[2].z * back;
    // The projection matrix has OpenGL depth, -1 to 1.
    at.z = (at.z + at.w) * 0.5;
    out.at = at;
    return out;
}

fn screen(color: vec3f) -> vec3f {
    return select(pow(color, vec3f(0.41666)) * 1.055 - 0.055, color * 12.92, color <= vec3f(0.0031308));
}

@fragment fn toon(p: Point, @builtin(front_facing) front: bool) -> @location(0) vec4f {
    let lit = draw.lit * textureSample(lit_map, smooth_repeat, p.uv).rgb;
    let shade = draw.shade * textureSample(shade_map, smooth_repeat, p.uv).rgb;
    let shift = draw.shift + draw.shift_scale * textureSample(shift_map, smooth_repeat, p.uv).r;
    if p.cut < 0 { discard; }
    var n = normalize(p.normal);
    if draw.kind != OUTLINE && !front { n = -n; }

    let edge = 1 - draw.toony;
    let facing = clamp(dot(n, light.sun.xyz), -1.0, 1.0) + shift;
    let shading = clamp((facing + edge) / (2 * edge), 0.0, 1.0);
    let sky = mix(light.ground.rgb, light.sky.rgb, 0.5 * dot(n, light.up.xyz) + 0.5);
    var color = (light.sun_color.rgb * mix(shade, lit, shading) + sky * lit) / PI;
    let rim = draw.rim * pow(clamp(1 - dot(normalize(p.toward), n) + draw.rim_lift, 0.0, 1.0), draw.rim_power);
    color += rim * mix(vec3f(1), (light.sun_color.rgb + sky) / PI, draw.rim_light);
    if draw.kind == OUTLINE { color = draw.ink * mix(vec3f(1), color, draw.ink_light); }
    return vec4f(screen(color), 1);
}

@fragment fn shadow(p: Point) -> @location(0) vec4f {
    let fade = clamp(1 - 2 * length(p.uv - 0.5), 0.0, 1.0);
    return vec4f(vec3f(38, 48, 71) / 255, fade * draw.width);
}

// The stool: a plain matte surface under the same lights.
@fragment fn solid(p: Point) -> @location(0) vec4f {
    let n = normalize(p.normal);
    let facing = clamp(dot(n, light.sun.xyz), 0.0, 1.0);
    let sun = light.sun_color.rgb * facing;
    let sky = mix(light.ground.rgb, light.sky.rgb, 0.5 * dot(n, light.up.xyz) + 0.5);
    let grazing = clamp(normalize(light.sun.xyz + vec3f(0, 0, 1)).z, 0.0, 1.0);
    let fresnel = mix(0.04, 1.0, exp2((-5.55473 * grazing - 6.98316) * grazing));
    let gloss = fresnel * 0.5 / max(facing + clamp(n.z, 0.0, 1.0), 1e-6);
    return vec4f(screen(((sun + sky) * draw.lit + sun * gloss) / PI), 1);
}

struct Blit { @builtin(position) at: vec4f, @location(0) uv: vec2f }
@vertex fn blit_vertex(@builtin(vertex_index) i: u32) -> Blit {
    let uv = vec2f(f32((i << 1) & 2), f32(i & 2));
    return Blit(vec4f(uv * vec2f(2, -2) + vec2f(-1, 1), 0, 1), uv);
}
@group(0) @binding(0) var blit_source: texture_2d<f32>;
@group(0) @binding(1) var blit_smooth: sampler;
@fragment fn blit(p: Blit) -> @location(0) vec4f { return textureSample(blit_source, blit_smooth, p.uv); }
