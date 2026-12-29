package run.openbot.mobile.termux.overlay

import android.os.SystemClock
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URL
import org.json.JSONArray
import org.json.JSONObject

/** Owner-authorized, fixed local read route only. Secret is never persisted, logged or placed in an Intent. */
internal class DockSource(endpoint: String, private val credential: String, private val showNames: Boolean) {
    private val url = URL(DockSnapshotPolicy.statusUrl(endpoint,showNames))
    sealed class Result {
        class Ready(val snapshot: DockSnapshotPolicy.Snapshot, val webSnapshot: String) : Result()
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
                404,405,501->return Result.Unsupported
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
            return Result.Ready(snapshot,web)
        }catch(_:Exception){
            return Result.Stale // never print exception, URL, request headers, bodies or credentials
        }finally{conn?.disconnect()}
    }
}
