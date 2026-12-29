import run.openbot.mobile.termux.overlay.DockSnapshotPolicy;
import java.util.List;
public class DockSnapshotPolicyTest {
    static void check(boolean condition,String msg){if(!condition)throw new AssertionError(msg);}
    public static void main(String[] args){
        var working=new DockSnapshotPolicy.Row("Group A","working",72.4,101.0);
        var malformed=new DockSnapshotPolicy.Row("private token=abc","not-status",Double.NaN,Double.POSITIVE_INFINITY);
        check(working.contextPercent==72&&working.unread==99,"valid bounded metrics");
        check(malformed.label.isEmpty()&&malformed.phase.equals("stale")&&malformed.contextPercent==null&&malformed.unread==0,"sanitize malformed");
        var current=new DockSnapshotPolicy.Snapshot(true,100000,101000,20000,List.of(working),List.of(malformed));
        check(current.fresh(20000)&&current.aggregate(20000).equals("working"),"fresh status");
        check(current.label(working,"Agent",0,false,20000).equals("Agent 1"),"privacy alias default");
        check(current.label(working,"Agent",0,true,20000).equals("Group A"),"opt-in label");
        check(!current.fresh(49001)&&current.aggregate(49001).equals("stale"),"monotonic expiry");
        check(current.label(working,"Agent",0,true,49001).equals("Agent 1"),"stale alias");
        var expired=new DockSnapshotPolicy.Snapshot(true,10000,100000,20000,List.of(working),List.of());
        check(!expired.fresh(20000),"old snapshot not stamped anew");
        var future=new DockSnapshotPolicy.Snapshot(true,106000,100000,20000,List.of(working),List.of());
        check(!future.fresh(20000),"future observation rejected");
        var disconnected=new DockSnapshotPolicy.Snapshot(false,100000,100000,20000,List.of(working),List.of());
        check(!disconnected.fresh(20000),"disconnect immediately stale");
        var unknown=new DockSnapshotPolicy.Snapshot(true,100000,100000,20000,List.of(malformed),List.of());
        check(unknown.aggregate(20000).equals("stale"),"unknown not idle");
        check(DockSnapshotPolicy.safeLabel("a".repeat(80)).length()==40,"label bounded");
        check(DockSnapshotPolicy.safeLabel("/storage/emulated/0/secret").isEmpty(),"path redacted");
        check(DockSnapshotPolicy.safeLabel("🤖".repeat(45)).codePointCount(0,DockSnapshotPolicy.safeLabel("🤖".repeat(45)).length())==40,"no surrogate clipping");
        for(String value: List.of("http://localhost:8787","http://127.0.0.1:8787/path","http://127.0.0.1:8787@foo","https://127.0.0.1:8787","http://127.0.0.1:8787?x=1","http://127.0.0.1:65536","http://127.0.0.1:80"))
            check(!DockSnapshotPolicy.validEndpoint(value),"origin rejected");
        check(DockSnapshotPolicy.validEndpoint("http://127.0.0.1:8787"),"literal loopback");
        check(DockSnapshotPolicy.statusUrl("http://127.0.0.1:8787",true).endsWith("/api/dock/status?names=1"),"explicit names ");
        check(DockSnapshotPolicy.statusUrl("http://127.0.0.1:8787",false).endsWith("/api/dock/status"),"aliases ");
        check(!DockSnapshotPolicy.validToken("foo\r\nAuthorization: bad"),"header injection blocked");
        check(DockSnapshotPolicy.validToken("fixture123456789012345678901234"),"fixture token accepted");
        System.out.println("PASS: snapshot freshness/privacy/phase/metrics/origin/token policy");
    }
}
