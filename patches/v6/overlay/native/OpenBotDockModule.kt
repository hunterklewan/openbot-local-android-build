package run.openbot.mobile.termux.overlay

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.common.LifecycleState

class OpenBotDockModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context), LifecycleEventListener {
    init { context.addLifecycleEventListener(this) }
    override fun onHostResume() { DockState.appForeground=true }
    override fun onHostPause() { DockState.appForeground=false }
    override fun onHostDestroy() { DockState.appForeground=false }

    /** JS AppState is a supplement; native lifecycle callbacks also update visibility if JS suspends. */
    @ReactMethod
    fun setAppForeground(foreground:Boolean,promise:Promise) {
        DockState.appForeground=foreground
        promise.resolve(true)
    }
    override fun getName() = "OpenBotDock"
    private fun supported() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
    private fun permitted() = supported() && Settings.canDrawOverlays(context)
    private fun foreground() = context.currentActivity?.takeIf { !it.isFinishing && !it.isDestroyed
        && context.lifecycleState == LifecycleState.RESUMED }

    @ReactMethod
    fun getState(promise: Promise) {
        promise.resolve(Arguments.createMap().apply {
            putBoolean("supported", supported())
            putBoolean("permissionGranted", permitted())
            putBoolean("running", DockState.running && permitted())
            putBoolean("visible", DockState.visible && permitted())
            putBoolean("enabled", DockState.enabled && permitted())
            putString("sourceStatus", DockState.sourceStatus)
            putBoolean("appForeground",DockState.appForeground)
        })
    }

    /** Launches OS settings only; returning from settings does not enable the dock. */
    @ReactMethod
    fun requestPermission(promise: Promise) {
        if (!supported()) { promise.resolve(false); return }
        val activity = foreground() ?: run { promise.resolve(false); return }
        activity.runOnUiThread {
            try {
                activity.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:${context.packageName}")))
                promise.resolve(true)
            } catch (_: Exception) { promise.resolve(false) }
        }
    }

    /** Called only from an explicit foreground user action (never on app launch or permission result). */
    @ReactMethod
    fun enable(showNames: Boolean, promise: Promise) = startDock(showNames,null,promise)

    /** An explicit foreground user action may give the service the current local backend credential.
     *  The credential remains in native memory only. Never resolve it back to JavaScript. */
    @ReactMethod
    fun enableWithSource(showNames: Boolean, endpoint: String, token: String, promise: Promise) {
        if(!DockSnapshotPolicy.validEndpoint(endpoint)||!DockSnapshotPolicy.validToken(token)) {
            promise.resolve(false); return
        }
        startDock(showNames,DockSource(endpoint,token,showNames),promise)
    }

    private fun startDock(showNames: Boolean, source: DockSource?, promise: Promise) {
        val activity = foreground()
        if (!permitted() || activity == null) { promise.resolve(false); return }
        activity.runOnUiThread {
            if (!permitted() || foreground()==null) { promise.resolve(false); return@runOnUiThread }
            try {
                DockState.enabled = true
                DockState.appForeground = true
                DockState.showNames = showNames
                DockState.snapshot = null
                DockState.webSnapshot = null
                DockState.source = source
                DockState.sourceStatus = if(source==null)"push" else "polling"
                activity.startForegroundService(Intent(context, OpenBotDockService::class.java)
                    .setAction(OpenBotDockService.ACTION_START))
                promise.resolve(true) // start requested; use getState for actual running state.
            } catch (_: Exception) { DockState.reset(); promise.resolve(false) }
        }
    }

    @ReactMethod
    fun disable(promise: Promise) {
        try {
            DockState.reset()
            context.stopService(Intent(context, OpenBotDockService::class.java))
            promise.resolve(true)
        } catch (_: Exception) { promise.resolve(false) }
    }

    private fun ReadableMap.string(key: String): String? =
        if (hasKey(key) && getType(key)==ReadableType.String) getString(key) else null
    private fun ReadableMap.number(key: String): Double? =
        if (hasKey(key) && getType(key)==ReadableType.Number) getDouble(key).takeIf { it.isFinite() } else null
    private fun ReadableMap.boolean(key: String): Boolean =
        hasKey(key) && getType(key)==ReadableType.Boolean && getBoolean(key)
    private fun ReadableMap.array(key: String): ReadableArray? =
        if (hasKey(key) && getType(key)==ReadableType.Array) getArray(key) else null
    private fun rows(arr: ReadableArray?, max: Int, group: Boolean): List<DockSnapshotPolicy.Row> {
        if (arr==null) return emptyList()
        return (0 until minOf(arr.size(),max)).mapNotNull { i ->
            if(arr.getType(i)!=ReadableType.Map) return@mapNotNull null
            val row=arr.getMap(i)?:return@mapNotNull null
            DockSnapshotPolicy.Row(row.string("label"),row.string("state"),
                if(group)null else row.number("contextPercent"), if(group)row.number("unread")else null)
        }
    }

    /** Deliberately narrow projection: no IDs, provider names/credentials, messages, paths or arbitrary JSON. */
    @ReactMethod
    fun updateSnapshot(value: ReadableMap, promise: Promise) {
        if (!DockState.enabled || !permitted() || DockState.source!=null || DockState.sourceStatus=="auth") { promise.resolve(false); return }
        try {
            val snapshot=DockSnapshotPolicy.Snapshot(value.boolean("connected"),
                value.number("observedAtMs")?.toLong()?:0L,
                System.currentTimeMillis(), SystemClock.elapsedRealtime(),
                rows(value.array("agents"),DockSnapshotPolicy.MAX_AGENTS,false),
                rows(value.array("groups"),DockSnapshotPolicy.MAX_GROUPS,true))
            DockState.snapshot=snapshot
            promise.resolve(true)
        } catch (_: Exception) {
            // Never display a previous active badge after malformed/unknown input.
            DockState.snapshot=null
            promise.resolve(false)
        }
    }

    override fun invalidate() {
        context.removeLifecycleEventListener(this)
        DockState.appForeground=false
        if(DockState.source==null) DockState.snapshot=null // push fallback is stale when JS goes away.
        super.invalidate()
    }
}
