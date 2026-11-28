// Nguồn hình cho bản ghi của trang /phone.
// Bản Windows đã có sẵn luồng hình của điện thoại giả. Trình duyệt thì không đọc được điểm ảnh của một khung nhúng
// khác nguồn, nên phải xin chụp chính tab này rồi cắt đúng vùng trang web (Region Capture, Chrome/Edge 104+).

import { phoneDevice } from "./phoneLayout";

export type PhoneSource = {
  /** Rãnh hình của nguồn; toàn bộ khung hình của nó là vùng trang web. Bộ ghi đọc khung hình thẳng từ đây. */
  track: MediaStreamTrack;
  /** Video đang phát chính rãnh đó: dùng để biết hình đã sẵn sàng, và để vẽ khi không đọc thẳng được từ rãnh. */
  video: HTMLVideoElement;
  /** Luồng có tiếng của trang, nếu lấy được. */
  audio: MediaStream | null;
  /** Dọn nguồn khi ghi xong. */
  release: () => void;
  /** Đăng ký nhận tin khi nguồn tự tắt (người dùng bấm "Dừng chia sẻ"). */
  onEnded: (callback: () => void) => void;
};

type CropTargetStatic = { fromElement: (element: Element) => Promise<unknown> };
type CroppableTrack = MediaStreamTrack & { cropTo?: (target: unknown) => Promise<void> };

export function canCaptureTab() {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function"
    && typeof (globalThis as { CropTarget?: CropTargetStatic }).CropTarget?.fromElement === "function";
}

/**
 * Xin chụp tab hiện tại và cắt theo `target`. Phải được gọi ngay trong một lần nhấp chuột:
 * getDisplayMedia đứng đầu hàm, trước mọi `await`, vì trình duyệt chỉ cho gọi khi còn hiệu lực thao tác của người dùng.
 */
export async function captureTabRegion(target: HTMLElement): Promise<PhoneSource> {
  if (!canCaptureTab()) throw new Error("Không ghi được ở trình duyệt này. Hãy dùng Chrome hoặc Edge trên máy tính, hoặc bản Windows của ứng dụng.");
  let stream: MediaStream;
  // Xin hình lớn hơn vùng cần cắt thì Chromium bật "chụp HiDPI": trong lúc chụp nó dựng cả tab ở tỉ lệ cao hơn (tối đa
  // gấp đôi) mà không đổi bố cục, nên vùng trang web nét hơn hẳn số điểm ảnh đang hiện trên màn hình.
  // Xin vừa đủ để chạm mức 3 điểm ảnh mỗi pt của máy thật; hơn nữa chỉ tốn máy.
  const rect = target.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const boost = Math.min(2, Math.max(1, phoneDevice.width * phoneDevice.pixelRatio / Math.max(1, rect.width * ratio)));
  const size = { width: { max: Math.round(rect.width * ratio * boost) }, height: { max: Math.round(rect.height * ratio * boost) } };
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 60 }, ...size },
      // Tiếng của trang là nhạc và video chứ không phải giọng nói: tắt khử ồn, khử vọng và tự chỉnh âm lượng.
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      // Các gợi ý này chưa có trong kiểu của TypeScript: đưa tab hiện tại lên đầu và không mời chọn cả màn hình.
      preferCurrentTab: true, selfBrowserSurface: "include", surfaceSwitching: "exclude", monitorTypeSurfaces: "exclude",
    } as DisplayMediaStreamOptions);
  } catch {
    throw new Error("Không có quyền chụp tab nên chưa ghi được. Hãy bấm ghi lại và cho phép chia sẻ tab này.");
  }
  const stopAll = () => stream.getTracks().forEach(track => track.stop());
  const track = stream.getVideoTracks()[0] as CroppableTrack | undefined;
  try {
    if (!track?.cropTo) throw new Error("no-crop");
    const cropTarget = await (globalThis as unknown as { CropTarget: CropTargetStatic }).CropTarget.fromElement(target);
    // Chỉ cắt được khi thứ đang chụp chính là tab này; chọn tab hay cửa sổ khác thì lệnh này báo lỗi.
    await track.cropTo(cropTarget);
  } catch {
    stopAll();
    throw new Error("Không ghi được vì thứ đang chia sẻ không phải tab này. Hãy bấm ghi lại và chọn \"Tab này\".");
  }
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  // Phải nằm trong trang thì trình duyệt mới giải mã đều; đặt nó nhỏ và trong suốt để không lọt vào hình chụp.
  video.style.cssText = "position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none";
  video.srcObject = new MediaStream([track]);
  document.body.appendChild(video);
  try { await video.play(); } catch { /* Sẽ được phát hiện ở bước chờ khung hình đầu tiên. */ }
  return {
    track, video, audio: stream.getAudioTracks().length ? stream : null,
    release: () => { stopAll(); video.srcObject = null; video.remove(); },
    onEnded: callback => track.addEventListener("ended", callback, { once: true }),
  };
}

/** Chờ video có khung hình đầu tiên, và (nếu cho `aspect`) chờ tới khi khung hình đã được cắt đúng tỉ lệ. */
export function waitForFrames(video: HTMLVideoElement, aspect: number | null, timeout = 8000) {
  return new Promise<void>((resolve, reject) => {
    const started = performance.now();
    const check = () => {
      const ready = video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
      const cropped = ready && (aspect === null || Math.abs(video.videoWidth / video.videoHeight / aspect - 1) < .04);
      if (cropped) { resolve(); return; }
      // Tỉ lệ có thể lệch đôi chút vì làm tròn điểm ảnh; đã có hình mà chờ quá 1,5 giây thì cứ ghi.
      if (ready && performance.now() - started > 1500) { resolve(); return; }
      if (performance.now() - started > timeout) { reject(new Error("Không nhận được hình của trang để ghi. Hãy thử lại.")); return; }
      window.setTimeout(check, 50);
    };
    check();
  });
}
