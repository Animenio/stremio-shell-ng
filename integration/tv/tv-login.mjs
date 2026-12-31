// SPDX-License-Identifier: GPL-2.0-only
// Only the packaged interface handles the official Core's short-lived link.
// Nothing is sent to Android, the provider, logs, local storage or a QR service.
const model='auth_link';
function official(value) {
    try {
        const u=new URL(value);
        return u.origin==='https://link.stremio.com' && !u.username && !u.password;
    } catch { return false; }
}
export function safeCode(value) {
    return typeof value?.code==='string' && /^[a-zA-Z0-9]{4}$/.test(value.code)
        && official(value.link) && official(value.qrcode);
}
export function startPairing(transport, display) {
    let cancelled=false, task, expiry, issued=false, next=0, shown=false;
    const stop=()=>{
        if(cancelled)return;
        cancelled=true;
        clearTimeout(task);
        clearTimeout(expiry);
        if(issued)transport.dispatch({action:'Unload'},model).catch(()=>{});
    };
    const fail=()=>{
        if(cancelled)return;
        stop();
        display({status:'expired'});
    };
    const guest=async()=> (await transport.getState('ctx')).profile?.auth===null;
    const poll=async()=>{
        const {code,data}=await transport.getState(model);
        if(cancelled)return;
        if(code?.type==='Err')return fail();
        if(code?.type==='Ready'){
            if(!safeCode(code.content))return fail();
            if(!shown){
                shown=true;
                display({status:'ready',code:code.content.code,qr:code.content.qrcode});
            }
            if(data?.type==='Ready'){
                const token=data.content?.authKey;
                if(typeof token!=='string'||!token)return fail();
                if(!await guest() || cancelled)return stop();
                display({status:'auth'});
                stop();
                try {
                    await transport.dispatch({action:'Ctx',args:{action:'Authenticate',args:{type:'LoginWithToken',token}}});
                } catch { display({status:'expired'}); }
                return;
            }
            if(data?.type!=='Loading' && Date.now()>=next){
                next=Date.now()+2500;
                await transport.dispatch({action:'Link',args:{action:'ReadData'}},model);
            }
        }
        if(!cancelled)task=setTimeout(()=>poll().catch(fail),shown?900:400);
    };
    expiry=setTimeout(fail,150000);
    (async()=>{
        if(!await guest() || cancelled)return stop();
        issued=true;
        await transport.dispatch({action:'Load',args:{model:'Link'}},model);
        if(!cancelled)await poll();
    })().catch(fail);
    return stop;
}
