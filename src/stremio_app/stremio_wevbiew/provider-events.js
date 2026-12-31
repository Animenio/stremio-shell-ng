// The provider can publish its documented parent-window notifications
// from its top-level document or an immediate same-origin player frame.
(() => {
    if (window !== window.top || location.origin !== 'https://vixsrc.to') return;
    window.addEventListener('message', event => {
        if (event.origin !== location.origin || !event.source ||
            (event.source !== window && event.source.parent !== window)) return;
        if (event.data?.type !== 'PLAYER_EVENT') return;
        const d = event.data.data;
        // The live player also sends the documented numeric ID as decimal text.
        const videoId = typeof d?.video_id === 'string' && /^[1-9][0-9]{0,15}$/.test(d.video_id)
            ? Number(d.video_id) : d?.video_id;
        if (!d || typeof d.event !== 'string' || d.event.length > 10 ||
            !Number.isSafeInteger(videoId) || videoId <= 0 || !Number.isFinite(d.currentTime) ||
            !Number.isFinite(d.duration)) return;
        window.chrome.webview.postMessage({
            event:d.event, video_id:videoId, currentTime:d.currentTime, duration:d.duration
        });
    });
})();
