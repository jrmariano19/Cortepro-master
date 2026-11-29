// Decode WebM/AV1 locally via WebCodecs. Terminating this worker cancels the job.
importScripts('./vendor/media/mediabunny.js');
self.onmessage = async ({ data: { file, limit } }) => {
  const m = Mediabunny;
  const input = new m.Input({ formats: [m.WEBM, m.MATROSKA], source: new m.BlobSource(file) });
  let av1 = false;
  try {
    const track = await input.getPrimaryVideoTrack();
    av1 = track && await track.getCodec() === 'av1';
    if (!av1) { postMessage({ type: 'skip' }); return; }
    if (!await track.canDecode()) throw new Error('Este navegador não consegue decodificar vídeo AV1. Tente o Chrome atualizado.');
    const w = await track.getDisplayWidth(), h = await track.getDisplayHeight();
    const factor = limit ? Math.min(1, 1280 / Math.max(w, h), 720 / Math.min(w, h)) : 1;
    const width = Math.max(2, 2 * Math.floor(w * factor / 2));
    const height = Math.max(2, 2 * Math.floor(h * factor / 2));
    const direct = await m.canEncodeVideo('avc', { width, height });
    const target = new m.BufferTarget();
    const output = new m.Output({ target, format: direct ? new m.Mp4OutputFormat() : new m.WebMOutputFormat() });
    if (direct && await input.getPrimaryAudioTrack() && !await m.canEncodeAudio('aac')) {
      importScripts('./vendor/media/aac.js');
      MediabunnyAacEncoder.registerAacEncoder();
    }
    const conversion = await m.Conversion.init({
      input, output, tracks: 'primary',
      video: { codec: direct ? 'avc' : 'vp8', width, height, fit: 'contain', quality: m.QUALITY_MEDIUM },
      audio: direct ? { codec: 'aac', bitrate: 128000 } : {},
    });
    if (!conversion.isValid || conversion.discardedTracks.length) {
      throw new Error('O navegador não conseguiu preparar todas as faixas de vídeo e áudio deste AV1.');
    }
    let last = -1;
    conversion.onProgress = ratio => {
      const percent = Math.min(99, Math.floor(ratio * (direct ? 100 : 50)));
      if (percent !== last) { last = percent; postMessage({ type: 'progress', percent }); }
    };
    await conversion.execute();
    postMessage({ type: direct ? 'mp4' : 'intermediate', buffer: target.buffer }, [target.buffer]);
  } catch (error) {
    postMessage(av1 ? { type: 'error', message: error.message } : { type: 'skip' });
  } finally {
    input.dispose();
  }
};
