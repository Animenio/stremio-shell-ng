// SPDX-License-Identifier: GPL-2.0-only
package it.helloview.tv;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.*;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

import static it.helloview.tv.TvPolicy.UI;

public final class TvActivity extends Activity {
    private static final String INDEX = UI + "/index.html";
    private static final String TAG = "HelloViewTV";
    private FrameLayout root;
    private WebView ui;
    private TvPlayer player;
    private JavaScriptReplyProxy port;
    private TextView status;
    private boolean ready, background;
    private long lastBack;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(16,19,49));
        setContentView(root);
        status = new TextView(this);
        status.setTextColor(Color.WHITE);
        status.setTextSize(21);
        status.setGravity(Gravity.CENTER);
        status.setBackgroundColor(Color.rgb(16,19,49));
        status.setText("HelloView TV\nAvvio di Stremio…");
        root.addView(status);
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            failure("Aggiorna Android System WebView o il software di Fire TV.");
            return;
        }
        WebView.setWebContentsDebuggingEnabled(false);
        ui = new WebView(this);
        configure(ui);
        ui.setBackgroundColor(Color.rgb(16,19,49));
        root.addView(ui,0);
        // Fullscreen windows can ignore adjustResize. Receive keyboard insets
        // on change without querying WindowManager on every layout pass.
        if (android.os.Build.VERSION.SDK_INT>=30) {
            root.setOnApplyWindowInsetsListener((view,insets)->{
                int ime=insets.getInsets(android.view.WindowInsets.Type.ime()).bottom;
                if (ime!=view.getPaddingBottom()) view.setPadding(0,0,0,ime);
                return insets;
            });
        }
        WebViewAssetLoader assets = new WebViewAssetLoader.Builder().addPathHandler("/",this::resource).build();
        ui.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (WebViewAssetLoader.DEFAULT_DOMAIN.equals(u.getHost())) {
                    WebResourceResponse res = assets.shouldInterceptRequest(u);
                    return res == null ? missing() : res;
                }
                if (r.isForMainFrame() || !"https".equals(u.getScheme())) return missing();
                return null;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                if (!request.isForMainFrame()) return true;
                String url = request.getUrl().toString();
                if (url.equals(INDEX) || url.startsWith(INDEX+"#")) return false;
                toast("Collegamento esterno non supportato su TV.");
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError error) {
                if (req.isForMainFrame()) failure("Interfaccia non disponibile.");
            }
        });
        WebViewCompat.addWebMessageListener(ui,"HelloViewTV",Collections.singleton(UI),
            (view,message,origin,main,reply) -> {
                if (view != ui || !main || !UI.equals(origin.toString())) return;
                String s = message.getData();
                if (s == null || s.length() > 4608) return;
                try { command(new JSONObject(s),reply); }
                catch (JSONException ignored) { /* Drop malformed commands. */ }
            });
        ui.requestFocus();
        // The upstream router redirects a signed-in profile to the board.
        ui.loadUrl(INDEX+"#/intro?form=login");
        ui.postDelayed(()->{if (!ready && !isDestroyed()) failure(
            "Stremio non si è avviato. Aggiorna WebView e controlla la connessione.");},45000);
    }

    static void configure(WebView web) {
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setGeolocationEnabled(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onCreateWindow(WebView view,boolean dialog,boolean gesture,android.os.Message result) {
                return false;
            }
            @Override public void onPermissionRequest(PermissionRequest request) { request.deny(); }
            @Override public boolean onConsoleMessage(ConsoleMessage message) {
                // Never log application values, credentials, content URLs or page text.
                if (message.messageLevel()==ConsoleMessage.MessageLevel.ERROR) {
                    String s=message.message();
                    if (s.contains("Content Security Policy")) {
                        for (String directive : new String[]{"img-src","connect-src","script-src","frame-src","font-src","style-src","default-src"}) {
                            if (s.contains(directive)) {
                                String category=s.contains("http://127.0.0.1:11470/") || s.contains("http://localhost:11470/")
                                    ? "desktop server" : s.contains("http://") ? "cleartext" :
                                    s.contains("https://") ? "secure" : s.contains("'data:") ? "inline" : "other";
                                Log.w(TAG,"Policy denied "+directive+" ("+category+")");
                                break;
                            }
                        }
                    }
                    else if (s.contains("WebAssembly")) Log.w(TAG,"WebAssembly unavailable");
                    else if (s.contains("TypeError")) Log.w(TAG,"Script type error");
                    else if (s.contains("SyntaxError")) Log.w(TAG,"Script syntax error");
                }
                return true;
            }
        });
        web.setDownloadListener((url,ua,content,mime,size)->{});
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain","utf-8",404,"Not found",Collections.emptyMap(),
            new ByteArrayInputStream(new byte[0]));
    }

    private WebResourceResponse resource(String path) {
        if (path.startsWith("/") || path.contains("..") || path.contains("\\") ||
                path.equals("provider-events.js")) return missing();
        String type = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(
            path.substring(path.lastIndexOf('.') + 1));
        if (path.endsWith(".wasm")) type = "application/wasm";
        else if (path.endsWith(".js")) type = "application/javascript";
        else if (path.endsWith(".css")) type = "text/css";
        else if (path.endsWith(".html")) type = "text/html";
        else if (type == null) type = "application/octet-stream";
        try {
            InputStream input = getAssets().open(path);
            Map<String,String> headers = new HashMap<>();
            headers.put("X-Content-Type-Options","nosniff");
            headers.put("Referrer-Policy","no-referrer");
            headers.put("Content-Security-Policy",
                "default-src 'self'; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; "+
                "script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; "+
                "img-src 'self' blob: data: https:; font-src 'self' data:; connect-src 'self' https: wss: blob:; "+
                "media-src 'self' blob: https:");
            return new WebResourceResponse(type, null,200,"OK",headers,input);
        } catch (IOException e) { return missing(); }
    }

    private void command(JSONObject msg, JavaScriptReplyProxy reply) throws JSONException {
        String op = msg.getString("op");
        if (op.equals("ready")) {
            port = reply;
            if (!ready) {
                ready = true;
                status.setVisibility(View.GONE);
                ui.requestFocus();
                Log.i(TAG,"Core ready");
            }
            return;
        }
        if (!ready || isDestroyed()) return;
        if (op.equals("keyboard") && player==null && !background) {
            ui.requestFocus();
            getSystemService(android.view.inputmethod.InputMethodManager.class)
                .showSoftInput(ui, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
            return;
        }
        if (op.equals("syncError")) { toast("Sincronizzazione non confermata. Controlla la rete."); return; }
        if (op.equals("home") && player == null) { moveTaskToBack(true); return; }
        if (op.equals("full") && player != null) { player.hideBar(); return; }
        if (op.equals("play") && player!=null && player.headerActive()) {player.barPlay();return;}
        String id = msg.getString("id");
        if (!id.matches("[0-9a-f]{32}")) return;
        if (op.equals("open")) {
            String url = msg.getString("url");
            if (!TvPolicy.allowed(url)) { toast("Sorgente non riconosciuta."); return; }
            int generation=msg.optInt("generation",0);
            if (generation<0 || generation>2) return;
            boolean full=false, resume=false;
            if (generation>0) {
                if (player==null || !player.canRecover(id,url,generation)) return;
                full=player.isFull();
                resume=player.requestedStart() || msg.optBoolean("resume");
            }
            closePlayer();
            if (background) { control("background"); return; }
            player = new TvPlayer(this,root,id,url,msg.getInt("top"),generation,resume);
            if(full)player.hideBar();
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else if (player != null && id.equals(player.id)) {
            if (op.equals("stop")) closePlayer();
            if (op.equals("resize")) player.resize(msg.getInt("top"));
            if (op.equals("exhausted")) toast("Sorgente non disponibile. Posizione conservata. Usa ↑ e Ricarica.");
        }
    }

    void signal(TvPlayer sender, JSONObject event) {
        if (sender != player || port == null) return;
        try {
            port.postMessage(new JSONObject().put("op",event==null?"gone":"event").put("id",sender.id)
                .put("generation",sender.generation).put("data",event).toString());
        } catch (JSONException ignored) {}
    }
    void remoteStep(TvPlayer sender, int delta) {
        if (sender != player || port == null || background) return;
        try {
            port.postMessage(new JSONObject().put("op","step").put("id",sender.id)
                .put("generation",sender.generation).put("delta",delta).toString());
        } catch (JSONException ignored) {}
    }
    void control(String op) {
        if (port != null) port.postMessage("{\"op\":\"" + op + "\"}");
    }
    void focusHeader() {
        ui.requestFocus();
        control("header");
    }
    void toast(String message) { Toast.makeText(this,message,Toast.LENGTH_SHORT).show(); }
    private void failure(String message) {
        status.setText("HelloView TV\n"+message+"\nOK per riprovare");
        status.setVisibility(View.VISIBLE);
        status.setFocusable(true);
        status.setOnClickListener(v->recreate());
        status.requestFocus();
        Log.e(TAG,"Startup failure");
    }

    @Override public boolean dispatchKeyEvent(KeyEvent event) {
        int key = event.getKeyCode();
        if (!ready) return super.dispatchKeyEvent(event);
        final boolean down=event.getAction()==KeyEvent.ACTION_DOWN;
        if (key == KeyEvent.KEYCODE_BACK) {
            if (event.getAction()==KeyEvent.ACTION_DOWN && event.getRepeatCount()==0) {
                if (player != null && player.cancelMode()) return true;
                if (event.getEventTime()-lastBack > 350) control("back");
                lastBack = event.getEventTime();
            }
            return true;
        }
        if (player != null && player.key(event)) return true;
        if (player==null || player.headerActive()) {
            // Some WebViews consume the first center key just to leave touch mode.
            // Route the D-pad once. Leave hardware keyboards' Enter to Android.
            if (key==KeyEvent.KEYCODE_DPAD_CENTER) {
                if (down && event.getRepeatCount()==0) control("select");
                return true;
            }
            String direction=TvPolicy.direction(key);
            if (direction!=null) {
                if (down && (event.getRepeatCount()==0 || event.getRepeatCount()%3==0)) control(direction);
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }
    @Override public void onBackPressed() {
        if (!ready) { super.onBackPressed(); return; }
        if (player == null || !player.cancelMode()) control("back");
    }
    private void closePlayer() {
        TvPlayer old=player;
        player=null;
        if (old!=null) {
            old.close();
            ui.requestFocus();
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }
    @Override protected void onPause() {
        background=true;
        if (player != null) player.pause();
        if (ready) control("background");
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        if (background && ready) control("foreground");
        background=false;
    }
    @Override protected void onDestroy() {
        port=null;
        closePlayer();
        if (ui!=null) {
            root.removeView(ui);
            ui.destroy();
            ui=null;
        }
        super.onDestroy();
    }
}
