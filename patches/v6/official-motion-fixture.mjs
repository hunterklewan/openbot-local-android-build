import assert from "node:assert/strict";
import {DOCK_WIDTH,SEAT,SEAT_PITCH,DOCK_PAD,dockHeight,dockPath,seatCenterY,dockConnector} from "./official-dock-motion.ts";
assert.equal(SEAT,44);assert.equal(SEAT_PITCH,54);assert.equal(DOCK_WIDTH,64);assert.equal(DOCK_PAD,10);
assert.equal(dockHeight(2),172);assert.equal(seatCenterY(1,2)-seatCenterY(0,2),54);
for(const n of [0,1,2,8,30])for(const stretch of [-14,0,14]){
 const path=dockPath(dockHeight(n),stretch);
 assert.ok(path.startsWith("M ")&&path.endsWith("Z")&&!path.includes("NaN"));
 assert.ok(!dockConnector(100,1,1,dockHeight(n),stretch).includes("NaN"));
}
console.log("PASS: exact official 0.97 seat geometry, liquid edge and connector paths");
