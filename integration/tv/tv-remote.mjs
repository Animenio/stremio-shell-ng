// SPDX-License-Identifier: GPL-2.0-only
// Only the packaged UI participates. No access to the provider document.
const selector='a[href],button,input,textarea,select,[tabindex],[role="button"],[role="menuitem"],[role="option"]';
const item='a[href^="#/detail/"],a[href^="#/metadetails/"]';

export function nextTarget(from, list, direction) {
    const horizontal=direction==='left'||direction==='right';
    const forward=direction==='right'||direction==='down';
    const axes=horizontal?['left','right','top','bottom']:['top','bottom','left','right'];
    const [a,b,c,d]=axes;
    let score=Infinity,best=null;
    for(const to of list){
        const ahead=(forward?1:-1)*((to[a]+to[b])-(from[a]+from[b]))/2;
        if(ahead<4 || (forward?to[b]<=from[b]+2:to[a]>=from[a]-2))continue;
        const main=Math.max(0,forward?to[a]-from[b]:from[a]-to[b]);
        const off=Math.max(0,to[c]-from[d],from[c]-to[d]);
        const deviation=Math.abs((to[c]+to[d])-(from[c]+from[d]))/2;
        // Prefer continuing along a row, without jumping over the adjacent row.
        const cost=main+ahead*0.18+off*3+deviation*0.65+(off>0?60:0);
        if(cost<score){score=cost;best=to;}
    }
    return best;
}

export function sectionStep(current,direction,zones){
    const {list,actions,nav,source,primary}=zones;
    const position=list.indexOf(current);
    const action=actions.indexOf(current);
    const stream=list.includes(source)?source:list[0];
    if(position>=0){
        if(direction==='left')return primary||actions[0]||nav[0]||current;
        if(direction==='up')return list[position-1]||nav.at(-1)||current;
        if(direction==='down')return list[position+1]||current;
        return current;
    }
    if(action>=0){
        if(direction==='right')return stream||current;
        if(direction==='up')return actions[action-1]||nav[0]||current;
        if(direction==='down')return actions[action+1]||current;
        return actions[action-1]||current;
    }
    if(nav.includes(current) && direction==='down')return primary||stream||current;
    return null;
}

function visible(el) {
    if(!el || !el.isConnected || el.matches(':disabled,[disabled],[aria-disabled=true],input[type=hidden]') ||
        el.closest('[inert],[hidden],[aria-hidden=true]') || !el.getClientRects().length)return false;
    const style=getComputedStyle(el);
    return style.visibility==='visible' && style.display!=='none' && style.opacity!=='0' && style.pointerEvents!=='none';
}

function candidates(root) {
    return Array.from(root.querySelectorAll(selector)).filter(el=>
        (el.tabIndex>=0 || el.matches('[data-tv-details] nav [tabindex="-1"]')) &&
        !el.matches('[data-gamepad-skip=true]') && visible(el) && !el.parentElement?.closest('a[href],button') &&
        !el.matches('[data-focus-guard]'));
}

function scope(){
    const route=document.querySelector('.routes-container > .route-container:last-child')||document;
    const modal=Array.from(document.querySelectorAll('.modal-container,[role=dialog],[role=menu],[role=listbox]'))
        .filter(el=>el.getClientRects().length && getComputedStyle(el).visibility!=='hidden').pop();
    return modal||route.querySelector('[data-tv-header]')||route;
}

function select(el){
    if(!el)return;
    el.focus({preventScroll:true});
    el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
}

export function installRemote(channel) {
    let path='', changed=0, moved=false, previousRoot, last=null;
    const remembered=new WeakMap(),panelSelection=new WeakMap();
    function currentControl(root){
        const el=document.activeElement;
        if(root.contains(el) && el.matches(selector) && visible(el))return el;
        // Details can replace the selected DOM node when the next addon
        // finishes loading. Follow only an exact match in the active view.
        const prior=remembered.get(root);
        if(prior?.matches('a[data-tv-source]') && !prior.isConnected){
            const replacement=Array.from(root.querySelectorAll('a[data-tv-source]'))
                .find(a=>a.href===prior.href && visible(a));
            if(replacement){select(replacement);return replacement;}
        }
        return el;
    }
    function mark(el) {
        if(last!==el)last?.removeAttribute('data-tv-focus');
        last=el;
        if(el)el.setAttribute('data-tv-focus','');
    }
    document.addEventListener('focusin',event=>{
        const el=event.target;
        if(el instanceof HTMLElement && el.matches(selector)){
            mark(el);
            const root=scope();
            if(root.contains(el))remembered.set(root,el);
            if(el.closest('[data-tv-panel]'))panelSelection.set(root,el);
        }
    },true);
    document.addEventListener('focusout',event=>{if(last===event.target)mark(null);},true);
    function start(root,options) {
        const old=remembered.get(root);
        if(old && options.includes(old))return old;
        return options.find(el=>el.matches('[data-tv-link], [data-tv-source], [data-tv-episode]')) ||
            options.find(el=>el.closest('[data-tv-actions]')) ||
            options.find(el=>el.matches(item)) ||
            options.find(el=>el.matches('a[href^="#/player/"]')) ||
            options.find(el=>!el.matches('input,textarea')) || options[0];
    }
    function settle() {
        const root=scope();
        // The player is a cached route. Record it too, otherwise returning to
        // the same detail view keeps the old timer and stale selection.
        if(root!==previousRoot || path!==location.hash){
            previousRoot=root;path=location.hash;changed=performance.now();moved=false;
        }
        if(root===document || root.matches('[data-tv-header]'))return;
        const current=document.activeElement;
        if(!moved && /^#\/(?:meta)?detail/.test(path)){
            const source=Array.from(root.querySelectorAll('a[data-tv-source],a[href^="#/player/"]'))
                .find(el=>visible(el) && (el.hasAttribute('data-tv-source') || el.textContent.includes('VixSrc (IT)')));
            if(source){
                if(current!==source)select(source);
                return;
            }
        }
        if(root.contains(current) && visible(current) && current!==document.body) {
            return;
        }
        const options=candidates(root);
        const first=start(root,options);
        if(!moved && performance.now()-changed<1800 && !first?.matches(item+', [data-tv-link],[data-tv-source]') &&
           (path==='#/'||/^#\/(?:meta)?detail/.test(path)))return;
        select(first);
    }
    let timer;
    function later(){
        if(timer)return;
        timer=setTimeout(()=>{timer=null;settle();},75);
    }
    new MutationObserver(later).observe(document.getElementById('app'),{childList:true,subtree:true});
    addEventListener('hashchange',later);
    channel.focusRoute=()=>{
        if(path!==location.hash){path=location.hash;changed=performance.now();moved=false;}
        later();
        for(const ms of [600,1950,4800])setTimeout(settle,ms);
    };
    channel.activate=()=>{
        const root=scope(),current=currentControl(root);
        moved=true;
        if(!root.contains(current) || !current.matches(selector) || !visible(current)) {
            select(start(root,candidates(root)));
            return;
        }
        if(current.matches('input:not([type=submit],[type=checkbox],[type=radio]),textarea')){
            current.focus();
            channel.post({op:'keyboard'});
        } else current.click();
    };
    channel.move=direction=>{
        const root=scope(),current=currentControl(root);
        moved=true;
        const options=candidates(root);
        if(root.matches?.('[data-tv-header]')){
            const i=options.indexOf(current);
            if(direction==='left'||direction==='right')
                select(options[Math.min(options.length-1,Math.max(0,i+(direction==='right'?1:-1)))]);
            return;
        }
        const link=options.find(el=>el.hasAttribute('data-tv-link'));
        if(link && current===link && direction==='left')return select(options.find(el=>el.matches('input[type=email]')));
        if(link && current.matches('input[type=email],input[type=password]') && direction==='right')return select(link);
        if(!options.includes(current)){
            select(start(root,options));
            return;
        }
        if(root.querySelector('[data-tv-details]')){
            const list=options.filter(el=>el.closest('[data-tv-panel]'));
            const actions=options.filter(el=>el.closest('[data-tv-actions]'));
            const nav=options.filter(el=>el.closest('nav'));
            const saved=panelSelection.get(root);
            const source=list.includes(saved)?saved:list.find(el=>el.matches('[data-tv-source],[data-tv-episode]'));
            const target=sectionStep(current,direction,{list,actions,nav,source,primary:actions[0]});
            if(target)return select(target);
        }
        const boxes=options.map(el=>el.getBoundingClientRect());
        const from=boxes[options.indexOf(current)];
        const next=nextTarget(from,boxes,direction);
        if(next)select(options[boxes.indexOf(next)]);
        else {
            const horizontal=direction==='left'||direction==='right';
            for(let el=current.parentElement;el && root.contains(el);el=el.parentElement){
                const style=getComputedStyle(el);
                if(!/scroll|auto/.test(horizontal?style.overflowX:style.overflowY))continue;
                const delta=(direction==='up'||direction==='left'?-1:1)*0.7;
                const before=horizontal?el.scrollLeft:el.scrollTop;
                el.scrollBy(horizontal?el.clientWidth*delta:0,horizontal?0:el.clientHeight*delta);
                if(before!==(horizontal?el.scrollLeft:el.scrollTop))break;
            }
        }
    };
    channel.closeOverlay=()=>{
        if(document.querySelector('[data-link-state="ready"],[data-link-state="loading"]')){
            window.dispatchEvent(new Event('helloview-cancel-link'));return true;
        }
        const root=scope();
        if(root.matches?.('.modal-container,[role=dialog],[role=menu],[role=listbox]')){
            (document.activeElement||document).dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}));
            return true;
        }
        return false;
    };
    channel.focusRoute();
}
