import {resolve} from "node:path";
import {defineConfig} from "vite";
import solidPlugin from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import {lazyLanguageCatalogs} from "../packages/i18n/src/vite-plugin.ts";
const root=resolve(import.meta.dirname);
export default defineConfig({
  root,
  base:"./",
  publicDir:false,
  define:{__OPENBOT_PERF_PROBES__:"false"},
  plugins:[solidPlugin({performanceTracks:false}),tailwindcss({optimize:false}),lazyLanguageCatalogs()],
  resolve:{dedupe:["solid-js","@solidjs/web"]},
  optimizeDeps:{exclude:["@norbert_bodziony/bloub","@norbert_bodziony/bloub/plush"]},
  build:{
    target:"es2022",outDir:resolve(root,"out"),emptyOutDir:true,
    cssCodeSplit:false,assetsInlineLimit:100_000_000,sourcemap:false,
    lib:{entry:resolve(root,"entry.tsx"),name:"OpenBotOfficialDock",formats:["es"],fileName:"dock",cssFileName:"dock"},
    rollupOptions:{output:{inlineDynamicImports:true}},
  }
});
