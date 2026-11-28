// "Điện thoại" của trang /phone: một cửa sổ dựng ẩn (offscreen) nạp trang web như iPhone 12 Pro Max thật.
// Dựng ẩn nên số điểm ảnh không bị giới hạn bởi màn hình máy tính: 428×926 pt ở 3 điểm ảnh mỗi pt, tức 1284×2778.
// Giao diện nhận hình qua getDisplayMedia (xem main.cjs) và gửi thao tác chuột, phím về đây.
const { BrowserWindow, app, session } = require("electron");

const SCREEN = { width: 428, height: 926 };
const PIXEL_RATIO = 3;
const PARTITION = "persist:phone";
const USER_AGENT = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const BLANK = "about:blank";

const isWebUrl = url => typeof url === "string" && /^https?:\/\//i.test(url);
const int = (value, min, max) => Math.min(max, Math.max(min, Math.round(Number(value) || 0)));

/** Kích thước vùng trang web giao diện yêu cầu, ép về số nguyên trong giới hạn của màn hình máy. */
function cleanViewport(viewport) {
  return { width: SCREEN.width, height: int(viewport?.height ?? SCREEN.height, 320, SCREEN.height) };
}

/** Màu nền do trang trả về là dữ liệu của trang lạ: chỉ nhận đúng dạng rgb()/rgba() đục, còn lại coi như không có. */
function cleanPageColor(value) {
  if (typeof value !== "string" || value.length > 48) return null;
  const match = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(value.trim());
  if (!match || (match[4] !== undefined && Number(match[4]) < 1)) return null;
  const [red, green, blue] = match.slice(1, 4).map(Number);
  return red > 255 || green > 255 || blue > 255 ? null : `rgb(${red}, ${green}, ${blue})`;
}
// Màu nền của trang như Safari hiểu: nền của <body>, không có thì nền của <html>.
const READ_PAGE_COLOR = "(() => { const read = element => element ? getComputedStyle(element).backgroundColor : ''; return [read(document.body), read(document.documentElement)]; })()";

const inputTypes = new Set(["mouseDown", "mouseUp", "mouseMove", "mouseWheel", "keyDown", "keyUp", "char"]);
const modifierNames = new Set(["shift", "control", "alt", "meta", "leftbuttondown", "isautorepeat"]);

/** Chỉ cho qua những trường đã biết của một thao tác, để trang web của ứng dụng không gửi được thứ gì khác vào đây. */
function cleanInput(input, viewport) {
  if (!input || !inputTypes.has(input.type)) return null;
  const modifiers = Array.isArray(input.modifiers) ? input.modifiers.filter(name => modifierNames.has(name)) : [];
  if (input.type === "keyDown" || input.type === "keyUp" || input.type === "char") {
    if (typeof input.keyCode !== "string" || !input.keyCode || input.keyCode.length > 32) return null;
    return { type: input.type, keyCode: input.keyCode, modifiers };
  }
  const event = { type: input.type, x: int(input.x, 0, viewport.width - 1), y: int(input.y, 0, viewport.height - 1), modifiers };
  if (input.type === "mouseWheel") return { ...event, deltaX: int(input.deltaX, -4000, 4000), deltaY: int(input.deltaY, -4000, 4000), canScroll: true };
  return { ...event, button: "left", clickCount: int(input.clickCount ?? 1, 1, 3) };
}

let sessionReady = false;
function phoneSession() {
  const ses = session.fromPartition(PARTITION);
  if (sessionReady) return ses;
  sessionReady = true;
  // Trang lạ không được hỏi camera, vị trí, thông báo hay mở ứng dụng ngoài. Chỉ cho toàn màn hình và nút "sao chép".
  ses.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === "fullscreen" || permission === "clipboard-sanitized-write"));
  // Safari không gửi các tiêu đề Sec-CH-UA; để nguyên thì máy chủ vẫn nhận ra đây là Chromium trên Windows.
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = details.requestHeaders;
    for (const name of Object.keys(headers)) if (/^sec-ch-ua/i.test(name)) delete headers[name];
    callback({ requestHeaders: headers });
  });
  ses.on("will-download", event => event.preventDefault());
  return ses;
}

/**
 * Tạo bộ điều khiển điện thoại. `notify(state)` được gọi mỗi khi địa chỉ, tiêu đề, trạng thái tải hay màu chủ đề đổi.
 */
function createPhone(notify) {
  let win = null;
  let viewport = cleanViewport(null);
  let emulating = null;
  // Trang trống đầu tiên đã nạp xong chưa; trước đó không được gửi lệnh giả lập.
  let ready = false;
  let failure = "";
  let themeColor = null;
  let pageColor = null;

  const contents = () => (win && !win.isDestroyed() ? win.webContents : null);

  function state() {
    const wc = contents();
    const url = wc ? wc.getURL() : "";
    return {
      url: url === BLANK ? "" : url,
      title: wc && url !== BLANK ? wc.getTitle() : "",
      loading: wc ? wc.isLoadingMainFrame() : false,
      canGoBack: wc ? wc.navigationHistory.canGoBack() : false,
      canGoForward: wc ? wc.navigationHistory.canGoForward() : false,
      themeColor, pageColor, error: failure,
    };
  }
  const publish = () => notify(state());

  /** Hỏi trang màu nền của nó, để thanh trạng thái liền màu với trang khi trang không khai báo theme-color. */
  async function readPageColor() {
    const wc = contents();
    if (!wc || wc.getURL() === BLANK) return;
    try {
      const colors = await wc.executeJavaScript(READ_PAGE_COLOR);
      const next = (Array.isArray(colors) ? colors : []).map(cleanPageColor).find(Boolean) ?? null;
      if (next !== pageColor) { pageColor = next; publish(); }
    } catch { /* Trang đang chuyển hướng; lần nạp sau sẽ hỏi lại. */ }
  }

  /** Giả lập iPhone qua giao thức gỡ lỗi của Chromium: viewport di động, thanh cuộn nổi, nền tảng "iPhone" và chạm thay cho chuột. */
  async function emulate() {
    const wc = contents();
    if (!wc) return;
    if (!wc.debugger.isAttached()) wc.debugger.attach("1.3");
    const send = (method, params) => wc.debugger.sendCommand(method, params);
    await send("Emulation.setDeviceMetricsOverride", { width: viewport.width, height: viewport.height, deviceScaleFactor: PIXEL_RATIO, mobile: true, screenWidth: SCREEN.width, screenHeight: SCREEN.height });
    await send("Emulation.setUserAgentOverride", { userAgent: USER_AGENT, platform: "iPhone" });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await send("Emulation.setEmitTouchEventsForMouse", { enabled: true, configuration: "mobile" });
  }
  function ensureEmulation() {
    emulating ??= emulate().catch(() => { emulating = null; });
    return emulating;
  }

  async function open(requested) {
    // Tải lại trang /phone thì điện thoại vẫn còn đó, kèm trang đang mở; chỉ cần chỉnh lại kích thước.
    if (contents()) { await resize(requested); return state(); }
    viewport = cleanViewport(requested);
    failure = ""; themeColor = null; pageColor = null; emulating = null; ready = false;
    // Máy không có GPU thì không chia sẻ được texture; khi đó Chromium tự chép khung hình về bộ nhớ.
    const gpu = app.getGPUFeatureStatus().gpu_compositing === "enabled";
    win = new BrowserWindow({
      show: false, frame: false, skipTaskbar: true, useContentSize: true, width: viewport.width, height: viewport.height,
      webPreferences: {
        offscreen: { useSharedTexture: gpu, deviceScaleFactor: PIXEL_RATIO },
        partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false,
        backgroundThrottling: false,
        // Cửa sổ ẩn mà hiện hộp thoại alert/confirm của hệ thống thì trang đứng chờ một hộp thoại không ai thấy.
        disableDialogs: true,
        // Ứng dụng cho tự phát để ghi nhạc, nhưng trang trong điện thoại phải theo luật của điện thoại: chạm rồi mới có tiếng.
        autoplayPolicy: "document-user-activation-required",
      },
    });
    phoneSession();
    const wc = win.webContents;
    wc.setFrameRate(60);
    wc.setUserAgent(USER_AGENT);
    // Chế độ texture chia sẻ giữ mỗi khung hình cho tới khi được nhả; ta không dùng khung hình ở đây nên nhả ngay.
    wc.on("paint", event => event.texture?.release());
    // Liên kết mở tab mới thì mở ngay trong điện thoại, như Safari chuyển sang tab đó.
    wc.setWindowOpenHandler(({ url }) => {
      if (isWebUrl(url)) setImmediate(() => { void contents()?.loadURL(url).catch(() => {}); });
      return { action: "deny" };
    });
    const guard = (event, url) => { if (!isWebUrl(url) && url !== BLANK) event.preventDefault(); };
    wc.on("will-navigate", guard);
    wc.on("will-redirect", guard);
    wc.on("will-prevent-unload", event => event.preventDefault());
    wc.debugger.on("detach", () => { emulating = null; });
    wc.on("did-start-navigation", (_event, _url, inPage, mainFrame) => { if (mainFrame && !inPage) { failure = ""; themeColor = null; pageColor = null; } });
    wc.on("did-fail-load", (_event, code, description, _url, mainFrame) => {
      // -3 là điều hướng bị huỷ giữa chừng (trang tự chuyển hướng, hoặc người dùng mở trang khác), không phải lỗi.
      if (!mainFrame || code === -3) return;
      failure = description || `Lỗi ${code}`;
      publish();
    });
    wc.on("did-change-theme-color", (_event, color) => { themeColor = color || null; publish(); });
    for (const name of ["did-start-loading", "did-stop-loading", "did-navigate", "did-navigate-in-page", "page-title-updated"]) wc.on(name, publish);
    for (const name of ["dom-ready", "did-finish-load", "did-navigate-in-page"]) wc.on(name, () => { void readPageColor(); });
    wc.on("render-process-gone", () => { failure = "Trang đã dừng đột ngột. Hãy mở lại liên kết."; emulating = null; publish(); });
    // Trang gọi window.close() thì không được đóng điện thoại; chỉ close() bên dưới (dùng destroy) mới đóng.
    win.on("close", event => event.preventDefault());
    win.on("closed", () => { win = null; emulating = null; ready = false; });
    // Các lệnh giả lập cần một trang đã nạp; gửi lúc chưa có trang nào sẽ làm tiến trình dựng hình sập.
    await wc.loadURL(BLANK);
    ready = true;
    // Giao diện có thể đã đổi kích thước trong lúc chờ.
    win.setContentSize(viewport.width, viewport.height);
    await ensureEmulation();
    return state();
  }

  async function resize(requested) {
    const next = cleanViewport(requested);
    const wc = contents();
    if (!wc || !win || !ready) { viewport = next; return; }
    if (next.height === viewport.height && emulating) return;
    viewport = next;
    win.setContentSize(viewport.width, viewport.height);
    emulating = null;
    await ensureEmulation();
  }

  async function navigate(url) {
    const wc = contents();
    if (!wc || !ready || !isWebUrl(url)) return false;
    failure = "";
    await ensureEmulation();
    // loadURL báo lỗi cả khi trang chuyển hướng giữa chừng; trạng thái thật đã đi qua did-fail-load.
    void wc.loadURL(url).catch(() => {});
    return true;
  }

  function command(name) {
    const wc = contents();
    if (!wc) return;
    if (name === "back" && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (name === "forward" && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
    // Sau khi trang sập, bộ gỡ lỗi bị ngắt nên phải giả lập lại trước khi nạp lại.
    else if (name === "reload") { failure = ""; void ensureEmulation().then(() => contents()?.reload()); }
    else if (name === "stop") wc.stop();
  }

  function input(event) {
    const wc = contents();
    const clean = wc && cleanInput(event, viewport);
    if (clean) wc.sendInputEvent(clean);
  }

  function text(value) {
    const wc = contents();
    if (wc && typeof value === "string" && value) void wc.insertText(value.slice(0, 20000)).catch(() => {});
  }

  return {
    open, resize, navigate, command, input, text,
    focus() { contents()?.focus(); },
    /** Khung chính của trang trong điện thoại, để main.cjs trao cho getDisplayMedia. */
    frame() { return contents()?.mainFrame ?? null; },
    close() { if (win && !win.isDestroyed()) win.destroy(); win = null; emulating = null; ready = false; },
  };
}

module.exports = { createPhone, cleanInput, cleanViewport, cleanPageColor, isWebUrl, PIXEL_RATIO, SCREEN, USER_AGENT };
