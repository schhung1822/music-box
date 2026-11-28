"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ClipboardEvent, type CSSProperties, type FormEvent } from "react";
import { useDesktopPhone } from "../hooks/useDesktopPhone";
import { phoneMaxSeconds, usePhoneRecorder } from "../hooks/usePhoneRecorder";
import type { VideoFormat } from "../types/studio";
import { hasDesktopPhone } from "../utils/desktop";
import { formatTime } from "../utils/media";
import { captureTabRegion } from "../utils/phoneCapture";
import { fitStage, normalizePhoneUrl, phoneContentRect, phoneDevice, phoneHost, phoneLayout, phoneOutputs, phoneViewport, type PhoneChrome, type PhoneLayout, type PhoneOutput } from "../utils/phoneLayout";
import { recordableFormats, videoFormatLabels } from "../utils/recordingQuality";
import { drawPhoneLayer, isPageBackground, pageBackdropDimAlpha, pageBackdropGeometry, pageBackground, phoneBackgroundCss, phoneBackgrounds, phoneClock, phoneFrameColors, phoneTouchCursor, type PhoneAppearance, type PhoneFrameColor } from "../utils/renderPhone";
import { Icon } from "./Icon";

type BarMode = "auto" | "light" | "dark";
// Dấu chạm trong bản ghi: đi theo con trỏ như chế độ thiết bị của trình duyệt, chỉ hiện lúc nhấn, hoặc không vẽ.
type TouchMode = "follow" | "press" | "off";
type BackgroundKind = "color" | "page";
// Giá trị của ô "màu tùy chọn" trong bảng nền; hai màu thật nằm ở trạng thái riêng.
const customBackground = "custom";

// Trên máy chủ chưa biết đang chạy ở đâu, nên HTML dựng sẵn là bản trình duyệt cho tới khi trang trả lời.
const keepSnapshot = () => () => {};
const noDesktop = () => false;
const noSnapshot = () => null;
// Giờ trên thanh trạng thái: hỏi lại vài giây một lần, chuỗi chỉ đổi khi sang phút mới.
const subscribeClock = (notify: () => void) => { const timer = window.setInterval(notify, 5000); return () => clearInterval(timer); };
const readClock = () => phoneClock(new Date());
const serverClock = () => "9:41";

const barModes: { value: BarMode; name: string }[] = [
  { value: "auto", name: "Tự động" }, { value: "light", name: "Sáng" }, { value: "dark", name: "Tối" },
];
const formats: { value: VideoFormat; note: string }[] = [
  { value: "mp4", note: "H.264, đăng được ngay lên mạng xã hội" },
  { value: "webm", note: "VP9 + Opus, tệp nhẹ hơn" },
];
const touchModes: { value: TouchMode; name: string }[] = [
  { value: "follow", name: "Theo con trỏ" }, { value: "press", name: "Khi chạm" }, { value: "off", name: "Tắt" },
];
const backgroundKinds: { value: BackgroundKind; name: string }[] = [
  { value: "color", name: "Màu" }, { value: "page", name: "Trang web mờ" },
];

/**
 * Nền "trang web mờ" của khung xem thử: một thẻ video phát chính hình của trang, phóng to và làm mờ bằng CSS nên trình duyệt
 * dựng hẳn trên GPU, không tốn nhịp vẽ nào của bản ghi. Số đo lấy từ cùng hàm với bản ghi (`pageBackdropGeometry`) nên
 * hai bên giống nhau. `stream` là null khi chưa đọc được hình của trang (bản web lúc chưa ghi): khi đó hiện màu thế chỗ.
 * `scale` là số điểm ảnh màn hình cho mỗi điểm ảnh của bản ghi.
 */
function PhoneBackdrop({ layout, aspect, scale, blur, dim, stream }: {
  layout: PhoneLayout; aspect: number; scale: number; blur: number; dim: number; stream: MediaStream | null;
}) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    // Chỉ lấy rãnh hình: tiếng của trang đã có đường phát riêng.
    element.srcObject = stream ? new MediaStream(stream.getVideoTracks()) : null;
    if (stream) void element.play().catch(() => {});
    return () => { element.srcObject = null; };
  }, [stream]);
  const geometry = pageBackdropGeometry(layout, aspect, blur);
  return (
    <div className="phone-backdrop" aria-hidden="true" style={{ background: phoneBackgroundCss(pageBackground) }}>
      <video ref={video} muted playsInline hidden={!stream} style={{
        left: (layout.width - geometry.width) / 2 * scale, top: (layout.height - geometry.height) / 2 * scale,
        width: geometry.width * scale, height: geometry.height * scale,
        filter: `blur(${(geometry.radius * scale).toFixed(2)}px) saturate(${geometry.saturation})`,
      }} />
      <span style={{ background: `rgb(0 0 0 / ${pageBackdropDimAlpha(dim).toFixed(3)})` }} />
    </div>
  );
}

/** Lớp vẽ nằm trên khung trang: nền, thân máy và các thanh của iOS, có một lỗ trong suốt đúng chỗ trang web. */
function PhoneLayer({ layout, look, width, height }: { layout: PhoneLayout; look: PhoneAppearance; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx || !width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    element.width = Math.round(width * ratio);
    element.height = Math.round(height * ratio);
    const scale = element.width / layout.width;
    let current = true;
    const paint = () => {
      if (!current) return;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      drawPhoneLayer(ctx, layout, { ...look, fontFamily: getComputedStyle(document.body).fontFamily }, scale);
    };
    paint();
    // Vẽ lại khi phông tải xong để giờ trên thanh trạng thái dùng đúng phông của giao diện.
    void document.fonts?.ready.then(paint);
    return () => { current = false; };
  }, [layout, look, width, height]);
  return <canvas ref={canvas} className="phone-layer" aria-hidden="true" />;
}

/** Trang /phone: mở một trang web trong khung iPhone 12 Pro Max và ghi lại trải nghiệm thành video. */
export function PhoneStudio() {
  const desktop = useSyncExternalStore(keepSnapshot, hasDesktopPhone, noDesktop);
  const clock = useSyncExternalStore(subscribeClock, readClock, serverClock);
  const recordable = useSyncExternalStore(keepSnapshot, recordableFormats, noSnapshot);
  const [chrome, setChrome] = useState<PhoneChrome>({ statusBar: true, safariBar: false });
  const [barMode, setBarMode] = useState<BarMode>("auto");
  const [frameColor, setFrameColor] = useState<PhoneFrameColor>("graphite");
  // Nền quanh máy: một màu trong bảng (hoặc hai màu tự chọn), hay chính trang web phóng to và làm mờ.
  const [backgroundKind, setBackgroundKind] = useState<BackgroundKind>("color");
  const [background, setBackground] = useState("moss");
  const [customColors, setCustomColors] = useState<[string, string]>(["#3b5bdb", "#101a3c"]);
  const [pageBlur, setPageBlur] = useState(.55);
  const [pageDim, setPageDim] = useState(.2);
  const [output, setOutput] = useState<PhoneOutput>("portrait");
  const [format, setFormat] = useState<VideoFormat>("mp4");
  const [touchMode, setTouchMode] = useState<TouchMode>("follow");
  const [address, setAddress] = useState("");
  const [editing, setEditing] = useState(false);
  const [addressError, setAddressError] = useState("");
  // Bản trình duyệt: trang nằm trong một khung nhúng; `nonce` đổi là nạp lại khung.
  const [frame, setFrame] = useState({ url: "", nonce: 0, loading: false });
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  // Bản web: luồng hình của lần chụp tab đang chạy, để nền mờ của khung xem thử có hình mà hiện trong lúc ghi.
  const [captureStream, setCaptureStream] = useState<MediaStream | null>(null);
  const area = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const latestLook = useRef<PhoneAppearance | null>(null);


  const viewport = phoneViewport(chrome);
  // Tách từng phần ra khỏi kết quả của hook: ref đi riêng, trạng thái đi riêng.
  const {
    state: page, streaming, media: phoneMedia, failure: phoneFailure, video: phoneVideo, surface, keyboard,
    surfaceHandlers, keyboardHandlers, getTouch, getSource, navigate, command,
  } = useDesktopPhone(desktop, viewport.height);
  const recorder = usePhoneRecorder();
  const layout = useMemo(() => phoneLayout(output, desktop), [output, desktop]);
  const pageUrl = desktop ? page.url : frame.url;
  const loading = desktop ? page.loading : frame.loading;
  const host = phoneHost(pageUrl);
  // Tự động: theo màu chủ đề của trang, không có thì theo màu nền của trang như Safari (chỉ bản Windows đọc được), còn lại là trắng.
  const barColor = barMode === "light" ? "#ffffff" : barMode === "dark" ? "#000000"
    : (desktop && pageUrl ? page.themeColor ?? page.pageColor : null) ?? "#ffffff";
  // Trình duyệt chụp cả những gì nằm trên khung trang, nên lúc ghi giao diện tạm bỏ tai thỏ và vạch Home; bản ghi tự vẽ lại.
  const bare = !desktop && recorder.busy;
  // Hai màu tự chọn giống nhau thì là nền một màu.
  const customValue = customColors[0] === customColors[1] ? customColors[0] : customColors.join(",");
  const shownBackground = backgroundKind === "page" ? pageBackground : background === customBackground ? customValue : background;
  const look = useMemo<PhoneAppearance>(
    () => ({ chrome, frameColor, background: shownBackground, pageBlur, pageDim, barColor, clock, host, bare }),
    [chrome, frameColor, shownBackground, pageBlur, pageDim, barColor, clock, host, bare],
  );
  useEffect(() => { latestLook.current = look; }, [look]);
  const livePageBackdrop = layout.frame && isPageBackground(shownBackground);
  // Bản Windows luôn có hình của điện thoại giả; bản web chỉ có hình của trang trong lúc đang chụp tab để ghi.
  const backdropStream = desktop ? phoneMedia : captureStream;

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setStageSize(fitStage(layout, entry.contentRect.width, entry.contentRect.height)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [layout]);

  const stageScale = stageSize.width / layout.width;
  const rect = phoneContentRect(layout, chrome);
  const contentStyle = { left: rect.x * stageScale, top: rect.y * stageScale, width: rect.width * stageScale, height: rect.height * stageScale };
  // Con trỏ trên màn hình điện thoại là một chấm tròn đúng cỡ dấu chạm sẽ vào video (xem .phone-touch trong globals.css).
  const pixelsPerPoint = contentStyle.width / phoneDevice.width;
  const cursorStyle = useMemo(() => ({
    "--phone-cursor": phoneTouchCursor(pixelsPerPoint), "--phone-cursor-down": phoneTouchCursor(pixelsPerPoint, true),
  }) as CSSProperties, [pixelsPerPoint]);
  const fallbackFormat = recordable && !recordable[format] ? formats.find(item => recordable[item.value])?.value : undefined;
  const canRecord = Boolean(pageUrl) && (!desktop || streaming);

  function open(input: string) {
    const url = normalizePhoneUrl(input);
    if (!url) { setAddressError("Liên kết chưa hợp lệ. Hãy dán địa chỉ một trang web, ví dụ https://example.com."); return; }
    setAddressError(""); setAddress(url); setEditing(false);
    if (desktop) navigate(url);
    else setFrame(current => ({ url, nonce: current.nonce + 1, loading: true }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    open(editing ? address : pageUrl || address);
    (document.activeElement as HTMLElement | null)?.blur();
  }

  // Dán một liên kết vào ô đang trống (hoặc đang chọn hết) thì mở luôn, khỏi bấm thêm.
  function paste(event: ClipboardEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const replacesAll = !input.value || (input.selectionStart === 0 && input.selectionEnd === input.value.length);
    const url = replacesAll ? normalizePhoneUrl(event.clipboardData.getData("text")) : null;
    if (!url) return;
    event.preventDefault();
    open(url);
    input.blur();
  }

  function reload() {
    if (desktop) command(loading ? "stop" : "reload");
    else if (frame.url) setFrame(current => ({ ...current, nonce: current.nonce + 1, loading: true }));
  }

  function startRecording() {
    recorder.clearError();
    preview.current?.pause();
    const captureTab = async () => {
      const source = await captureTabRegion(content.current as HTMLElement);
      setCaptureStream(source.video.srcObject instanceof MediaStream ? source.video.srcObject : null);
      return { ...source, release: () => { setCaptureStream(null); source.release(); } };
    };
    void recorder.start({
      acquire: desktop ? getSource : captureTab,
      layout, chrome, format, name: host,
      getAppearance: () => latestLook.current ?? look,
      getTouch: desktop && touchMode !== "off" ? () => getTouch(touchMode === "follow") : undefined,
    });
  }

  const recordingLabel = recorder.status === "preparing" ? "Đang chuẩn bị…" : recorder.status === "stopping" ? "Đang lưu…" : `Đang ghi · ${formatTime(recorder.elapsed)}`;

  return (
    <div className="studio-shell phone-studio">
      <header className="phone-toolbar">
        <Link href="/" prefetch={false} className="phone-home" title="Về trình phát nhạc"><Icon name="music" size={15} /><span>Khoảng lặng</span></Link>
        <div className="phone-nav">
          <button type="button" className="icon-button" aria-label="Trang trước" disabled={!desktop || !page.canGoBack} onClick={() => command("back")}><Icon name="left" size={18} /></button>
          <button type="button" className="icon-button" aria-label="Trang sau" disabled={!desktop || !page.canGoForward} onClick={() => command("forward")}><Icon name="right" size={18} /></button>
          <button type="button" className="icon-button" aria-label={desktop && loading ? "Dừng tải" : "Tải lại trang"} disabled={!pageUrl} onClick={reload}><Icon name={desktop && loading ? "close" : "sync"} size={16} /></button>
        </div>
        <form className="phone-address" onSubmit={submit}>
          <label htmlFor="phone-url" className="sr-only">Liên kết trang web</label>
          <input id="phone-url" className="text-field" type="text" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false}
            placeholder="Dán liên kết trang web vào đây, ví dụ https://example.com"
            value={editing ? address : pageUrl || address}
            onFocus={event => { setAddress(event.currentTarget.value); setEditing(true); event.currentTarget.select(); }}
            onBlur={() => setEditing(false)}
            onChange={event => { setAddress(event.target.value); setAddressError(""); }}
            onPaste={paste} aria-invalid={Boolean(addressError)} aria-describedby={addressError ? "phone-url-error" : undefined} />
          <button type="submit" className="primary-button"><Icon name="arrow" size={15} /> Mở</button>
        </form>
        {loading && <div className="phone-progress" role="progressbar" aria-label="Đang tải trang" />}
      </header>
      {addressError && <p id="phone-url-error" role="alert" className="field-error phone-address-error">{addressError}</p>}

      <main id="main-content" className="phone-main">
        <h1 className="sr-only">Xem và ghi lại trang web trên iPhone 12 Pro Max</h1>
        <section ref={area} className="phone-stage-area" aria-label="Điện thoại xem thử">
          <div className={`phone-stage${layout.frame ? "" : " phone-stage-bare"}`} style={{ width: stageSize.width, height: stageSize.height }}>
            {livePageBackdrop && <PhoneBackdrop layout={layout} aspect={rect.width / rect.height} scale={stageScale} blur={pageBlur} dim={pageDim} stream={pageUrl ? backdropStream : null} />}
            <div ref={content} className="phone-content" style={contentStyle}>
              {desktop ? (
                <div ref={surface} className="phone-touch" style={cursorStyle} {...surfaceHandlers}>
                  <video ref={phoneVideo} className="phone-video" muted playsInline />
                  <textarea ref={keyboard} className="phone-keyboard" aria-label="Bàn phím gõ vào trang trong điện thoại" autoCapitalize="none" autoCorrect="off" spellCheck={false} {...keyboardHandlers} />
                </div>
              ) : frame.url ? (
                <iframe key={frame.nonce} src={frame.url} title="Trang web đang xem thử" className="phone-iframe"
                  style={{ width: phoneDevice.width, height: viewport.height, transform: `scale(${contentStyle.width / phoneDevice.width})` }}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads"
                  allow="autoplay; fullscreen; clipboard-write; encrypted-media" referrerPolicy="no-referrer"
                  onLoad={() => setFrame(current => ({ ...current, loading: false }))} />
              ) : null}
              {!pageUrl && (
                <div className="phone-empty">
                  <Icon name="phone" size={28} />
                  <p>Dán liên kết vào ô phía trên để mở trang web trên iPhone 12 Pro Max.</p>
                </div>
              )}
              {desktop && page.error && (
                <div className="phone-empty phone-error" role="alert">
                  <p><strong>Không mở được trang này.</strong><br />{page.error}</p>
                  <button type="button" className="file-button" onClick={() => command("reload")}><Icon name="sync" size={14} /> Thử lại</button>
                </div>
              )}
            </div>
            <PhoneLayer layout={layout} look={look} width={stageSize.width} height={stageSize.height} />
          </div>
        </section>

        <aside className="phone-panel" aria-label="Thiết lập">
          <section aria-labelledby="phone-record-heading">
            <p className="eyebrow">IPHONE 12 PRO MAX · 428 × 926</p>
            <h2 id="phone-record-heading" className="settings-section-title">Ghi lại trải nghiệm</h2>
            <p className="settings-description">
              {desktop
                ? "Trang được dựng như trên máy thật: 1284 × 2778 điểm ảnh, trình duyệt di động, thao tác bằng chạm. Kéo chuột để vuốt, lăn chuột để cuộn, nhấp vào ô nhập rồi gõ phím."
                : "Trang hiện trong khung rộng 428 điểm như trên máy. Bấm ghi, trình duyệt sẽ hỏi quyền chia sẻ: hãy chọn chính tab này."}
            </p>
            <fieldset className="mt-6" disabled={recorder.busy}>
              <legend className="field-label">Khung hình video</legend>
              <div className="format-grid">
                {phoneOutputs.map(item => (
                  <label key={item.value} className={`format-option${output === item.value ? " format-selected" : ""}`}>
                    <input type="radio" name="phone-output" value={item.value} checked={output === item.value} onChange={() => setOutput(item.value)} className="sr-only" />
                    <span className="format-shape"><span style={{ width: item.shape[0], height: item.shape[1] }} /></span>
                    <span>{item.name}</span>
                    <span className="field-hint format-note">{item.note}</span>
                  </label>
                ))}
              </div>
              <p className="field-hint mt-3">Bản ghi: {layout.width} × {layout.height}, 60 khung/giây. Khung xem thử bên trái đúng với video sẽ xuất ra.</p>
            </fieldset>
            <fieldset className="mt-6" disabled={recorder.busy}>
              <legend className="field-label">Định dạng tệp</legend>
              <div className="format-grid">
                {formats.map(item => (
                  <label key={item.value} className={`format-option${format === item.value ? " format-selected" : ""}`}>
                    <input type="radio" name="phone-format" value={item.value} checked={format === item.value} onChange={() => setFormat(item.value)} className="sr-only" />
                    <span>{videoFormatLabels[item.value]}</span>
                    <span className="field-hint format-note">{item.note}</span>
                  </label>
                ))}
              </div>
              {fallbackFormat && <p className="field-error mt-3">Trình duyệt này chưa ghi thẳng được {videoFormatLabels[format]}. Bản ghi sẽ được lưu thành {videoFormatLabels[fallbackFormat]}.</p>}
            </fieldset>
            {recorder.busy ? (
              <button type="button" className="primary-button w-full mt-5" onClick={recorder.stop}><Icon name="stop" size={16} /> {recorder.status === "recording" ? `Dừng ghi · ${formatTime(recorder.elapsed)}` : recordingLabel}</button>
            ) : (
              <button type="button" className="primary-button w-full mt-5" disabled={!canRecord} onClick={startRecording}><Icon name="record" size={16} /> Bắt đầu ghi</button>
            )}
            <p className="field-hint mt-3">
              {!pageUrl ? "Mở một trang web trước khi ghi. " : ""}
              {desktop
                ? `Ghi cả hình lẫn tiếng của trang, tối đa ${phoneMaxSeconds / 60} phút. Thu nhỏ cửa sổ sẽ ẩn nó xuống khay hệ thống và vẫn ghi tiếp.`
                : `Tối đa ${phoneMaxSeconds / 60} phút. Giữ tab này mở trong lúc ghi. Khi đang ghi, trình duyệt dựng trang nét gấp tới hai lần màn hình nên chữ có thể hơi đổi độ đậm.`}
            </p>
            {recorder.error && <p role="alert" className="field-error mt-4">{recorder.error}</p>}
            {phoneFailure && <p role="alert" className="field-error mt-4">{phoneFailure}</p>}
            {recorder.result && !recorder.busy && (
              <div className="recording-result">
                <h3 className="field-label">Bản ghi của bạn</h3>
                <video ref={preview} src={recorder.result.url} controls playsInline preload="metadata" className="recording-preview" />
                <p className="field-hint mt-3">{videoFormatLabels[recorder.result.format]}{recorder.result.codecs && ` · ${recorder.result.codecs}`} · {recorder.result.width} × {recorder.result.height} · {formatTime(recorder.result.seconds)} · {(recorder.result.size / 1024 / 1024).toFixed(1)} MB</p>
                {recorder.result.format !== recorder.result.requestedFormat && <p className="field-hint mt-2">Trình duyệt chưa ghi được {videoFormatLabels[recorder.result.requestedFormat]} nên bản ghi này là {videoFormatLabels[recorder.result.format]}.</p>}
                <div className="lrc-actions">
                  <a className="primary-button" href={recorder.result.url} download={recorder.result.filename}><Icon name="download" size={16} /> Tải video {videoFormatLabels[recorder.result.format]}</a>
                  <button type="button" className="file-button" onClick={recorder.clearResult}>Xóa bản ghi</button>
                </div>
                <p className="field-hint mt-3">Bản ghi nằm trong bộ nhớ. Hãy tải về trước khi tải lại trang.</p>
              </div>
            )}
          </section>

          <div className="settings-divider" />
          <fieldset disabled={recorder.busy} aria-labelledby="phone-look-heading">
            <h2 id="phone-look-heading" className="settings-section-title">Điện thoại</h2>
            <div className="switch-row">
              <label htmlFor="phone-status-bar">Thanh trạng thái<span>Giờ, sóng, Wi-Fi và pin ở đầu màn hình.</span></label>
              <input id="phone-status-bar" className="toggle-input" type="checkbox" role="switch" checked={chrome.statusBar} onChange={event => setChrome({ ...chrome, statusBar: event.target.checked })} />
            </div>
            <div className="switch-row">
              <label htmlFor="phone-safari-bar">Thanh địa chỉ Safari<span>Hiện tên miền của trang ở đáy màn hình.</span></label>
              <input id="phone-safari-bar" className="toggle-input" type="checkbox" role="switch" checked={chrome.safariBar} onChange={event => setChrome({ ...chrome, safariBar: event.target.checked })} />
            </div>
            <p className="field-label mt-6" id="phone-bar-label">Màu thanh trạng thái</p>
            <div className="segmented-control" role="group" aria-labelledby="phone-bar-label">
              {barModes.map(item => <button key={item.value} type="button" aria-pressed={barMode === item.value} onClick={() => setBarMode(item.value)}>{item.name}</button>)}
            </div>
            <p className="field-hint mt-3">{desktop ? "Tự động lấy màu chủ đề của trang, không có thì lấy màu nền của trang, như Safari." : "Trình duyệt không đọc được màu của trang trong khung, nên Tự động là nền trắng."}</p>
            <p className="field-label mt-6" id="phone-color-label">Màu máy</p>
            <div className="phone-swatches" role="group" aria-labelledby="phone-color-label">
              {phoneFrameColors.map(item => (
                <button key={item.value} type="button" className="phone-swatch" aria-pressed={frameColor === item.value} aria-label={item.name} title={item.name}
                  style={{ background: `linear-gradient(135deg, ${item.band.join(", ")})` }} onClick={() => setFrameColor(item.value)} />
              ))}
            </div>
            <p className="field-label mt-6" id="phone-touch-label">Dấu chạm trong video</p>
            {desktop ? (
              <>
                <div className="segmented-control" role="group" aria-labelledby="phone-touch-label">
                  {touchModes.map(item => <button key={item.value} type="button" aria-pressed={touchMode === item.value} onClick={() => setTouchMode(item.value)}>{item.name}</button>)}
                </div>
                <p className="field-hint mt-3">Trên màn hình điện thoại, con trỏ là một chấm tròn như chế độ thiết bị của trình duyệt. “Theo con trỏ” đưa chấm đó vào video suốt lúc bạn rê chuột; “Khi chạm” chỉ hiện lúc nhấn và vuốt.</p>
              </>
            ) : (
              <p className="field-hint">Chỉ có ở bản Windows. Trong trình duyệt, con trỏ bên trong trang nhúng thuộc về trang đó: không đổi được thành chấm tròn, và mũi tên chuột sẽ lọt vào video.</p>
            )}
            <p className="field-label mt-6" id="phone-background-label">Nền video</p>
            <div className="segmented-control" role="group" aria-labelledby="phone-background-label">
              {backgroundKinds.map(item => <button key={item.value} type="button" aria-pressed={backgroundKind === item.value} onClick={() => setBackgroundKind(item.value)}>{item.name}</button>)}
            </div>
            {backgroundKind === "color" ? (
              <>
                <div className="phone-swatches mt-4" role="group" aria-label="Màu nền">
                  {phoneBackgrounds.map(item => (
                    <button key={item.value} type="button" className="phone-swatch" aria-pressed={background === item.value} aria-label={item.name} title={item.name}
                      style={{ background: phoneBackgroundCss(item.value) }} onClick={() => setBackground(item.value)} />
                  ))}
                  <button type="button" className="phone-swatch phone-swatch-custom" aria-pressed={background === customBackground} aria-label="Màu tùy chọn" title="Màu tùy chọn"
                    style={background === customBackground ? { background: phoneBackgroundCss(customValue) } : undefined} onClick={() => setBackground(customBackground)}>
                    {background !== customBackground && <Icon name="plus" size={14} />}
                  </button>
                </div>
                {background === customBackground && (
                  <div className="phone-custom-colors">
                    <label>Màu đầu<input type="color" value={customColors[0]} onChange={event => setCustomColors([event.target.value, customColors[1]])} /></label>
                    <label>Màu cuối<input type="color" value={customColors[1]} onChange={event => setCustomColors([customColors[0], event.target.value])} /></label>
                    <p className="field-hint">Chọn hai màu giống nhau để có nền một màu.</p>
                  </div>
                )}
              </>
            ) : (
              <>
                <p className="field-hint mt-3">Nền là chính trang đang xem, phóng to và làm mờ; cuộn trang thì nền đổi theo.{!desktop && " Trình duyệt chỉ đọc được hình của trang trong lúc ghi, nên ở bản web nền mờ hiện ra khi bạn bấm ghi."}</p>
                <div className="phone-slider">
                  <label htmlFor="phone-page-blur">Độ mờ</label>
                  <input id="phone-page-blur" className="range-input" type="range" min="0" max="1" step="0.05" value={pageBlur} aria-valuetext={`${Math.round(pageBlur * 100)}%`} onChange={event => setPageBlur(Number(event.target.value))} />
                </div>
                <div className="phone-slider">
                  <label htmlFor="phone-page-dim">Độ tối</label>
                  <input id="phone-page-dim" className="range-input" type="range" min="0" max="1" step="0.05" value={pageDim} aria-valuetext={`${Math.round(pageDim * 100)}%`} onChange={event => setPageDim(Number(event.target.value))} />
                </div>
              </>
            )}
            {!layout.frame && <p className="field-hint mt-3">Khung “Chỉ màn hình” không có thân máy và nền.</p>}
          </fieldset>

          <div className="settings-divider" />
          <div className="settings-footer phone-note">
            <Icon name={desktop ? "lock" : "help"} size={13} />
            <p>
              {desktop
                ? "Trang web chạy trong một cửa sổ riêng, tách khỏi ứng dụng, và giữ đăng nhập cho lần sau. Camera, vị trí và thông báo bị tắt; trang không tải được tệp về máy."
                : "Bản web nhúng trang vào một khung: những trang không cho nhúng (Facebook, Google, Shopee…) sẽ báo từ chối kết nối, và trang vẫn thấy đây là trình duyệt máy tính. Bản Windows (npm run desktop) mở được mọi trang, giả lập đúng iPhone với thao tác chạm và con trỏ chấm tròn, và ghi nét hơn (1284 × 2778)."}
            </p>
          </div>
        </aside>
      </main>
      {recorder.busy && <button type="button" className="recording-indicator" onClick={recorder.stop} aria-label="Dừng ghi"><span />{recordingLabel}<Icon name="stop" size={15} /></button>}
    </div>
  );
}
