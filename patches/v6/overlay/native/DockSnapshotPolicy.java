package run.openbot.mobile.termux.overlay;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/** Pure data policy; no Android permissions, platform dependencies, network, or persisted data. */
public final class DockSnapshotPolicy {
    public static final long STALE_MS = 30_000L;
    public static final int MAX_AGENTS = 6, MAX_GROUPS = 6;
    private DockSnapshotPolicy() {}

    /** Explicit numeric IPv4 loopback origin only, with an explicit port. */
    public static boolean validEndpoint(String endpoint) {
        if(endpoint==null || !endpoint.matches("http://127\\.0\\.0\\.1:[1-9][0-9]{0,4}"))return false;
        try {int port=Integer.parseInt(endpoint.substring(endpoint.lastIndexOf(':')+1));return port>0&&port<=65535&&port!=80;}
        catch(NumberFormatException e){return false;}
    }
    /** Restricted RFC 6750 token68 characters; excludes line breaks and headers. */
    public static boolean validToken(String value) {
        return value!=null&&value.length()>=16&&value.length()<=4096&&value.matches("[A-Za-z0-9._~+/-]+={0,2}");
    }
    public static String statusUrl(String endpoint,boolean showNames) {
        if(!validEndpoint(endpoint))throw new IllegalArgumentException("Invalid loopback endpoint");
        return endpoint+"/api/dock/status"+(showNames?"?names=1":"");
    }
    public static String state(String input) {
        if (input == null) return "stale";
        switch (input.toLowerCase(Locale.ROOT)) {
            case "waiting": case "responding": case "working": case "idle": case "completed":
            case "failed": case "stopped": case "limited": case "background": case "stale":
                return input.toLowerCase(Locale.ROOT);
            default: return "stale";
        }
    }
    public static boolean moving(String state) {
        return "working".equals(state) || "responding".equals(state) || "background".equals(state);
    }
    /** Bounded first-line display names only. Never accept a full chat body or obvious credential/path. */
    public static String safeLabel(String value) {
        if (value == null) return "";
        String clean=value.replaceAll("[\\p{Cc}\\p{Cf}]", " ").replaceAll("\\s+", " ").trim();
        String lower=clean.toLowerCase(Locale.ROOT);
        if (lower.matches(".*(?:https?://|file:|/data/|/storage/|/sdcard/|bearer\\s|github_pat_|ghp_|sk-proj-|api[_ -]?key|password\\s*[:=]|token\\s*[:=]).*")) return "";
        if (clean.codePointCount(0, clean.length())>40)
            clean=clean.substring(0,clean.offsetByCodePoints(0,40));
        return clean;
    }
    public static final class Row {
        public final String label;
        public final String phase;
        public final Integer contextPercent;
        public final int unread;
        public Row(String label,String phase,Double contextPercent,Double unread) {
            this.label=safeLabel(label);
            this.phase=state(phase);
            this.contextPercent=contextPercent!=null && Double.isFinite(contextPercent) && contextPercent>=0 && contextPercent<=100
                ? (int)Math.round(contextPercent) : null;
            this.unread=unread!=null && Double.isFinite(unread) && unread>0
                ? (int)Math.min(99,Math.floor(unread)):0;
        }
    }
    public static final class Snapshot {
        public final boolean connected;
        public final long observedElapsed;
        public final List<Row> agents, groups;
        public Snapshot(boolean connected,long observedWall,long nowWall,long nowElapsed,List<Row> agents,List<Row> groups) {
            boolean valid=observedWall>0 && observedWall<=nowWall+5_000L;
            long age=valid?Math.max(0,nowWall-observedWall):Long.MAX_VALUE;
            this.connected=connected && valid && age<=STALE_MS;
            this.observedElapsed=this.connected?nowElapsed-age:Long.MIN_VALUE;
            this.agents=Collections.unmodifiableList(new ArrayList<>(agents.subList(0,Math.min(agents.size(),MAX_AGENTS))));
            this.groups=Collections.unmodifiableList(new ArrayList<>(groups.subList(0,Math.min(groups.size(),MAX_GROUPS))));
        }
        public boolean fresh(long nowElapsed) {
            return connected && nowElapsed>=observedElapsed && nowElapsed-observedElapsed<=STALE_MS;
        }
        public String phase(Row row,long nowElapsed) { return fresh(nowElapsed)?row.phase:"stale"; }
        public String aggregate(long nowElapsed) {
            if(!fresh(nowElapsed))return "stale";
            List<Row> rows=new ArrayList<>(agents);
            rows.addAll(groups);
            for(Row row:rows)if(moving(row.phase))return "working";
            // Preserve the most notable real state in collapsed presentation, not synthetic idle.
            for(String candidate:new String[]{"limited","failed","waiting","stopped","completed","idle"})
                for(Row row:rows)if(candidate.equals(row.phase))return candidate;
            return "stale"; // Never invent idle if every phase is unknown.
        }
        public String label(Row row,String kind,int index,boolean showNames,long nowElapsed) {
            if(showNames && fresh(nowElapsed) && !row.label.isEmpty())return row.label;
            return kind+" "+(index+1);
        }
    }
}
