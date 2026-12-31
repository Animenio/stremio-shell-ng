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
        inst.sendKeyDownUpSync(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE);
        SystemClock.sleep(1200);
        long paused = position("player",id,video);
        assertTrue(type+" clock advanced",paused>=5000);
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
        evaluate("("+card+").click()");
        assertTrue("TV player route",waitFor("document.querySelector('[data-tv-header]')",30));
        for(int i=0;i<80;i++){
            boolean[] shown={false};
            inst.runOnMainSync(()->shown[0]=root.getChildCount()>=4 && root.getChildAt(2) instanceof WebView);
            if(shown[0]) break;
            SystemClock.sleep(300);
        }
        inst.runOnMainSync(()->assertTrue("Isolated WebView",root.getChildCount()>=4));
        Log.i("TVTest",type+" routed to isolated WebView");
        SystemClock.sleep(6000);
        String elapsed="Number(document.querySelector('[data-tv-header] span')?.innerText.match(/^00:([0-5][0-9]) \\//)?.[1])";
        String positive=elapsed+">="+Math.max(2,(saved-1500)/1000);
        for(int n=0;n<2;n++) {
            inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_CENTER);
            if(waitFor(positive,8)) break;
        }
        assertTrue(type+" no real playback time observed",waitFor(positive,5));
        int first=Integer.parseInt(evaluate(elapsed));
        Log.i("TVTest",type+" player initially reported "+first+" s, saved "+saved+" ms");
        if(saved>0) assertTrue(type+" real player resumed",first*1000L>=saved-2500 && first*1000L<=saved+5000);
        assertTrue(type+" player time must increase",waitFor(elapsed+">"+first,10));
    }
}
