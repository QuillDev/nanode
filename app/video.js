// Single AVC track, fixed frame rate, one chunk, no reordered frames.
function mp4(samples, avcC, size, fps) {
  const word = (n) => Uint8Array.of(n >>> 8, n);
  const ints = (...values) => {
    const data = new DataView(new ArrayBuffer(4 * values.length));
    values.forEach((n, i) => data.setUint32(i * 4, n));
    return data.buffer;
  };
  function box(type, ...parts) {
    const body = new Blob(parts);
    return new Blob([ints(8 + body.size), type, body]);
  }
  const full = (type, ...parts) => box(type, ints(0), ...parts);
  const matrix = ints(65536, 0, 0, 0, 65536, 0, 0, 0, 1 << 30);
  const count = samples.length;
  const ftyp = box("ftyp", "isom", ints(512), "isomiso2avc1mp41");
  const mvhd = full(
    "mvhd",
    ints(0, 0, fps, count, 65536, 1 << 24, 0, 0),
    matrix,
    new Uint8Array(24),
    ints(2),
  );
  const tkhd = box("tkhd", ints(7, 0, 0, 1, 0, count, 0, 0, 0, 0), matrix, ints(size << 16, size << 16));
  const mdhd = full("mdhd", ints(0, 0, fps, count), word(0x55c4), word(0));
  const hdlr = full("hdlr", ints(0), "vide", ints(0, 0, 0), "Video\0");
  const dinf = box("dinf", full("dref", ints(1), box("url ", ints(1))));
  const avc1 = box(
    "avc1",
    ints(0, 1, 0, 0, 0, 0),
    word(size),
    word(size),
    ints(72 << 16, 72 << 16, 0),
    word(1),
    new Uint8Array(32),
    word(24),
    word(65535),
    box("avcC", avcC),
  );
  const keys = samples.flatMap((s, i) => (s.type === "key" ? [i + 1] : []));
  const stbl = box(
    "stbl",
    full("stsd", ints(1), avc1),
    full("stts", ints(1, count, 1)),
    full("stss", ints(keys.length, ...keys)),
    full("stsc", ints(1, 1, count, 1)),
    full("stsz", ints(0, count, ...samples.map((s) => s.byteLength))),
    full("stco", ints(1, ftyp.size + 8)),
  );
  const minf = box("minf", box("vmhd", ints(1, 0, 0)), dinf, stbl);
  const moov = box("moov", mvhd, box("trak", tkhd, box("mdia", mdhd, hdlr, minf)));
  const mdat = box(
    "mdat",
    ...samples.map((s) => {
      const bytes = new Uint8Array(s.byteLength);
      s.copyTo(bytes);
      return bytes;
    }),
  );
  return new Blob([ftyp, mdat, moov], { type: "video/mp4" });
}

export async function encodeVideo(canvas, fps, count, draw) {
  if (!window.VideoEncoder) throw Error("Video encoding needs a recent WebView2 runtime");
  const width = canvas.width;
  const base = {
    width,
    height: width,
    framerate: fps,
    bitrate: width > 1080 ? 20_000_000 : 7_000_000,
    bitrateMode: "variable",
    latencyMode: "quality",
    avc: { format: "avc" },
  };
  const level = width > 1080 ? "33" : "28";
  for (const hardwareAcceleration of ["prefer-hardware", "prefer-software"]) {
    const config = { ...base, codec: `avc1.6400${level}`, hardwareAcceleration };
    if (!(await VideoEncoder.isConfigSupported(config)).supported) continue;
    const samples = [];
    const timestamp = (i) => Math.round((i * 1e6) / fps);
    let avcC, failure, resume;
    const encoder = new VideoEncoder({
      output(chunk, meta) {
        avcC ??= meta.decoderConfig?.description;
        samples.push(chunk);
      },
      error(e) {
        failure = e;
        resume?.();
      },
    });
    encoder.ondequeue = () => resume?.();
    try {
      encoder.configure(config);
      for (let i = 0; i < count; i++) {
        while (!failure && encoder.encodeQueueSize >= 5)
          await new Promise((resolve) => {
            resume = resolve;
          });
        if (failure) throw failure;
        await draw(i);
        const frame = new VideoFrame(canvas, {
          timestamp: timestamp(i),
          duration: timestamp(i + 1) - timestamp(i),
        });
        try {
          encoder.encode(frame, { keyFrame: i % (fps * 4) === 0 });
        } finally {
          frame.close();
        }
      }
      await encoder.flush();
      if (!avcC || samples.length !== count || samples.some((s, i) => s.timestamp !== timestamp(i))) {
        failure = Error("Encoder did not return all frames in order");
        throw failure;
      }
      return { video: mp4(samples, avcC, width, fps), hardwareAcceleration };
    } catch (err) {
      if (hardwareAcceleration !== "prefer-hardware" || (!failure && encoder.state !== "closed")) throw err;
    } finally {
      if (encoder.state !== "closed") encoder.close();
    }
  }
  throw Error("No H.264 encoder available on this PC");
}
