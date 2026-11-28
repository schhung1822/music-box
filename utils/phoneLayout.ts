/**
 * Số đo iPhone 12 Pro Max tính theo điểm (pt) của iOS: màn hình 428×926 pt, mỗi pt là 3 điểm ảnh (1284×2778),
 * thân máy 78,1×160,8 mm tức khoảng 470×968 pt. Giao diện và bản ghi cùng đọc ở đây nên cái thấy là cái được ghi.
 */
export const phoneDevice = {
  width: 428, height: 926, pixelRatio: 3,
  /** Bán kính bo góc màn hình. */
  screenRadius: 47.33,
  /** Từ mép màn hình tới mép ngoài thân máy, gồm cả viền thép. */
  bezel: 21,
  /** Bề dày viền thép nhìn từ mặt trước. */
  band: 4.5,
  bodyRadius: 68,
  /** Nút bấm nhô ra khỏi cạnh máy. */
  button: 2.5,
  notch: { width: 210, height: 32, radius: 20, ear: 6 },
  statusBar: 47,
  homeIndicator: { width: 148, height: 5, bottom: 8 },
  /** Thanh địa chỉ Safari ở đáy màn hình, gồm cả vùng vạch Home. */
  safariBar: 90,
} as const;

export const phoneBody = {
  width: phoneDevice.width + phoneDevice.bezel * 2,
  height: phoneDevice.height + phoneDevice.bezel * 2,
};

/** Thanh trạng thái và thanh Safari là phần của iOS, không thuộc trang web, nên chúng lấy bớt chỗ của trang. */
export type PhoneChrome = { statusBar: boolean; safariBar: boolean };

/** Vùng trang web bên trong màn hình, tính theo pt. Đây cũng là kích thước viewport mà trang web nhìn thấy. */
export function phoneViewport(chrome: PhoneChrome) {
  const top = chrome.statusBar ? phoneDevice.statusBar : 0;
  const bottom = chrome.safariBar ? phoneDevice.safariBar : 0;
  return { top, width: phoneDevice.width, height: phoneDevice.height - top - bottom };
}

export type PhoneOutput = "portrait" | "device" | "screen" | "landscape";
export type PhoneLayout = {
  width: number; height: number;
  /** Số điểm ảnh của bản ghi cho mỗi pt của máy. */
  scale: number;
  /** Góc trên trái của màn hình trong khung hình. */
  screenX: number; screenY: number;
  /** Có vẽ thân máy, tai thỏ và bo góc hay không. "Chỉ màn hình" thì không. */
  frame: boolean;
};

export const phoneOutputs: { value: PhoneOutput; shape: [number, number]; name: string; note: string }[] = [
  { value: "portrait", shape: [13, 22], name: "Dọc 9:16", note: "1080 × 1920, máy nằm giữa nền" },
  { value: "device", shape: [12, 23], name: "Sát khung máy", note: "Cắt sát thân máy, nền chỉ còn viền mỏng" },
  { value: "screen", shape: [11, 23], name: "Chỉ màn hình", note: "Như quay màn hình, không có thân máy" },
  { value: "landscape", shape: [25, 14], name: "Ngang 16:9", note: "1920 × 1080, máy nằm giữa nền" },
];

const even = (value: number) => Math.round(value / 2) * 2;

/**
 * Bố cục bản ghi cho từng kiểu khung hình. `nativeScreen` là khi nguồn hình có đủ 3 điểm ảnh mỗi pt (bản Windows);
 * trình duyệt chỉ chụp được điểm ảnh trên màn hình nên "Chỉ màn hình" dùng 2 điểm ảnh mỗi pt cho nhẹ.
 */
export function phoneLayout(output: PhoneOutput, nativeScreen = true): PhoneLayout {
  if (output === "screen") {
    const scale = nativeScreen ? phoneDevice.pixelRatio : 2;
    return { width: phoneDevice.width * scale, height: phoneDevice.height * scale, scale, screenX: 0, screenY: 0, frame: false };
  }
  if (output === "device") {
    const margin = 60;
    const width = 1200;
    const scale = (width - margin * 2) / (phoneBody.width + phoneDevice.button * 2);
    const height = even(phoneBody.height * scale + margin * 2);
    return { width, height, scale, screenX: (width - phoneDevice.width * scale) / 2, screenY: (height - phoneDevice.height * scale) / 2, frame: true };
  }
  const [width, height, fill] = output === "portrait" ? [1080, 1920, .88] : [1920, 1080, .9];
  const scale = height * fill / phoneBody.height;
  return { width, height, scale, screenX: (width - phoneDevice.width * scale) / 2, screenY: (height - phoneDevice.height * scale) / 2, frame: true };
}

/** Vùng trang web trong khung hình bản ghi, tính theo điểm ảnh. */
export function phoneContentRect(layout: PhoneLayout, chrome: PhoneChrome) {
  const viewport = phoneViewport(chrome);
  return {
    x: layout.screenX, y: layout.screenY + viewport.top * layout.scale,
    width: viewport.width * layout.scale, height: viewport.height * layout.scale,
  };
}

/** Thu khung hình cho vừa vùng trống mà vẫn giữ tỉ lệ. */
export function fitStage(layout: Pick<PhoneLayout, "width" | "height">, availableWidth: number, availableHeight: number) {
  if (availableWidth <= 0 || availableHeight <= 0) return { width: 0, height: 0 };
  const ratio = Math.min(availableWidth / layout.width, availableHeight / layout.height);
  return { width: Math.floor(layout.width * ratio), height: Math.floor(layout.height * ratio) };
}

const localHost = /^(localhost|\[[0-9a-f:]+\]|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/|$)/i;

/**
 * Chuẩn hoá liên kết người dùng dán vào: thiếu giao thức thì thêm https (máy nội bộ thì http),
 * và chỉ nhận http/https. Trả về null khi không phải địa chỉ web.
 */
export function normalizePhoneUrl(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  if (!hasScheme && /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text)) return null;
  try {
    const url = new URL(hasScheme ? text : `${localHost.test(text) ? "http" : "https"}://${text}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const host = url.hostname;
    if (!host.includes(".") && host !== "localhost" && !host.startsWith("[")) return null;
    return url.href;
  } catch { return null; }
}

/** Tên miền gọn để hiện trên thanh địa chỉ: bỏ "www." như Safari. */
export function phoneHost(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

/** Đọc màu #rgb, #rrggbb hoặc rgb(...) thành ba kênh 0–255. Trả về null nếu không đọc được. */
export function parseColor(color: string): [number, number, number] | null {
  const text = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)?.[1];
  if (hex) {
    const full = hex.length === 3 ? hex.split("").map(digit => digit + digit).join("") : hex;
    return [0, 2, 4].map(index => parseInt(full.slice(index, index + 2), 16)) as [number, number, number];
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(text);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

/** Nền sáng thì chữ và biểu tượng của thanh trạng thái màu tối, và ngược lại. */
export function isLightColor(color: string) {
  const channels = parseColor(color);
  if (!channels) return true;
  const [red, green, blue] = channels;
  return (red * 299 + green * 587 + blue * 114) / 1000 >= 150;
}
