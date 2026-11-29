import test from "node:test";
import assert from "node:assert/strict";
import {arrangeTables,moveTable} from "./restaurantFloorLayout.js";
test("legacy overlapping tables receive distinct deterministic positions",()=>{
 const input=[{id:"a",positionX:0,positionY:0},{id:"b",positionX:0,positionY:0},{id:"c",positionX:5,positionY:3}];
 const result=arrangeTables(input);
 assert.deepEqual(result.map(t=>[t.positionX,t.positionY]),[[0,0],[1,0],[5,3]]);
 assert.equal(input[1].positionX,0);
});
test("drop on an occupied location swaps tables, never loses a table",()=>{
 const input=[{id:"a",positionX:0,positionY:0},{id:"b",positionX:4,positionY:2}];
 assert.deepEqual(moveTable(input,"a",4,2),[{id:"a",positionX:4,positionY:2},{id:"b",positionX:0,positionY:0}]);
 assert.deepEqual(moveTable(input,"a",2,1)[0],{id:"a",positionX:2,positionY:1});
 assert.equal(moveTable(input,"a",-1,0),input);
 assert.equal(moveTable(input,"a",6,0),input);
 assert.equal(moveTable(input,"a",0,21),input);
});
