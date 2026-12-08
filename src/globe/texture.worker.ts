// Decodes a terrain texture off the main thread; the ImageBitmap is transferred back
// already decoded, so the first GPU upload does not also decode a 4k JPEG.
type Input = { url: string };
const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<Input>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

ctx.onmessage = async (event: MessageEvent<Input>) => {
  try {
    const response = await fetch(event.data.url);
    if (!response.ok) throw new Error(`texture: HTTP ${response.status}`);
    // Texture.flipY is ignored for ImageBitmap, so match TextureLoader's default
    // top-left origin here; without it every map is uploaded upside down.
    const bitmap = await createImageBitmap(await response.blob(), {
      imageOrientation: 'flipY',
    });
    ctx.postMessage({ ok: true, bitmap }, [bitmap]);
  } catch (error) {
    ctx.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
