// SPDX-License-Identifier: GPL-2.0-only
package it.helloview.tv;

import android.graphics.Color;
import android.os.SystemClock;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Set;

import static it.helloview.tv.TvPolicy.PROVIDER;

// A fresh browser surface belongs to exactly one selection. Its message
// listener has no access to the application port, account or filesystem.
final class TvPlayer {
    final String id;
    final int generation;
    private final TvActivity activity;
    private final FrameLayout root;
    private final WebView web;
    private final String url;
    private final double startAt;
    private boolean primed;
    private int top;
    private boolean full, header, providerControls, closed, started;
    private boolean ready, pendingPlay, gone, suspended, playAfterRecovery;
    private int startStep;
    private final Runnable advance=this::advanceStart;
    private final TvPolicy.StartCheck startCheck=new TvPolicy.StartCheck();
    private final Runnable confirm=this::confirmStart;
    private final Runnable timeout=this::hideBar;
    private static final long BAR_MILLIS=10_000L;

    TvPlayer(TvActivity owner, FrameLayout container, String token, String source, int offset,
            int generation, boolean resume) {
        id=token;
        this.generation=generation;
        pendingPlay=resume;
        activity=owner;
        diagnostic(resume ? "Resume requested" : "Waiting for user");
        root=container;
        url=source;
        String resumeSeconds=android.net.Uri.parse(source).getQueryParameter("startAt");
        startAt=resumeSeconds==null ? 0 : Double.parseDouble(resumeSeconds);
        web=new WebView(activity);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            WebViewCompat.setProfile(web,"HelloViewProvider");
        }
        TvActivity.configure(web);
        web.setBackgroundColor(Color.BLACK);
        web.setFocusableInTouchMode(true);
        final Set<String> origins=Collections.singleton(PROVIDER);
        WebViewCompat.addWebMessageListener(web,"HelloViewEvents",origins,
            (view,message,origin,main,reply)->{
                if (closed || view!=web || !main || !PROVIDER.equals(origin.toString()) ||
                        !url.equals(web.getUrl())) return;
                // Do not reply to the provider, even for malformed messages.
                if ("visible410".equals(message.getData())) reportGone();
                else event(message.getData());
            });
        final String listener = readListener();
        boolean early = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
        if (early) WebViewCompat.addDocumentStartJavaScript(web,listener,origins);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (r.isForMainFrame()) return !url.equals(r.getUrl().toString());
                return !"https".equals(r.getUrl().getScheme());
            }
            @Override public void onPageFinished(WebView v, String loaded) {
                if (closed || gone || !url.equals(loaded)) return;
                if (!early) v.evaluateJavascript(listener,null);
                if (!ready) {
                    diagnostic("Provider page ready");
                    ready=true;
                    // Page load is earlier than the provider's interactive poster.
                    // Give its supported autoplay option time to start first.
                    if (pendingPlay) web.postDelayed(advance,generation>0 ? 6000 : 1100);
                }
            }
            @Override public void onReceivedHttpError(WebView v,WebResourceRequest req,WebResourceResponse res){
                if (v==web && req.isForMainFrame() && url.equals(req.getUrl().toString()) &&
                    res.getStatusCode()==410) reportGone();
            }
            @Override public void onReceivedError(WebView v,WebResourceRequest req,WebResourceError error) {
                if (req.isForMainFrame() && !closed) activity.toast("Player non disponibile. Premi Indietro per tornare alla scheda.");
            }
        });
        root.addView(web);
        resize(offset);
        scheduleHide();
        web.requestFocus();
        web.loadUrl(url);
        if (generation==0) activity.toast("OK riproduce  •  ↑ barra  •  ↓ comandi del lettore");
        else activity.toast("Lettore ricaricato · Ripresa dall’ultima posizione");
    }

    boolean canRecover(String session,String next,int attempt) {
        return gone && !closed && !suspended && id.equals(session) &&
            attempt==generation+1 && TvPolicy.sameVideo(url,next);
    }
    boolean isFull(){return full;}
    boolean requestedStart(){return playAfterRecovery;}
    private void diagnostic(String message){
        if((activity.getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)!=0)
            android.util.Log.i("TVTest",message);
    }
    boolean headerActive(){return header;}
    private void reportGone(){recover(false);}
    private void recover(boolean stalled){
        if (closed || gone || suspended) return;
        cancelConfirmation();
        gone=true;
        playAfterRecovery=pendingPlay;
        cancelStart();
        if (generation<2)activity.toast(stalled ? "Ripresa in attesa · Ultimo tentativo" : "Errore 410 · Ricarico il lettore");
        activity.signal(this,null);
    }

    private String readListener() {
        try (InputStream stream=activity.getAssets().open("provider-events.js")) {
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            byte[] buf=new byte[2048];
            int count;
            while ((count=stream.read(buf))!=-1) bytes.write(buf,0,count);
            return new String(bytes.toByteArray(),StandardCharsets.UTF_8);
        } catch (IOException e) {
            activity.toast("Eventi non disponibili. Ripresa disattivata.");
            return "";
        }
    }

    private void event(String message) {
        if (message==null || message.length()>512 || gone || suspended) return;
        try {
            JSONObject data=new JSONObject(message);
            String kind=data.getString("event");
            if (!kind.matches("play|pause|timeupdate|ended|seeked") ||
                    !(data.get("video_id") instanceof Number) ||
                    !(data.get("currentTime") instanceof Number) ||
                    !(data.get("duration") instanceof Number)) return;
            long video=data.getLong("video_id");
            double time=data.getDouble("currentTime"), duration=data.getDouble("duration");
            if (video<1 || video>9007199254740991L || data.getDouble("video_id")!=video ||
                    !Double.isFinite(time) || !Double.isFinite(duration) ||
                    duration<=0 || duration>172800 || time<0 || time>duration) return;
            startCheck.observe(kind,time);
            if (kind.equals("timeupdate") && time>0) primed=true;
            if (TvPolicy.playing(kind,time,startAt)) {
                if(!started)diagnostic("Confirmed playback: "+kind);
                if (!started && pendingPlay) {
                    startCheck.arm(Math.max(time,startAt));
                    web.postDelayed(confirm,4900);
                }
                started=true;
                cancelStart();
            }
            if (kind.equals("ended")) cancelStart();
            activity.signal(this,new JSONObject().put("event",kind).put("video_id",video)
                    .put("currentTime",time).put("duration",duration));
        } catch (JSONException ignored) {}
    }

    void resize(int offset) {
        top=Math.max(0, Math.min(offset, root.getHeight()/3));
        FrameLayout.LayoutParams p=new FrameLayout.LayoutParams(-1,-1);
        p.topMargin=full?0:top;
        web.setLayoutParams(p);
    }
    private void scheduleHide(){
        web.removeCallbacks(timeout);
        web.postDelayed(timeout,BAR_MILLIS);
    }
    void hideBar(){
        web.removeCallbacks(timeout);
        if(closed)return;
        full=true;
        header=false;
        resize(top);
        web.requestFocus();
    }
    private void showBar(){
        providerControls=false;
        header=true;
        full=false;
        resize(top);
        activity.focusHeader();
        scheduleHide();
    }
    void barPlay(){
        hideBar();
        cancelConfirmation();
        play();
    }
    private void tab(boolean backwards){
        // Use the provider's own keyboard focus, without reading its document.
        long now=SystemClock.uptimeMillis();
        int meta=backwards ? KeyEvent.META_SHIFT_ON : 0;
        for(int action:new int[]{KeyEvent.ACTION_DOWN,KeyEvent.ACTION_UP})
            web.dispatchKeyEvent(new KeyEvent(now,now,action,KeyEvent.KEYCODE_TAB,0,meta));
    }
    private void tapPoster(){
        long now=SystemClock.uptimeMillis();
        for(int action:new int[]{MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP}){
            MotionEvent event=MotionEvent.obtain(now,now,action,web.getWidth()/2f,web.getHeight()/2f,0);
            event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            web.dispatchTouchEvent(event);
            event.recycle();
        }
    }

    private void cancelStart() {
        pendingPlay=false;
        web.removeCallbacks(advance);
    }
    private void cancelConfirmation(){
        web.removeCallbacks(confirm);
        startCheck.cancel();
    }
    private void confirmStart(){
        if(!startCheck.needsPlay() || suspended || closed || gone || providerControls ||
            !web.isShown() || !url.equals(web.getUrl())) return;
        web.requestFocus();
        togglePlayback();
    }
    // One user intent. On TVs the first activation may only load the poster,
    // and the next may only reveal controls. Never toggle after a play event.
    private void advanceStart() {
        if (closed || suspended || started || gone || !pendingPlay || !ready || providerControls ||
                !web.isShown() || !url.equals(web.getUrl())) {cancelStart(); return;}
        if (startStep>=3) {
            if (generation==1) recover(true);
            else cancelStart();
            return;
        }
        startStep++;
        diagnostic(primed ? "Start on preloaded player" : "Start on poster");
        if (primed && startStep==1) togglePlayback();
        else tapPoster();
        if (pendingPlay) web.postDelayed(advance,startStep==3 && generation==1 ? 4200 : startStep==1?3600:2200);
    }
    private void play() {
        diagnostic("User play command");
        if (suspended || closed) return;
        if (gone) {playAfterRecovery=true; return;}
        web.requestFocus();
        if (!started) {
            if (pendingPlay) return;
            pendingPlay=true;
            startStep=0;
            if(ready) advanceStart();
        }
        else togglePlayback();
    }
    private void togglePlayback() {
        web.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN,KeyEvent.KEYCODE_SPACE));
        web.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_UP,KeyEvent.KEYCODE_SPACE));
    }
    private void skip(int key) {
        if (!ready || suspended || closed || gone || !web.isShown() || !url.equals(web.getUrl())) return;
        cancelConfirmation();
        web.requestFocus();
        activity.remoteStep(this,key==KeyEvent.KEYCODE_DPAD_LEFT ? -10 : 10);
        // The original player handles an arrow as five seconds. Send two
        // complete key presses to this WebView only. It owns media bounds.
        for (int i=0;i<2;++i) {
            web.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN,key));
            web.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_UP,key));
        }
    }
    boolean cancelMode() {
        cancelConfirmation();
        if (providerControls) {providerControls=false;web.clearFocus();web.requestFocus();return true;}
        if (header) {hideBar();return true;}
        return false;
    }
    boolean key(KeyEvent event) {
        int key=event.getKeyCode();
        boolean down=event.getAction()==KeyEvent.ACTION_DOWN, once=down && event.getRepeatCount()==0;
        if(key==KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE){
            if(once)barPlay();
            return true;
        }
        if(key==KeyEvent.KEYCODE_DPAD_UP || key==KeyEvent.KEYCODE_MENU){
            if(once)showBar();
            return true;
        }
        if(header){
            if(key==KeyEvent.KEYCODE_DPAD_DOWN){
                if(once)hideBar();
                return true;
            }
            if(down)scheduleHide();
            return false;
        }
        if(key==KeyEvent.KEYCODE_DPAD_DOWN){
            if(once){
                cancelConfirmation();
                cancelStart();
                hideBar();
                providerControls=true;
                tab(false);
            }
            return true;
        }
        if(key==KeyEvent.KEYCODE_DPAD_LEFT || key==KeyEvent.KEYCODE_DPAD_RIGHT){
            if(started && !providerControls){
                if(once)skip(key);
                return true;
            }
            if(down && event.getRepeatCount()%3==0){
                if(providerControls)tab(key==KeyEvent.KEYCODE_DPAD_LEFT);
                else {
                    showBar();
                    activity.control(TvPolicy.direction(key));
                }
            }
            return true;
        }
        if(key==KeyEvent.KEYCODE_DPAD_CENTER || key==KeyEvent.KEYCODE_ENTER){
            if(providerControls)return false;
            if(once){cancelConfirmation();play();}
            return true;
        }
        return false;
    }
    void pause() { suspended=true;web.removeCallbacks(timeout);cancelConfirmation();cancelStart();web.onPause(); }
    void close() {
        closed=true;
        cancelConfirmation();
        cancelStart();
        web.removeCallbacks(timeout);
        root.removeView(web);
        web.stopLoading();
        web.destroy();
    }
}
