import test from "node:test";
import assert from "node:assert/strict";
import { initialTableValues, buildNewTableRequest } from "./restaurantTableCreation.js";
test("new table suggests a free number and is placed in the first free slot in its room",()=>{
 const tables=[{number:1,room:"Salle",positionX:0,positionY:0},{number:3,room:"Salle",positionX:1,positionY:0}];
 const values=initialTableValues(tables);assert.equal(values.number,"2");
 const body=buildNewTableRequest(values,tables,"store");assert.equal(body.storeId,"store");assert.equal(body.number,2);assert.equal(body.capacity,4);assert.equal(body.positionX,2);assert.equal(body.positionY,0);assert.equal(body.isActive,true);
});
test("room positioning does not reuse occupied cells or move existing tables",()=>{
 const tables=[{number:1,room:"Salle",positionX:0,positionY:0},{number:2,room:"Terrasse",positionX:0,positionY:0}];const snapshot=JSON.stringify(tables);
 const body=buildNewTableRequest({number:"3",capacity:"2",room:"Terrasse",label:" Extérieur "},tables,"store");assert.equal(body.positionX,1);assert.equal(body.label,"Extérieur");assert.equal(JSON.stringify(tables),snapshot);
});
test("invalid table numbers, seats, duplicates and missing store cannot be submitted",()=>{
 const values={number:"2",capacity:"4",room:"Salle",label:""};
 for(const change of [{number:"0"},{number:"1.5"},{number:"1"},{capacity:"0"},{capacity:"501"}])assert.throws(()=>buildNewTableRequest({...values,...change},[{number:1}],"store"));
 assert.throws(()=>buildNewTableRequest(values,[],null));
});
