// SPDX-License-Identifier: GPL-2.0-only
package it.helloview.tv;

import android.app.Activity;
import android.app.Application;
import android.os.Bundle;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.*;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.atomic.AtomicBoolean;

// Temporary field build only. Never read credentials, QR payloads or provider
// documents. Report booleans and the clock for one public-domain test film.
public final class FieldApplication extends Application implements Application.ActivityLifecycleCallbacks {
    private static final String TAG="HVField";
    private boolean injected;
    public void onCreate(){
        super.onCreate();
        if("it.helloview.tv.verify".equals(getPackageName()))registerActivityLifecycleCallbacks(this);
    }
    public void onActivityResumed(Activity a){ if(a instanceof TvActivity)new Check(a).start(); }
    public void onActivityCreated(Activity a, Bundle b){}
    public void onActivityStarted(Activity a){}
    public void onActivityPaused(Activity a){}
    public void onActivityStopped(Activity a){}
    public void onActivitySaveInstanceState(Activity a, Bundle b){}
    public void onActivityDestroyed(Activity a){}

    private final class Check implements Runnable {
        final Activity activity;
        ViewGroup root;
        WebView ui,original;
        String last="";
        int initial=-1, before=-1;
        boolean verified;
        Check(Activity a){activity=a;}
        void start(){
            root=(ViewGroup)((ViewGroup)activity.findViewById(android.R.id.content)).getChildAt(0);
            if(root.getChildAt(0) instanceof WebView){
                ui=(WebView)root.getChildAt(0);
                ui.postDelayed(this,1500);
            }
        }
        // Run only in the packaged interface. Never return account or stream data.
        public void run(){
            if(activity.isDestroyed() || activity.isFinishing() || !activity.hasWindowFocus())return;
            ui.evaluateJavascript("""
                (()=>{
                    if(!window.core)return 'boot';
                    if(!window.__hvBusy){
                        window.__hvBusy=true;
                        (window.__hvLinked ? Promise.resolve() : core.getState('ctx').then(ctx=>{
                            window.__hvLinked=Boolean(ctx.profile.auth);
                        })).then(()=>{
                            if(!document.querySelector('[data-tv-header]'))return null;
                            return core.getState('player')
                        }).then(p=>{
                            const l=p?.libraryItem;
                            window.__hvSeconds=l?._id==='tt0063350' && l.state?.video_id==='tt0063350' ?
                              Math.floor(l.state.timeOffset/1000) : -1;
                        }).catch(()=>{}).finally(()=>{window.__hvBusy=false});
                    }
                    const form=document.querySelector('[data-link-state]');
                    if(!window.__hvLinked){
                        if(!form)return 'guest';
                        if(form.querySelector('img')?.naturalWidth>40)return 'qr-visible';
                        return ['idle','auth','loading','expired','ready'].includes(form.dataset.linkState) ?
                            form.dataset.linkState : 'guest';
                    }
                    if(!document.querySelector('[data-tv-header]'))return 'signed-in';
                    return window.__hvSeconds>0 ? window.__hvSeconds : 'player';
                })()
                """,value->{
                    if(activity.isDestroyed() || activity.isFinishing())return;
                    if(value!=null && value.matches("\"(boot|guest|qr-visible|idle|auth|loading|expired|ready|signed-in|player)\"")){
                        if(!value.equals(last))Log.i(TAG,"State "+value);
                        last=value;
                    }else if(value!=null && value.matches("[0-9]{1,6}"))measure(Integer.parseInt(value));
                    ui.postDelayed(this,1000);
                });
        }
        private void measure(int now){
            if(verified || root.getChildCount()<3 || !(root.getChildAt(2) instanceof WebView))return;
            WebView video=(WebView)root.getChildAt(2);
            if(initial<0){initial=now;Log.i(TAG,"Movie initial seconds "+initial);}
            if(!injected && activity.getIntent().getBooleanExtra("verify410",false) &&
               now>=initial+6){
                String address=video.getUrl();
                if(!TvPolicy.allowed(address) || !android.net.Uri.parse(address).getPath().matches("/movie/(10331|tt0063350)/?"))return;
                injected=true;
                before=now;
                original=video;
                Log.i(TAG,"Movie before test seconds "+before);
                inject(video,address);
            } else if(original!=null && video!=original){
                String address=video.getUrl();
                if(!TvPolicy.allowed(address))return;
                String at=android.net.Uri.parse(address).getQueryParameter("startAt");
                if(at==null)return;
                double resume=Double.parseDouble(at);
                if(now>=resume+4 && resume>=before-1 && resume<=before+5){
                    verified=true;
                    Log.i(TAG,"Recovery verified startAt "+resume+" Core seconds "+now);
                }
            }
        }
    }

    private void inject(WebView web,String address){
        WebViewClient client=web.getWebViewClient();
        AtomicBoolean once=new AtomicBoolean();
        web.setWebViewClient(new WebViewClient(){
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                if(!r.isForMainFrame() || !address.equals(r.getUrl().toString()) ||
                   !once.compareAndSet(false,true))return client.shouldInterceptRequest(v,r);
                Log.i(TAG,"Sent one local HTTP 410 for test movie");
                String html="<!doctype html><h1>Oops! An Error Occurred</h1><h2>The server returned a \"410 Gone\".</h2>";
                return new WebResourceResponse("text/html","utf-8",410,"Gone",
                    Collections.singletonMap("Cache-Control","no-store"),
                    new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
                return client.shouldOverrideUrlLoading(v,r);
            }
            @Override public void onReceivedHttpError(WebView v,WebResourceRequest r,WebResourceResponse res){
                if(r.isForMainFrame() && res.getStatusCode()==410)Log.i(TAG,"Android reported HTTP 410");
                client.onReceivedHttpError(v,r,res);
            }
            @Override public void onPageFinished(WebView v,String url){client.onPageFinished(v,url);}
            @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError error){
                client.onReceivedError(v,r,error);
            }
        });
        web.reload();
    }
}
