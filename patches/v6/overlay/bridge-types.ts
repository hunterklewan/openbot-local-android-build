/** Contract for the manually registered Android NativeModules.OpenBotDock. */
export type DockPhase = "working"|"responding"|"background"|"waiting"|"limited"|"failed"|"completed"|"stopped"|"idle"|"stale"|"unknown";
export interface DockStatusSnapshot {
  connected:boolean;
  /** Actual confirmed backend observation time (Unix milliseconds), not render/poll timer. */
  observedAtMs:number;
  agents:ReadonlyArray<{label?:string;state:DockPhase;contextPercent?:number}>;
  groups:ReadonlyArray<{label?:string;state:DockPhase;unread?:number}>;
}
export interface DockNativeState {
  supported:boolean;
  permissionGranted:boolean;
  enabled:boolean;
  running:boolean;
  visible:boolean;
  appForeground:boolean;
  sourceStatus:"push"|"polling"|"ready"|"stale"|"unsupported"|"auth";
}
export interface OpenBotDockNative {
  getState():Promise<DockNativeState>;
  /** Explicit request: opens Android's permission settings. Must enable separately afterwards. */
  requestPermission():Promise<boolean>;
  /** Explicit foreground user action: sanitized native push fallback. */
  enable(showNames:boolean):Promise<boolean>;
  /** Explicit foreground user action: authenticated fixed local GET poll. Never persist or log token. */
  enableWithSource(showNames:boolean,endpoint:string,token:string):Promise<boolean>;
  disable():Promise<boolean>;
  /** Supplement to native lifecycle listener; hide while own full app is visible. */
  setAppForeground(foreground:boolean):Promise<boolean>;
  /** only used when no live native source or when route explicitly unsupported */
  updateSnapshot(snapshot:DockStatusSnapshot):Promise<boolean>;
}
