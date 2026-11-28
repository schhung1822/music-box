const test = require("node:test");
const assert = require("node:assert/strict");
const { loadSource } = require("./helpers.cjs");
const { phoneDevice, phoneBody, phoneViewport, phoneLayout, phoneContentRect, fitStage, normalizePhoneUrl, phoneHost, parseColor, isLightColor } = loadSource("utils/phoneLayout.ts");
const { drawPhoneLayer, renderPhoneFrame, phoneClock, phoneVideoBitsPerSecond, phoneBackgroundCss } = loadSource("utils/renderPhone.ts");
const { routePhoneKey, phoneKeyCode } = loadSource("utils/phoneInput.ts");
const { cleanInput, cleanViewport, cleanPageColor, isWebUrl } = require("../desktop/phone.cjs");

// Ghi lại mọi lệnh vẽ kèm chế độ hoà trộn và màu tô lúc đó, đủ để kiểm tra thứ tự và vị trí mà không cần canvas thật.
function recordingContext() {
  const calls = [];
  const state = { globalCompositeOperation: "source-over", globalAlpha: 1, fillStyle: "", canvas: { tag: "canvas" } };
  return new Proxy(state, {
    get(target, key) {
      if (key === "calls") return calls;
      if (key in target) return target[key];
      if (key === "measureText") return text => ({ width: Array.from(text).length * 9 });
      if (key === "createLinearGradient") return () => ({ addColorStop() {} });
      return (...args) => { calls.push({ name: key, args, op: target.globalCompositeOperation, fill: target.fillStyle, filter: target.filter, alpha: target.globalAlpha }); };
    },
    set(target, key, value) { target[key] = value; return true; },
  });
}
const look = (overrides = {}) => ({ chrome: { statusBar: true, safariBar: false }, frameColor: "graphite", background: "moss", barColor: "#ffffff", clock: "9:41", host: "example.com", ...overrides });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < .01, `${actual} ≈ ${expected}`);

test("The phone is an iPhone 12 Pro Max: 428×926 pt at 3 pixels per point, with iOS bars taking space from the page", () => {
  assert.deepEqual([phoneDevice.width, phoneDevice.height, phoneDevice.pixelRatio], [428, 926, 3]);
  // Thân máy thật 78,1 × 160,8 mm: tỉ lệ khung vẽ phải khớp trong vòng 1%.
  near(phoneBody.width / phoneBody.height / (78.1 / 160.8), 1);
  assert.deepEqual(phoneViewport({ statusBar: false, safariBar: false }), { top: 0, width: 428, height: 926 });
  assert.deepEqual(phoneViewport({ statusBar: true, safariBar: false }), { top: 47, width: 428, height: 879 });
  assert.deepEqual(phoneViewport({ statusBar: true, safariBar: true }), { top: 47, width: 428, height: 789 });
  // Tai thỏ phải nằm gọn trong thanh trạng thái, nếu không nó che mất đầu trang.
  assert.ok(phoneDevice.notch.height < phoneDevice.statusBar);
});

test("Every output frame has even dimensions, keeps the whole phone inside, and native screen capture is 1284×2778", () => {
  for (const output of ["portrait", "device", "screen", "landscape"]) {
    const layout = phoneLayout(output);
    assert.equal(layout.width % 2, 0, output);
    assert.equal(layout.height % 2, 0, output);
    const rect = phoneContentRect(layout, { statusBar: true, safariBar: true });
    assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= layout.width + .01 && rect.y + rect.height <= layout.height + .01, output);
    near(rect.width / rect.height, 428 / 789);
    if (layout.frame) {
      const edge = phoneDevice.bezel * layout.scale;
      assert.ok(layout.screenX - edge >= 0 && layout.screenY - edge >= 0, `${output}: thân máy không bị cắt`);
      near(layout.screenX * 2 + 428 * layout.scale, layout.width);
    }
  }
  assert.deepEqual([phoneLayout("portrait").width, phoneLayout("portrait").height], [1080, 1920]);
  assert.deepEqual([phoneLayout("landscape").width, phoneLayout("landscape").height], [1920, 1080]);
  const native = phoneLayout("screen", true);
  assert.deepEqual([native.width, native.height, native.scale, native.frame], [1284, 2778, 3, false]);
  // Trình duyệt không có nguồn 3 điểm ảnh mỗi pt nên "Chỉ màn hình" nhẹ hơn.
  assert.deepEqual([phoneLayout("screen", false).width, phoneLayout("screen", false).height], [856, 1852]);
  assert.deepEqual(fitStage({ width: 1080, height: 1920 }, 1000, 960), { width: 540, height: 960 });
  assert.deepEqual(fitStage({ width: 1920, height: 1080 }, 960, 2000), { width: 960, height: 540 });
  assert.deepEqual(fitStage({ width: 1080, height: 1920 }, 0, 500), { width: 0, height: 0 });
});

test("Pasted links are normalised to http(s) and anything that is not a web address is rejected", () => {
  assert.equal(normalizePhoneUrl("  example.com/a?b=1 "), "https://example.com/a?b=1");
  assert.equal(normalizePhoneUrl("https://vnexpress.net"), "https://vnexpress.net/");
  assert.equal(normalizePhoneUrl("HTTP://Example.com"), "http://example.com/");
  // Máy chủ đang phát triển trên máy thường không có https.
  assert.equal(normalizePhoneUrl("localhost:3000/phone"), "http://localhost:3000/phone");
  assert.equal(normalizePhoneUrl("192.168.1.20:5173"), "http://192.168.1.20:5173/");
  assert.equal(normalizePhoneUrl("shop.example.vn:8443/x"), "https://shop.example.vn:8443/x");
  for (const bad of ["", "   ", "javascript:alert(1)", "data:text/html,<b>x</b>", "file:///C:/secret.txt", "mailto:a@b.c", "ftp://example.com", "hai tu", "khongcodau", "about:blank"]) {
    assert.equal(normalizePhoneUrl(bad), null, bad);
  }
  assert.equal(phoneHost("https://www.example.com/path"), "example.com");
  assert.equal(phoneHost("not a url"), "");
});

test("Status bar ink follows the bar colour", () => {
  assert.deepEqual(parseColor("#fff"), [255, 255, 255]);
  assert.deepEqual(parseColor("#FF8800"), [255, 136, 0]);
  assert.deepEqual(parseColor("rgb(12, 34, 56)"), [12, 34, 56]);
  assert.equal(parseColor("papayawhip"), null);
  assert.equal(isLightColor("#ffffff"), true);
  assert.equal(isLightColor("#0b0d0c"), false);
  assert.equal(isLightColor("rgb(160, 35, 79)"), false);
  assert.equal(phoneClock(new Date(2026, 0, 1, 9, 5)), "9:05");
  assert.equal(phoneClock(new Date(2026, 0, 1, 13, 41)), "13:41");
  assert.match(phoneBackgroundCss("moss"), /^linear-gradient/);
  assert.equal(phoneBackgroundCss("#123456"), "#123456");
});

test("The static layer leaves a transparent hole exactly over the page, then draws the iOS chrome on top", () => {
  const layout = phoneLayout("portrait");
  const ctx = recordingContext();
  drawPhoneLayer(ctx, layout, look());
  const rect = phoneContentRect(layout, { statusBar: true, safariBar: false });
  const hole = ctx.calls.find(call => call.name === "fillRect" && call.op === "destination-out");
  assert.ok(hole, "có lỗ cho trang web");
  [rect.x, rect.y, rect.width, rect.height].forEach((value, index) => near(hole.args[index], value));
  const holeIndex = ctx.calls.indexOf(hole);
  const clock = ctx.calls.findIndex(call => call.name === "fillText" && call.args[0] === "9:41");
  assert.ok(clock > holeIndex, "giờ được vẽ sau khi khoét lỗ");
  assert.equal(ctx.calls.find(call => call.name === "fillText" && call.args[0] === "9:41").fill, "#000");
  // Tai thỏ là hình duy nhất dùng đường cong bậc hai.
  assert.ok(ctx.calls.some(call => call.name === "quadraticCurveTo"));
  // Không có thanh Safari thì không có tên miền.
  assert.ok(!ctx.calls.some(call => call.name === "fillText" && call.args[0] === "example.com"));

  const dark = recordingContext();
  drawPhoneLayer(dark, layout, look({ barColor: "#101418", chrome: { statusBar: true, safariBar: true } }));
  assert.equal(dark.calls.find(call => call.name === "fillText" && call.args[0] === "9:41").fill, "#fff");
  assert.ok(dark.calls.some(call => call.name === "fillText" && call.args[0] === "example.com"));
});

test("Screen-only output has no body or notch, and the bare layer drops whatever would sit over the page", () => {
  const screen = recordingContext();
  drawPhoneLayer(screen, phoneLayout("screen"), look());
  assert.ok(!screen.calls.some(call => call.name === "quadraticCurveTo"), "không có tai thỏ");
  assert.ok(!screen.calls.some(call => call.name === "roundRect" && call.args[4] === phoneDevice.bodyRadius * 3), "không có thân máy");

  // Trình duyệt chụp cả những gì nằm trên khung trang: khi không có thanh trạng thái, tai thỏ và vạch Home đè lên trang nên phải bỏ.
  const full = { statusBar: false, safariBar: false };
  const layout = phoneLayout("portrait");
  const normal = recordingContext();
  drawPhoneLayer(normal, layout, look({ chrome: full }));
  const bare = recordingContext();
  drawPhoneLayer(bare, layout, look({ chrome: full, bare: true }));
  assert.ok(normal.calls.some(call => call.name === "quadraticCurveTo"));
  assert.ok(!bare.calls.some(call => call.name === "quadraticCurveTo"));
  const pill = phoneDevice.homeIndicator.width * layout.scale;
  const hasHomeBar = ctx => ctx.calls.some(call => call.name === "roundRect" && Math.abs(call.args[2] - pill) < .01);
  assert.ok(hasHomeBar(normal));
  assert.ok(!hasHomeBar(bare));
});

test("A recorded frame is the page, then the touch mark, then the static layer", () => {
  const layout = phoneLayout("portrait");
  const chrome = { statusBar: true, safariBar: false };
  const rect = phoneContentRect(layout, chrome);
  const source = { tag: "video" };
  const layer = { tag: "layer" };
  const ctx = recordingContext();
  renderPhoneFrame(ctx, { layout, chrome, layer, source, crop: { x: 0, y: 0, width: 1284, height: 2636 }, touch: { x: 214, y: 100, strength: 1 } });
  const draws = ctx.calls.filter(call => call.name === "drawImage");
  assert.equal(draws.length, 2);
  assert.equal(draws[0].args[0], source);
  assert.deepEqual(draws[0].args.slice(1, 5), [0, 0, 1284, 2636]);
  [rect.x, rect.y, rect.width, rect.height].forEach((value, index) => near(draws[0].args[5 + index], value));
  assert.equal(draws[1].args[0], layer);
  const dot = ctx.calls.find(call => call.name === "arc");
  near(dot.args[0], rect.x + 214 * layout.scale);
  near(dot.args[1], rect.y + 100 * layout.scale);
  assert.ok(ctx.calls.indexOf(dot) > ctx.calls.indexOf(draws[0]) && ctx.calls.indexOf(dot) < ctx.calls.indexOf(draws[1]));

  // Chưa có hình thì tô trắng vùng trang thay vì để lại khung hình trước.
  const blank = recordingContext();
  renderPhoneFrame(blank, { layout, chrome, layer, source: null, crop: null, touch: null });
  assert.equal(blank.calls.filter(call => call.name === "drawImage").length, 1);
  assert.ok(blank.calls.some(call => call.name === "fillRect" && call.fill === "#fff"));
  assert.ok(!blank.calls.some(call => call.name === "arc"));
});

test("Recording bitrate scales with the frame and stays within sane bounds", () => {
  assert.equal(phoneVideoBitsPerSecond({ width: 1080, height: 1920 }), 12_441_600);
  assert.equal(phoneVideoBitsPerSecond({ width: 320, height: 240 }), 10_000_000);
  assert.equal(phoneVideoBitsPerSecond({ width: 3840, height: 2160 }), 40_000_000);
});

test("Typing goes through the hidden text box; control keys and shortcuts go straight to the page", () => {
  assert.deepEqual(routePhoneKey({ key: "a" }), { kind: "text" });
  assert.deepEqual(routePhoneKey({ key: "Ê", shiftKey: true }), { kind: "text" });
  assert.deepEqual(routePhoneKey({ key: " " }), { kind: "text" });
  // Bộ gõ đang ghép chữ: không được chuyển phím thô, nếu không chữ sẽ bị gõ đôi.
  assert.deepEqual(routePhoneKey({ key: "a", isComposing: true }), { kind: "text" });
  assert.deepEqual(routePhoneKey({ key: "Process" }), { kind: "text" });
  // Dán phải rơi vào ô ẩn để lấy được nội dung bảng tạm.
  assert.deepEqual(routePhoneKey({ key: "v", ctrlKey: true }), { kind: "text" });
  assert.deepEqual(routePhoneKey({ key: "a", ctrlKey: true }), { kind: "key", keyCode: "a", modifiers: ["control"] });
  assert.deepEqual(routePhoneKey({ key: "Backspace", repeat: true }), { kind: "key", keyCode: "Backspace", modifiers: ["isautorepeat"] });
  assert.deepEqual(routePhoneKey({ key: "ArrowDown", shiftKey: true }), { kind: "key", keyCode: "Down", modifiers: ["shift"] });
  // Enter cần thêm ký tự đi kèm thì biểu mẫu mới được gửi.
  assert.deepEqual(routePhoneKey({ key: "Enter" }), { kind: "key", keyCode: "Return", modifiers: [], char: "Return" });
  assert.deepEqual(routePhoneKey({ key: "Shift", shiftKey: true }), { kind: "ignore" });
  assert.equal(phoneKeyCode("F5"), "F5");
  assert.equal(phoneKeyCode("ệ"), null);
});

test("The desktop phone only accepts well-formed input, sizes, colours and web addresses from the page", () => {
  const viewport = { width: 428, height: 879 };
  assert.deepEqual(cleanInput({ type: "mouseDown", x: 100.6, y: 9999, clickCount: 9, button: "right", evil: true }, viewport),
    { type: "mouseDown", x: 101, y: 878, modifiers: [], button: "left", clickCount: 3 });
  assert.deepEqual(cleanInput({ type: "mouseMove", x: -5, y: 10, modifiers: ["leftbuttondown", "nonsense"] }, viewport),
    { type: "mouseMove", x: 0, y: 10, modifiers: ["leftbuttondown"], button: "left", clickCount: 1 });
  assert.deepEqual(cleanInput({ type: "mouseWheel", x: 10, y: 10, deltaX: 0, deltaY: -1e9 }, viewport),
    { type: "mouseWheel", x: 10, y: 10, modifiers: [], deltaX: 0, deltaY: -4000, canScroll: true });
  assert.deepEqual(cleanInput({ type: "keyDown", keyCode: "Return", modifiers: ["control"] }, viewport), { type: "keyDown", keyCode: "Return", modifiers: ["control"] });
  for (const bad of [null, {}, { type: "touchStart", x: 1, y: 1 }, { type: "keyDown" }, { type: "keyDown", keyCode: "x".repeat(40) }, { type: "char", keyCode: 13 }]) {
    assert.equal(cleanInput(bad, viewport), null);
  }
  assert.deepEqual(cleanViewport({ height: 789.4 }), { width: 428, height: 789 });
  assert.deepEqual(cleanViewport({ height: 99999, width: 5000 }), { width: 428, height: 926 });
  assert.deepEqual(cleanViewport(null), { width: 428, height: 926 });
  assert.equal(cleanPageColor("rgb(255, 136, 0)"), "rgb(255, 136, 0)");
  assert.equal(cleanPageColor("rgba(10, 20, 30, 1)"), "rgb(10, 20, 30)");
  // Nền trong suốt nghĩa là trang không đặt màu nền.
  assert.equal(cleanPageColor("rgba(0, 0, 0, 0)"), null);
  for (const bad of ["red", "rgb(999, 0, 0)", "url(javascript:alert(1))", 42, null, "rgb(1, 2, 3); background: url(x)"]) assert.equal(cleanPageColor(bad), null);
  assert.equal(isWebUrl("https://example.com"), true);
  assert.equal(isWebUrl("HTTP://example.com"), true);
  for (const bad of ["javascript:alert(1)", "file:///C:/x", "about:blank", "", null, 5]) assert.equal(isWebUrl(bad), false);
});

test("The frame queue replays frames by capture time, so uneven arrival neither repeats nor skips a frame", () => {
  const { createFrameQueue, frameFeedDelayMs } = loadSource("utils/frameFeed.ts");
  const step = 16_667;
  const delay = frameFeedDelayMs * 1000;
  const closed = [];
  const frame = index => ({ index, timestamp: index * step, close() { closed.push(index); } });
  const queue = createFrameQueue(delay);
  assert.equal(queue.pick(0), null);
  // Khung hình được chụp đều nhưng tới nơi thành từng cặp dồn nhau: trễ 20 ms rồi 37 ms, lặp lại.
  const arrivals = Array.from({ length: 120 }, (_, index) => ({ index, at: 500_000 + index * step + (index % 2 ? 37_000 : 20_000) }));
  const shown = [];
  let next = 0;
  for (let tick = 0; tick < 110; tick++) {
    const now = 520_000 + delay + tick * step + 3_000;
    while (next < arrivals.length && arrivals[next].at <= now) { queue.push(frame(arrivals[next].index), arrivals[next].at); next++; }
    shown.push(queue.pick(now).index);
  }
  // Sau vài nhịp đầu, mỗi nhịp vẽ tiến đúng một khung.
  const steps = shown.slice(5).map((value, index) => value - shown.slice(5)[index - 1]).slice(1);
  assert.ok(steps.every(value => value === 1), `các bước: ${[...new Set(steps)]}`);
  // Khung đã qua được đóng để trả bộ nhớ, khung đang hiện thì chưa.
  assert.ok(closed.length > 90);
  assert.ok(!closed.includes(shown.at(-1)));
  // Trang đứng yên thì không có khung mới: khung cuối cùng được giữ nguyên.
  const last = queue.pick(60_000_000);
  assert.equal(queue.pick(90_000_000), last);
  assert.equal(queue.size, 1);
  // Nguồn khởi động lại (mốc thời gian lùi về 0): bỏ hàng cũ, bắt đầu lại.
  queue.push(frame(0), 91_000_000);
  assert.equal(queue.pick(91_000_000).index, 0);
  queue.clear();
  assert.equal(queue.pick(92_000_000), null);
  // Hàng đợi có giới hạn, không phình mãi khi không ai lấy khung.
  const capped = createFrameQueue(delay, 4);
  for (let index = 0; index < 20; index++) capped.push(frame(index + 1000), index * step);
  assert.equal(capped.size, 4);
});

test("The frame queue does not dither when capture timestamps jitter around the drawing instant", () => {
  const { createFrameQueue } = loadSource("utils/frameFeed.ts");
  const step = 16_667;
  const delay = 60_000;
  // Mốc thời gian chụp rung ±1,5 ms, và nhịp vẽ rơi đúng vào ranh giới giữa hai khung: trường hợp xấu nhất.
  const jitter = index => [1500, -1500, 900, -1200, 0][index % 5];
  const run = slack => {
    const queue = createFrameQueue(delay, 12, slack);
    const shown = [];
    let next = 0;
    for (let tick = 0; tick < 200; tick++) {
      const now = 1_000_000 + tick * step;
      for (; next * step + 10_000 <= now; next++) queue.push({ index: next, timestamp: next * step + jitter(next), close() {} }, next * step + 10_000);
      const frame = queue.pick(now + delay - 6_667);
      if (frame) shown.push(frame.index);
    }
    return shown.slice(10).map((value, index, list) => (index ? value - list[index - 1] : 1));
  };
  const strict = run(0);
  assert.ok(strict.some(value => value !== 1), "không nới thì có lặp và bỏ khung");
  const relaxed = run(5000);
  assert.ok(relaxed.every(value => value === 1), `các bước: ${[...new Set(relaxed)]}`);
});

test("The frame queue still catches up once the drawing clock really falls a frame behind", () => {
  const { createFrameQueue } = loadSource("utils/frameFeed.ts");
  const step = 16_667;
  const queue = createFrameQueue(60_000);
  const shown = [];
  let next = 0;
  // Nhịp vẽ 59 Hz chậm hơn nguồn 60 Hz: thỉnh thoảng phải bỏ một khung, nhưng không bao giờ tụt lại mãi.
  for (let tick = 0; tick < 600; tick++) {
    const now = 1_000_000 + tick * 16_949;
    for (; next * step + 10_000 <= now; next++) queue.push({ index: next, timestamp: next * step, close() {} }, next * step + 10_000);
    shown.push(queue.pick(now).index);
  }
  const steps = shown.slice(10).map((value, index, list) => (index ? value - list[index - 1] : 1));
  assert.ok(steps.every(value => value === 1 || value === 2), `các bước: ${[...new Set(steps)]}`);
  const skips = steps.filter(value => value === 2).length;
  assert.ok(skips >= 8 && skips <= 12, `bỏ ${skips} khung trong 10 giây`);
  // Độ trễ so với khung mới nhất không phình ra.
  assert.ok(next - 1 - shown.at(-1) <= 5);
});

test("Backgrounds resolve from presets, one or two custom colours, and the live page", () => {
  const { phoneBackgrounds, phoneBackgroundColors, isPageBackground, pageBackground } = loadSource("utils/renderPhone.ts");
  assert.ok(phoneBackgrounds.length >= 12, "có nhiều nền để chọn");
  assert.equal(new Set(phoneBackgrounds.map(item => item.value)).size, phoneBackgrounds.length, "không trùng tên");
  for (const item of phoneBackgrounds) {
    assert.ok(item.colors.length >= 1 && item.colors.every(color => parseColor(color)), item.value);
    // Tên nền không được đụng với các giá trị đặc biệt.
    assert.ok(item.value !== pageBackground && item.value !== "custom" && !item.value.includes(","));
  }
  assert.deepEqual(phoneBackgroundColors("sunset"), ["#ff9d5c", "#d6386f", "#43207a"]);
  assert.deepEqual(phoneBackgroundColors("#123456"), ["#123456"]);
  assert.deepEqual(phoneBackgroundColors("#123456,#abcdef"), ["#123456", "#abcdef"]);
  assert.equal(phoneBackgroundCss("#123456,#abcdef"), "linear-gradient(155deg, #123456, #abcdef)");
  assert.equal(isPageBackground(pageBackground), true);
  assert.equal(isPageBackground("moss"), false);
  // Chưa có hình của trang thì nền mờ vẫn có màu thế chỗ.
  assert.ok(phoneBackgroundColors(pageBackground).every(color => parseColor(color)));
});

test("With the live page background the static layer stays transparent around the phone", () => {
  const layout = phoneLayout("portrait");
  const fullFill = ctx => ctx.calls.some(call => call.name === "fillRect" && call.op === "source-over"
    && call.args[0] === 0 && call.args[1] === 0 && call.args[2] === layout.width && call.args[3] === layout.height);
  const solid = recordingContext();
  drawPhoneLayer(solid, layout, look());
  assert.ok(fullFill(solid), "nền màu được tô kín khung");
  const live = recordingContext();
  drawPhoneLayer(live, layout, look({ background: "page" }));
  assert.ok(!fullFill(live), "nền trang web mờ không nằm trong lớp tĩnh");
  // Thân máy và lỗ cho trang web vẫn được vẽ như thường.
  assert.ok(live.calls.some(call => call.name === "fillRect" && call.op === "destination-out"));
  assert.ok(live.calls.some(call => call.name === "quadraticCurveTo"));
});

test("The blurred page backdrop uploads the video frame once, fills the frame behind the phone, and stays on GPU-sized canvases", () => {
  const { drawPageBackdrop, pageBackdropGeometry } = loadSource("utils/renderPhone.ts");
  const layout = phoneLayout("portrait");
  const chrome = { statusBar: true, safariBar: false };
  const content = phoneContentRect(layout, chrome);
  const pageCtx = recordingContext();
  const page = { width: 0, height: 0, getContext: () => pageCtx };
  const source = { tag: "frame" };
  const layer = { tag: "layer" };
  const crop = { x: 0, y: 0, width: 1284, height: 2636 };
  const ctx = recordingContext();
  renderPhoneFrame(ctx, { layout, chrome, layer, source, crop, backdrop: { page, blur: .5, dim: .25 } });
  // Khung hình video chỉ được vẽ đúng một lần (đưa nó lên GPU lần thứ hai là mất nhịp 60 khung/giây): chép nguyên cỡ vào canvas phụ.
  assert.ok(!ctx.calls.some(call => call.name === "drawImage" && call.args[0] === source));
  const copies = pageCtx.calls.filter(call => call.name === "drawImage");
  assert.equal(copies.length, 1);
  assert.deepEqual(copies[0].args, [source, 0, 0, 1284, 2636, 0, 0, 1284, 2636]);
  // Canvas phụ giữ nguyên cỡ khung hình. Canvas nhỏ bị Chromium dựng bằng CPU, kéo theo việc chép khung hình từ GPU về mỗi nhịp.
  assert.deepEqual([page.width, page.height], [1284, 2636]);
  // Trên canvas của bản ghi: nền mờ, rồi trang, rồi lớp tĩnh; cả nền lẫn trang đều lấy từ canvas phụ.
  const draws = ctx.calls.filter(call => call.name === "drawImage");
  assert.deepEqual(draws.map(call => call.args[0]), [page, page, layer]);
  const [blurred, shown] = draws;
  assert.match(blurred.filter, /^blur\(\d+(\.\d+)?px\) saturate/);
  assert.ok(!shown.filter || shown.filter === "none", "trang không bị làm mờ");
  [content.x, content.y, content.width, content.height].forEach((value, index) => near(shown.args[5 + index], value));
  // Trang được phóng rộng hơn khung hình ở mọi phía, để mép nền không nhạt đi.
  const [dx, dy, dw, dh] = blurred.args.slice(5);
  assert.ok(dx < 0 && dy < 0 && dx + dw > layout.width && dy + dh > layout.height);
  near(dw / dh, crop.width / crop.height);
  // Lớp phủ tối nằm ngay sau nền, trước trang web.
  const dim = ctx.calls.find(call => call.name === "fillRect");
  assert.match(dim.fill, /^rgba\(0, 0, 0, 0\.18/);
  assert.deepEqual(dim.args, [0, 0, layout.width, layout.height]);
  assert.ok(ctx.calls.indexOf(dim) > ctx.calls.indexOf(blurred) && ctx.calls.indexOf(dim) < ctx.calls.indexOf(shown));

  // Số đo dùng chung cho bản ghi và khung xem thử: phần trang phóng ra luôn kín khung cộng thêm lề, giữ đúng tỉ lệ.
  for (const output of ["portrait", "device", "landscape"]) {
    const frame = phoneLayout(output);
    const geometry = pageBackdropGeometry(frame, 428 / 879, .5);
    assert.ok(geometry.width >= frame.width + geometry.radius * 4 - .01 && geometry.height >= frame.height + geometry.radius * 4 - .01, output);
    near(geometry.width / geometry.height, 428 / 879);
  }
  const geometry = pageBackdropGeometry(layout, crop.width / crop.height, .5);
  near(geometry.radius, Number(/blur\(([\d.]+)px/.exec(blurred.filter)[1]));
  near(dw, geometry.width);

  // Mờ hơn thì bán kính lớn hơn; không phủ tối thì không tô gì thêm.
  const radius = context => Number(/blur\(([\d.]+)px/.exec(context.calls.find(call => call.name === "drawImage").filter)[1]);
  const soft = recordingContext();
  drawPageBackdrop(soft, layout, source, crop, { blur: 0, dim: 0 });
  const strong = recordingContext();
  drawPageBackdrop(strong, layout, source, crop, { blur: 1, dim: 0 });
  assert.ok(radius(strong) > radius(soft) * 3);
  assert.ok(!soft.calls.some(call => call.name === "fillRect"));

  // Chưa có hình của trang: tô màu thế chỗ kín khung, trang là ô trắng, và không đụng tới canvas phụ.
  const empty = recordingContext();
  drawPageBackdrop(empty, layout, null, null, { blur: .5, dim: .5 });
  assert.deepEqual(empty.calls.filter(call => call.name === "fillRect").map(call => call.args), [[0, 0, layout.width, layout.height]]);
  const waiting = recordingContext();
  const idleCtx = recordingContext();
  renderPhoneFrame(waiting, { layout, chrome, layer, source: null, crop: null, backdrop: { page: { width: 0, height: 0, getContext: () => idleCtx }, blur: .5, dim: .25 } });
  assert.equal(idleCtx.calls.length, 0);
  assert.deepEqual(waiting.calls.filter(call => call.name === "drawImage").map(call => call.args[0]), [layer]);
  assert.equal(waiting.calls.filter(call => call.name === "fillRect").at(-1).fill, "#fff");

  // Không chọn nền mờ thì khung hình được vẽ thẳng, không qua canvas phụ nào.
  const plain = recordingContext();
  renderPhoneFrame(plain, { layout, chrome, layer, source, crop });
  assert.deepEqual(plain.calls.filter(call => call.name === "drawImage").map(call => call.args[0]), [source, layer]);

  // Khung "Chỉ màn hình" không có nền nên không vẽ nền mờ.
  const screen = recordingContext();
  renderPhoneFrame(screen, { layout: phoneLayout("screen"), chrome, layer, source, crop, backdrop: { page, blur: .5, dim: .25 } });
  assert.deepEqual(screen.calls.filter(call => call.name === "drawImage").map(call => call.args[0]), [source, layer]);
});

test("The touch dot is a round fingertip: steady while hovering, smaller and darker while pressed, and the cursor matches it", () => {
  const { phoneTouchCursor } = loadSource("utils/renderPhone.ts");
  const layout = phoneLayout("portrait");
  const chrome = { statusBar: true, safariBar: false };
  const dot = touch => {
    const ctx = recordingContext();
    renderPhoneFrame(ctx, { layout, chrome, layer: {}, source: null, crop: null, touch });
    return ctx.calls.find(call => call.name === "arc");
  };
  const hover = dot({ x: 100, y: 100, strength: 1 });
  const pressed = dot({ x: 100, y: 100, strength: 1, pressed: true });
  const fading = dot({ x: 100, y: 100, strength: .4 });
  near(hover.args[2], 15 * layout.scale);
  assert.ok(pressed.args[2] < hover.args[2], "đang nhấn thì chấm co lại");
  assert.notEqual(pressed.fill, hover.fill);
  assert.ok(fading.args[2] > hover.args[2] && fading.alpha === .4, "nhấc tay thì chấm nở ra và tan dần");
  assert.equal(dot(null), undefined);

  // Con trỏ trên giao diện: hình tròn SVG, điểm nóng ở tâm, lớn theo cỡ điện thoại đang hiện.
  const read = value => {
    const match = /^url\("data:image\/svg\+xml,([^"]+)"\) (\d+) (\d+), default$/.exec(value);
    assert.ok(match, value);
    const svg = decodeURIComponent(match[1]);
    // Hình tròn cuối cùng là thân chấm; hình trước nó là nét viền tối bên ngoài.
    const radii = [...svg.matchAll(/ r="([\d.]+)"/g)].map(found => Number(found[1]));
    assert.ok(radii.length === 2 && radii[0] > radii[1], "viền ngoài bao lấy thân chấm");
    return { size: Number(/width="(\d+)"/.exec(svg)[1]), radius: radii.at(-1), outer: radii[0], hot: [Number(match[2]), Number(match[3])], svg };
  };
  const small = read(phoneTouchCursor(.75));
  const large = read(phoneTouchCursor(1.5));
  near(small.radius, 15 * .75);
  near(large.radius, 15 * 1.5);
  assert.deepEqual(small.hot, [Math.round(small.size / 2), Math.round(small.size / 2)]);
  assert.ok(small.svg.includes("<circle") && small.size >= small.outer * 2, "cả viền ngoài nằm gọn trong hình con trỏ");
  assert.ok(read(phoneTouchCursor(.75, true)).radius < small.radius);
  // Cỡ quá nhỏ hay quá lớn đều được kẹp lại: trình duyệt bỏ qua con trỏ lớn hơn 128 px.
  assert.ok(read(phoneTouchCursor(0)).radius >= 6);
  assert.ok(read(phoneTouchCursor(50)).size <= 128);
});
