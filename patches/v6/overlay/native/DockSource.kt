package run.openbot.mobile.termux.overlay

import android.os.SystemClock
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject

/** Owner-authorized, fixed local read route only. Secret is never persisted, logged or placed in an Intent. */
internal class DockSource(private val endpoint: String, private val credential: String, private val showNames: Boolean) {
    private val url = URL(DockSnapshotPolicy.statusUrl(endpoint,showNames))
    sealed class Result {
        class Ready(val snapshot: DockSnapshotPolicy.Snapshot, val webSnapshot: String, val legacy:Boolean=false) : Result()
        object Stale : Result()
        object Denied : Result()
        object Unsupported : Result()
    }
    override fun toString() = "DockSource(redacted)"
    private fun string(row:JSONObject,key:String):String?=row.opt(key) as? String
    private fun number(row:JSONObject,key:String):Double?=(row.opt(key)as? Number)?.toDouble()?.takeIf{it.isFinite()}
    private fun rows(array:JSONArray?, limit:Int, group:Boolean):List<DockSnapshotPolicy.Row> {
        if(array==null)return emptyList()
        return (0 until minOf(array.length(),limit)).mapNotNull{i->
            val row=array.optJSONObject(i)?:return@mapNotNull null
            DockSnapshotPolicy.Row(string(row,"label"),string(row,"state"),
                if(group)null else number(row,"contextPercent"),if(group)number(row,"unread")else null)
        }
    }
    private val wsClient=OkHttpClient.Builder().proxy(Proxy.NO_PROXY).followRedirects(false).followSslRedirects(false)
        .connectTimeout(3,TimeUnit.SECONDS).readTimeout(3,TimeUnit.SECONDS).build()
    private fun opaque(kind:String,id:String):String {
        val bytes=MessageDigest.getInstance("SHA-256").digest((kind+":"+id).toByteArray(Charsets.UTF_8))
        return kind+"-"+bytes.take(12).joinToString(""){ b->"%02x".format(b.toInt() and 255) }
    }
    private fun legacyGet(path:String):Any? {
        if(path!="/api/agents"&&path!="/v1/channels")return null
        var conn:HttpURLConnection?=null
        try{
            conn=URL(endpoint+path).openConnection(Proxy.NO_PROXY) as HttpURLConnection
            conn.instanceFollowRedirects=false;conn.requestMethod="GET";conn.connectTimeout=3000;conn.readTimeout=3000
            conn.setRequestProperty("Authorization","Bearer "+credential)
            conn.setRequestProperty("Accept","application/json");conn.setRequestProperty("Accept-Encoding","identity")
            conn.setRequestProperty("OpenBot-Protocol-Version","1");conn.setRequestProperty("OpenBot-Capabilities","channel-chats-v1")
            if(conn.responseCode!=200||conn.contentLength>524288)return null
            if(conn.contentType?.substringBefore(';')?.trim()?.equals("application/json",true)!=true)return null
            val out=ByteArrayOutputStream()
            conn.inputStream.use{stream->val buffer=ByteArray(4096);while(true){val count=stream.read(buffer);if(count<0)break;if(out.size()+count>524288)return null;out.write(buffer,0,count)}}
            val raw=out.toString("UTF-8")
            return if(path=="/api/agents")JSONObject(raw)else JSONArray(raw)
        }catch(_:Exception){return null}finally{conn?.disconnect()}
    }
    // Older V3 backend exposes a real initial runtime snapshot on its authenticated loopback
    // WebSocket. Read only this event and never pass preview/chat/credential fields to WebView.
    private fun legacyRuntime():JSONObject? {
        if(!credential.matches(Regex("[A-Za-z0-9._~-]{16,4096}")))return null
        val value=AtomicReference<JSONObject?>(null);val done=CountDownLatch(1)
        var socket:WebSocket?=null
        try{
            val req=Request.Builder().url(endpoint.replaceFirst("http:","ws:")+"/api/events")
                .header("Sec-WebSocket-Protocol","bearer."+credential).build()
            socket=wsClient.newWebSocket(req,object:WebSocketListener(){
                override fun onMessage(webSocket:WebSocket,text:String){
                    if(text.length>1_048_576){done.countDown();return}
                    try{val event=JSONObject(text);if(event.optString("type")=="runtime-snapshot"){
                        val snapshot=event.optJSONObject("snapshot")
                        if(snapshot?.optJSONArray("agents")!=null){value.set(snapshot);done.countDown()}
                    }}catch(_:Exception){}
                }
                override fun onFailure(webSocket:WebSocket,t:Throwable,response:Response?){done.countDown()}
                override fun onClosed(webSocket:WebSocket,code:Int,reason:String){done.countDown()}
            })
            done.await(2800,TimeUnit.MILLISECONDS)
            return value.get()
        }catch(_:Exception){return null}finally{socket?.cancel()}
    }
    private fun legacyRead():Result {
        val runtime=legacyRuntime()
        val roster=runtime?.optJSONArray("agents")?:(legacyGet("/api/agents") as? JSONObject)?.optJSONArray("agents")?:return Result.Stale
        fun ids(key:String):Set<String>{
            val rows=runtime?.optJSONArray(key)?:return emptySet()
            return (0 until minOf(rows.length(),512)).mapNotNull { i->rows.optJSONObject(i)?.let{string(it,"agentId")} }.toSet()
        }
        val working=ids("activeTurns")+ids("subagentTurns")
        val waiting=ids("pendingPrompts")+ids("pendingApprovals")+ids("pendingBrowserTakeovers")
        val limited=ids("usageLimits");val failed=ids("failedTurns")
        val agents=JSONArray()
        val agentIds=mutableMapOf<String,String>()
        for(i in 0 until minOf(roster.length(),DockSnapshotPolicy.MAX_AGENTS)){
            val row=roster.optJSONObject(i)?:continue;val id=string(row,"id")?:continue
            val alias=opaque("agent",id);agentIds[id]=alias
            val phase=when(id){in waiting->"waiting";in limited->"limited";in working->"working";in failed->"failed";else->if(runtime?.optBoolean("attentionComplete")==true)"idle" else "stale"}
            agents.put(JSONObject().put("id",alias).put("label",if(showNames)DockSnapshotPolicy.safeLabel(string(row,"name")) else "Agent "+(i+1))
                .put("state",phase).put("avatarSeed",string(row,"avatarSeed")?:alias).put("avatarHue",row.opt("avatarHue")?:JSONObject.NULL))
        }
        val groups=JSONArray();val channels=legacyGet("/v1/channels") as? JSONArray
        if(channels!=null)for(i in 0 until minOf(channels.length(),DockSnapshotPolicy.MAX_GROUPS)){
            val row=channels.optJSONObject(i)?:continue;if(row.optBoolean("archived",false))continue;val id=string(row,"id")?:continue
            val members=JSONArray();val raw=row.optJSONArray("members")
            if(raw!=null)for(j in 0 until minOf(raw.length(),20)){val member=raw.optJSONObject(j)?.let{string(it,"agentId")};member?.let{agentIds[it]}?.let{members.put(it)}}
            groups.put(JSONObject().put("id",opaque("channel",id)).put("label",if(showNames)DockSnapshotPolicy.safeLabel(string(row,"name"))else "Group "+(i+1))
                .put("state",if(row.optInt("activeTasks",0)>0)"working"else "stale").put("unread",row.optInt("unreadCount",0)).put("memberAgentIds",members))
        }
        return project(JSONObject().put("connected",true).put("observedAtMs",System.currentTimeMillis()).put("agents",agents).put("groups",groups),true)
    }
    fun read():Result {
        var conn:HttpURLConnection?=null
        try {
            // Force direct numeric loopback even if the device has an HTTP proxy configured.
            val request=url.openConnection(Proxy.NO_PROXY) as HttpURLConnection
            conn=request
            request.instanceFollowRedirects=false
            request.requestMethod="GET"
            request.connectTimeout=3000
            request.readTimeout=3000
            request.useCaches=false
            request.setRequestProperty("Authorization","Bearer "+credential)
            request.setRequestProperty("Accept","application/json")
            request.setRequestProperty("Accept-Encoding","identity")
            when(request.responseCode) {
                401,403->return Result.Denied
                404,405,501->{request.disconnect();return legacyRead()}
                200->Unit
                else->return Result.Stale // includes redirects: never follow them.
            }
            val type=request.contentType?.substringBefore(';')?.trim()
            if(type?.equals("application/json",ignoreCase=true)!=true)return Result.Stale
            val encoding=request.contentEncoding
            if(encoding!=null&&!encoding.equals("identity",ignoreCase=true))return Result.Stale
            val length=request.contentLength
            if(length>65536)return Result.Stale
            val bytes=ByteArrayOutputStream()
            val deadline=SystemClock.elapsedRealtime()+5000L
            request.inputStream.use{stream->
                val buffer=ByteArray(2048)
                while(true){
                    if(SystemClock.elapsedRealtime()>deadline)return Result.Stale
                    val count=stream.read(buffer)
                    if(count<0)break
                    if(bytes.size()+count>65536)return Result.Stale
                    bytes.write(buffer,0,count)
                }
            }
            val value=JSONObject(bytes.toString("UTF-8"))
            return project(value,false)
        }catch(_:Exception){
            return Result.Stale // never print exception, URL, request headers, bodies or credentials
        }finally{conn?.disconnect()}
    }
    private fun project(value:JSONObject,legacy:Boolean):Result {
            // Wrong schema or disconnection never produces a fresh badge.
            if(value.opt("connected") !is Boolean || value.opt("observedAtMs") !is Number
                || value.optJSONArray("agents")==null||value.optJSONArray("groups")==null)return Result.Stale
            val snapshot=DockSnapshotPolicy.Snapshot(
                value.opt("connected")==true, number(value,"observedAtMs")?.toLong()?:0L,
                System.currentTimeMillis(),SystemClock.elapsedRealtime(),
                rows(value.optJSONArray("agents"),DockSnapshotPolicy.MAX_AGENTS,false),
                rows(value.optJSONArray("groups"),DockSnapshotPolicy.MAX_GROUPS,true))
            if(!snapshot.fresh(SystemClock.elapsedRealtime()))return Result.Stale
            // The bundled upstream AgentDock receives only this sanitized projection, not raw response or auth.
            val agentRows=JSONArray();val groupRows=JSONArray();val ids=mutableSetOf<String>()
            val rawAgents=value.optJSONArray("agents")
            snapshot.agents.forEachIndexed { index,row ->
                val raw=rawAgents?.optJSONObject(index)?:JSONObject()
                val id=string(raw,"id")?.takeIf{it.matches(Regex("agent-[a-f0-9]{24}"))}?:"agent-local-"+index
                ids.add(id)
                val seed=string(raw,"avatarSeed")?.takeIf{it.matches(Regex("[A-Za-z0-9_.:-]{1,100}"))}?:id
                val hue=number(raw,"avatarHue")?.toInt()?.takeIf{it in setOf(0,30,55,100,150,185,215,245,280,320)}
                agentRows.put(JSONObject().put("id",id).put("name",snapshot.label(row,"Agent",index,showNames,SystemClock.elapsedRealtime()))
                    .put("state",row.phase).put("avatarSeed",seed).put("avatarHue",hue?:JSONObject.NULL))
            }
            val rawGroups=value.optJSONArray("groups")
            snapshot.groups.forEachIndexed { index,row ->
                val raw=rawGroups?.optJSONObject(index)?:JSONObject()
                val id=string(raw,"id")?.takeIf{it.matches(Regex("channel-[a-f0-9]{24}"))}?:"channel-local-"+index
                val members=JSONArray();val rawMembers=raw.optJSONArray("memberAgentIds")
                if(rawMembers!=null) for(i in 0 until minOf(rawMembers.length(),20)) {
                    val member=rawMembers.opt(i) as? String
                    if(member!=null&&member in ids)members.put(member)
                }
                groupRows.put(JSONObject().put("id",id).put("name",snapshot.label(row,"Group",index,showNames,SystemClock.elapsedRealtime()))
                    .put("state",row.phase).put("unread",row.unread).put("memberAgentIds",members))
            }
            val web=JSONObject().put("connected",true).put("observedAtMs",number(value,"observedAtMs")?.toLong()?:0L)
                .put("agents",agentRows).put("channels",groupRows).put("side","right").put("mode","overlay").toString()
            return Result.Ready(snapshot,web,legacy)

    }
}
