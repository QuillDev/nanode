// The only C here: WebGPU's descriptors and callbacks. What to draw is decided in Blood.
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <webgpu/webgpu.h>
#include <webgpu/wgpu.h>

static const char SHADER[] = {
#embed "toon.wgsl"
};

enum { MOST_TEXTURES = 64, MOST_DRAWS = 128, VERTEX = 64, RECORD = 272, KIND = 208, UNIFORM = 240, STRIDE = 256, LIGHT = 96, SAMPLES = 4 };
typedef enum { SURFACE, INK, SHADOW, SOLID, KINDS } Kind;
#define COLOR WGPUTextureFormat_RGBA8Unorm
#define DEPTH WGPUTextureFormat_Depth24Plus

static struct {
    WGPUInstance instance;
    WGPUAdapter adapter;
    WGPUDevice device;
    WGPUQueue queue;
    WGPUShaderModule shader;
    WGPUBindGroupLayout groups[3];
    WGPURenderPipeline pipelines[KINDS], blit[2];
    WGPUSampler sampler, blit_sampler;
    WGPUBuffer vertices, indices, light, bones, draws, readback;
    uint64_t vertex_bytes, index_bytes, bone_bytes;
    WGPUTextureView textures[MOST_TEXTURES];
    uint32_t texture_count;
    WGPUTexture target;
    WGPUTextureView color, depth, resolved;
    uint32_t side;
    int failed;
} g;

static WGPUStringView text(const char *s) { return (WGPUStringView){ s, strlen(s) }; }
static void on_adapter(WGPURequestAdapterStatus s, WGPUAdapter a, WGPUStringView m, void *u, void *v) {
    (void)s, (void)u, (void)v;
    if (!a) fprintf(stderr, "stage: no adapter: %.*s\n", (int)m.length, m.data);
    g.adapter = a;
}
static void on_device(WGPURequestDeviceStatus s, WGPUDevice d, WGPUStringView m, void *u, void *v) {
    (void)s, (void)u, (void)v;
    if (!d) fprintf(stderr, "stage: no device: %.*s\n", (int)m.length, m.data);
    g.device = d;
}
static void on_error(WGPUDevice const *d, WGPUErrorType t, WGPUStringView m, void *u, void *v) {
    (void)d, (void)t, (void)u, (void)v;
    fprintf(stderr, "stage: %.*s\n", (int)m.length, m.data);
    g.failed = 1;
}
static void on_map(WGPUMapAsyncStatus s, WGPUStringView m, void *u, void *v) {
    (void)m, (void)v;
    *(int *)u = s == WGPUMapAsyncStatus_Success ? 1 : -1;
}

static WGPUBuffer buffer(WGPUBufferUsage usage, uint64_t size) {
    return wgpuDeviceCreateBuffer(g.device, &(WGPUBufferDescriptor){ .usage = usage | WGPUBufferUsage_CopyDst, .size = size });
}
static WGPUTexture texture(WGPUTextureFormat format, uint32_t w, uint32_t h, uint32_t levels, uint32_t samples, WGPUTextureUsage usage) {
    return wgpuDeviceCreateTexture(g.device, &(WGPUTextureDescriptor){
        .usage = usage, .dimension = WGPUTextureDimension_2D, .size = { w, h, 1 }, .format = format, .mipLevelCount = levels, .sampleCount = samples });
}
static WGPURenderPipeline blit_pipeline(WGPUTextureFormat format) {
    WGPUColorTargetState target = { .format = format, .writeMask = WGPUColorWriteMask_All };
    WGPUFragmentState fragment = { .module = g.shader, .entryPoint = text("blit"), .targetCount = 1, .targets = &target };
    return wgpuDeviceCreateRenderPipeline(g.device, &(WGPURenderPipelineDescriptor){
        .vertex = { .module = g.shader, .entryPoint = text("blit_vertex") }, .fragment = &fragment,
        .primitive = { .topology = WGPUPrimitiveTopology_TriangleList }, .multisample = { .count = 1, .mask = ~0u } });
}

static void pipelines(void) {
    const WGPUShaderStage both = WGPUShaderStage_Vertex | WGPUShaderStage_Fragment;
    WGPUBindGroupLayoutEntry frame[] = {
        { .binding = 0, .visibility = both, .buffer = { .type = WGPUBufferBindingType_Uniform } },
        { .binding = 1, .visibility = WGPUShaderStage_Vertex, .buffer = { .type = WGPUBufferBindingType_ReadOnlyStorage } },
        { .binding = 2, .visibility = both, .sampler = { .type = WGPUSamplerBindingType_Filtering } },
    };
    WGPUBindGroupLayoutEntry one = { .binding = 0, .visibility = both, .buffer = { .type = WGPUBufferBindingType_Uniform, .hasDynamicOffset = 1, .minBindingSize = UNIFORM } };
    WGPUBindGroupLayoutEntry maps[4];
    for (uint32_t i = 0; i < 4; i++)
        maps[i] = (WGPUBindGroupLayoutEntry){ .binding = i, .visibility = both, .texture = { .sampleType = WGPUTextureSampleType_Float, .viewDimension = WGPUTextureViewDimension_2D } };
    g.groups[0] = wgpuDeviceCreateBindGroupLayout(g.device, &(WGPUBindGroupLayoutDescriptor){ .entryCount = 3, .entries = frame });
    g.groups[1] = wgpuDeviceCreateBindGroupLayout(g.device, &(WGPUBindGroupLayoutDescriptor){ .entryCount = 1, .entries = &one });
    g.groups[2] = wgpuDeviceCreateBindGroupLayout(g.device, &(WGPUBindGroupLayoutDescriptor){ .entryCount = 4, .entries = maps });
    WGPUPipelineLayout layout = wgpuDeviceCreatePipelineLayout(g.device, &(WGPUPipelineLayoutDescriptor){ .bindGroupLayoutCount = 3, .bindGroupLayouts = g.groups });
    WGPUVertexAttribute attributes[] = {
        { .format = WGPUVertexFormat_Float32x3, .offset = 0, .shaderLocation = 0 },
        { .format = WGPUVertexFormat_Float32x3, .offset = 12, .shaderLocation = 1 },
        { .format = WGPUVertexFormat_Float32x2, .offset = 24, .shaderLocation = 2 },
        { .format = WGPUVertexFormat_Float32x3, .offset = 32, .shaderLocation = 3 },
        { .format = WGPUVertexFormat_Float32x4, .offset = 44, .shaderLocation = 4 },
        { .format = WGPUVertexFormat_Uint8x4, .offset = 60, .shaderLocation = 5 },
    };
    WGPUVertexBufferLayout stream = { .stepMode = WGPUVertexStepMode_Vertex, .arrayStride = VERTEX, .attributeCount = 6, .attributes = attributes };
    WGPUBlendState blend = {
        .color = { WGPUBlendOperation_Add, WGPUBlendFactor_SrcAlpha, WGPUBlendFactor_OneMinusSrcAlpha },
        .alpha = { WGPUBlendOperation_Add, WGPUBlendFactor_One, WGPUBlendFactor_OneMinusSrcAlpha },
    };
    const WGPUCullMode cull[KINDS] = { WGPUCullMode_None, WGPUCullMode_Front, WGPUCullMode_Back, WGPUCullMode_Back };
    const char *paint[KINDS] = { "toon", "toon", "shadow", "solid" };
    for (int kind = 0; kind < KINDS; kind++) {
        WGPUColorTargetState target = { .format = COLOR, .blend = kind == SHADOW ? &blend : NULL, .writeMask = WGPUColorWriteMask_All };
        WGPUFragmentState fragment = { .module = g.shader, .entryPoint = text(paint[kind]), .targetCount = 1, .targets = &target };
        WGPUDepthStencilState depth = {
            .format = DEPTH, .depthWriteEnabled = kind == SHADOW ? WGPUOptionalBool_False : WGPUOptionalBool_True, .depthCompare = WGPUCompareFunction_LessEqual,
            .stencilFront = { .compare = WGPUCompareFunction_Always, .failOp = WGPUStencilOperation_Keep, .depthFailOp = WGPUStencilOperation_Keep, .passOp = WGPUStencilOperation_Keep },
            .stencilBack = { .compare = WGPUCompareFunction_Always, .failOp = WGPUStencilOperation_Keep, .depthFailOp = WGPUStencilOperation_Keep, .passOp = WGPUStencilOperation_Keep } };
        g.pipelines[kind] = wgpuDeviceCreateRenderPipeline(g.device, &(WGPURenderPipelineDescriptor){
            .layout = layout, .vertex = { .module = g.shader, .entryPoint = text("vertex"), .bufferCount = 1, .buffers = &stream },
            .primitive = { .topology = WGPUPrimitiveTopology_TriangleList, .frontFace = WGPUFrontFace_CCW, .cullMode = cull[kind] },
            .depthStencil = &depth, .multisample = { .count = SAMPLES, .mask = ~0u }, .fragment = &fragment });
    }
    wgpuPipelineLayoutRelease(layout);
}

// Opens the fastest graphics card, with a square target of `side` pixels. Writes its name and returns the length, or -1.
int64_t stage_open(uint32_t side, uint8_t *name, size_t n) {
    g.instance = wgpuCreateInstance(NULL);
    wgpuInstanceRequestAdapter(g.instance, &(WGPURequestAdapterOptions){ .powerPreference = WGPUPowerPreference_HighPerformance, .featureLevel = WGPUFeatureLevel_Core },
        (WGPURequestAdapterCallbackInfo){ .mode = WGPUCallbackMode_AllowSpontaneous, .callback = on_adapter });
    for (int i = 0; i < 1000 && !g.adapter; i++) wgpuInstanceProcessEvents(g.instance);
    if (!g.adapter) return -1;
    WGPUDeviceDescriptor want = WGPU_DEVICE_DESCRIPTOR_INIT;
    want.uncapturedErrorCallbackInfo.callback = on_error;
    wgpuAdapterRequestDevice(g.adapter, &want, (WGPURequestDeviceCallbackInfo){ .mode = WGPUCallbackMode_AllowSpontaneous, .callback = on_device });
    for (int i = 0; i < 1000 && !g.device; i++) wgpuInstanceProcessEvents(g.instance);
    if (!g.device) return -1;
    g.queue = wgpuDeviceGetQueue(g.device);
    WGPUShaderSourceWGSL source = { .chain = { .sType = WGPUSType_ShaderSourceWGSL }, .code = { SHADER, sizeof SHADER } };
    g.shader = wgpuDeviceCreateShaderModule(g.device, &(WGPUShaderModuleDescriptor){ .nextInChain = &source.chain });
    WGPUSamplerDescriptor s = { .addressModeU = WGPUAddressMode_Repeat, .addressModeV = WGPUAddressMode_Repeat, .addressModeW = WGPUAddressMode_Repeat,
        .magFilter = WGPUFilterMode_Linear, .minFilter = WGPUFilterMode_Linear, .mipmapFilter = WGPUMipmapFilterMode_Linear, .lodMaxClamp = 32, .maxAnisotropy = 8 };
    g.sampler = wgpuDeviceCreateSampler(g.device, &s);
    s.maxAnisotropy = 1;
    s.addressModeU = s.addressModeV = WGPUAddressMode_ClampToEdge;
    g.blit_sampler = wgpuDeviceCreateSampler(g.device, &s);
    pipelines();
    g.blit[0] = blit_pipeline(WGPUTextureFormat_RGBA8Unorm);
    g.blit[1] = blit_pipeline(WGPUTextureFormat_RGBA8UnormSrgb);
    g.light = buffer(WGPUBufferUsage_Uniform, LIGHT);
    g.draws = buffer(WGPUBufferUsage_Uniform, MOST_DRAWS * STRIDE);
    g.side = side;
    g.color = wgpuTextureCreateView(texture(COLOR, side, side, 1, SAMPLES, WGPUTextureUsage_RenderAttachment), NULL);
    g.depth = wgpuTextureCreateView(texture(DEPTH, side, side, 1, SAMPLES, WGPUTextureUsage_RenderAttachment), NULL);
    g.target = texture(COLOR, side, side, 1, 1, WGPUTextureUsage_RenderAttachment | WGPUTextureUsage_CopySrc);
    g.resolved = wgpuTextureCreateView(g.target, NULL);
    g.readback = wgpuDeviceCreateBuffer(g.device, &(WGPUBufferDescriptor){ .usage = WGPUBufferUsage_MapRead | WGPUBufferUsage_CopyDst, .size = (uint64_t)((side * 4 + 255) & ~255u) * side });
    if (g.failed) return -1;
    WGPUAdapterInfo info = { 0 };
    wgpuAdapterGetInfo(g.adapter, &info);
    size_t m = info.device.length < n ? info.device.length : n;
    memcpy(name, info.device.data, m);
    wgpuAdapterInfoFreeMembers(info);
    return (int64_t)m;
}

int32_t stage_mesh(const uint32_t *vertices, size_t vn, const uint32_t *indices, size_t in) {
    if (!g.device || g.vertices || !vn || !in || vn * 4 % VERTEX) return -1;
    g.vertices = buffer(WGPUBufferUsage_Vertex, g.vertex_bytes = vn * 4);
    g.indices = buffer(WGPUBufferUsage_Index, g.index_bytes = in * 4);
    wgpuQueueWriteBuffer(g.queue, g.vertices, 0, vertices, vn * 4);
    wgpuQueueWriteBuffer(g.queue, g.indices, 0, indices, in * 4);
    return g.failed ? -1 : 0;
}

int32_t stage_move(uint64_t from, const uint32_t *words, size_t n) {
    if (!g.vertices || from > g.vertex_bytes / 4 || n > g.vertex_bytes / 4 - from) return -1;
    wgpuQueueWriteBuffer(g.queue, g.vertices, from * 4, words, n * 4);
    return g.failed ? -1 : 0;
}

// Uploads straight RGBA and fills its mip levels on the card. Textures are numbered from 0 in the order they arrive.
int32_t stage_texture(const uint8_t *rgba, size_t n, uint32_t w, uint32_t h, int32_t srgb) {
    if (!g.device || g.texture_count == MOST_TEXTURES || !w || !h || (uint64_t)w * h * 4 != n) return -1;
    uint32_t levels = 1;
    while ((w > h ? w : h) >> levels) levels++;
    WGPUTexture t = texture(srgb ? WGPUTextureFormat_RGBA8UnormSrgb : WGPUTextureFormat_RGBA8Unorm, w, h, levels, 1,
        WGPUTextureUsage_TextureBinding | WGPUTextureUsage_CopyDst | WGPUTextureUsage_RenderAttachment);
    wgpuQueueWriteTexture(g.queue, &(WGPUTexelCopyTextureInfo){ .texture = t, .aspect = WGPUTextureAspect_All }, rgba, n,
        &(WGPUTexelCopyBufferLayout){ .bytesPerRow = w * 4, .rowsPerImage = h }, &(WGPUExtent3D){ w, h, 1 });
    WGPUCommandEncoder encoder = wgpuDeviceCreateCommandEncoder(g.device, NULL);
    WGPURenderPipeline pipeline = g.blit[srgb != 0];
    WGPUBindGroupLayout layout = wgpuRenderPipelineGetBindGroupLayout(pipeline, 0);
    for (uint32_t level = 1; level < levels; level++) {
        WGPUTextureViewDescriptor one = WGPU_TEXTURE_VIEW_DESCRIPTOR_INIT;
        one.mipLevelCount = 1;
        one.baseMipLevel = level - 1;
        WGPUTextureView from = wgpuTextureCreateView(t, &one);
        one.baseMipLevel = level;
        WGPUTextureView to = wgpuTextureCreateView(t, &one);
        WGPUBindGroupEntry entries[] = { { .binding = 0, .textureView = from }, { .binding = 1, .sampler = g.blit_sampler } };
        WGPUBindGroup group = wgpuDeviceCreateBindGroup(g.device, &(WGPUBindGroupDescriptor){ .layout = layout, .entryCount = 2, .entries = entries });
        WGPURenderPassColorAttachment out = { .view = to, .depthSlice = WGPU_DEPTH_SLICE_UNDEFINED, .loadOp = WGPULoadOp_Clear, .storeOp = WGPUStoreOp_Store };
        WGPURenderPassEncoder pass = wgpuCommandEncoderBeginRenderPass(encoder, &(WGPURenderPassDescriptor){ .colorAttachmentCount = 1, .colorAttachments = &out });
        wgpuRenderPassEncoderSetPipeline(pass, pipeline);
        wgpuRenderPassEncoderSetBindGroup(pass, 0, group, 0, NULL);
        wgpuRenderPassEncoderDraw(pass, 3, 1, 0, 0);
        wgpuRenderPassEncoderEnd(pass);
        wgpuRenderPassEncoderRelease(pass);
        wgpuBindGroupRelease(group);
        wgpuTextureViewRelease(from);
        wgpuTextureViewRelease(to);
    }
    WGPUCommandBuffer commands = wgpuCommandEncoderFinish(encoder, NULL);
    wgpuQueueSubmit(g.queue, 1, &commands);
    wgpuCommandBufferRelease(commands);
    wgpuCommandEncoderRelease(encoder);
    wgpuBindGroupLayoutRelease(layout);
    g.textures[g.texture_count] = wgpuTextureCreateView(t, NULL);
    wgpuTextureRelease(t);
    return g.failed ? -1 : (int32_t)g.texture_count++;
}

// Draws one frame. Each record is the shader's `Draw`, then first index, index count, base vertex, 0 and four texture numbers.
int32_t stage_draw(const uint32_t *light, size_t ln, const uint32_t *bones, size_t bn, const uint32_t *draws, size_t dn) {
    ln *= 4, bn *= 4, dn *= 4;
    if (!g.vertices || ln != LIGHT || !bn || bn % 64 || dn % RECORD || dn / RECORD > MOST_DRAWS) return -1;
    if (bn > g.bone_bytes) {
        if (g.bones) wgpuBufferRelease(g.bones);
        g.bones = buffer(WGPUBufferUsage_Storage, g.bone_bytes = bn);
    }
    wgpuQueueWriteBuffer(g.queue, g.light, 0, light, ln);
    wgpuQueueWriteBuffer(g.queue, g.bones, 0, bones, bn);
    WGPUBindGroupEntry frame[] = { { .binding = 0, .buffer = g.light, .size = LIGHT }, { .binding = 1, .buffer = g.bones, .size = g.bone_bytes }, { .binding = 2, .sampler = g.sampler } };
    WGPUBindGroup shared = wgpuDeviceCreateBindGroup(g.device, &(WGPUBindGroupDescriptor){ .layout = g.groups[0], .entryCount = 3, .entries = frame });
    WGPUBindGroupEntry record = { .binding = 0, .buffer = g.draws, .size = UNIFORM };
    WGPUBindGroup each = wgpuDeviceCreateBindGroup(g.device, &(WGPUBindGroupDescriptor){ .layout = g.groups[1], .entryCount = 1, .entries = &record });
    float clear[4];
    memcpy(clear, light + 20, sizeof clear);
    WGPUCommandEncoder encoder = wgpuDeviceCreateCommandEncoder(g.device, NULL);
    WGPURenderPassColorAttachment color = { .view = g.color, .depthSlice = WGPU_DEPTH_SLICE_UNDEFINED, .resolveTarget = g.resolved,
        .loadOp = WGPULoadOp_Clear, .storeOp = WGPUStoreOp_Discard, .clearValue = { clear[0], clear[1], clear[2], clear[3] } };
    WGPURenderPassDepthStencilAttachment depth = { .view = g.depth, .depthLoadOp = WGPULoadOp_Clear, .depthStoreOp = WGPUStoreOp_Discard, .depthClearValue = 1 };
    WGPURenderPassEncoder pass = wgpuCommandEncoderBeginRenderPass(encoder, &(WGPURenderPassDescriptor){ .colorAttachmentCount = 1, .colorAttachments = &color, .depthStencilAttachment = &depth });
    wgpuRenderPassEncoderSetVertexBuffer(pass, 0, g.vertices, 0, g.vertex_bytes);
    wgpuRenderPassEncoderSetIndexBuffer(pass, g.indices, WGPUIndexFormat_Uint32, 0, g.index_bytes);
    wgpuRenderPassEncoderSetBindGroup(pass, 0, shared, 0, NULL);
    for (uint32_t i = 0; i < dn / RECORD; i++) {
        const uint8_t *at = (const uint8_t *)draws + i * RECORD;
        uint32_t kind, call[8], offset = i * STRIDE;
        memcpy(&kind, at + KIND, 4);
        memcpy(call, at + UNIFORM, sizeof call);
        if (kind >= KINDS) { g.failed = 1; break; }
        wgpuQueueWriteBuffer(g.queue, g.draws, offset, at, UNIFORM);
        WGPUBindGroupEntry maps[4];
        for (uint32_t m = 0; m < 4; m++) {
            if (call[4 + m] >= g.texture_count) call[4 + m] = 0;
            maps[m] = (WGPUBindGroupEntry){ .binding = m, .textureView = g.textures[call[4 + m]] };
        }
        WGPUBindGroup textures = wgpuDeviceCreateBindGroup(g.device, &(WGPUBindGroupDescriptor){ .layout = g.groups[2], .entryCount = 4, .entries = maps });
        wgpuRenderPassEncoderSetPipeline(pass, g.pipelines[kind]);
        wgpuRenderPassEncoderSetBindGroup(pass, 1, each, 1, &offset);
        wgpuRenderPassEncoderSetBindGroup(pass, 2, textures, 0, NULL);
        wgpuRenderPassEncoderDrawIndexed(pass, call[1], 1, call[0], (int32_t)call[2], 0);
        wgpuBindGroupRelease(textures);
    }
    wgpuRenderPassEncoderEnd(pass);
    WGPUCommandBuffer commands = wgpuCommandEncoderFinish(encoder, NULL);
    wgpuQueueSubmit(g.queue, 1, &commands);
    wgpuCommandBufferRelease(commands);
    wgpuRenderPassEncoderRelease(pass);
    wgpuCommandEncoderRelease(encoder);
    wgpuBindGroupRelease(shared);
    wgpuBindGroupRelease(each);
    return g.failed ? -1 : 0;
}

// Copies the last frame out as RGBA rows, top first.
int32_t stage_read(uint8_t *into, size_t n) {
    const uint32_t row = g.side * 4, padded = (row + 255) & ~255u;
    if (!g.target || n != (size_t)row * g.side) return -1;
    WGPUCommandEncoder encoder = wgpuDeviceCreateCommandEncoder(g.device, NULL);
    wgpuCommandEncoderCopyTextureToBuffer(encoder, &(WGPUTexelCopyTextureInfo){ .texture = g.target, .aspect = WGPUTextureAspect_All },
        &(WGPUTexelCopyBufferInfo){ .buffer = g.readback, .layout = { .bytesPerRow = padded, .rowsPerImage = g.side } }, &(WGPUExtent3D){ g.side, g.side, 1 });
    WGPUCommandBuffer commands = wgpuCommandEncoderFinish(encoder, NULL);
    wgpuQueueSubmit(g.queue, 1, &commands);
    wgpuCommandBufferRelease(commands);
    wgpuCommandEncoderRelease(encoder);
    int done = 0;
    wgpuBufferMapAsync(g.readback, WGPUMapMode_Read, 0, (size_t)padded * g.side, (WGPUBufferMapCallbackInfo){ .mode = WGPUCallbackMode_AllowSpontaneous, .callback = on_map, .userdata1 = &done });
    while (!done && !g.failed) wgpuDevicePoll(g.device, 1, NULL);
    if (done != 1) return -1;
    const uint8_t *from = wgpuBufferGetConstMappedRange(g.readback, 0, (size_t)padded * g.side);
    for (uint32_t y = 0; y < g.side; y++) memcpy(into + y * row, from + y * padded, row);
    wgpuBufferUnmap(g.readback);
    return 0;
}
