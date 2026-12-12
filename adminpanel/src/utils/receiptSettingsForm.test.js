import test from "node:test";
import assert from "node:assert/strict";
import { receiptSettingsForm } from "./receiptSettingsForm.js";
import { receiptStoreName } from "./receiptStoreName.js";
test("the editable name field starts with the same effective name as the preview",()=>{
 const settings=receiptSettingsForm({restaurantStoreName:null},{paperFormat:"80mm"},"Lili Bloom GB Boutique");
 assert.equal(settings.restaurantStoreName,"LILI BLOOM");assert.equal(receiptStoreName(settings,"Lili Bloom GB Boutique"),"LILI BLOOM");
});
test("editing and reloading a saved custom name preserves it over the account store name",()=>{
 const original={restaurantStoreName:"LILI BLOOM",paperFormat:"58mm",showLogo:true};
 const edited={...original,restaurantStoreName:"Maison des Fleurs"};
 assert.equal(receiptStoreName(edited,"Lili Bloom GB Boutique"),"Maison des Fleurs");
 const reloaded=receiptSettingsForm(edited,{paperFormat:"80mm"},"Lili Bloom GB Boutique");
 assert.equal(reloaded.restaurantStoreName,"Maison des Fleurs");assert.equal(reloaded.paperFormat,"58mm");assert.equal(reloaded.showLogo,true);assert.equal(original.restaurantStoreName,"LILI BLOOM");
});
