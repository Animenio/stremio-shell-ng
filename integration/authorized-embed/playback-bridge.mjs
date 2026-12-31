// Source-independent adapter for licensed/owned embedded VOD.
// It performs no network access and has no access to account credentials.
// The parent must bind a new instance to the currently selected video and
// supply callbacks from its active player model. Never reuse an iframe/session.
const EVENTS = new Set(['play', 'pause', 'seeked', 'ended', 'timeupdate']);
const JUMPS = new Set([-30, -10, 10, 30]);
const MAX_DURATION_SECONDS = 48 * 60 * 60;
const COMPLETION_TOLERANCE_MS = 1000;

export function createPlaybackBridge({
  origin, frameWindow, videoId, device, isActive, callbacks, seekToSeconds, seekBySeconds,
  pinReportedVideoId = false, resumeMs = 0, confirmTimeJump,
}) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || !frameWindow ||
      (pinReportedVideoId !== true && (!Number.isSafeInteger(videoId) || videoId <= 0)) ||
      (pinReportedVideoId === true && videoId !== null) ||
      typeof device !== 'string' || !device ||
      typeof isActive !== 'function' ||
      !['timeChanged', 'seek', 'pausedChanged', 'ended'].every(
        name => typeof callbacks?.[name] === 'function') ||
      (seekToSeconds !== undefined && typeof seekToSeconds !== 'function') ||
      (seekBySeconds !== undefined && typeof seekBySeconds !== 'function') ||
      (confirmTimeJump !== undefined && typeof confirmTimeJump !== 'function') ||
      (seekToSeconds !== undefined && seekBySeconds !== undefined)) {
    throw new TypeError('Expected an HTTPS origin, bound video, active session guard and player callbacks');
  }

  let closed = false, completed = false, paused = null;
  let reportedVideoId = videoId;
  let timeMs = null, durationMs = null, pendingSeek = false;

  function active() { return !closed && !completed && isActive() === true; }

  function publishTime(time, duration) {
    // Core's normal TimeChanged events must not go backwards.
    // Handle confirmed position changes separately in receive().
    if (timeMs !== null && time < timeMs) return false;
    if (time !== timeMs || duration !== durationMs) {
      callbacks.timeChanged(time, duration, device);
      timeMs = time;
      durationMs = duration;
    }
    return true;
  }

  function receive(event) {
    if (!active() || event?.origin !== origin ||
        event.source !== frameWindow || event.data?.type !== 'PLAYER_EVENT') return false;
    const d = event.data.data;
    if (!d || !Number.isSafeInteger(d.video_id) || d.video_id <= 0 ||
        (reportedVideoId !== null && d.video_id !== reportedVideoId) || !EVENTS.has(d.event) ||
        typeof d.currentTime !== 'number' || typeof d.duration !== 'number' ||
        !Number.isFinite(d.currentTime) || !Number.isFinite(d.duration) ||
        d.duration <= 0 || d.duration > MAX_DURATION_SECONDS ||
        d.currentTime < 0 || d.currentTime > d.duration) return false;

    const time = Math.round(d.currentTime * 1000);
    const duration = Math.round(d.duration * 1000);
    if (duration <= 0) return false;
    // Some embeds emit their initial zero before honoring startAt. Do not
    // move the library backwards unless playback at resume was confirmed.
    if (timeMs === null && resumeMs > 0 && (time === 0 || time + 1500 < resumeMs)) return false;
    if (d.event === 'ended' && duration - time > COMPLETION_TOLERANCE_MS) return false;
    // The numeric provider ID is opaque. Pin only after complete validation,
    // and never carry the ID to another iframe or episode.
    if (reportedVideoId === null) reportedVideoId = d.video_id;

    // Some TV players only send timeupdate after a hardware key. Match a
    // host-side action *after* source, identity and time validation. Never
    // use a requested target as the position or complete a pending API seek.
    const hardwareJump = d.event === 'timeupdate' && !pendingSeek && timeMs !== null &&
      duration === durationMs && confirmTimeJump?.(time, timeMs) === true;
    if (d.event === 'seeked' || hardwareJump) {
      if (!pendingSeek && time === timeMs && duration === durationMs) return false;
      callbacks.seek(time, duration, device);
      // Seek reports the action; TimeChanged also updates the playback position,
      // including a paused seek with no subsequent timeupdate.
      callbacks.timeChanged(time, duration, device);
      timeMs = time;
      durationMs = duration;
      pendingSeek = false;
      return true;
    }
    if (d.event === 'ended') {
      // Do not mark the wrong episode watched or trust premature end reports.
      if (duration - time > COMPLETION_TOLERANCE_MS ||
          (timeMs !== null && time < timeMs)) return false;
      publishTime(time, duration);
      callbacks.ended();
      completed = true;
      pendingSeek = false;
      return true;
    }
    const accepted = publishTime(time, duration);
    if (!accepted) return false;
    if (d.event === 'play' || d.event === 'pause') {
      const nextPaused = d.event === 'pause';
      if (paused !== nextPaused) {
        callbacks.pausedChanged(nextPaused);
        paused = nextPaused;
      }
      return true;
    }
    return accepted;
  }

  function requestJump(delta) {
    // The host may pass a command ONLY if the authorized player documents it.
    // Never use postMessage guessing, DOM injection, stream rewriting or reload.
    if (!canJump() || !JUMPS.has(delta)) return false;
    const target = Math.max(0, Math.min(durationMs, timeMs + delta * 1000)) / 1000;
    pendingSeek = true;
    try {
      // Contract: synchronously accepts/rejects the command. Actual position is
      // acknowledged only by a real seeked event from the validated frame.
      // A documented relative command receives only the four permitted deltas;
      // the provider is responsible for respecting media bounds. Never guess a
      // relative command or substitute a URL reload.
      const accepted = seekToSeconds ? seekToSeconds(target) : seekBySeconds(delta);
      if (accepted !== true) { pendingSeek = false; return false; }
      return true;
    } catch (error) {
      pendingSeek = false;
      throw error;
    }
  }
  function canJump() {
    return active() && (typeof seekToSeconds === 'function' || typeof seekBySeconds === 'function') &&
      timeMs !== null && durationMs !== null && !pendingSeek;
  }

  return Object.freeze({
    receive, requestJump, canJump,
    // If the provider reports command failure or a timeout, unlock the UI.
    // Do not fabricate a new time or attempt a hidden fallback.
    cancelPendingSeek() { pendingSeek = false; },
    snapshot() { return Object.freeze({ timeMs, durationMs, paused, pendingSeek, completed }); },
    close() { closed = true; pendingSeek = false; },
  });
}
