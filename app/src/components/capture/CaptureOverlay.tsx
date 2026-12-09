import { useCallback, useEffect, useRef, useState } from 'react';
import { useEscapeChain } from '../../hooks/useGlobalShortcuts';
import { usePin } from '../../modules/capture/pinState';
import type { Rect } from '../../modules/capture/cropRect';
import { CropBox } from './CropBox';

/** 确认后选区整体闪亮的时长（设计文档 6：约 180 ms） */
export const FLASH_MS = 180;

/** 裁剪态：压暗 60%、十字光标；等待粘贴时给出提示 */
export function CaptureOverlay() {
  const pin = usePin();
  const { start, cancel } = pin;
  const [flash, setFlash] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!flash) return undefined;
    const timer = setTimeout(() => setFlash(false), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  // 全局 Ctrl+V：剪贴板里有图片就直接进入裁剪态
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
        const file = item.getAsFile();
        if (!file) continue;
        event.preventDefault();
        void start(file);
        return;
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [start]);

  const cropping = pin.phase === 'cropping' && pin.image !== null;
  const awaiting = pin.phase === 'awaiting';

  // 等待粘贴时还没有裁剪框，Esc 由这里取消
  useEscapeChain(
    useCallback(() => {
      cancel();
      return true;
    }, [cancel]),
    awaiting,
    -5,
  );

  if (!cropping && !awaiting && !flash) return null;

  return (
    <div className={flash ? 'capture-overlay capture-overlay--flash' : 'capture-overlay'} role="dialog" aria-label="取词裁剪">
      {awaiting ? (
        <div className="capture-overlay__await">
          <div className="capture-overlay__title">按 Ctrl+V 粘贴截图</div>
          <div className="capture-overlay__hint">也可以直接选一张图片</div>
          <div className="capture-overlay__actions">
            <button type="button" className="ghost-button" onClick={() => fileRef.current?.click()}>
              选择图片
            </button>
            <button type="button" className="ghost-button" onClick={pin.cancel}>
              取消
            </button>
          </div>
          <input
            ref={fileRef}
            className="capture-overlay__file"
            type="file"
            accept="image/*"
            aria-label="选择取词图片"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void pin.start(file);
            }}
          />
        </div>
      ) : null}

      {pin.image ? (
        <CropBox
          image={pin.image}
          frozen={flash || !cropping}
          onConfirm={(rect: Rect) => {
            setFlash(true);
            void pin.confirm(rect);
          }}
          onCancel={pin.cancel}
        />
      ) : null}
    </div>
  );
}
