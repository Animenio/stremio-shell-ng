// SPDX-License-Identifier: GPL-2.0-only
const React=require('react');
const {default:Icon}=require('@stremio/stremio-icons/react');

function Tool({label,children,...props}){
    return <button type="button" aria-label={label} title={label} {...props}>{children}</button>;
}
function Stroke({d}){
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d}/></svg>;
}

module.exports=function TvBar({tv,title,prev,next,navigate,children,reload,hide}){
    return <header data-tv-header="" aria-label="Comandi video">
        <Tool label="Indietro" onClick={()=>tv.onControl?.('back')}><Icon name="chevron-back"/></Tool>
        <strong>{title}</strong>
        {children}
        {prev && <Tool label="Episodio precedente" onClick={()=>navigate(prev.slice(1),{replace:true})}>
            <Icon className="hv-prev" name="next"/>
        </Tool>}
        {next && <Tool label="Episodio successivo" onClick={()=>navigate(next.slice(1),{replace:true})}>
            <Icon name="next"/>
        </Tool>}
        <Tool data-tv-play="" label="Riproduci o metti in pausa" onClick={()=>tv.post({op:'play'})}>
            <Stroke d="M3 5v14l10-7z M16 6v12 M21 6v12"/>
        </Tool>
        {reload && <Tool data-tv-reload="" label="Ricarica" onClick={reload}>
            <Stroke d="M20 9a8.5 8.5 0 1 0 .1 6 M20 3v6h-6"/>
        </Tool>}
        <Tool label="Nascondi barra" onClick={hide}>
            <Stroke d="m6 15 6-6 6 6"/>
        </Tool>
    </header>;
};
