/** Trạng thái trang đang mở trong điện thoại giả của bản Windows (desktop/phone.cjs). */
export type PhonePageState = {
  url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean;
  /** Màu `theme-color` của trang, nếu trang có khai báo. */
  themeColor: string | null;
  /** Màu nền của trang (nền của body hoặc html), dùng khi trang không khai báo theme-color. */
  pageColor: string | null;
  /** Mô tả lỗi khi trang không tải được; rỗng là không có lỗi. */
  error: string;
};

/** Một thao tác gửi vào điện thoại giả. Toạ độ tính theo pt trong vùng trang web. */
export type PhoneInput =
  | { type: "mouseDown" | "mouseUp" | "mouseMove"; x: number; y: number; clickCount?: number; modifiers?: string[] }
  | { type: "mouseWheel"; x: number; y: number; deltaX: number; deltaY: number }
  | { type: "keyDown" | "keyUp" | "char"; keyCode: string; modifiers?: string[] };

export type PhoneBridge = {
  /** Tạo điện thoại (hoặc dùng lại cái đang có) với vùng trang web cao `height` pt. */
  open: (viewport: { height: number }) => Promise<PhonePageState | null>;
  resize: (viewport: { height: number }) => Promise<void>;
  navigate: (url: string) => Promise<boolean>;
  command: (name: "back" | "forward" | "reload" | "stop") => void;
  input: (event: PhoneInput) => void;
  /** Chèn chữ vào ô đang được chọn trong trang, như bàn phím của điện thoại. */
  insertText: (text: string) => void;
  focus: () => void;
  close: () => void;
  onState: (callback: (state: PhonePageState) => void) => () => void;
};

/**
 * Cầu nối do desktop/preload.cjs gắn vào cửa sổ của bản Windows. Trang web thường không có nó.
 * Bản desktop tắt việc giảm tốc khi cửa sổ ở nền, nên ghi hình vẫn chạy đủ nhịp khi cửa sổ bị che hay ẩn xuống khay.
 */
export type DesktopBridge = {
  isDesktop: true; platform: string; version: string;
  /** Khi đang ghi, thu nhỏ cửa sổ sẽ ẩn xuống khay hệ thống thay vì làm Windows ngừng dựng hình. */
  setRecording: (active: boolean) => void;
  /** Nhận yêu cầu "Dừng ghi" từ menu khay. Trả về hàm huỷ đăng ký. */
  onStopRequest: (callback: () => void) => () => void;
  /** Điện thoại giả của trang /phone. Bộ cài dựng trước khi có trang này thì chưa có. */
  phone?: PhoneBridge;
};

declare global {
  interface Window { desktop?: DesktopBridge }
}

export function isDesktopApp() {
  return typeof window !== "undefined" && window.desktop?.isDesktop === true;
}

/** Có điện thoại giả hay không: chỉ bản Windows mới có, trình duyệt thường phải dùng khung nhúng. */
export function hasDesktopPhone() {
  return typeof window !== "undefined" && window.desktop?.isDesktop === true && Boolean(window.desktop.phone);
}
