import test from "node:test";
import assert from "node:assert/strict";
import { receiptSettingsForm } from "./receiptSettingsForm.js";
import { receiptStoreName } from "./receiptStoreName.js";
test("a missing custom name follows the current store instead of freezing its initial name",()=>{
 const settings=receiptSettingsForm({restaurantStoreName:null},{paperFormat:"80mm"},"Lili Bloom GB Boutique");
 assert.equal(settings.restaurantStoreName,"");assert.equal(receiptStoreName(settings,"Lili Bloom GB Boutique"),"LILI BLOOM");
 assert.equal(receiptStoreName(settings,"Nouvelle boutique"),"Nouvelle boutique");
});
test("editing and reloading a saved custom name preserves it over the account store name",()=>{
 const original={restaurantStoreName:"LILI BLOOM",paperFormat:"58mm",showLogo:true};
 const edited={...original,restaurantStoreName:"Maison des Fleurs"};
 assert.equal(receiptStoreName(edited,"Lili Bloom GB Boutique"),"Maison des Fleurs");
 const reloaded=receiptSettingsForm(edited,{paperFormat:"80mm"},"Lili Bloom GB Boutique");
 assert.equal(reloaded.restaurantStoreName,"Maison des Fleurs");assert.equal(reloaded.paperFormat,"58mm");assert.equal(reloaded.showLogo,true);assert.equal(original.restaurantStoreName,"LILI BLOOM");
});

test("preview follows every unsaved name edit and clearing the field restores the current store",()=>{
 const settings=receiptSettingsForm({},{});
 for(const name of ["LILI BLOOM","LILI BLOOM RESTO","Maison des Fleurs"]){settings.restaurantStoreName=name;assert.equal(receiptStoreName(settings,"Ancienne boutique"),name);}
 settings.restaurantStoreName="";assert.equal(receiptStoreName(settings,"Nouvelle boutique"),"Nouvelle boutique");
});
