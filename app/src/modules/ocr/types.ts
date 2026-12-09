import type { Rect } from '../capture/cropRect';

export interface OcrWord {
  text: string;
  bbox: Rect;
  confidence: number;
}

/** 一张可展示、可裁剪、可送 OCR 的图 */
export interface CaptureImage {
  width: number;
  height: number;
  /** 展示用 URL */
  url: string;
  /** 裁剪用的原始位图（浏览器为 ImageBitmap） */
  source: unknown;
  /** 送 OCR 的图像数据；tesseract.js 不接受 ImageBitmap，统一用 Blob */
  blob: Blob;
}

/** 词级 OCR 引擎；测试里注入假实现 */
export interface OcrEngine {
  /** 识别整张图，bbox 相对该图 */
  recognize(image: CaptureImage): Promise<OcrWord[]>;
  dispose(): Promise<void>;
}

/** 图片解码与裁剪；浏览器用 createImageBitmap，测试里注入假实现 */
export interface ImageCodec {
  decode(blob: Blob): Promise<CaptureImage>;
  crop(image: CaptureImage, rect: Rect): Promise<CaptureImage>;
  release(image: CaptureImage): void;
}
