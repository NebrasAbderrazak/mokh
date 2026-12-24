"use client";
/** A phone photo, made small enough to send: longest side `max` px, JPEG. */
export type Shot = { media_type: "image/jpeg"; data: string };
export async function shrink(file: File, max = 1600): Promise<Shot> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const url = c.toDataURL("image/jpeg", 0.82);
  return { media_type: "image/jpeg", data: url.slice(url.indexOf(",") + 1) };
}
