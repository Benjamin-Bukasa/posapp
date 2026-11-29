import { useEffect, useRef, useState } from "react";
import { Move, Save, RotateCcw } from "lucide-react";
import { requestJson } from "../../api/client";
import { arrangeTables, moveTable, FLOOR_COLUMNS, FLOOR_ROWS } from "../../utils/restaurantFloorLayout";

function FloorCanvas({tables,storeId,room,token,onSaved,onDirty}) {
  const [draft,setDraft]=useState(()=>arrangeTables(tables));
  const [selected,setSelected]=useState(null);
  const [dragging,setDragging]=useState(null);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [extraRows,setExtraRows]=useState(0);
  const grid=useRef(null),drag=useRef(null);
  const dirty=draft.some(table=>{const saved=tables.find(row=>row.id===table.id);return table.positionX!==(saved.positionX||0)||table.positionY!==(saved.positionY||0);});
  useEffect(()=>{onDirty(dirty);return ()=>onDirty(false);},[dirty,onDirty]);
  useEffect(()=>{
    if(!dirty)return;
    const guard=(event)=>{event.preventDefault();event.returnValue="";};
    window.addEventListener("beforeunload",guard);return ()=>window.removeEventListener("beforeunload",guard);
  },[dirty]);
  const rows=Math.min(FLOOR_ROWS,Math.max(6,...draft.map(table=>table.positionY+2))+extraRows);
  const move=(id,x,y)=>{setDraft(current=>moveTable(current,id,x,y));setMessage("");};
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-text-secondary">Glissez une table, ou sélectionnez-la puis cliquez sur une case libre. Sur une table sélectionnée, les flèches du clavier déplacent la table. Déposer sur une table échange leurs places.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={saving||!dirty} onClick={()=>{setDraft(arrangeTables(tables));setExtraRows(0);setError("");setMessage("");}} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2"><RotateCcw size={16}/>Réinitialiser</button>
        <button type="button" disabled={saving||!draft.length||!dirty} className="flex items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-white disabled:opacity-50" onClick={async()=>{
          setSaving(true);setError("");
          try {
            await requestJson("/api/restaurant-tables/layout",{token,method:"PATCH",body:{storeId,room,tables:draft.map(table=>({id:table.id,positionX:table.positionX,positionY:table.positionY,expectedUpdatedAt:table.updatedAt}))}});
            await onSaved();setMessage("Plan de salle enregistré.");
          }catch(err){setError(err.message);}
          finally{setSaving(false);}
        }}><Save size={16}/>{saving?"Enregistrement…":"Enregistrer le plan"}</button>
      </div>
    </div>
    {dirty && <p className="text-sm text-warning" role="status">Positions non enregistrées.</p>}
    {error && <p role="alert" className="text-danger">{error}</p>}
    {message && <p role="status">{message}</p>}
    <div className="max-h-[560px] overflow-auto rounded-xl border border-border bg-background p-3">
      <div ref={grid} className="grid min-w-[660px]" style={{gridTemplateColumns:`repeat(${FLOOR_COLUMNS},minmax(0,1fr))`}}>
        {Array.from({length:rows*FLOOR_COLUMNS},(_,index)=>{
          const x=index%FLOOR_COLUMNS,y=Math.floor(index/FLOOR_COLUMNS);
          const table=draft.find(item=>item.positionX===x&&item.positionY===y);
          return <div key={index} className="h-24 border border-dashed border-border p-1">
            {table ? <button type="button" disabled={saving} aria-pressed={selected===table.id} aria-label={`Table ${table.number}, colonne ${x+1}, ligne ${y+1}`} className={`flex h-full w-full touch-none select-none flex-col items-center justify-center rounded-xl border-2 bg-surface text-primary shadow-sm ${selected===table.id?"border-secondary ring-2 ring-secondary/30":"border-border"}`} style={{cursor:saving?"wait":"grab",position:"relative",zIndex:dragging?.id===table.id?10:undefined,transform:dragging?.id===table.id?`translate(${dragging.dx}px, ${dragging.dy}px)`:undefined}}
              onClick={()=>setSelected(table.id)}
              onPointerDown={event=>{if(event.button!==0||saving)return;event.currentTarget.setPointerCapture(event.pointerId);drag.current={id:table.id,x:event.clientX,y:event.clientY};setSelected(table.id);}}
              onPointerMove={event=>{if(drag.current)setDragging({id:drag.current.id,dx:event.clientX-drag.current.x,dy:event.clientY-drag.current.y});}}
              onPointerCancel={()=>{drag.current=null;setDragging(null);}}
              onPointerUp={event=>{
                const origin=drag.current;drag.current=null;setDragging(null);if(!origin||!grid.current)return;
                if(Math.hypot(event.clientX-origin.x,event.clientY-origin.y)<5)return;
                const rect=grid.current.getBoundingClientRect();
                const column=Math.floor((event.clientX-rect.left)/(rect.width/FLOOR_COLUMNS));
                const row=Math.floor((event.clientY-rect.top)/96);
                if(event.clientX>=rect.left&&event.clientX<rect.right&&event.clientY>=rect.top&&event.clientY<rect.bottom)move(origin.id,column,row);
              }}
              onKeyDown={event=>{
                const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
                if(delta){event.preventDefault();setSelected(table.id);move(table.id,x+delta[0],y+delta[1]);}
              }}>
                <span className="flex items-center gap-1 text-sm font-semibold"><Move size={13}/>Table {table.number}</span>
                <span className="text-xs">{table.capacity} places</span>
                {table.label&&<span className="max-w-full truncate text-xs text-text-secondary">{table.label}</span>}
              </button> : <button type="button" disabled={!selected||saving} aria-label={`Placer la table en colonne ${x+1}, ligne ${y+1}`} className="h-full w-full rounded-lg text-xs text-text-secondary hover:bg-surface disabled:cursor-default" onClick={()=>move(selected,x,y)}>{selected?"Déposer ici":"·"}</button>}
          </div>;
        })}
      </div>
    </div>
    <div className="flex items-center justify-between gap-2 text-sm text-text-secondary"><span>{draft.length} table(s) · {FLOOR_COLUMNS} colonnes · {rows} lignes</span><button type="button" disabled={rows>=FLOOR_ROWS||saving} onClick={()=>setExtraRows(value=>value+1)} className="rounded-lg border border-border px-3 py-2">Ajouter une ligne</button></div>
    {!draft.length&&<p>Créez une table active dans cette salle avec le formulaire ci-dessous, puis placez-la sur le plan.</p>}
  </>;
}
export default function RestaurantFloorEditor({tables,stores,token,onSaved}) {
  const [storeChoice,setStoreChoice]=useState("");
  const [roomChoice,setRoomChoice]=useState("");
  const [dirty,setDirty]=useState(false);
  const storeId=storeChoice||stores[0]?.id||"";
  const rooms=[...new Set(tables.filter(table=>table.storeId===storeId&&table.isActive).map(table=>table.room||"Salle"))];
  const room=rooms.includes(roomChoice)?roomChoice:rooms[0]||"Salle";
  const entries=tables.filter(table=>table.storeId===storeId&&table.isActive&&(table.room||"Salle")===room);
  const switchArea=(change)=>{if(!dirty||window.confirm("Quitter ce plan sans enregistrer les déplacements ?"))change();};
  return <section className="space-y-4 rounded-2xl border border-border bg-surface p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">Éditeur du plan de salle</h2><a href="#restaurant-table-form" className="rounded-lg border border-border px-3 py-2 text-sm">Ajouter une table</a></div>
    <div className="flex flex-wrap gap-4">
      <label className="text-sm">Boutique<select aria-label="Boutique du plan" value={storeId} className="ml-2 rounded-lg border border-border bg-background p-2" onChange={event=>switchArea(()=>{setStoreChoice(event.target.value);setRoomChoice("");})}>{stores.map(store=><option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
      <label className="text-sm">Salle<select aria-label="Salle du plan" value={room} className="ml-2 rounded-lg border border-border bg-background p-2" onChange={event=>switchArea(()=>setRoomChoice(event.target.value))}>{(rooms.length?rooms:["Salle"]).map(value=><option key={value} value={value}>{value}</option>)}</select></label>
    </div>
    <FloorCanvas key={`${storeId}:${room}:${entries.map(table=>table.id+table.updatedAt).join(",")}`} tables={entries} storeId={storeId} room={room} token={token} onSaved={onSaved} onDirty={setDirty}/>
  </section>;
}
