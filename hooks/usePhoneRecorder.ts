"use client";

import { useEffect, useRef, useState } from "react";
import type { VideoFormat } from "../types/studio";
import { isDesktopApp } from "../utils/desktop";
import { createFrameFeed, frameFeedDelayMs } from "../utils/frameFeed";
import { waitForFrames, type PhoneSource } from "../utils/phoneCapture";
import { phoneContentRect, type PhoneChrome, type PhoneLayout } from "../utils/phoneLayout";
import { containerOf, createFramePacer, describeCodecs, pickRecordingFormat, recordingFrameRate } from "../utils/recordingQuality";
import { drawPhoneLayer, isPageBackground, phoneVideoBitsPerSecond, renderPhoneFrame, type PhoneAppearance, type PhoneTouch } from "../utils/renderPhone";

/** Bản ghi nằm trong bộ nhớ, nên có giới hạn để một lần quên bấm dừng không làm đầy máy. */
export const phoneMaxSeconds = 600;

type StartOptions = {
  /** Lấy nguồn hình. Ở trình duyệt việc này mở hộp thoại chia sẻ tab, nên nó được gọi ngay đầu, trong cú nhấp của người dùng. */
  acquire: () => Promise<PhoneSource>;
  layout: PhoneLayout; chrome: PhoneChrome; format: VideoFormat;
  /** Hỏi lại mỗi khung hình: giờ, tên miền và màu thanh trạng thái có thể đổi khi người dùng chuyển trang giữa lúc ghi. */
  getAppearance: () => PhoneAppearance;
  getTouch?: () => PhoneTouch | null;
  /** Tên miền đang xem, để đặt tên tệp. */
  name: string;
};
export type PhoneRecording = { url: string; filename: string; size: number; width: number; height: number; frameRate: number; seconds: number; format: VideoFormat; requestedFormat: VideoFormat; codecs: string };

const aborted = () => new DOMException("Đã hủy", "AbortError");

export function usePhoneRecorder() {
  const [status, setStatus] = useState<"idle" | "preparing" | "recording" | "stopping">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<PhoneRecording | null>(null);
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const frame = useRef(0);
  const resultUrl = useRef<string | null>(null);
  const generation = useRef({ value: 0 });
  const busy = useRef(false);
  const dispose = useRef<(() => void) | null>(null);
  const mounted = useRef(true);

  function cleanup() {
    cancelAnimationFrame(frame.current);
    dispose.current?.();
    dispose.current = null;
  }

  function stop() {
    generation.current.value++;
    if (recorder.current && recorder.current.state !== "inactive") {
      setStatus("stopping");
      recorder.current.stop();
    } else if (busy.current) setStatus("stopping");
  }

  async function start(options: StartOptions) {
    if (busy.current) return;
    if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function" || typeof AudioContext === "undefined") {
      setError("Trình duyệt chưa hỗ trợ ghi hình. Hãy mở bằng Chrome hoặc Edge trên máy tính."); return;
    }
    const output = pickRecordingFormat(options.format);
    if (!output) { setError("Trình duyệt chưa hỗ trợ xuất MP4 hay WebM. Hãy thử Chrome hoặc Edge."); return; }

    busy.current = true;
    const request = ++generation.current.value;
    const live = () => generation.current.value === request;
    setError(""); setElapsed(0); setStatus("preparing");
    const disposers: (() => void)[] = [];
    dispose.current = () => { while (disposers.length) disposers.pop()?.(); };
    try {
      const source = await options.acquire();
      disposers.push(source.release);
      if (!live()) throw aborted();
      const { layout, chrome } = options;
      const content = phoneContentRect(layout, chrome);
      await waitForFrames(source.video, content.width / content.height);
      if (!live()) throw aborted();

      const canvas = document.createElement("canvas");
      canvas.width = layout.width; canvas.height = layout.height;
      const ctx = canvas.getContext("2d", { alpha: false });
      const layer = document.createElement("canvas");
      layer.width = layout.width; layer.height = layout.height;
      const layerCtx = layer.getContext("2d");
      if (!ctx || !layerCtx) throw new Error("Không tạo được khung vẽ. Hãy thử lại.");
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      // Vẽ bằng đúng phông của giao diện, và đợi phông tải xong để giờ trên thanh trạng thái không bị lệch.
      const fontFamily = getComputedStyle(document.body).fontFamily;
      await document.fonts?.ready;
      if (!live()) throw aborted();

      // Đọc khung hình thẳng từ rãnh và phát lại đều nhịp; trình duyệt không hỗ trợ thì vẽ từ thẻ video.
      const feed = createFrameFeed(source.track);
      if (feed) disposers.push(feed.stop);

      // Canvas phụ giữ bản chép khung hình cho nền "trang web mờ"; chỉ dùng khi chọn nền đó.
      const backdropPage = document.createElement("canvas");

      // Nền, thân máy và các thanh của iOS chỉ dựng lại khi có gì đổi (bóng đổ rất tốn); mỗi khung hình chỉ chép lại.
      let layerKey = "";
      // `time` là mốc của nhịp vẽ (rAF), bám theo nhịp quét màn hình nên rất đều. Dùng đồng hồ lúc vẽ thì mốc rung vài mili giây,
      // và khi nó rơi sát ranh giới giữa hai khung hình thì bản ghi lặp rồi bỏ khung liên tục.
      const draw = (time = performance.now()) => {
        const look = options.getAppearance();
        const key = JSON.stringify(look);
        if (key !== layerKey) { layerKey = key; drawPhoneLayer(layerCtx, layout, { ...look, fontFamily, bare: false }); }
        const { video } = source;
        const frame = feed?.pick(time) ?? null;
        const ready = video.readyState >= 2 && video.videoWidth > 0;
        renderPhoneFrame(ctx, {
          layout, chrome, layer, source: frame ?? (ready ? video : null),
          crop: frame ? { x: 0, y: 0, width: frame.displayWidth, height: frame.displayHeight }
            : ready ? { x: 0, y: 0, width: video.videoWidth, height: video.videoHeight } : null,
          touch: options.getTouch?.() ?? null,
          backdrop: isPageBackground(look.background) ? { page: backdropPage, blur: look.pageBlur ?? .55, dim: look.pageDim ?? .2 } : null,
        });
      };
      draw();

      const audioContext = new AudioContext();
      disposers.push(() => { void audioContext.close(); });
      await audioContext.resume();
      // Đích âm thanh luôn phát ra mẫu (im lặng khi trang không có tiếng), nhờ vậy tệp luôn có rãnh tiếng đều nhịp với hình.
      const destination = audioContext.createMediaStreamDestination();
      if (source.audio?.getAudioTracks().length) {
        // Hình đi qua hàng đợi nên chậm hơn một quãng cố định; làm trễ tiếng đúng bằng vậy để hai bên khớp nhau.
        const delay = audioContext.createDelay(1);
        delay.delayTime.value = feed ? frameFeedDelayMs / 1000 : 0;
        audioContext.createMediaStreamSource(source.audio).connect(delay).connect(destination);
      }
      if (!live()) throw aborted();

      // Không đặt trần khung hình cho captureStream: nhịp 60 đã do vòng vẽ bên dưới giữ. Đặt trần 60 thì trình duyệt
      // loại luôn những khung tới sớm hơn 1/60 giây dù chỉ một chút (màn hình 60,2 Hz chẳng hạn), mất hơn mười phần trăm số khung.
      const stream = new MediaStream([...canvas.captureStream().getVideoTracks(), ...destination.stream.getAudioTracks()]);
      disposers.push(() => stream.getTracks().forEach(track => track.stop()));
      const mediaRecorder = new MediaRecorder(stream, { mimeType: output.mimeType, videoBitsPerSecond: phoneVideoBitsPerSecond(layout), audioBitsPerSecond: 192_000 });
      recorder.current = mediaRecorder;
      const chunks: Blob[] = [];
      let failed = false;
      let started = 0;
      mediaRecorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      mediaRecorder.onerror = () => { failed = true; setError("Bản ghi bị gián đoạn. Hãy thử ghi một đoạn ngắn hơn."); stop(); };
      mediaRecorder.onstop = () => {
        cleanup();
        recorder.current = null;
        busy.current = false;
        if (!mounted.current) return;
        if (!failed && chunks.length) {
          if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
          const actualType = mediaRecorder.mimeType || output.mimeType;
          const blob = new Blob(chunks, { type: actualType });
          const url = URL.createObjectURL(blob);
          resultUrl.current = url;
          const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
          const format = containerOf(actualType);
          const label = options.name.replace(/[^a-z0-9.-]+/gi, "-").replace(/^-+|-+$/g, "") || "trang-web";
          setResult({ url, filename: `iphone-${label}-${stamp}.${format}`, size: blob.size, width: layout.width, height: layout.height, frameRate: recordingFrameRate, seconds: Math.round((performance.now() - started) / 1000), format, requestedFormat: options.format, codecs: describeCodecs(actualType) });
        } else if (!failed) setError("Bản ghi chưa có dữ liệu. Hãy thử lại.");
        setStatus("idle");
      };

      source.onEnded(() => stop());
      // Bản desktop không bị giảm tốc khi thu nhỏ cửa sổ nên không cần dừng; trình duyệt thì ngừng dựng tab đang ẩn.
      const desktop = isDesktopApp();
      const onHidden = () => { if (document.hidden && !desktop) { setError("Đã dừng ghi khi rời tab để tránh mất khung hình."); stop(); } };
      document.addEventListener("visibilitychange", onHidden);
      disposers.push(() => document.removeEventListener("visibilitychange", onHidden));
      if (window.desktop) {
        window.desktop.setRecording(true);
        const stopFromTray = window.desktop.onStopRequest(stop);
        disposers.push(() => { stopFromTray(); window.desktop?.setRecording(false); });
      }

      started = performance.now();
      const shouldDraw = createFramePacer(started, recordingFrameRate);
      let lastElapsed = 0;
      mediaRecorder.start(250);
      setStatus("recording");
      const tick = (now: number) => {
        if (mediaRecorder.state === "inactive") return;
        if (shouldDraw(now)) {
          try { draw(now); } catch { failed = true; setError("Không vẽ được trang vào bản ghi. Hãy thử lại."); stop(); return; }
          const seconds = Math.floor((now - started) / 1000);
          if (seconds !== lastElapsed) { setElapsed(seconds); lastElapsed = seconds; }
          if (seconds >= phoneMaxSeconds) { stop(); return; }
        }
        frame.current = requestAnimationFrame(tick);
      };
      frame.current = requestAnimationFrame(tick);
    } catch (cause) {
      cleanup();
      recorder.current = null;
      busy.current = false;
      if (mounted.current) {
        if (!(cause instanceof DOMException && cause.name === "AbortError")) setError(cause instanceof Error && cause.message.startsWith("Không") ? cause.message : "Không ghi được trang này. Hãy thử lại.");
        setStatus("idle");
      }
    }
  }

  function clearResult() {
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    resultUrl.current = null;
    setResult(null);
  }

  useEffect(() => {
    mounted.current = true;
    const token = generation.current;
    return () => {
      mounted.current = false;
      token.value++;
      if (recorder.current) {
        recorder.current.onstop = null;
        recorder.current.onerror = null;
        recorder.current.ondataavailable = null;
        if (recorder.current.state !== "inactive") recorder.current.stop();
      }
      cancelAnimationFrame(frame.current);
      dispose.current?.();
      if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    };
  }, []);

  return { status, busy: status !== "idle", elapsed, result, error, clearError: () => setError(""), start, stop, clearResult };
}
