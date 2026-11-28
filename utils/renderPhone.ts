import { isLightColor, phoneBody, phoneContentRect, phoneDevice, phoneViewport, type PhoneChrome, type PhoneLayout } from "./phoneLayout";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type PhoneFrameColor = "graphite" | "silver" | "gold" | "blue";
export type PhoneAppearance = {
  chrome: PhoneChrome;
  frameColor: PhoneFrameColor;
  /**
   * Tên một nền có sẵn trong `phoneBackgrounds`, một mã màu ("#223344"), hai mã màu cách nhau bằng dấu phẩy cho nền chuyển màu,
   * hoặc `pageBackground`: chính trang web đang xem, phóng to và làm mờ.
   */
  background: string;
  /** Độ mờ và độ tối của nền "trang web mờ", từ 0 tới 1. */
  pageBlur?: number;
  pageDim?: number;
  /** Màu nền thanh trạng thái (và thanh Safari); chữ tự đổi sáng/tối theo màu này. */
  barColor: string;
  clock: string;
  /** Tên miền hiện trên thanh Safari. */
  host: string;
  fontFamily?: string;
  /**
   * Bỏ những phần đè lên trang web (tai thỏ, vạch Home). Chỉ dùng cho giao diện lúc trình duyệt đang chụp tab:
   * ảnh chụp có cả những gì nằm trên trang, mà bản ghi tự vẽ lại các phần đó cho nét.
   */
  bare?: boolean;
};

// Bốn màu của iPhone 12 Pro Max: ba điểm màu cho dải viền thép.
export const phoneFrameColors: { value: PhoneFrameColor; name: string; band: [string, string, string] }[] = [
  { value: "graphite", name: "Than chì", band: ["#6c6b67", "#3a3936", "#5b5a56"] },
  { value: "silver", name: "Bạc", band: ["#fbfbf8", "#c6c6c1", "#eeeeea"] },
  { value: "gold", name: "Vàng", band: ["#fbeed6", "#d3b885", "#f3dfbb"] },
  { value: "blue", name: "Xanh Thái Bình Dương", band: ["#5f7c93", "#2c4354", "#4e6b81"] },
];

// Nền của bản ghi quanh thân máy: một màu, hoặc vài màu chuyển từ góc trên trái xuống góc dưới phải.
// Xếp từ tối sang sáng để dễ tìm trong bảng chọn.
export const phoneBackgrounds: { value: string; name: string; colors: string[] }[] = [
  { value: "ink", name: "Đen", colors: ["#0b0d0c"] },
  { value: "slate", name: "Xám đá", colors: ["#2f353d", "#131619"] },
  { value: "moss", name: "Rêu", colors: ["#3a4d33", "#0d120c"] },
  { value: "dusk", name: "Chạng vạng", colors: ["#4a3d70", "#0e0f1f"] },
  { value: "ocean", name: "Biển đêm", colors: ["#1c5d8f", "#081a30"] },
  { value: "ember", name: "Than hồng", colors: ["#7a2e22", "#190b0a"] },
  { value: "aurora", name: "Cực quang", colors: ["#12a58c", "#1d2b64"] },
  { value: "grape", name: "Nho", colors: ["#8e5cf0", "#3a1c8f"] },
  { value: "sunset", name: "Hoàng hôn", colors: ["#ff9d5c", "#d6386f", "#43207a"] },
  { value: "peach", name: "Đào", colors: ["#ffe3cf", "#f4a79f"] },
  { value: "candy", name: "Kẹo", colors: ["#ffd3e6", "#bccbff"] },
  { value: "lavender", name: "Oải hương", colors: ["#ece2ff", "#b9a4ee"] },
  { value: "sky", name: "Trời", colors: ["#e3ecf8", "#a6bfe6"] },
  { value: "mint", name: "Bạc hà", colors: ["#dcf7e8", "#8fd4b8"] },
  { value: "sand", name: "Cát", colors: ["#f5ead3", "#dcbd8e"] },
  { value: "paper", name: "Giấy", colors: ["#f4f2ec"] },
  { value: "white", name: "Trắng", colors: ["#ffffff"] },
];

/** Nền "trang web mờ": không phải màu mà là chính trang đang xem, vẽ lại mỗi khung hình nên cuộn trang thì nền cuộn theo. */
export const pageBackground = "page";
export const isPageBackground = (background: string) => background === pageBackground;
// Màu thế chỗ khi chưa có hình của trang (chưa mở trang, hoặc bản web lúc chưa ghi).
const pageFallbackColors = ["#2a2f36", "#0e1012"];

export function phoneBackgroundColors(background: string) {
  if (isPageBackground(background)) return pageFallbackColors;
  const preset = phoneBackgrounds.find(item => item.value === background);
  if (preset) return preset.colors;
  const colors = background.split(",").map(color => color.trim()).filter(Boolean);
  return colors.length ? colors : [phoneBackgrounds[0].colors[0]];
}

/** Cùng nền đó dưới dạng CSS, cho các ô chọn màu. */
export function phoneBackgroundCss(background: string) {
  const colors = phoneBackgroundColors(background);
  return colors.length > 1 ? `linear-gradient(155deg, ${colors.join(", ")})` : colors[0];
}

/** Giờ trên thanh trạng thái theo kiểu iOS: không có số 0 ở đầu giờ. */
export function phoneClock(date: Date) {
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function paintBackground(ctx: Ctx, layout: PhoneLayout, background: string) {
  const colors = phoneBackgroundColors(background);
  if (colors.length > 1) {
    const gradient = ctx.createLinearGradient(0, 0, layout.width * .55, layout.height);
    colors.forEach((color, index) => gradient.addColorStop(index / (colors.length - 1), color));
    ctx.fillStyle = gradient;
  } else ctx.fillStyle = colors[0];
  ctx.fillRect(0, 0, layout.width, layout.height);
}

/** Thân máy trong khung hình bản ghi, tính theo điểm ảnh. */
function phoneBodyRect(layout: PhoneLayout) {
  const s = layout.scale;
  return { x: layout.screenX - phoneDevice.bezel * s, y: layout.screenY - phoneDevice.bezel * s, width: phoneBody.width * s, height: phoneBody.height * s, radius: phoneDevice.bodyRadius * s };
}

function paintBody(ctx: Ctx, layout: PhoneLayout, look: PhoneAppearance, pixelScale: number) {
  const s = layout.scale;
  const { band, bodyRadius, button } = phoneDevice;
  const { x, y, width, height } = phoneBodyRect(layout);
  const colors = (phoneFrameColors.find(item => item.value === look.frameColor) ?? phoneFrameColors[0]).band;
  const metal = ctx.createLinearGradient(x, y, x + width, y + height);
  metal.addColorStop(0, colors[0]); metal.addColorStop(.5, colors[1]); metal.addColorStop(1, colors[2]);

  // Nút bên cạnh: gạt rung và hai nút âm lượng ở trái, nút nguồn ở phải.
  ctx.fillStyle = colors[1];
  for (const [side, top, length] of [[0, 176, 30], [0, 236, 60], [0, 312, 60], [1, 264, 96]] as const) {
    ctx.beginPath();
    ctx.roundRect(side ? x + width - button * s : x - button * s, y + top * s, button * 2 * s, length * s, button * s);
    ctx.fill();
  }

  // Bóng đổ không chịu phép biến đổi của canvas nên phải tự nhân theo tỉ lệ vẽ.
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, .42)";
  ctx.shadowBlur = 64 * s * pixelScale;
  ctx.shadowOffsetY = 30 * s * pixelScale;
  ctx.fillStyle = metal;
  ctx.beginPath(); ctx.roundRect(x, y, width, height, bodyRadius * s); ctx.fill();
  ctx.restore();

  // Mặt kính đen bên trong viền thép, và một nét sáng mảnh ở chỗ kính gặp thép.
  ctx.fillStyle = "#050506";
  ctx.beginPath(); ctx.roundRect(x + band * s, y + band * s, width - band * 2 * s, height - band * 2 * s, (bodyRadius - band) * s); ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, .14)";
  ctx.lineWidth = Math.max(1 / pixelScale, .6 * s);
  ctx.beginPath(); ctx.roundRect(x + band * s, y + band * s, width - band * 2 * s, height - band * 2 * s, (bodyRadius - band) * s); ctx.stroke();
}

function paintStatusBar(ctx: Ctx, layout: PhoneLayout, look: PhoneAppearance, ink: string) {
  const s = layout.scale;
  const at = (x: number, y: number): [number, number] => [layout.screenX + x * s, layout.screenY + y * s];
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;

  // Giờ nằm giữa "tai" bên trái của tai thỏ.
  ctx.font = `600 ${17 * s}px ${look.fontFamily ?? "system-ui, sans-serif"}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(look.clock, ...at(56, 33.5));

  // Bốn vạch sóng.
  [4.2, 6.4, 8.8, 11.2].forEach((barHeight, index) => {
    ctx.beginPath();
    ctx.roundRect(...at(325.5 + index * 4.9, 31 - barHeight), 3.1 * s, barHeight * s, .9 * s);
    ctx.fill();
  });

  // Wi-Fi: hai cung và một múi ở tâm.
  const [wifiX, wifiY] = at(357.5, 31);
  ctx.lineWidth = 2.2 * s;
  ctx.lineCap = "butt";
  for (const radius of [6.6, 10.4]) {
    ctx.beginPath(); ctx.arc(wifiX, wifiY, radius * s, Math.PI * 1.25, Math.PI * 1.75); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(wifiX, wifiY); ctx.arc(wifiX, wifiY, 3.5 * s, Math.PI * 1.25, Math.PI * 1.75); ctx.closePath(); ctx.fill();

  // Pin: viền mờ, lõi đặc, núm nhỏ bên phải.
  ctx.save();
  ctx.globalAlpha = .4;
  ctx.lineWidth = s;
  ctx.beginPath(); ctx.roundRect(...at(371.5, 19.5), 24 * s, 11.5 * s, 3.4 * s); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(...at(397, 23.4), 1.5 * s, 3.8 * s, .7 * s); ctx.fill();
  ctx.restore();
  ctx.beginPath(); ctx.roundRect(...at(373.5, 21.5), 20 * s, 7.5 * s, 1.7 * s); ctx.fill();
}

function paintSafariBar(ctx: Ctx, layout: PhoneLayout, look: PhoneAppearance, ink: string, light: boolean) {
  const s = layout.scale;
  const top = phoneDevice.height - phoneDevice.safariBar;
  const at = (x: number, y: number): [number, number] => [layout.screenX + x * s, layout.screenY + (top + y) * s];
  const font = look.fontFamily ?? "system-ui, sans-serif";

  ctx.fillStyle = light ? "rgba(0, 0, 0, .1)" : "rgba(255, 255, 255, .14)";
  ctx.fillRect(...at(0, 0), phoneDevice.width * s, Math.max(1, .5 * s));
  ctx.fillStyle = light ? "rgba(118, 118, 128, .14)" : "rgba(118, 118, 128, .3)";
  ctx.beginPath(); ctx.roundRect(...at(14, 9), 400 * s, 46 * s, 13 * s); ctx.fill();

  // Tên miền canh giữa, ổ khoá nhỏ đứng trước.
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.font = `400 ${16 * s}px ${font}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const host = look.host || "Tìm kiếm hoặc nhập địa chỉ";
  const textWidth = Math.min(ctx.measureText(host).width, 290 * s);
  const lock = look.host ? 15 * s : 0;
  const start = layout.screenX + (phoneDevice.width * s - textWidth - lock) / 2;
  if (look.host) {
    ctx.lineWidth = 1.4 * s;
    ctx.beginPath(); ctx.arc(start + 4.5 * s, layout.screenY + (top + 29.5) * s, 2.9 * s, Math.PI, 0); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(start, layout.screenY + (top + 29.5) * s, 9 * s, 7 * s, 1.6 * s); ctx.fill();
  } else ctx.globalAlpha = .5;
  ctx.fillText(host, start + lock, layout.screenY + (top + 32.5) * s, 290 * s);
  ctx.globalAlpha = 1;

  // "aA" bên trái và mũi tên tải lại bên phải.
  ctx.textAlign = "left";
  ctx.font = `500 ${12 * s}px ${font}`;
  ctx.fillText("A", ...at(29, 33.5));
  ctx.font = `500 ${17 * s}px ${font}`;
  ctx.fillText("A", ...at(38, 32.5));
  const [reloadX, reloadY] = at(393, 32);
  ctx.lineWidth = 1.6 * s;
  ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(reloadX, reloadY, 7 * s, -Math.PI * .28, Math.PI * 1.45); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(reloadX + 1.2 * s, reloadY - 10.6 * s); ctx.lineTo(reloadX + 5.4 * s, reloadY - 6 * s); ctx.lineTo(reloadX - .6 * s, reloadY - 4.4 * s);
  ctx.closePath(); ctx.fill();
}

function paintNotch(ctx: Ctx, layout: PhoneLayout) {
  const s = layout.scale;
  const { width, height, radius, ear } = phoneDevice.notch;
  const left = layout.screenX + (phoneDevice.width - width) / 2 * s;
  const right = left + width * s;
  const top = layout.screenY;
  ctx.fillStyle = "#050506";
  ctx.beginPath();
  ctx.moveTo(left - ear * s, top);
  ctx.quadraticCurveTo(left, top, left, top + ear * s);
  ctx.lineTo(left, top + (height - radius) * s);
  ctx.quadraticCurveTo(left, top + height * s, left + radius * s, top + height * s);
  ctx.lineTo(right - radius * s, top + height * s);
  ctx.quadraticCurveTo(right, top + height * s, right, top + (height - radius) * s);
  ctx.lineTo(right, top + ear * s);
  ctx.quadraticCurveTo(right, top, right + ear * s, top);
  ctx.closePath();
  ctx.fill();
  // Loa thoại và ống kính, chỉ hơi sáng hơn nền để nhìn gần mới thấy.
  const centre = layout.screenX + phoneDevice.width / 2 * s;
  ctx.fillStyle = "#16161a";
  ctx.beginPath(); ctx.roundRect(centre - 25 * s, top + 9 * s, 50 * s, 5.5 * s, 2.75 * s); ctx.fill();
  ctx.fillStyle = "#10111c";
  ctx.beginPath(); ctx.arc(centre + 44 * s, top + 11.7 * s, 5.2 * s, 0, Math.PI * 2); ctx.fill();
}

/**
 * Vẽ lớp tĩnh của cảnh: nền, thân máy, thanh trạng thái, tai thỏ, thanh Safari và vạch Home, và chừa một lỗ
 * trong suốt đúng vùng trang web. Giao diện đặt lớp này đè lên khung trang; bản ghi vẽ trang trước rồi phủ lớp này lên.
 * Hệ toạ độ là điểm ảnh của bản ghi; `pixelScale` là tỉ lệ canvas đang vẽ so với bản ghi (chỉ cần cho bóng đổ).
 */
export function drawPhoneLayer(ctx: Ctx, layout: PhoneLayout, look: PhoneAppearance, pixelScale = 1) {
  const s = layout.scale;
  const { screenX, screenY } = layout;
  const screenWidth = phoneDevice.width * s;
  const screenHeight = phoneDevice.height * s;
  const light = isLightColor(look.barColor);
  const ink = light ? "#000" : "#fff";
  const content = phoneContentRect(layout, look.chrome);

  ctx.save();
  ctx.clearRect(0, 0, layout.width, layout.height);
  if (layout.frame) {
    // Nền "trang web mờ" đổi theo từng khung hình nên không nằm trong lớp tĩnh: quanh thân máy để trong suốt.
    if (!isPageBackground(look.background)) paintBackground(ctx, layout, look.background);
    paintBody(ctx, layout, look, pixelScale);
  }

  ctx.beginPath();
  if (layout.frame) ctx.roundRect(screenX, screenY, screenWidth, screenHeight, phoneDevice.screenRadius * s);
  else ctx.rect(screenX, screenY, screenWidth, screenHeight);
  ctx.clip();
  ctx.fillStyle = look.barColor;
  ctx.fillRect(screenX, screenY, screenWidth, screenHeight);

  // Lỗ cho trang web: xoá hẳn điểm ảnh thay vì vẽ đè, để phần bên dưới lộ ra.
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "#000";
  ctx.fillRect(content.x, content.y, content.width, content.height);
  ctx.globalCompositeOperation = "source-over";

  if (look.chrome.statusBar) paintStatusBar(ctx, layout, look, ink);
  if (look.chrome.safariBar) paintSafariBar(ctx, layout, look, ink, light);
  if (layout.frame && !(look.bare && !look.chrome.statusBar)) paintNotch(ctx, layout);
  if (!(look.bare && !look.chrome.safariBar)) {
    const { width, height, bottom } = phoneDevice.homeIndicator;
    ctx.fillStyle = ink;
    ctx.globalAlpha = .9;
    ctx.beginPath();
    ctx.roundRect(screenX + (phoneDevice.width - width) / 2 * s, screenY + (phoneDevice.height - bottom - height) * s, width * s, height * s, height / 2 * s);
    ctx.fill();
  }
  ctx.restore();
}

/** Dấu chạm: toạ độ tính theo pt trong vùng trang web. `pressed` là đang nhấn; `strength` dưới 1 là đang tan đi sau khi nhấc tay. */
export type PhoneTouch = { x: number; y: number; strength: number; pressed?: boolean };
export type PhoneCrop = { x: number; y: number; width: number; height: number };

// Chấm tròn đóng vai đầu ngón tay, như con trỏ của chế độ thiết bị trong trình duyệt. Con trỏ trên giao diện và dấu chạm
// trong bản ghi cùng đọc số đo ở đây (tính theo pt của máy) nên hai thứ trùng nhau.
// Viền trắng cho nền tối, thêm một nét viền tối mảnh bên ngoài cho nền sáng: trang nào cũng thấy rõ chấm.
const touchDot = {
  radius: 15, pressedRadius: 12.5, stroke: 1.5, edge: 1,
  fill: "rgba(104, 108, 118, .45)", pressedFill: "rgba(70, 74, 84, .66)", ring: "rgba(255, 255, 255, .9)", edgeColor: "rgba(0, 0, 0, .28)",
};

/** Giá trị CSS `cursor` vẽ chấm tròn đó. `pixelsPerPoint` là số điểm ảnh màn hình cho mỗi pt của điện thoại đang hiện. */
export function phoneTouchCursor(pixelsPerPoint: number, pressed = false) {
  const scale = Math.min(2.4, Math.max(.45, pixelsPerPoint || 1));
  const radius = (pressed ? touchDot.pressedRadius : touchDot.radius) * scale;
  const stroke = touchDot.stroke * scale;
  const edge = touchDot.edge * scale;
  const size = Math.ceil((radius + stroke + edge) * 2) + 2;
  const centre = size / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">`
    + `<circle cx="${centre}" cy="${centre}" r="${(radius + stroke / 2 + edge / 2).toFixed(2)}" fill="none" stroke="${touchDot.edgeColor}" stroke-width="${edge.toFixed(2)}"/>`
    + `<circle cx="${centre}" cy="${centre}" r="${radius.toFixed(2)}" fill="${pressed ? touchDot.pressedFill : touchDot.fill}" stroke="${touchDot.ring}" stroke-width="${stroke.toFixed(2)}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${Math.round(centre)} ${Math.round(centre)}, default`;
}

type Scratch = { width: number; height: number; getContext: (type: "2d") => Ctx | null };
const backdropSaturation = 1.15;
/** Độ tối 0–1 đổi ra độ đậm của lớp phủ đen; không cho phủ kín hẳn để nền vẫn còn màu của trang. */
export const pageBackdropDimAlpha = (dim: number) => Math.min(1, Math.max(0, dim)) * .72;

/**
 * Hình học của nền "trang web mờ", tính theo điểm ảnh của bản ghi: bán kính mờ, và kích thước phần trang được phóng ra
 * (đặt giữa khung). `aspect` là tỉ lệ rộng/cao của vùng trang web. Bản ghi (canvas) và khung xem thử (CSS) cùng dùng hàm này.
 */
export function pageBackdropGeometry(layout: Pick<PhoneLayout, "width" | "height">, aspect: number, blur: number) {
  // Bán kính mờ tính theo cạnh ngắn của khung hình, để khung dọc, ngang hay sát máy đều mờ như nhau.
  const radius = (14 + Math.min(1, Math.max(0, blur)) * 76) * Math.min(layout.width, layout.height) / 1080;
  // Phóng trang rộng hơn khung một khoảng bằng hai lần bán kính: mép khung lấy màu từ phần thừa đó thay vì nhạt dần ra trong suốt.
  const margin = radius * 2;
  const height = Math.max(layout.height + margin * 2, (layout.width + margin * 2) / aspect);
  return { radius, width: height * aspect, height, saturation: backdropSaturation };
}

/**
 * Vẽ nền "trang web mờ" kín cả khung hình: phần đang thấy của trang được phóng cho kín, làm mờ rồi phủ tối bớt.
 * Chưa có hình của trang thì tô màu thế chỗ.
 *
 * Bộ lọc mờ đặt thẳng lên canvas đích. Cách quen thuộc là vẽ vào một canvas nhỏ rồi phóng lại, nhưng Chromium dựng canvas
 * nhỏ (đã thử tới 540×960) bằng CPU, nên mỗi nhịp phải chép cả khung hình từ GPU về bộ nhớ và bản ghi rớt xuống cỡ 20 khung/giây.
 */
export function drawPageBackdrop(ctx: Ctx, layout: PhoneLayout, source: CanvasImageSource | null, crop: PhoneCrop | null, options: { blur: number; dim: number }) {
  if (!source || !crop || crop.width <= 0 || crop.height <= 0) { paintBackground(ctx, layout, pageBackground); return; }
  const geometry = pageBackdropGeometry(layout, crop.width / crop.height, options.blur);
  ctx.save();
  // Nội suy "low" là đủ vì ảnh sắp bị làm mờ; mức cao hơn bắt GPU dựng lại mipmap cho cả khung hình ở mỗi nhịp.
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "low";
  ctx.filter = `blur(${geometry.radius.toFixed(2)}px) saturate(${backdropSaturation})`;
  ctx.drawImage(source, crop.x, crop.y, crop.width, crop.height, (layout.width - geometry.width) / 2, (layout.height - geometry.height) / 2, geometry.width, geometry.height);
  ctx.filter = "none";
  const alpha = pageBackdropDimAlpha(options.dim);
  if (alpha > 0) {
    ctx.fillStyle = `rgba(0, 0, 0, ${alpha.toFixed(3)})`;
    ctx.fillRect(0, 0, layout.width, layout.height);
  }
  ctx.restore();
}

/**
 * Một khung hình của bản ghi: nền mờ (nếu chọn), trang web, dấu chạm, rồi lớp tĩnh đã dựng sẵn. `crop` là phần của nguồn hình
 * ứng với trang web (cả khung khi nguồn là chính trang đó). `backdrop` chỉ truyền khi nền là "trang web mờ"; canvas phụ
 * `page` trong đó do nơi gọi giữ lại giữa các khung hình.
 */
export function renderPhoneFrame(ctx: Ctx, scene: {
  layout: PhoneLayout; chrome: PhoneChrome; layer: CanvasImageSource;
  source: CanvasImageSource | null; crop: PhoneCrop | null; touch?: PhoneTouch | null;
  backdrop?: { page: Scratch; blur: number; dim: number } | null;
}) {
  const { layout, chrome } = scene;
  const content = phoneContentRect(layout, chrome);
  let source = scene.source;
  let crop = scene.crop && scene.crop.width > 0 && scene.crop.height > 0 ? scene.crop : null;
  if (scene.backdrop && layout.frame) {
    // Nền và trang cùng cần khung hình này, mà mỗi lần đưa một khung hình video lên GPU tốn hơn 3 ms: vẽ thẳng hai lần là
    // không còn giữ nổi 60 khung/giây. Nên khung hình được chép một lần, đúng cỡ gốc, vào canvas `page` (đủ lớn để
    // Chromium dựng bằng GPU); từ đó trở đi mọi thứ là canvas chép sang canvas ngay trên GPU.
    const pageCtx = source && crop ? scene.backdrop.page.getContext("2d") : null;
    if (pageCtx && source && crop) {
      const page = scene.backdrop.page;
      const width = Math.round(crop.width);
      const height = Math.round(crop.height);
      if (page.width !== width || page.height !== height) { page.width = width; page.height = height; }
      pageCtx.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);
      source = page as unknown as CanvasImageSource;
      crop = { x: 0, y: 0, width, height };
    }
    drawPageBackdrop(ctx, layout, pageCtx ? source : null, pageCtx ? crop : null, scene.backdrop);
  }
  if (source && crop) {
    ctx.drawImage(source, crop.x, crop.y, crop.width, crop.height, content.x, content.y, content.width, content.height);
  } else {
    ctx.fillStyle = "#fff";
    ctx.fillRect(content.x, content.y, content.width, content.height);
  }
  const touch = scene.touch;
  if (touch && touch.strength > 0) {
    const viewport = phoneViewport(chrome);
    const x = content.x + Math.min(Math.max(touch.x, 0), viewport.width) * layout.scale;
    const y = content.y + Math.min(Math.max(touch.y, 0), viewport.height) * layout.scale;
    // Đang nhấn thì chấm co lại và đậm lên; vừa nhấc tay thì nở nhẹ rồi tan, để người xem kịp thấy cú chạm.
    const pressed = touch.pressed === true;
    const radius = (pressed ? touchDot.pressedRadius : touchDot.radius + (1 - touch.strength) * 7) * layout.scale;
    ctx.save();
    ctx.beginPath(); ctx.rect(content.x, content.y, content.width, content.height); ctx.clip();
    ctx.globalAlpha = touch.strength;
    ctx.fillStyle = pressed ? touchDot.pressedFill : touchDot.fill;
    ctx.strokeStyle = touchDot.ring;
    ctx.lineWidth = touchDot.stroke * layout.scale;
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = touchDot.edgeColor;
    ctx.lineWidth = touchDot.edge * layout.scale;
    ctx.beginPath(); ctx.arc(x, y, radius + (touchDot.stroke + touchDot.edge) / 2 * layout.scale, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  ctx.drawImage(scene.layer, 0, 0, layout.width, layout.height);
}

/** Tốc độ bit theo số điểm ảnh: giao diện web nén tốt hơn phim nên chỉ cần khoảng một nửa mức của trang nghe nhạc. */
export function phoneVideoBitsPerSecond(layout: Pick<PhoneLayout, "width" | "height">, frameRate = 60) {
  return Math.round(Math.min(40_000_000, Math.max(10_000_000, layout.width * layout.height * frameRate * .1)));
}
