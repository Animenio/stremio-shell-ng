import { createPlaybackBridge } from './playback-bridge.mjs';

// Attach only within the host's active Player lifecycle; this module neither
// creates an iframe nor selects media. The host chooses a licensed source,
// obtains its documented control capability and passes Stremio's existing
// callbacks for the selected catalog item and episode. No user/account API.
export function bindAuthorizedPlayer({
  eventTarget, frameWindow, origin, videoId, device, selectionKey, pinReportedVideoId = false,
  getActiveSelection, callbacks, seekToSeconds, seekBySeconds, resumeMs, confirmTimeJump,
  onStateChange = () => {}, onSeekTimeout = () => {},
  timeoutMs = 3000, setTimer = setTimeout, clearTimer = clearTimeout,
}) {
  if (!eventTarget || typeof eventTarget.addEventListener !== 'function' ||
      typeof eventTarget.removeEventListener !== 'function' ||
      !selectionKey || typeof selectionKey !== 'string' ||
      typeof getActiveSelection !== 'function' ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 250 || timeoutMs > 15000 ||
      typeof onStateChange !== 'function' || typeof onSeekTimeout !== 'function') {
    throw new TypeError('Expected an active host selection and event source');
  }
  let disposed = false, timer = null;
  const isActive = () => !disposed && getActiveSelection() === selectionKey;
  const bridge = createPlaybackBridge({
    origin, frameWindow, videoId, device, isActive, callbacks, pinReportedVideoId,
    seekToSeconds, seekBySeconds, resumeMs, confirmTimeJump,
  });

  function stopTimer() {
    if (timer !== null) clearTimer(timer);
    timer = null;
  }
  function notify() {
    onStateChange(Object.freeze({ ...bridge.snapshot(), canJump: bridge.canJump() }));
  }
  function receive(event) {
    if (!isActive()) { dispose(); return; }
    if (!bridge.receive(event)) return;
    if (!bridge.snapshot().pendingSeek) stopTimer();
    notify();
  }
  function requestJump(delta) {
    if (!isActive()) { dispose(); return false; }
    if (!bridge.requestJump(delta)) return false;
    stopTimer();
    if (bridge.snapshot().pendingSeek) {
      timer = setTimer(() => {
        timer = null;
        if (!isActive()) { dispose(); return; }
        bridge.cancelPendingSeek();
        onSeekTimeout();
        notify();
      }, timeoutMs);
    }
    notify();
    return true;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    stopTimer();
    bridge.close();
    eventTarget.removeEventListener('message', receive);
  }
  eventTarget.addEventListener('message', receive);
  try { notify(); } catch (error) { dispose(); throw error; }
  return Object.freeze({ requestJump, dispose, snapshot: () => bridge.snapshot() });
}
