// SPDX-License-Identifier: GPL-2.0-only
package it.helloview.tv;

import java.net.URI;
import java.util.HashSet;
import java.util.Set;

final class TvPolicy {
    static final String PROVIDER = "https://vixsrc.to";
    static final String UI = "https://appassets.androidplatform.net";
    private static final String ID = "(?:tt[0-9]{7,16}|[1-9][0-9]{0,15})";

    static boolean allowed(String value) {
        if (value == null || value.length() > 4096 || !value.startsWith(PROVIDER + "/")) return false;
        try {
            URI uri = URI.create(value);
            String path = uri.getRawPath();
            if (uri.getRawFragment() != null || !(path.matches("/movie/" + ID + "/?") ||
                    path.matches("/tv/" + ID + "/(?:0|[1-9][0-9]{0,5})/[1-9][0-9]{0,5}/?"))) return false;
            String query = uri.getRawQuery();
            if (query == null) return true;
            Set<String> seen = new HashSet<>();
            for (String part : query.split("&",-1)) {
                String[] pair = part.split("=",-1);
                if (pair.length != 2 || !seen.add(pair[0])) return false;
                String v = pair[1];
                switch (pair[0]) {
                    case "lang": if (!v.matches("[a-z]{2}(?:-[A-Z]{2})?")) return false; break;
                    case "autoplay": if (!v.matches("true|false")) return false; break;
                    case "primaryColor": case "secondaryColor":
                        if (!v.matches("[0-9a-fA-F]{6}")) return false;
                        break;
                    case "startAt":
                        if (!v.matches("(?:0|[1-9][0-9]{0,5})(?:[.][0-9]{1,3})?") ||
                                Double.parseDouble(v) > 172800) return false;
                        break;
                    default: return false;
                }
            }
            return true;
        } catch (IllegalArgumentException ex) { return false; }
    }

    enum Action { BACK, SELECT, CLICK, PLAY_PAUSE, CANCEL_POINTER, TOGGLE_POINTER, HEADER, SYSTEM }

    static String direction(int key) {
        switch(key) {
            case 19: return "up";
            case 20: return "down";
            case 21: return "left";
            case 22: return "right";
            default: return null;
        }
    }

    static boolean sameVideo(String from, String to) {
        return allowed(from) && allowed(to) && URI.create(from).getRawPath().equals(URI.create(to).getRawPath());
    }

    // Applying startAt can emit a static timeupdate before the first play.
    static boolean playing(String kind, double time, double startAt) {
        return "play".equals(kind) || ("timeupdate".equals(kind) && time>startAt+0.25);
    }

    // A cold Sony WebView can display just one frame, then stop after the
    // initial gesture. Allow one follow-up only for that startup window.
    static final class StartCheck {
        private boolean armed;
        private double first;
        void arm(double time){ first=time; armed=true; }
        void cancel(){ armed=false; }
        void observe(String kind, double time){
            if ("ended".equals(kind) || time>first+1.25 ||
                ("seeked".equals(kind) && Math.abs(time-first)>1.25)) cancel();
        }
        boolean needsPlay(){
            boolean result=armed;
            cancel();
            return result;
        }
    }

    // Android keycodes are constants. Keep decisions free of the Android runtime for JVM tests.
    static Action key(int key, boolean playing, boolean pointer) {
        switch (key) {
            case 4: return pointer ? Action.CANCEL_POINTER : Action.BACK;
            case 23: case 66: return playing ? Action.CLICK : Action.SELECT;
            case 85: return playing ? Action.PLAY_PAUSE : Action.SYSTEM;
            case 82: return playing ? Action.TOGGLE_POINTER : Action.SYSTEM;
            case 19: return playing && !pointer ? Action.HEADER : Action.SYSTEM;
            default: return Action.SYSTEM;
        }
    }
}
