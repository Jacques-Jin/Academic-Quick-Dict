import { clampRect, roundRect, type Rect } from '../capture/cropRect';
import type { CaptureImage, ImageCodec } from './types';

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('图片编码失败'));
    }, 'image/png');
  });
}

/** 浏览器实现：createImageBitmap 解码与裁剪，canvas 负责生成展示与 OCR 用的 PNG */
export const browserCodec: ImageCodec = {
  async decode(blob: Blob): Promise<CaptureImage> {
    const bitmap = await createImageBitmap(blob);
    return {
      width: bitmap.width,
      height: bitmap.height,
      url: URL.createObjectURL(blob),
      source: bitmap,
      blob,
    };
  },

  async crop(image: CaptureImage, rect: Rect): Promise<CaptureImage> {
    const clamped = roundRect(clampRect(rect, image));
    const bitmap = await createImageBitmap(
      image.source as ImageBitmap,
      clamped.x,
      clamped.y,
      clamped.width,
      clamped.height,
    );
    const canvas = document.createElement('canvas');
    canvas.width = clamped.width;
    canvas.height = clamped.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('浏览器不支持 canvas 2D');
    context.drawImage(bitmap, 0, 0);
    const blob = await toBlob(canvas);
    return { width: clamped.width, height: clamped.height, url: URL.createObjectURL(blob), source: bitmap, blob };
  },

  release(image: CaptureImage): void {
    URL.revokeObjectURL(image.url);
    const bitmap = image.source as ImageBitmap;
    if (typeof bitmap?.close === 'function') bitmap.close();
  },
};
