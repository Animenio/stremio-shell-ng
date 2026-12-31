// SPDX-License-Identifier: GPL-2.0-only
// This port exists only in the packaged UI. Provider messages reach it
// after native origin, main-frame and active WebView checks.
export function createTvChannel(port,{later=setTimeout,cancel=clearTimeout,now=()=>performance.now()}={}) {
    const post = message => port.postMessage(JSON.stringify(message));
    let active = null;
    const channel = {
        post,
        page(id, url, measure) {
            let handler = null, timer = null, generation = 0, latest = null;
            let floor = 0, stopped = false, jump = null;
            const stopRetry = () => {
                if (timer !== null) cancel(timer);
                timer = null;
                stopped = true;
            };
            const resize = () => post({op:'resize', id, top:measure()});
            const page = {
                contentWindow:id,
                addEventListener(type, fn) { if (type === 'message') handler = fn; },
                removeEventListener(type, fn) { if (fn === handler) handler = null; },
                open() {
                    active?.close();
                    active = page;
                    globalThis.addEventListener?.('resize',resize);
                    post({op:'open', id, url, top:measure()});
                },
                close() {
                    stopRetry();
                    handler = null;
                    if (active !== page) return;
                    active = null;
                    globalThis.removeEventListener?.('resize',resize);
                    post({op:'stop', id});
                },
                checkpoint(state) {
                    if (active !== page || stopped || !Number.isSafeInteger(state.timeMs) || state.timeMs < 0) return;
                    latest = state;
                    if (state.completed) stopRetry();
                },
                step(delta,version) {
                    if (version !== generation || stopped || timer !== null || !latest ||
                        (delta !== 10 && delta !== -10)) return;
                    const start=latest.timeMs, at=now();
                    const previous=jump && at<jump.until ? jump.target : start;
                    const target=Math.max(0,Math.min(latest.durationMs,previous+delta*1000));
                    jump=target===start ? null : {target,until:at+4000};
                },
                confirmTimeJump(time,previous) {
                    if (!jump || now()>=jump.until || stopped || timer!==null) return false;
                    // The WebView may deliver both five-second steps, or just
                    // their combined result. Only the player's own time is saved.
                    const direction=Math.sign(jump.target-previous);
                    const distance=(time-previous)*direction;
                    const remaining=(jump.target-time)*direction;
                    if (distance<=0 || (distance<3500 && remaining>1500) || remaining < -1500 ||
                        (remaining>1500 && Math.abs(remaining-5000*Math.round(remaining/5000))>1500)) return false;
                    if (remaining<=1500) jump=null;
                    return true;
                },
                stopRetry,
                gone(version) {
                    if (version !== generation || stopped || timer !== null || active !== page) return;
                    jump=null;
                    if (generation >= 2) {
                        stopRetry();
                        post({op:'exhausted',id});
                        return;
                    }
                    timer = later(()=>{
                        timer = null;
                        if (stopped || active !== page) return;
                        const next = new URL(url);
                        floor = latest?.timeMs ?? Math.round(Number(next.searchParams.get('startAt')) * 1000);
                        if (floor>0) next.searchParams.set('startAt',(floor/1000).toFixed(3));
                        else next.searchParams.delete('startAt');
                        const resume=latest !== null && latest.paused !== true && latest.timeMs>0;
                        next.searchParams.set('autoplay',String(resume));
                        generation++;
                        post({op:'open',url:next.href,id,top:measure(),generation,resume});
                    },generation===0 ? 1400 : 4000);
                },
                signal(data,version) {
                    if (version !== generation || stopped || timer !== null) return;
                    // A fresh player can emit zero/seeked before startAt is applied.
                    if (floor && !(Math.round(data?.currentTime*1000)>=floor)) return;
                    if (data?.event==='seeked') jump=null;
                    const before=latest;
                    handler?.({origin:'https://vixsrc.to',source:id,data:{type:'PLAYER_EVENT',data}});
                    if (floor && latest!==before && latest?.timeMs>=floor && data?.event==='timeupdate') floor=0;
                }
            };
            return page;
        }
    };
    port.onmessage = event => {
        if (typeof event.data !== 'string' || event.data.length > 1024) return;
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }
        if (!msg || typeof msg !== 'object') return;
        if (active && msg.id === active.contentWindow) {
            if (msg.op === 'step') active.step(msg.delta,msg.generation);
            if (msg.op === 'event') active.signal(msg.data,msg.generation??0);
            if (msg.op === 'gone') active.gone(msg.generation??0);
        }
        if (msg.op === 'back' || msg.op === 'background') active?.stopRetry();
        if (msg.op === 'select') channel.activate?.();
        if (['up','down','left','right'].includes(msg.op)) channel.move?.(msg.op);
        if (msg.op === 'back' || msg.op === 'background' || msg.op === 'foreground' || msg.op === 'header') {
            channel.onControl?.(msg.op);
        }
    };
    return channel;
}

// Unload first, then wait for an ordered round trip with the actual WASM
// worker. No timer is used to infer progress or manufacture pause events.
export function leavePlayer(transport, goBack) {
    let leaving;
    return () => leaving ??= (async () => {
        let timer;
        try {
            await Promise.race([
                transport.dispatch({action:'Unload'}, 'player').then(()=>transport.getState('ctx')),
                new Promise(resolve=>{ timer = setTimeout(resolve,2000); })
            ]);
        } finally {
            clearTimeout(timer);
            goBack();
        }
        await transport.dispatch({action:'Ctx',args:{action:'SyncLibraryWithAPI'}});
    })();
}

export const tv = globalThis.HelloViewTV && globalThis.location?.origin === 'https://appassets.androidplatform.net'
    ? createTvChannel(globalThis.HelloViewTV) : null;
