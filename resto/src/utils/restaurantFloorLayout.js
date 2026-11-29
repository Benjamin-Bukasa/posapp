export const FLOOR_COLUMNS = 6;
export const FLOOR_ROWS = 21;
export function arrangeTables(tables) {
  const used = new Set();
  return tables.map((table) => {
    let x = Number(table.positionX || 0), y = Number(table.positionY || 0);
    if (used.has(`${x}:${y}`) || x < 0 || x >= FLOOR_COLUMNS || y < 0 || y >= FLOOR_ROWS) {
      const index = Array.from({length:FLOOR_COLUMNS*FLOOR_ROWS},(_,i)=>i).find(i=>!used.has(`${i%FLOOR_COLUMNS}:${Math.floor(i/FLOOR_COLUMNS)}`));
      if (index === undefined) return {...table,positionX:x,positionY:y};
      x=index%FLOOR_COLUMNS;y=Math.floor(index/FLOOR_COLUMNS);
    }
    used.add(`${x}:${y}`);
    return {...table,positionX:x,positionY:y};
  });
}
export function moveTable(tables,id,x,y) {
  if (!Number.isInteger(x) || x<0 || x>=FLOOR_COLUMNS || !Number.isInteger(y) || y<0 || y>=FLOOR_ROWS) return tables;
  const source=tables.find(table=>table.id===id);
  if(!source)return tables;
  const target=tables.find(table=>table.id!==id && table.positionX===x && table.positionY===y);
  return tables.map(table=>table.id===id ? {...table,positionX:x,positionY:y} : table.id===target?.id ? {...table,positionX:source.positionX,positionY:source.positionY} : table);
}
