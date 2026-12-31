// SPDX-License-Identifier: GPL-2.0-only
package it.helloview.tv;

import android.app.Instrumentation;
import android.content.Intent;
import android.os.SystemClock;
import android.util.Log;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.*;
import java.util.concurrent.*;
import static org.junit.Assert.*;

// Only installed on an ephemeral emulator. Read the packaged UI, never the
// provider document, account data, WebView storage or raw network responses.
public final class AndroidTvTest {
    private final Instrumentation inst = InstrumentationRegistry.getInstrumentation();
    private TvActivity activity;
    private ViewGroup root;
    private WebView ui;

    private String evaluate(String code) throws Exception {
        ArrayBlockingQueue<String> value = new ArrayBlockingQueue<>(1);
        inst.runOnMainSync(()->ui.evaluateJavascript(code, value::offer));
        return value.poll(5,TimeUnit.SECONDS);
    }

    private boolean waitFor(String condition,int seconds) throws Exception {
        long end = SystemClock.elapsedRealtime() + seconds*1000L;
        while(SystemClock.elapsedRealtime()<end) {
            if ("true".equals(evaluate("Boolean("+condition+")"))) return true;
            SystemClock.sleep(400);
        }
        return false;
    }

    @Before public void launch() throws Exception {
        assertTrue("Disposable emulator required",android.os.Build.FINGERPRINT.contains("generic")
            || android.os.Build.MODEL.contains("sdk_gphone") || android.os.Build.PRODUCT.startsWith("sdk_"));
        Intent i=new Intent(inst.getTargetContext(),TvActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity=(TvActivity)inst.startActivitySync(i);
        inst.runOnMainSync(()->{
            root=(ViewGroup)((ViewGroup)activity.findViewById(android.R.id.content)).getChildAt(0);
            ui=(WebView)root.getChildAt(0);
        });
        assertTrue("Login and Core",waitFor("window.core && document.querySelector('input[type=email]')",45));
        evaluate("core.getState('ctx').then(c=>{window.guestOnly=c.profile.auth===null})");
        assertTrue("Guest profile required",waitFor("window.guestOnly",8));
    }
    @After public void finish() {
        if(activity!=null)inst.runOnMainSync(activity::finish);
    }

    @Test public void remoteAndWorker() throws Exception {
        assertTrue("Account form",waitFor("document.querySelector('input[type=password]') && document.querySelector('button[type=submit]')",8));
        assertTrue("Phone button selected",waitFor("document.activeElement?.hasAttribute('data-tv-link')",5));
        inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_CENTER);
        assertTrue("QR request started by the remote",waitFor("document.querySelector('[data-link-state]:not([data-link-state=idle])')",6));
        assertTrue("Real Stremio QR",waitFor("document.querySelector('[data-link-state=ready] img')?.naturalWidth>40 && document.querySelector('.hv-code')?.innerText.length===4",25));
        Log.i("TVTest","Real QR loaded with the Core; no credentials or codes recorded");
        inst.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
        assertTrue("QR cancelled",waitFor("document.querySelector('[data-link-state=idle]')",6));
        inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_LEFT);
        assertTrue("Remote can move to email",waitFor("document.activeElement?.type==='email'",6));
        inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_DOWN);
        assertTrue("Remote can move to password",waitFor("document.activeElement?.type==='password'",6));
        assertEquals("true",evaluate("typeof window.HelloViewEvents==='undefined' && !!window.HelloViewTV"));
        Log.i("TVTest","Real Core, guest, native bridge isolation and D-pad login focus passed");
    }

    @Test public void liveEpisode() throws Exception {
        installAddon();
        verifyTitle("series","tt0052442","tt0052442:1:1");
    }

    @Test public void liveMovie() throws Exception {
        installAddon();
        verifyTitle("movie","tt0063350","tt0063350");
    }

    private void installAddon() throws Exception {
        // Never install into an authenticated profile. No API credentials, no fake player events.
        evaluate("""
          (async()=>{
            const manifestUrl='https://helloview.onrender.com/manifest.json';
            const profile=async()=> (await core.getState('ctx')).profile;
            if((await profile()).auth!==null) return;
            const manifest=await (await fetch(manifestUrl,{redirect:'error', credentials:'omit'})).json();
            if(manifest.id!=='com.eugenio.vixsrc')return;
            if(!(await profile()).addons.some(a=>a.transportUrl===manifestUrl))
                await core.dispatch({action:'Ctx',args:{action:'InstallAddon',args:{transportUrl:manifestUrl,manifest,flags:{}}}});
            window.manifestOk=true;
          })().catch(()=>{window.networkUnavailable=true})
        """);
        assertTrue("Live manifest unavailable",waitFor("window.manifestOk || window.networkUnavailable",75)
                && "true".equals(evaluate("window.manifestOk===true")));
        Log.i("TVTest","Addon manifest accepted in disposable guest");
    }

    private void verifyTitle(String type, String id, String video) throws Exception {
        Log.i("TVTest","Opening "+type+" details");
        evaluate("location.hash='#/detail/"+type+"/"+id+"/'+encodeURIComponent('"+video+"')");
        play(type,0);
        SystemClock.sleep(9000);
        if ("movie".equals(type)) verifyRecovery(id,video,position("player",id,video));
        inst.sendKeyDownUpSync(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE);
        SystemClock.sleep(1200);
        long paused = position("player",id,video);
        assertTrue(type+" clock advanced",paused>=5000);
        if ("movie".equals(type)) verifySeek(id,video,paused);
        back();
        long retained = position("meta_details",id,video);
        Log.i("TVTest",type+" paused at "+paused+" ms, Core retained "+retained+" ms after Back");
        assertTrue(type+" position retained",Math.abs(retained-paused)<3500);
        play(type,retained);
        long resumed = position("player",id,video);
        Log.i("TVTest",type+" resumed at "+resumed+" ms on the second opening");
        assertTrue(type+" resume point",resumed>=retained-1500 && resumed<=retained+6000);
        back();
    }

    private void verifySeek(String id,String video,long paused) throws Exception {
        long before=paused;
        for(int key:new int[]{KeyEvent.KEYCODE_DPAD_RIGHT,KeyEvent.KEYCODE_DPAD_LEFT,
                KeyEvent.KEYCODE_L,KeyEvent.KEYCODE_J}){
            inst.runOnMainSync(()->{
                WebView web=(WebView)root.getChildAt(2);
                web.requestFocus();
                for(int action:new int[]{KeyEvent.ACTION_DOWN,KeyEvent.ACTION_UP})
                    web.dispatchKeyEvent(new KeyEvent(action,key));
            });
            SystemClock.sleep(2100);
            long after=position("player",id,video);
            Log.i("TVTest","WebView key "+key+" delta ms "+(after-before));
            before=after;
        }
        inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_RIGHT);
        SystemClock.sleep(2100);
        long forward=position("player",id,video);
        Log.i("TVTest","Remote forward delta ms "+(forward-before));
        assertTrue("Right seeks ten seconds",Math.abs(forward-before-10000)<1100);
        inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_LEFT);
        SystemClock.sleep(2100);
        assertTrue("Left seeks ten seconds",Math.abs(position("player",id,video)-before)<1100);
    }

    // Inject only an HTTP failure in the test APK. Neither the video nor
    // the progress events are simulated. No URL or QR is logged.
    private void verifyRecovery(String id,String video,long offset) throws Exception {
        WebView[] previous={null};
        inst.runOnMainSync(()->{
            WebView web=(WebView)root.getChildAt(2);
            previous[0]=web;
            android.webkit.WebResourceRequest req=new android.webkit.WebResourceRequest(){
                public android.net.Uri getUrl(){return android.net.Uri.parse(web.getUrl());}
                public boolean isForMainFrame(){return true;}
                public boolean isRedirect(){return false;}
                public boolean hasGesture(){return false;}
                public String getMethod(){return "GET";}
                public java.util.Map<String,String> getRequestHeaders(){return java.util.Collections.emptyMap();}
            };
            web.getWebViewClient().onReceivedHttpError(web,req,new android.webkit.WebResourceResponse(
                "text/html","utf-8",410,"Gone",java.util.Collections.emptyMap(),null));
        });
        boolean[] replaced={false};
        for(int i=0;i<30 && !replaced[0];i++){
            SystemClock.sleep(300);
            inst.runOnMainSync(()->{
                if(root.getChildCount()<3 || root.getChildAt(2)==previous[0])return;
                String loaded=((WebView)root.getChildAt(2)).getUrl();
                if(loaded==null)return;
                String start=android.net.Uri.parse(loaded).getQueryParameter("startAt");
                replaced[0]=start!=null && Math.abs(Double.parseDouble(start)*1000-offset)<3000;
            });
        }
        assertTrue("410 replaced the original player at the previous time",replaced[0]);
        Log.i("TVTest","Reopened the same movie at the confirmed offset");
        assertTrue("Provider progressed after 410 without pressing OK",waitFor(
            "Number(document.querySelector('[data-tv-header] span')?.innerText.match(/^00:([0-5][0-9]) /)?.[1])>"+(offset/1000+3),45));
        long recovered=position("player",id,video);
        Log.i("TVTest","Core advanced from "+offset+" to "+recovered+" ms without a second command");
        assertTrue("Core advanced after recovery",recovered>offset);
        Log.i("TVTest","Injected HTTP 410, real provider playback and Core resumed automatically");
    }

    private long position(String model, String id, String video) throws Exception {
        evaluate("window.position=null;core.getState('"+model+"').then(p=>{const s=p.libraryItem;"+
            "if(s?._id==='"+id+"' && s?.state?.video_id==='"+video+"')window.position=s.state.timeOffset})");
        assertTrue("Expected "+video+" position in "+model,waitFor("window.position>1000",8));
        return Math.round(Double.parseDouble(evaluate("window.position")));
    }

    private void back() throws Exception {
        inst.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
        assertTrue("Return to details",waitFor("!location.hash.startsWith('#/player/') && !document.querySelector('[data-tv-header]')",10));
        SystemClock.sleep(1200);
        Log.i("TVTest","Returned to details");
    }

    private void play(String type,long saved) throws Exception {
        String card="Array.from(document.links).find(a=>a.textContent.includes('VixSrc (IT)') && a.hash.startsWith('#/player/'))";
        assertTrue(type+" addon source unavailable",waitFor(card,45));
        Log.i("TVTest",type+" source found");
        assertTrue("Details metadata loaded",waitFor("document.querySelector('[data-tv-actions]')",30));
        if(!waitFor("document.activeElement===("+card+")",10)){
            Log.i("TVTest","Focus diagnostic "+evaluate("[document.activeElement?.tagName,"+
                "document.querySelectorAll('a[data-tv-source]').length,"+
                "document.querySelectorAll('.modal-container').length,("+card+")?.getClientRects().length]"));
            fail("Remote focuses VixSrc");
        }
        if(saved==0 && "movie".equals(type)){
            inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_LEFT);
            assertTrue("Jump directly into film actions",waitFor("document.activeElement?.closest('[data-tv-actions]')",8));
            inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_RIGHT);
            assertTrue("Jump directly back to source",waitFor("document.activeElement===("+card+")",5));
        }
        inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_CENTER);
        if(!waitFor("location.hash.startsWith('#/player/')",10)){
            Log.i("TVTest","After select "+evaluate("[document.activeElement?.tagName,"+
                "document.activeElement?.hasAttribute('data-tv-source'),document.querySelectorAll('.modal-container').length]"));
            fail("OK opened the player route");
        }
        assertTrue("TV player route",waitFor("document.querySelector('[data-tv-header]')",30));
        for(int i=0;i<80;i++){
            boolean[] shown={false};
            inst.runOnMainSync(()->shown[0]=root.getChildCount()>=3 && root.getChildAt(2) instanceof WebView);
            if(shown[0]) break;
            SystemClock.sleep(300);
        }
        inst.runOnMainSync(()->assertTrue("Isolated WebView",root.getChildCount()>=3));
        Log.i("TVTest",type+" routed to isolated WebView");
        SystemClock.sleep(6000);
        if(saved==0 && "movie".equals(type)){
            assertTrue("Bar visible at six seconds",videoTop()>0);
            SystemClock.sleep(5300);
            assertEquals("Bar auto-hidden after ten seconds",0,videoTop());
            inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_UP);
            assertTrue("Up selects the bar",waitFor("document.activeElement?.hasAttribute('data-tv-play')",4));
            assertTrue("Bar opened",videoTop()>0);
            inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_RIGHT);
            assertTrue("Right moves to reload",waitFor("document.activeElement?.hasAttribute('data-tv-reload')",4));
            inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_DOWN);
            SystemClock.sleep(650);
            assertEquals("Down returns to full video",0,videoTop());
            Log.i("TVTest","10s auto-hide, Up, Right, Down and focus jumps passed");
        }
        String elapsed="Number(document.querySelector('[data-tv-header] .hv-counter')?.innerText.match(/^00:([0-5][0-9]) \\//)?.[1])";
        String positive=elapsed+">="+Math.max(2,(saved-1500)/1000);
        inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_CENTER);
        assertTrue(type+" no real playback time after one OK",waitFor(positive,24));
        int first=Integer.parseInt(evaluate(elapsed));
        Log.i("TVTest",type+" player initially reported "+first+" s, saved "+saved+" ms");
        if(saved>0) assertTrue(type+" real player resumed",first*1000L>=saved-2500 && first*1000L<=saved+5000);
        assertTrue(type+" player must keep moving beyond the initial frame",waitFor(elapsed+">="+(first+4),18));
    }
    private int videoTop(){
        int[] top={-1};
        inst.runOnMainSync(()->top[0]=root.getChildAt(2).getTop());
        return top[0];
    }
}
