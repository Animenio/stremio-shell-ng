// Opt-in network integration, debug build + fresh smoke profile only.
// Check the real Core-generated links and both iframe selections. Never
// click inside a provider frame or infer playback from mounting it.
(async () => {
    if (window !== window.top || location.origin !== 'http://127.0.0.1:11479') return;
    const report = step => window.chrome.webview.postMessage(JSON.stringify({id:1,args:['helloview-guest-check',step]}));
    const wait = async check => {
        for (let i=0; i<180; ++i) {
            const result = await check();
            if (result) return result;
            await new Promise(resolve => setTimeout(resolve,250));
        }
        throw new Error('timeout');
    };
    try {
        const core = await wait(() => window.core);
        const profile = async () => (await core.getState('ctx')).profile;
        if ((await profile()).auth !== null) throw new Error('guest required');
        report(1);
        const transportUrl = 'https://helloview.onrender.com/manifest.json';
        const manifest = await (await fetch(transportUrl,{redirect:'error',credentials:'omit'})).json();
        if (manifest.id !== 'com.eugenio.vixsrc') throw new Error('manifest');
        await core.dispatch({action:'Ctx',args:{action:'InstallAddon',args:{transportUrl,manifest,flags:{}}}});
        await wait(async () => (await profile()).addons.some(a => a.transportUrl === transportUrl));
        report(2);
        let step = 2;
        for (const [type,id,video] of [['movie','tt0133093','tt0133093'],['series','tt0903747','tt0903747:2:3']]) {
            location.hash = '#/detail/'+type+'/'+id+'/'+encodeURIComponent(video);
            const stream = await wait(async () => {
                const model = await core.getState('meta_details');
                if (model.selected?.streamPath?.id !== video) return;
                const group = model.streams.find(g => g.addon.transportUrl === transportUrl);
                return group?.content?.type === 'Ready' && group.content.content[0];
            });
            report(++step);
            const anchor = await wait(() => Array.from(document.querySelectorAll('a[href]')).find(a =>
                a.hash === stream.deepLinks.player && a.target !== '_blank'));
            report(++step);
            anchor.click();
            const frame = await wait(() => document.querySelector('iframe[title="Player incorporato HelloView"]'));
            if (frame.src !== stream.externalUrl || frame.referrerPolicy !== 'origin' ||
                !frame.sandbox.contains('allow-scripts') ||
                frame.sandbox.contains('allow-popups')) throw new Error('frame');
            report(++step);
            await wait(() => document.activeElement === frame);
            // Test-only provider events. Core, React, addon and storage are real.
            const time=type==='movie'?2262:1107;
            const fire=(event,currentTime)=>window.dispatchEvent(new MessageEvent('message',{
                origin:'https://vixsrc.to',source:frame.contentWindow,
                data:{type:'PLAYER_EVENT',data:{video_id:1234,event,currentTime,duration:5400}}
            }));
            fire('play',0);
            fire('seeked',time-1);
            fire('timeupdate',time);
            fire('pause',time);
            await wait(async()=>{
                const item=(await core.getState('player')).libraryItem;
                return item?.state?.timeOffset===time*1000 && item?.state?.video_id===video;
            });
            report(20+step);
            history.back();
            await wait(() => !frame.isConnected);
            await wait(async()=>{
                const item=(await core.getState('meta_details')).libraryItem;
                return item?.state?.timeOffset===time*1000 && item?.state?.video_id===video;
            });
            report(30+step);
            const again=await wait(() => Array.from(document.querySelectorAll('a[href]')).find(a=>a.hash===stream.deepLinks.player));
            again.click();
            const resumed=await wait(()=>document.querySelector('iframe[title="Player incorporato HelloView"]'));
            if (Number(new URL(resumed.src).searchParams.get('startAt')) !== time) throw new Error('resume mismatch');
            report(40+step);
            if(type==='series'){
                const header=resumed.parentElement;
                if(!Array.from(header.querySelectorAll('button')).some(b=>b.textContent==='Precedente'))throw new Error('prev');
                const next=Array.from(header.querySelectorAll('button')).find(b=>b.textContent==='Successivo');
                if(!next)throw new Error('next');
                report(50);
                next.click();
                await wait(()=>!resumed.isConnected);
                const nextId=id+':2:4';
                const more=await wait(async()=>{
                    const m=await core.getState('meta_details');
                    if(m.selected?.streamPath?.id!==nextId)return;
                    const g=m.streams.find(g=>g.addon.transportUrl===transportUrl);
                    return g?.content?.type==='Ready' && g.content.content[0];
                });
                report(51);
                const link=await wait(()=>Array.from(document.querySelectorAll('a[href]')).find(a=>a.hash===more.deepLinks.player && a.target!=='_blank'));
                link.click();
                const episode=await wait(()=>document.querySelector('iframe[title="Player incorporato HelloView"]'));
                if(episode.src!==more.externalUrl || new URL(episode.src).searchParams.has('startAt'))throw new Error('wrong resume');
                report(52);
                const prev=await wait(()=>Array.from(episode.parentElement.querySelectorAll('button')).find(b=>b.textContent==='Precedente'));
                prev.click();
                await wait(()=>!episode.isConnected);
                await wait(async()=>{
                    const m=await core.getState('meta_details');
                    return m?.selected?.streamPath?.id===video && m?.libraryItem?.state?.timeOffset===1107000 && m?.libraryItem?.state?.video_id===video;
                });
                report(53);
            }
            history.back();
            await wait(()=>!resumed.isConnected);
            report(++step);
        }
    } catch { report(99); }
})();
