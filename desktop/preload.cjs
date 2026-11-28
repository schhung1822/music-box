// Chạy trước mã trang, trong ngữ cảnh cô lập. Trang chỉ nhận vài hàm hẹp thay vì cả ipcRenderer.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  isDesktop: true,
  platform: process.platform,
  version: process.versions.electron,
  /** Báo cho tiến trình chính biết có đang ghi hay không: khi đang ghi, thu nhỏ cửa sổ sẽ ẩn xuống khay thay vì tắt dựng hình. */
  setRecording: active => ipcRenderer.send("recording:state", active === true),
  /** Nghe yêu cầu "Dừng ghi" từ menu khay hệ thống. Trả về hàm huỷ đăng ký. */
  onStopRequest: callback => {
    const handler = () => callback();
    ipcRenderer.on("recording:stop", handler);
    return () => ipcRenderer.removeListener("recording:stop", handler);
  },
  /** Điện thoại giả của trang /phone: một cửa sổ dựng ẩn nạp trang web như iPhone 12 Pro Max. Xem desktop/phone.cjs. */
  phone: {
    open: viewport => ipcRenderer.invoke("phone:open", viewport),
    resize: viewport => ipcRenderer.invoke("phone:resize", viewport),
    navigate: url => ipcRenderer.invoke("phone:navigate", url),
    command: name => ipcRenderer.send("phone:command", name),
    input: event => ipcRenderer.send("phone:input", event),
    insertText: text => ipcRenderer.send("phone:text", text),
    focus: () => ipcRenderer.send("phone:focus"),
    close: () => ipcRenderer.send("phone:close"),
    onState: callback => {
      const handler = (_event, state) => callback(state);
      ipcRenderer.on("phone:state", handler);
      return () => ipcRenderer.removeListener("phone:state", handler);
    },
  },
});
