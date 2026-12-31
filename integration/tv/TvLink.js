// SPDX-License-Identifier: GPL-2.0-only
const React=require('react');
const {startPairing}=require('./tv-login.mjs');

module.exports=function TvLink({core,active}) {
    const [state,set]=React.useState({status:'idle'});
    const pending=React.useRef(null);
    const cancel=React.useCallback(()=>{
        pending.current?.();
        pending.current=null;
        set({status:'idle'});
    },[]);
    React.useEffect(()=>{
        const error=source=>{if(source?.event==='UserAuthenticated')set({status:'expired'});};
        const onFocus=e=>{if(e.target.matches('input'))cancel();};
        const visibility=()=>{if(document.hidden)cancel();};
        core.on('error',error);
        document.addEventListener('focusin',onFocus);
        document.addEventListener('visibilitychange',visibility);
        window.addEventListener('helloview-cancel-link',cancel);
        if(!active)cancel();
        return ()=>{
            core.off('error',error);
            document.removeEventListener('focusin',onFocus);
            document.removeEventListener('visibilitychange',visibility);
            window.removeEventListener('helloview-cancel-link',cancel);
            pending.current?.();
        };
    },[core.transport,active,cancel]);
    const busy=['loading','ready','auth'].includes(state.status);
    const click=()=>{
        if(busy)return cancel();
        pending.current?.();
        set({status:'loading'});
        pending.current=startPairing(core.transport,set);
    };
    return <section className="hv-tv-help" data-link-state={state.status}>
        <b>Accedi dal telefono</b>
        {state.status==='ready' ?
            <div className="hv-qr">
                <img alt="QR Stremio" src={state.qr} referrerPolicy="no-referrer"
                    onError={e=>{e.currentTarget.hidden=true;}}/>
                <div>Inquadra il QR oppure vai su <strong>link.stremio.com</strong>
                    <div className="hv-code">{state.code}</div>
                </div>
            </div> :
            <p>{state.status==='loading'?'Richiesta a Stremio…':state.status==='auth'?'Accesso in corso…':
                state.status==='expired'?'Collegamento scaduto o non disponibile. Riprova o usa email e password.':
                'Collega il tuo account Stremio senza digitare la password sulla TV.'}</p>}
        <button data-tv-link="" type="button" onClick={click} disabled={state.status==='auth'}>
            {busy?'Annulla collegamento':state.status==='expired'?'Nuovo codice':'Mostra QR e codice'}</button>
    </section>;
};
