import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
const offlineShell = () => ({
  name: "restaurant-offline-shell",
  apply: "build",
  generateBundle(_options, bundle) {
    const assets = Object.keys(bundle).filter((name) =>
      /\.(js|css|html|svg|png|woff2)$/.test(name),
    );
    if (!assets.includes("index.html")) assets.push("index.html");
    assets.push(
      "resto-mark.svg",
      "manifest.webmanifest",
      "app-icon.svg",
      "app-icon-180.png",
      "app-icon-192.png",
      "app-icon-512.png",
      "apple-touch-icon.png",
      "pwa-192.png",
      "pwa-512.png",
    );
    const version = createHash("sha256")
      .update(
        Object.values(bundle)
          .map((item) => item.code || item.source || "")
          .join(""),
      )
      .digest("hex")
      .slice(0, 16);
    const code = `const CACHE='resto-shell-${version}';const FILES=${JSON.stringify(assets.map((name) => "/" + name))};self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES))));self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('resto-shell-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));self.addEventListener('fetch',event=>{const request=event.request,url=new URL(request.url);if(request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return;if(request.mode==='navigate'){event.respondWith(fetch(request).catch(()=>caches.match('/index.html',{ignoreVary:true})));return;}if(FILES.includes(url.pathname))event.respondWith(caches.match(request,{ignoreVary:true}).then(cached=>cached||fetch(request)));});`;
    this.emitFile({
      type: "asset",
      fileName: "restaurant-sw.js",
      source: code,
    });
  },
});
export default defineConfig({
  plugins: [react(), offlineShell()],
  server: { host: "0.0.0.0", port: 5174 },
});
