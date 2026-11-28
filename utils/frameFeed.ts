// Khung hình chụp từ một tab được chụp đều 60 lần mỗi giây nhưng tới nơi lại không đều: có lúc hai khung dồn sát nhau,
// có lúc hở gần gấp đôi. Vẽ "khung mới nhất" theo nhịp của bản ghi thì khung bị lặp và bị bỏ, hình cuộn trông giật.
// Ở đây khung hình được xếp hàng và phát lại theo đúng mốc thời gian chụp, chậm hơn thực tế một quãng nhỏ cố định.

/** Hình phát chậm hơn thực tế chừng này; bộ ghi làm trễ tiếng đúng bằng vậy để hình và tiếng vẫn khớp. */
export const frameFeedDelayMs = 60;

type TimedFrame = { timestamp: number; close: () => void };

/**
 * Hàng đợi khung hình theo mốc thời gian chụp (micro giây). `pick` trả về khung phải hiện ở thời điểm `nowUs`
 * và đóng những khung đã qua; khung đang được trả về vẫn thuộc hàng đợi cho tới lần `pick` chọn khung mới hơn.
 */
export function createFrameQueue<T extends TimedFrame>(delayUs: number, limit = 12, slackUs = 5000) {
  const frames: T[] = [];
  // Hiệu giữa đồng hồ của trang và mốc thời gian chụp, ước lượng bằng độ trễ nhỏ nhất từng thấy.
  let offset = Infinity;
  let newest = -Infinity;
  const clear = () => { while (frames.length) frames.shift()?.close(); };
  return {
    push(frame: T, nowUs: number) {
      // Mốc thời gian lùi lại nghĩa là nguồn hình vừa khởi động lại: bỏ hết và ước lượng lại từ đầu.
      if (frame.timestamp < newest) { clear(); offset = Infinity; }
      newest = frame.timestamp;
      // Cho ước lượng trôi rất chậm về phía trễ hơn, để theo được hai đồng hồ chạy lệch nhau.
      offset = Math.min(offset + 20, nowUs - frame.timestamp);
      frames.push(frame);
      while (frames.length > limit) frames.shift()?.close();
    },
    pick(nowUs: number): T | null {
      if (!frames.length) return null;
      const target = nowUs - offset - delayUs;
      // frames[0] là khung đang hiện; đếm xem đã tới hạn của bao nhiêu khung sau nó.
      let due = 0;
      while (due + 1 < frames.length && frames[due + 1].timestamp <= target) due++;
      // Mốc thời gian chụp cũng rung một hai mili giây. Khi nhịp vẽ rơi sát ranh giới giữa hai khung, so thẳng tay sẽ
      // lặp một khung rồi bỏ một khung liên tục; nới một khoảng nhỏ để mỗi nhịp vẫn tiến đúng một khung.
      if (due === 0 && frames.length > 1 && frames[1].timestamp <= target + slackUs) due = 1;
      else if (due === 2 && frames[2].timestamp > target - slackUs) due = 1;
      for (; due > 0; due--) frames.shift()?.close();
      return frames[0];
    },
    clear,
    get size() { return frames.length; },
  };
}

type FrameProcessor = new (init: { track: MediaStreamTrack }) => { readable: ReadableStream<VideoFrame> };
export type FrameFeed = {
  /** Khung hình cần vẽ lúc này (`performance.now()`), hoặc null khi chưa có khung nào. Không được tự đóng khung này. */
  pick: (nowMs: number) => VideoFrame | null;
  stop: () => void;
};

/**
 * Đọc khung hình thẳng từ rãnh video (không qua thẻ <video>) và phát lại đều nhịp.
 * Trả về null khi trình duyệt không có MediaStreamTrackProcessor; khi đó bộ ghi vẽ từ thẻ <video> như cũ.
 */
export function createFrameFeed(track: MediaStreamTrack, delayMs = frameFeedDelayMs): FrameFeed | null {
  const Processor = (globalThis as { MediaStreamTrackProcessor?: FrameProcessor }).MediaStreamTrackProcessor;
  if (typeof Processor !== "function") return null;
  let reader: ReadableStreamDefaultReader<VideoFrame>;
  try { reader = new Processor({ track }).readable.getReader(); } catch { return null; }
  const queue = createFrameQueue<VideoFrame>(delayMs * 1000);
  let stopped = false;
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (stopped) { value.close(); break; }
        queue.push(value, performance.now() * 1000);
      }
    } catch { /* Rãnh video đã tắt; khung cuối cùng vẫn được giữ lại để vẽ. */ }
  })();
  return {
    pick: nowMs => (stopped ? null : queue.pick(nowMs * 1000)),
    stop() {
      if (stopped) return;
      stopped = true;
      void reader.cancel().catch(() => {});
      queue.clear();
    },
  };
}
