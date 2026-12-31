package it.helloview.tv;

public final class TvPolicyTest {
    public static void main(String[] args) {
        String origin = "https://vixsrc.to";
        for (String path : new String[]{"/movie/603?lang=it","/tv/42/2/3?lang=it&startAt=364.000","/tv/tt1234567/0/1"}) {
            if (!TvPolicy.allowed(origin + path)) throw new AssertionError(path);
        }
        for (String path : new String[]{"", "/login", "/movie/1/../2", "/tv/42/1/0", "/movie/1#",
                "/movie/1?next=x", "/movie/1?startAt=2&startAt=3","/movie/1?lang=it%26next=1",
                "/movie/1?startAt=NaN","/tv/42/2/3?startAt=172801","/tv/42/2/3/other","/movie/%31",
                ".other.invalid/movie/1","@example.org/movie/1",":443/movie/1"}) {
            if (TvPolicy.allowed(origin + path)) throw new AssertionError(path);
        }
        if (TvPolicy.allowed("http://vixsrc.to/movie/603")) throw new AssertionError("cleartext");
        TvPolicy.StartCheck check=new TvPolicy.StartCheck();
        check.arm(455);
        check.observe("pause",455);
        if(!check.needsPlay() || check.needsPlay()) throw new AssertionError("Sony stalled after first second");
        check.arm(455);
        check.observe("timeupdate",456);
        check.observe("timeupdate",457);
        if(check.needsPlay()) throw new AssertionError("do not toggle running video");
        check.arm(455);
        check.cancel();
        check.observe("pause",455);
        if(check.needsPlay()) throw new AssertionError("user pause must win");
        check.arm(455);
        check.observe("seeked",600);
        if(check.needsPlay()) throw new AssertionError("user seek must win");
        if (TvPolicy.playing("timeupdate",13,13) || TvPolicy.playing("seeked",13,13) ||
            TvPolicy.playing("timeupdate",0,13) || !TvPolicy.playing("play",13,13) ||
            !TvPolicy.playing("timeupdate",14,13)) throw new AssertionError("static resume is not playback");
        if (!TvPolicy.sameVideo(origin+"/tv/42/2/3?lang=it",origin+"/tv/42/2/3?lang=it&startAt=99.300") ||
            TvPolicy.sameVideo(origin+"/tv/42/2/3",origin+"/tv/42/2/4") ||
            TvPolicy.sameVideo(origin+"/movie/2","https://unrelated.invalid/movie/2") ||
            !"left".equals(TvPolicy.direction(21)) || TvPolicy.direction(23)!=null) throw new AssertionError("recovery");
        if (TvPolicy.key(23,false,false) != TvPolicy.Action.SELECT ||
                TvPolicy.key(23,true,false) != TvPolicy.Action.CLICK ||
                TvPolicy.key(4,true,true) != TvPolicy.Action.CANCEL_POINTER ||
                TvPolicy.key(4,true,false) != TvPolicy.Action.BACK ||
                TvPolicy.key(85,true,false) != TvPolicy.Action.PLAY_PAUSE ||
                TvPolicy.key(24,true,false) != TvPolicy.Action.SYSTEM) throw new AssertionError("remote");
        System.out.println("TV origin, resume, remote and navigation policy OK");
    }
}
