"use client";

import { useEffect, useRef, useState, type CompositionEvent, type FormEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import type { PhonePageState } from "../utils/desktop";
import type { PhoneSource } from "../utils/phoneCapture";
import { routePhoneKey } from "../utils/phoneInput";
import { phoneDevice } from "../utils/phoneLayout";
import type { PhoneTouch } from "../utils/renderPhone";

export const emptyPhoneState: PhonePageState = { url: "", title: "", loading: false, canGoBack: false, canGoForward: false, themeColor: null, pageColor: null, error: "" };

/** Dấu chạm còn hiện thêm chừng này sau khi nhấc tay, để người xem video kịp thấy. */
const touchFadeMs = 260;

/**
 * Điện thoại giả của bản Windows: mở cửa sổ dựng ẩn, nhận luồng hình 1284×2778 của nó để xem trước và ghi,
 * và chuyển chuột, con lăn, bàn phím của người dùng vào trang. `viewportHeight` là chiều cao vùng trang web tính theo pt.
 */
export function useDesktopPhone(enabled: boolean, viewportHeight: number) {
  const [state, setState] = useState<PhonePageState>(emptyPhoneState);
  // Luồng hình và tiếng của điện thoại giả; null là chưa có.
  const [media, setMedia] = useState<MediaStream | null>(null);
  const [failure, setFailure] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const keyboard = useRef<HTMLTextAreaElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const height = useRef(viewportHeight);
  const composing = useRef(false);
  // `inside` là con trỏ đang nằm trên màn hình điện thoại (kể cả khi không nhấn), để bản ghi vẽ được chấm tròn theo con trỏ.
  const touch = useRef({ x: 0, y: 0, down: false, inside: false, released: -Infinity });

  // Khai báo trước hiệu ứng mở máy để lần mở đầu tiên đã có đúng chiều cao.
  useEffect(() => {
    height.current = viewportHeight;
    if (enabled) void window.desktop?.phone?.resize({ height: viewportHeight });
  }, [enabled, viewportHeight]);

  useEffect(() => {
    const bridge = enabled ? window.desktop?.phone : undefined;
    if (!bridge) return;
    let alive = true;
    const unsubscribe = bridge.onState(next => { if (alive) setState(next); });
    void (async () => {
      try {
        const initial = await bridge.open({ height: height.current });
        if (!alive) return;
        if (initial) setState(initial);
        // Trong bản Windows, getDisplayMedia không hỏi gì: tiến trình chính trao thẳng hình và tiếng của điện thoại giả.
        const captured = await navigator.mediaDevices.getDisplayMedia({
          video: { width: { ideal: phoneDevice.width * phoneDevice.pixelRatio }, height: { ideal: phoneDevice.height * phoneDevice.pixelRatio }, frameRate: { ideal: 60 } },
          // Tiếng của trang là nhạc và video chứ không phải giọng nói: tắt khử ồn, khử vọng, tự chỉnh âm lượng và giữ stereo.
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
        });
        if (!alive) { captured.getTracks().forEach(track => track.stop()); return; }
        stream.current = captured;
        if (video.current) { video.current.srcObject = captured; void video.current.play().catch(() => {}); }
        setMedia(captured);
      } catch {
        if (alive) setFailure("Không khởi động được điện thoại giả. Hãy đóng rồi mở lại ứng dụng.");
      }
    })();
    return () => {
      alive = false;
      unsubscribe();
      stream.current?.getTracks().forEach(track => track.stop());
      stream.current = null;
      bridge.close();
    };
  }, [enabled]);

  // Con lăn phải chặn được cuộn trang, mà React gắn sự kiện này ở chế độ không chặn được.
  useEffect(() => {
    const element = surface.current;
    const bridge = enabled ? window.desktop?.phone : undefined;
    if (!element || !bridge) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const unit = event.deltaMode === 1 ? 40 : 1;
      bridge.input({
        type: "mouseWheel",
        x: (event.clientX - rect.left) / rect.width * phoneDevice.width, y: (event.clientY - rect.top) / rect.height * height.current,
        // Electron tính chiều dương là cuộn lên, ngược với trình duyệt.
        deltaX: -event.deltaX * unit, deltaY: -event.deltaY * unit,
      });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [enabled]);

  const bridge = () => (enabled ? window.desktop?.phone : undefined);
  const locate = (event: PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width * phoneDevice.width, y: (event.clientY - rect.top) / rect.height * height.current };
  };
  const within = (point: { x: number; y: number }) => point.x >= 0 && point.y >= 0 && point.x <= phoneDevice.width && point.y <= height.current;
  function release(event: PointerEvent<HTMLElement>) {
    if (!touch.current.down) return;
    const point = locate(event);
    touch.current = { ...point, down: false, inside: within(point), released: performance.now() };
    // Con trỏ đổi lại thành chấm tròn lúc không nhấn (xem .phone-touch trong globals.css).
    delete event.currentTarget.dataset.down;
    bridge()?.input({ type: "mouseUp", ...point });
  }
  function flushText() {
    const element = keyboard.current;
    if (!element?.value) return;
    bridge()?.insertText(element.value);
    element.value = "";
  }

  /** Gắn vào lớp phủ trên video: chuột trái đóng vai ngón tay. Điện thoại không có rê chuột nên chỉ gửi khi đang nhấn. */
  const surfaceHandlers = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      keyboard.current?.focus({ preventScroll: true });
      const point = locate(event);
      touch.current = { ...point, down: true, inside: true, released: -Infinity };
      event.currentTarget.dataset.down = "";
      bridge()?.focus();
      bridge()?.input({ type: "mouseDown", ...point, clickCount: 1 });
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const point = locate(event);
      touch.current = { ...touch.current, ...point, inside: within(point) };
      // Điện thoại không có "rê chuột": trang chỉ nhận chuyển động khi ngón tay đang đặt trên màn hình.
      if (touch.current.down) bridge()?.input({ type: "mouseMove", ...point, modifiers: ["leftbuttondown"] });
    },
    onPointerLeave() { touch.current = { ...touch.current, inside: false }; },
    onPointerUp: release,
    onPointerCancel: release,
    // Nhấn chuột lên một vùng không nhận tiêu điểm sẽ kéo tiêu điểm về trang, làm ô nhập ẩn mất phím. Chặn hành vi đó.
    onMouseDown(event: MouseEvent<HTMLElement>) { event.preventDefault(); },
    onContextMenu(event: MouseEvent<HTMLElement>) { event.preventDefault(); },
  };

  /** Gắn vào ô nhập ẩn: nó hứng chữ (kể cả bộ gõ tiếng Việt và dán) rồi chèn vào trang; phím điều khiển đi thẳng sang trang. */
  const keyboardHandlers = {
    onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
      const route = routePhoneKey(event.nativeEvent);
      if (route.kind === "text") return;
      event.preventDefault();
      if (route.kind !== "key") return;
      bridge()?.input({ type: "keyDown", keyCode: route.keyCode, modifiers: route.modifiers });
      if (route.char) bridge()?.input({ type: "char", keyCode: route.char, modifiers: route.modifiers });
    },
    onKeyUp(event: KeyboardEvent<HTMLTextAreaElement>) {
      const route = routePhoneKey(event.nativeEvent);
      if (route.kind === "key") bridge()?.input({ type: "keyUp", keyCode: route.keyCode, modifiers: route.modifiers });
    },
    onInput(event: FormEvent<HTMLTextAreaElement>) {
      // Đang ghép chữ thì chờ bộ gõ chốt, nếu không sẽ chèn cả những chữ gõ dở.
      if (!composing.current && !(event.nativeEvent as InputEvent).isComposing) flushText();
    },
    onCompositionStart() { composing.current = true; },
    onCompositionEnd(event: CompositionEvent<HTMLTextAreaElement>) {
      composing.current = false;
      if (event.currentTarget.value) flushText();
    },
  };

  /**
   * Dấu chạm cho bản ghi. `follow` là chấm tròn đi theo con trỏ suốt lúc nó nằm trên màn hình, như chế độ thiết bị của trình duyệt;
   * không thì chấm chỉ hiện lúc nhấn và tan dần sau khi nhấc tay.
   */
  function getTouch(follow: boolean): PhoneTouch | null {
    const { x, y, down, inside, released } = touch.current;
    if (down) return { x, y, strength: 1, pressed: true };
    if (follow && inside) return { x, y, strength: 1 };
    const fade = 1 - (performance.now() - released) / touchFadeMs;
    return fade > 0 ? { x, y, strength: fade } : null;
  }

  /** Nguồn hình cho bộ ghi: chính video xem trước. Không có gì để dọn vì luồng còn dùng cho giao diện. */
  async function getSource(): Promise<PhoneSource> {
    const track = stream.current?.getVideoTracks()[0];
    if (!video.current || !stream.current || !track) throw new Error("Không có hình của điện thoại giả để ghi. Hãy mở lại trang.");
    return { track, video: video.current, audio: stream.current, release: () => {}, onEnded: () => {} };
  }

  return {
    state, streaming: media !== null, media, failure, video, surface, keyboard, surfaceHandlers, keyboardHandlers, getTouch, getSource,
    navigate: (url: string) => { void bridge()?.navigate(url); },
    command: (name: "back" | "forward" | "reload" | "stop") => bridge()?.command(name),
  };
}
