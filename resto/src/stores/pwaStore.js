import { create } from "zustand";
let initialized = false;
const usePwaStore = create((set,get)=>({
  prompt: null,
  installed: false,
  installing: false,
  init:()=>{
    if(initialized||typeof window==="undefined")return;
    initialized=true;
    const media=window.matchMedia?.("(display-mode: standalone)");
    const sync=()=>set({installed:Boolean(media?.matches||window.navigator.standalone)});
    sync();
    media?.addEventListener?.("change",sync);
    window.addEventListener("beforeinstallprompt",event=>{
      event.preventDefault();set({prompt:event});
    });
    window.addEventListener("appinstalled",()=>set({installed:true,prompt:null,installing:false}));
  },
  install:async()=>{
    const event=get().prompt;
    if(!event||get().installing)return "unavailable";
    set({installing:true,prompt:null});
    try {
      await event.prompt();
      const choice=await event.userChoice;
      return choice.outcome;
    }catch{return "unavailable";}
    finally{set({installing:false});}
  },
}));
export default usePwaStore;
