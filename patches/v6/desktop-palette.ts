// Values from the pinned upstream packages/brand/src/tokens.css and tokens-light.css.
// Native visual adapter: keep original OpenBot neutral palette (not V4's invented purple cards).
import {useUniwind} from "uniwind";
const dark={frame:"#0d0d0d",canvas:"#1a1a1a",sidebar:"#1a1a1a",surface:"#212121",raised:"#242424",active:"#2a2a2a",text:"#f5f5f5",secondary:"#d1d1d1",muted:"#96969b",border:"#333335",accent:"#a78bfa",good:"#34d399",wait:"#fbbf24",bad:"#f87171"};
const light={frame:"#e8e8eb",canvas:"#f5f5f6",sidebar:"#f5f5f6",surface:"#ffffff",raised:"#fcfcfc",active:"#e8e8eb",text:"#141414",secondary:"#3a3a3c",muted:"#6b6b70",border:"#e3e3e6",accent:"#7863b8",good:"#047857",wait:"#a16207",bad:"#dc2626"};
export function useDesktopPalette(){const {theme}=useUniwind();return theme==="light"?light:dark;}
export type DesktopPalette=typeof dark;
