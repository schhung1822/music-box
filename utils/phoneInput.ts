// Chuyển thao tác bàn phím của trình duyệt sang dạng Electron hiểu (webContents.sendInputEvent).
// Chữ không đi theo đường này: nó được gõ vào một ô ẩn rồi chèn vào trang như bàn phím điện thoại,
// nhờ vậy bộ gõ tiếng Việt, dán và biểu tượng cảm xúc đều chạy đúng.

const namedKeys: Record<string, string> = {
  Enter: "Return", Backspace: "Backspace", Delete: "Delete", Tab: "Tab", Escape: "Escape", " ": "Space",
  ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down",
  Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
};

type KeyLike = { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean; repeat?: boolean; isComposing?: boolean };

/** Mã phím của Electron cho một phím, hoặc null nếu là phím không cần chuyển (Shift, phím của bộ gõ…). */
export function phoneKeyCode(key: string): string | null {
  if (namedKeys[key]) return namedKeys[key];
  if (/^F\d{1,2}$/.test(key)) return key;
  // Chỉ chuyển ký tự ASCII in được; chữ có dấu đi theo đường chèn chữ.
  return key.length === 1 && key >= "!" && key <= "~" ? key : null;
}

export function phoneKeyModifiers(event: KeyLike) {
  const modifiers: string[] = [];
  if (event.shiftKey) modifiers.push("shift");
  if (event.ctrlKey) modifiers.push("control");
  if (event.altKey) modifiers.push("alt");
  if (event.metaKey) modifiers.push("meta");
  if (event.repeat) modifiers.push("isautorepeat");
  return modifiers;
}

export type KeyRoute =
  /** Để ô ẩn tự xử lý: chữ sẽ tới trang qua đường chèn chữ. */
  | { kind: "text" }
  /** Chuyển phím sang trang và chặn ô ẩn xử lý nó. `char` là ký tự phải gửi kèm để trang nhận được phím (Enter). */
  | { kind: "key"; keyCode: string; modifiers: string[]; char?: string }
  | { kind: "ignore" };

/**
 * Quyết định một lần nhấn phím đi đường nào. Ctrl+V phải rơi vào ô ẩn (để lấy nội dung dán);
 * các tổ hợp khác và phím điều khiển đi thẳng sang trang; phím chữ để ô ẩn nhận.
 */
export function routePhoneKey(event: KeyLike): KeyRoute {
  if (event.isComposing || event.key === "Process" || event.key === "Dead") return { kind: "text" };
  const command = Boolean(event.ctrlKey || event.metaKey);
  if (command && event.key.toLowerCase() === "v") return { kind: "text" };
  const keyCode = phoneKeyCode(event.key);
  if (!keyCode) return event.key.length === 1 ? { kind: "text" } : { kind: "ignore" };
  const printable = event.key.length === 1 && event.key !== " ";
  if (printable && !command && !event.altKey) return { kind: "text" };
  if (event.key === " " && !command) return { kind: "text" };
  return { kind: "key", keyCode, modifiers: phoneKeyModifiers(event), ...(event.key === "Enter" ? { char: "Return" } : {}) };
}
