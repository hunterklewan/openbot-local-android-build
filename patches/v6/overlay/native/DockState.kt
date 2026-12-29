package run.openbot.mobile.termux.overlay

/** In-memory only. Process termination never auto-enables the dock. */
internal object DockState {
    @Volatile var enabled = false
    @Volatile var running = false
    @Volatile var visible = false
    @Volatile var appForeground = false
    @Volatile var showNames = false
    @Volatile var source: DockSource? = null
    @Volatile var sourceStatus: String = "push"
    @Volatile var snapshot: DockSnapshotPolicy.Snapshot? = null
    @Volatile var webSnapshot: String? = null
    fun reset() {
        enabled = false
        running = false
        visible = false
        showNames = false
        source = null
        sourceStatus = "push"
        snapshot = null
        webSnapshot = null
    }
}
