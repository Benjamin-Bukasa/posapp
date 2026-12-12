const express = require("express");
const auth = require("../middlewares/auth");
const permission = require("../middlewares/requirePermission");
const { listTables, saveTable } = require("../utils/restaurantOperations");
const prisma = require("../config/prisma");
const router = express.Router();
router.use(auth);
router.get(
  "/stores",
  permission("restaurant.manage_tables"),
  async (req, res) =>
    res.json(
      await prisma.store.findMany({
        where: { tenantId: req.user.tenantId },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    ),
);
router.get(
  "/",
  permission(
    "restaurant.tables",
    "restaurant.manage_tables",
    "restaurant.read",
  ),
  async (req, res) => res.json(await listTables(req.user, req.query)),
);
router.post("/", permission("restaurant.manage_tables"), async (req, res) => {
  const table=await saveTable(req.user,null,req.body||{});
  require("../socket").emitToStore(table.storeId,"restaurant:tables-changed",{id:table.id});
  return res.status(201).json(table);
});
router.post("/:id/close", permission("restaurant.close_table"), async(req,res)=>{
  try {
    const result=await require("../services/restaurantTableClosureService").closeTable(prisma,req.user,req.params.id);
    const {emitToStore}=require("../socket");emitToStore(req.user.storeId,"restaurant:tables-changed",{});emitToStore(req.user.storeId,"restaurant:changed",{});
    return res.json(result);
  }catch(error){if(error.status)return res.status(error.status).json({message:error.message});console.error("[TABLE_CLOSE]",error.message);return res.status(500).json({message:"Impossible de fermer la table."});}
});
router.patch("/layout", permission("restaurant.manage_tables"), async (req, res) => {
  try {
    const result = await require("../services/restaurantFloorLayoutService").saveFloorLayout(prisma, req.user, req.body || {});
    require("../socket").emitToStore(req.body.storeId, "restaurant:tables-changed", {});
    return res.json(result);
  } catch (error) {
    if (error.status) return res.status(error.status).json({message:error.message});
    console.error("[RESTAURANT_LAYOUT]",error.message);
    return res.status(500).json({message:"Impossible d’enregistrer le plan de salle."});
  }
});
router.patch("/:id", permission("restaurant.manage_tables"), async (req, res) =>
  res.json(await saveTable(req.user, req.params.id, req.body || {})),
);
module.exports = router;
