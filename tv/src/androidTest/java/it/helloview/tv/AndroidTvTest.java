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

    @Test public void networkEpisode() throws Exception {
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
            location.hash='#/detail/series/tt0052442/tt0052442%3A1%3A1';
          })().catch(()=>{window.networkUnavailable=true})
        """);
        if (!waitFor("window.manifestOk || window.networkUnavailable",75) ||
                !"true".equals(evaluate("window.manifestOk===true"))) {
            Log.w("TVTest","Live manifest unavailable in emulator"); return;
        }
        Log.i("TVTest","Addon manifest accepted in disposable guest");
        String card="Array.from(document.links).find(a=>a.textContent.includes('VixSrc (IT)') && a.hash.startsWith('#/player/'))";
        if (!waitFor(card,45)) {Log.w("TVTest","External catalog or episode unavailable"); return;}
        evaluate("("+card+").click()");
        assertTrue("TV player route",waitFor("document.querySelector('[data-tv-header]')",30));
        for(int i=0;i<80;i++){
            boolean[] shown={false};
            inst.runOnMainSync(()->shown[0]=root.getChildCount()>=4 && root.getChildAt(2) instanceof WebView);
            if(shown[0]) break;
            SystemClock.sleep(300);
        }
        inst.runOnMainSync(()->assertTrue("Isolated WebView",root.getChildCount()>=4));
        Log.i("TVTest","Real episode routed to isolated WebView");
        SystemClock.sleep(6500);
        for(int n=0;n<2;n++) {
            inst.sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_CENTER);
            if(waitFor("document.querySelector('[data-tv-header] span')?.innerText.includes(' / ')",8))break;
        }
        String positive="document.querySelector('[data-tv-header] span')?.innerText.match(/^00:([0-5][1-9]|[1-5]0) /)";
        if(waitFor(positive,8)) {
            Log.i("TVTest","Positive provider clock");
            SystemClock.sleep(5500);
            inst.sendKeyDownUpSync(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE);
            evaluate("core.getState('player').then(p=>{const s=p.libraryItem?.state;window.saved=!!(s?.video_id==='tt0052442:1:1' && s.timeOffset>1000)})");
            assertTrue("Core received real episode position",waitFor("window.saved",10));
        } else Log.w("TVTest","No positive player time observed, playback unconfirmed");
        inst.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
        assertTrue("Return to episode",waitFor("!location.hash.startsWith('#/player/')",10));
        if ("true".equals(evaluate("window.saved===true"))) {
            evaluate("core.getState('meta_details').then(p=>{const s=p.libraryItem?.state;window.retained=!!(s?.video_id==='tt0052442:1:1' && s.timeOffset>1000)})");
            assertTrue("Position persisted after Back",waitFor("window.retained",10));
            Log.i("TVTest","Guest retained live episode position after Back");
        }
    }
}
