// Native layout derived from OpenBot desktop's 64/72px server rail and 280px sidebar.
// The third column is an Android companion dock extension; reserve room for the conversation.
export function desktopDockMetrics(detailWidth:number) {
  const width=Number.isFinite(detailWidth)?Math.max(0,detailWidth):0;
  const showColumn=width>=540;
  const dockWidth=showColumn?Math.min(244,Math.max(172,Math.floor(width*.28))):48;
  return {showColumn,dockWidth,chatWidth:Math.max(0,width-dockWidth)};
}
export function desktopCanShow(enabled:boolean) { return enabled; }
export function desktopGroupState(activeTasks:number,openTasks?:number) {
  return activeTasks>0?"working":typeof openTasks==="number"&&openTasks>0?"waiting":"idle";
}
