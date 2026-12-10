import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import usePwaStore from "./pwaStore.js";
test("installation captures the browser prompt, consumes it once and detects installation",async()=>{
  const listeners=new Map();
  globalThis.window={navigator:{standalone:false},matchMedia:()=>({matches:false,addEventListener:()=>{}}),addEventListener:(name,handler)=>listeners.set(name,handler)};
  usePwaStore.getState().init();
  let prevented=false,prompted=0;
  listeners.get("beforeinstallprompt")({preventDefault:()=>{prevented=true;},prompt:async()=>{prompted++;},userChoice:Promise.resolve({outcome:"accepted"})});
  assert.equal(prevented,true);
  assert.equal(await usePwaStore.getState().install(),"accepted");assert.equal(prompted,1);
  assert.equal(await usePwaStore.getState().install(),"unavailable");
  listeners.get("appinstalled")();assert.equal(usePwaStore.getState().installed,true);assert.equal(usePwaStore.getState().prompt,null);
});
test("restaurant manifest supplies standalone mode, root scope and existing PNG icons",()=>{
  const manifest=JSON.parse(readFileSync(new URL("../../public/manifest.webmanifest",import.meta.url),"utf8"));
  assert.equal(manifest.display,"standalone");assert.equal(manifest.scope,"/");assert.equal(manifest.start_url,"/counter?source=pwa");
  for(const size of [192,512]){
    const icon=manifest.icons.find(icon=>icon.sizes===`${size}x${size}`);assert.ok(icon);
    const bytes=readFileSync(new URL("../../public"+icon.src,import.meta.url));assert.equal(bytes.readUInt32BE(16),size);assert.equal(bytes.readUInt32BE(20),size);
  }
});
