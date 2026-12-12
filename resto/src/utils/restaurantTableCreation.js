import { arrangeTables, FLOOR_COLUMNS, FLOOR_ROWS } from "./restaurantFloorLayout.js";
export function initialTableValues(tables) {
  const numbers=new Set(tables.map(table=>Number(table.number)));
  let number=1;while(numbers.has(number)&&number<9999)number++;
  return {number:String(number),capacity:"4",room:tables[0]?.room||"Salle",label:""};
}
export function buildNewTableRequest(values,tables,storeId) {
  if(!storeId)throw new Error("Votre compte doit être rattaché à une boutique.");
  const number=Number(values.number),capacity=Number(values.capacity),room=values.room.trim()||"Salle",label=values.label.trim();
  if(!Number.isInteger(number)||number<1||number>9999)throw new Error("Le numéro de table doit être compris entre 1 et 9999.");
  if(!Number.isInteger(capacity)||capacity<1||capacity>500)throw new Error("Le nombre de places doit être compris entre 1 et 500.");
  if(room.length>60||label.length>80)throw new Error("Le nom de salle ou le libellé est trop long.");
  if(tables.some(table=>Number(table.number)===number))throw new Error("Ce numéro de table existe déjà dans cette boutique.");
  const occupied=new Set(arrangeTables(tables.filter(table=>(table.room||"Salle")===room)).map(table=>table.positionX+":"+table.positionY));
  let position=null;
  for(let y=0;y<FLOOR_ROWS&&!position;y++)for(let x=0;x<FLOOR_COLUMNS;x++)if(!occupied.has(x+":"+y)){position={positionX:x,positionY:y};break;}
  if(!position)throw new Error("Cette salle n’a plus d’emplacement libre. Choisissez une autre salle.");
  return {storeId,number,capacity,room,label,isActive:true,...position};
}
