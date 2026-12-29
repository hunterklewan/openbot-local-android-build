package run.openbot.mobile.termux.overlay

import android.animation.ValueAnimator
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.text.TextUtils
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.WindowInsets
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceError
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sin

private val BG = 0xFF1A1A1A.toInt()
private val PANEL = 0xFF212121.toInt()
private val LIGHT = 0xFFF5F5F5.toInt()
private val MUTED = 0xFF96969B.toInt()
private val PURPLE = 0xFFA78BFA.toInt()
private fun tint(phase:String):Int = when(phase) {
    "working","background"->PURPLE
    "responding","completed"->0xFF5EEAD4.toInt()
    "waiting","limited"->0xFFFBBF24.toInt()
    "failed"->0xFFFCA5A5.toInt()
    else->0xFF94A3B8.toInt()
}
private fun phaseLabel(phase:String):String=when(phase){
    "working","background"->"ทำงาน"
    "responding"->"กำลังตอบ"
    "completed"->"เสร็จ"
    "waiting"->"รอ"
    "limited"->"ติดลิมิต"
    "failed"->"ขัดข้อง"
    "stopped"->"หยุด"
    "idle"->"พร้อม"
    else->"ไม่ทราบ"
}

/** An intentionally small, touch-local, user-enabled application overlay.
 *  Not an accessibility service, screenshot utility, or screen reader. */
class OpenBotDockService: Service() {
    companion object {
        const val ACTION_START = "run.openbot.mobile.termux.overlay.START"
        const val ACTION_STOP = "run.openbot.mobile.termux.overlay.STOP"
        private const val CHANNEL = "openbot_status_dock_v6"
        private const val NOTIFICATION_ID = 6219
    }

    private val main=Handler(Looper.getMainLooper())
    private var poller:ScheduledExecutorService?=null
    private lateinit var manager:WindowManager
    private var window:LinearLayout?=null
    private var params:WindowManager.LayoutParams?=null
    private var expanded=false
    private var dockRight=true
    private var y=0
    private var lastSnapshot:DockSnapshotPolicy.Snapshot?=null
    private var lastFresh=false
    private var lastNames=false
    private var lastSourceStatus=""
    private var receiverRegistered=false
    private var foregroundStarted=false
    private val officialAsset="file:///android_asset/openbot-dock/index.html"
    private var officialWeb:WebView?=null
    private var officialReady=false
    private var officialOpen=false
    private var officialMenu=false
    private var officialSeatCount=3
    private var webSeats:org.json.JSONArray?=null
    private var lastWebData:String?=null
    private var dragActive=false
    private var dragX=0f
    private var dragY=0f
    private var dragOriginX=0
    private var dragOriginY=0
    private var pointerX=0f
    private var pointerY=0f
    private var officialY:Int?=null
    private val hasOfficialBundle by lazy { try { assets.open("openbot-dock/index.html").use { it.read()>=0 } } catch(_:Exception){false} }


    private fun dp(value:Float)=(value*resources.displayMetrics.density).roundToInt()
    private fun dp(value:Int)=dp(value.toFloat())
    private fun screen():Pair<Int,Int> {
        return try {
            if(Build.VERSION.SDK_INT>=Build.VERSION_CODES.R){
                val metrics=manager.currentWindowMetrics
                val bounds=metrics.bounds
                val safe=metrics.windowInsets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                (bounds.width()-safe.left-safe.right).coerceAtLeast(1) to (bounds.height()-safe.top-safe.bottom).coerceAtLeast(1)
            }else resources.displayMetrics.widthPixels to resources.displayMetrics.heightPixels
        }catch(_:Exception){resources.displayMetrics.widthPixels to resources.displayMetrics.heightPixels}
    }
    private fun permitted()=Build.VERSION.SDK_INT>=Build.VERSION_CODES.O && Settings.canDrawOverlays(this)
    private fun unlockedAndOn():Boolean {
        val power=getSystemService(PowerManager::class.java)
        val keyguard=getSystemService(KeyguardManager::class.java)
        return power?.isInteractive==true && keyguard!=null && !keyguard.isKeyguardLocked && !keyguard.isDeviceLocked
    }
    private fun currentFresh()=DockState.snapshot?.fresh(SystemClock.elapsedRealtime())==true

    private val tick=object:Runnable{
        override fun run(){
            if(!DockState.enabled||!permitted()){
                hideWindow()
                stopSelf()
                return
            }
            if(unlockedAndOn()&&!DockState.appForeground){
                val snapshot=DockState.snapshot
                val fresh=currentFresh()
                if(window==null) render()
                else if(snapshot!==lastSnapshot||fresh!=lastFresh||DockState.showNames!=lastNames||
                    DockState.sourceStatus!=lastSourceStatus) render()
            }else{
                hideWindow()
            }
            main.postDelayed(this,1000)
        }
    }
    private val visibilityReceiver=object:BroadcastReceiver(){
        override fun onReceive(context:Context?,intent:Intent?){
            if(intent?.action==Intent.ACTION_SCREEN_OFF)hideWindow()
            else if(unlockedAndOn()&&!DockState.appForeground&&DockState.enabled&&permitted())render()
        }
    }
    override fun onBind(intent:Intent?):IBinder?=null

    override fun onCreate() {
        super.onCreate()
        manager=getSystemService(WINDOW_SERVICE)as WindowManager
        y=dp(120)
    }

    override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int {
        if(intent?.action!=ACTION_START || !DockState.enabled || !permitted()){
            DockState.reset();stopSelf();return START_NOT_STICKY
        }
        try{
            if(!foregroundStarted){
                val notification=makeNotification()
                if(Build.VERSION.SDK_INT>=Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
                    startForeground(NOTIFICATION_ID,notification,ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
                else startForeground(NOTIFICATION_ID,notification)
                foregroundStarted=true
            }
            DockState.running=true
            if(!receiverRegistered){
                val filter=IntentFilter().apply{
                    addAction(Intent.ACTION_SCREEN_OFF)
                    addAction(Intent.ACTION_SCREEN_ON)
                    addAction(Intent.ACTION_USER_PRESENT)
                }
                if(Build.VERSION.SDK_INT>=Build.VERSION_CODES.TIRAMISU)
                    registerReceiver(visibilityReceiver,filter,Context.RECEIVER_NOT_EXPORTED)
                else {
                        registerReceiver(visibilityReceiver,filter)
                }
                receiverRegistered=true
            }
            if(poller==null){
                poller=Executors.newSingleThreadScheduledExecutor()
                poller?.scheduleWithFixedDelay({pollOnce()},0,10,TimeUnit.SECONDS)
            }
            main.removeCallbacks(tick)
            main.post(tick)
        }catch(_:Exception){
            DockState.reset();hideWindow();stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun pollOnce(){
        // No polling while hidden by lock/off, disabled, or when only push fallback was chosen.
        if(!DockState.enabled||!permitted()||!unlockedAndOn()||DockState.appForeground)return
        val source=DockState.source?:return
        val result=source.read()
        if(!DockState.enabled||DockState.source!==source||!permitted())return
        when(result){
            is DockSource.Result.Ready->{DockState.webSnapshot=result.webSnapshot;DockState.snapshot=result.snapshot;DockState.sourceStatus=if(result.legacy)"legacy" else "ready"}
            DockSource.Result.Stale->{DockState.webSnapshot=null;DockState.snapshot=null;DockState.sourceStatus="stale"}
            DockSource.Result.Denied->{DockState.webSnapshot=null;DockState.snapshot=null;DockState.source=null;DockState.sourceStatus="auth"}
            DockSource.Result.Unsupported->{DockState.webSnapshot=null;DockState.snapshot=null;DockState.source=null;DockState.sourceStatus="unsupported"}
        }
    }

    private fun launchIntent():Intent?=packageManager.getLaunchIntentForPackage(packageName)?.apply{
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    private fun makeNotification():Notification {
        val nm=requireNotNull(getSystemService(NotificationManager::class.java))
        nm.createNotificationChannel(NotificationChannel(CHANNEL,"OpenBot status dock",NotificationManager.IMPORTANCE_LOW)
            .apply{description="Optional floating agent and group status dock";setSound(null,null)})
        val stop=PendingIntent.getService(this,2,Intent(this,OpenBotDockService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val builder=Notification.Builder(this,CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("OpenBot Dock")
            .setContentText("เปิดแถบสถานะ · กดหยุดได้ตลอด")
            .setOngoing(true).setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .addAction(Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel,"หยุด Dock",stop).build())
        launchIntent()?.let{
            builder.setContentIntent(PendingIntent.getActivity(this,3,it,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
        }
        return builder.build()
    }

    private fun rounded(color:Int,radius:Int,border:Int?=null)=GradientDrawable().apply{
        setColor(color);cornerRadius=dp(radius).toFloat()
        border?.let{setStroke(dp(1),it)}
    }
    private fun text(value:String,size:Float=13f,color:Int=LIGHT,bold:Boolean=false):TextView=
        TextView(this).apply{
            this.text=value;setTextSize(size);setTextColor(color)
            if(bold)setTypeface(Typeface.DEFAULT,Typeface.BOLD)
            maxLines=1;ellipsize=TextUtils.TruncateAt.END
            includeFontPadding=false
            gravity=Gravity.CENTER_VERTICAL
        }
    private fun rowContainer(horizontal:Boolean=true)=LinearLayout(this).apply{
        orientation=if(horizontal)LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
        gravity=if(horizontal)Gravity.CENTER_VERTICAL else Gravity.TOP
    }
    private fun action(title:String,width:Int,help:String,onClick:()->Unit):TextView=
        text(title,14f,LIGHT,true).apply{
            gravity=Gravity.CENTER;contentDescription=help;isClickable=true;isFocusable=true
            setBackground(rounded(PANEL,10))
            layoutParams=LinearLayout.LayoutParams(dp(width),dp(38)).apply{marginStart=dp(4)}
            setOnClickListener{onClick()}
        }
    private fun openApp(){
        // Only from a user tap. Do not launch arbitrary URLs/apps or send data/IDs.
        launchIntent()?.let{try{startActivity(it)}catch(_:Exception){}}
    }

    /** Original upstream 0.97 Solid AgentDock, baked into local app assets. No credential in WebView.
     * Android cannot selectively click through arbitrary transparent shapes; constrain window to dock/panel bounds. */
    inner class OfficialBridge {
        @JavascriptInterface fun postMessage(raw:String) {
            if(raw.length>32768)return
            val event=try{JSONObject(raw)}catch(_:Exception){return}
            val type=event.optString("type")
            main.post {
                if(!DockState.enabled||!permitted()||!unlockedAndOn()||DockState.appForeground)return@post
                when(type){
                    "ready"->{officialReady=true;pushOfficial(true)}
                    "openChanged"->{officialOpen=!event.isNull("seat");sizeOfficial()}
                    "menu"->{officialMenu=event.optBoolean("open",false);sizeOfficial()}
                    "seats"->{
                        if(!officialReady||!currentFresh()||lastWebData==null)return@post
                        val seats=event.optJSONArray("seats")
                        val cleaned=org.json.JSONArray()
                        if(seats!=null) for(i in 0 until minOf(seats.length(),24)){
                            val seat=seats.optJSONObject(i)?:continue
                            val kind=seat.optString("kind");val id=seat.optString("id")
                            if((kind=="agent"||kind=="channel")&&id.matches(Regex("(agent|channel)-[a-f0-9]{24}")))cleaned.put(JSONObject().put("kind",kind).put("id",id))
                        }
                        webSeats=cleaned;officialSeatCount=cleaned.length().coerceIn(0,8);sizeOfficial()
                    }
                    "openInMain","settings"->openApp() // only installed OpenBot; no generic intents, no external URLs.
                    "hide"->{DockState.reset();hideWindow();stopSelf()}
                    "drag"->{
                        val phase=event.optString("phase")
                        if(phase=="start"&&params!=null){dragActive=true;dragX=pointerX;dragY=pointerY;dragOriginX=if(dockRight)screen().first-params!!.width-params!!.x else params!!.x;dragOriginY=params!!.y;params!!.gravity=Gravity.TOP or Gravity.LEFT;params!!.x=dragOriginX}
                        else if(phase=="end"&&dragActive){dragActive=false;val layout=params; if(layout!=null){dockRight=layout.x+layout.width/2>=screen().first/2;officialY=layout.y};sizeOfficial();pushOfficial(true)}
                    }
                    // No send, prompt, model change, filesystem or arbitrary request in external overlay.
                }
            }
        }
    }
    private fun pushOfficial(force:Boolean=false){
        val web=officialWeb?:return
        if(!officialReady)return
        val data=if(currentFresh())DockState.webSnapshot else null
        val payloadBase=data?:JSONObject().put("connected",false).put("observedAtMs",0)
            .put("agents",org.json.JSONArray()).put("channels",org.json.JSONArray()).put("side","right").put("mode","overlay").toString()
        val projected=JSONObject(payloadBase).put("side",if(dockRight)"right"else"left")
        if(data!=null&&webSeats!=null)projected.put("seats",webSeats)
        val payload=projected.toString()
        if(!force&&lastWebData==payload)return
        lastWebData=payload
        web.evaluateJavascript("window.OpenBotDockHost?.applySnapshot(JSON.parse("+JSONObject.quote(payload)+")); true;",null)
    }
    private fun sizeOfficial(){
        val view=window?:return
        val layout=params?:return
        val (w,h)=screen()
        val desiredWidth=if(officialOpen)dp(478)else if(officialMenu)dp(400)else dp(96)
        val desiredHeight=if(officialOpen||officialMenu)dp(640)else dp((20+officialSeatCount*54+44+96).coerceIn(200,600))
        layout.width=minOf(w,desiredWidth);layout.height=minOf(h-dp(8),desiredHeight).coerceAtLeast(dp(64))
        layout.gravity=Gravity.TOP or (if(dockRight)Gravity.RIGHT else Gravity.LEFT)
        layout.x=0
        layout.y=(officialY?:((h-layout.height)/2)).coerceIn(0,(h-layout.height).coerceAtLeast(0))
        try{manager.updateViewLayout(view,layout)}catch(_:Exception){hideWindow();DockState.reset();stopSelf()}
    }
    private fun renderOfficial(){
        if(officialWeb==null){
            val web=WebView(this)
            web.setBackgroundColor(Color.TRANSPARENT)
            web.setLayerType(View.LAYER_TYPE_HARDWARE,null)
            web.settings.apply{
                javaScriptEnabled=true
                useWideViewPort=true
                loadWithOverviewMode=false
                textZoom=100
                domStorageEnabled=false
                allowFileAccess=false
                allowContentAccess=false
                allowFileAccessFromFileURLs=false
                allowUniversalAccessFromFileURLs=false
                javaScriptCanOpenWindowsAutomatically=false
                mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW
                blockNetworkLoads=true
                setSupportMultipleWindows(false)
            }
            web.webViewClient=object:WebViewClient(){
                override fun shouldOverrideUrlLoading(view:WebView?,request:WebResourceRequest?):Boolean {
                    return request?.url?.toString()!=officialAsset
                }
                override fun shouldInterceptRequest(view:WebView?,request:WebResourceRequest?):WebResourceResponse? {
                    val target=request?.url?.toString().orEmpty()
                    return if(target.startsWith("file:///android_asset/openbot-dock/")||target.startsWith("data:"))null
                    else WebResourceResponse("text/plain","UTF-8",ByteArrayInputStream(ByteArray(0)))
                }
                override fun onReceivedError(view:WebView?,request:WebResourceRequest?,error:WebResourceError?){
                    if(request?.isForMainFrame==true)main.post{DockState.sourceStatus="stale";hideWindow();DockState.reset();stopSelf()}
                }
            }
            web.setOnTouchListener { _,event ->
                pointerX=event.rawX;pointerY=event.rawY
                if(dragActive&&event.actionMasked==MotionEvent.ACTION_MOVE){
                    val layout=params;val rootView=window
                    if(layout!=null&&rootView!=null){
                        val (sw,sh)=screen()
                        layout.x=(dragOriginX+(pointerX-dragX).roundToInt()).coerceIn(0,(sw-layout.width).coerceAtLeast(0))
                        layout.y=(dragOriginY+(pointerY-dragY).roundToInt()).coerceIn(0,(sh-layout.height).coerceAtLeast(0))
                        try{manager.updateViewLayout(rootView,layout)}catch(_:Exception){}
                    }
                }
                if(dragActive&&event.actionMasked==MotionEvent.ACTION_CANCEL){dragActive=false;sizeOfficial()}
                false // let original component receive every pointer event
            }
            web.addJavascriptInterface(OfficialBridge(),"OpenBotNativeDock")
            val root=rowContainer(false)
            root.setBackgroundColor(Color.TRANSPARENT)
            root.addView(web,LinearLayout.LayoutParams(-1,-1))
            // Alias-only status dock is safe to capture; real names retain secure-window protection.
            val flags=WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                (if(DockState.showNames) WindowManager.LayoutParams.FLAG_SECURE else 0)
            val layout=WindowManager.LayoutParams(dp(96),dp(300),WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                flags, PixelFormat.TRANSLUCENT).apply{ gravity=Gravity.TOP or Gravity.RIGHT }
            try{
                manager.addView(root,layout);window=root;params=layout;officialWeb=web;officialOpen=false;officialReady=false;lastWebData=null
                sizeOfficial();web.loadUrl(officialAsset);DockState.visible=true
            }catch(_:Exception){web.destroy();hideWindow();DockState.reset();stopSelf();return}
        }
        pushOfficial()
        lastSnapshot=DockState.snapshot;lastFresh=currentFresh();lastNames=DockState.showNames;lastSourceStatus=DockState.sourceStatus
    }

    private fun render(){
        if(!DockState.enabled||!permitted()||!unlockedAndOn()||DockState.appForeground){hideWindow();return}
        if(hasOfficialBundle){renderOfficial();return}
        // No approximate face is silently substituted for the requested official dock.
        DockState.reset();hideWindow();stopSelf()
    }

    private fun hideWindow(){
        window?.let{try{manager.removeViewImmediate(it)}catch(_:Exception){}}
        officialWeb?.let{try{it.removeJavascriptInterface("OpenBotNativeDock");it.stopLoading();it.destroy()}catch(_:Exception){}}
        officialWeb=null;officialReady=false;officialOpen=false;officialMenu=false;lastWebData=null;dragActive=false
        window=null;params=null;DockState.visible=false
    }
    override fun onConfigurationChanged(newConfig:Configuration){
        super.onConfigurationChanged(newConfig)
        if(window!=null){sizeOfficial();render()}
    }
    override fun onDestroy(){
        main.removeCallbacks(tick)
        poller?.shutdownNow();poller=null
        if(receiverRegistered){try{unregisterReceiver(visibilityReceiver)}catch(_:Exception){}}
        hideWindow();DockState.reset()
        if(foregroundStarted)stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }
}

