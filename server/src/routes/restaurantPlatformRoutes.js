const express = require("express");
const auth = require("../middlewares/auth");
const permission = require("../middlewares/requirePermission");
const config = require("../services/restaurantConfigurationService");
const settlement = require("../services/restaurantSettlementService");
const core = require("../services/restaurantOrderService");
const reports = require("../services/restaurantReportService");
const prisma = require("../config/prisma");
const { hasPermission } = require("../utils/permissionAccess");
const router = express.Router();
router.use(auth);
router.get(
  "/configuration",
  permission("restaurant.read", "restaurant.kitchen", "restaurant.configure"),
  async (req, res) => res.json(await config.getConfiguration(req.user)),
);
router.put(
  "/configuration",
  permission("restaurant.configure"),
  async (req, res) =>
    res.json(await config.saveConfiguration(req.user, req.body || {})),
);
router.get("/users", permission("restaurant.configure"), async (req, res) =>
  res.json(await config.users(req.user)),
);
router.put("/users/:id", permission("restaurant.configure"), async (req, res) =>
  res.json(await config.saveAccess(req.user, req.params.id, req.body || {})),
);
router.get("/managers", async (req, res) => {
  const managers = await prisma.user.findMany({
    where: {
      tenantId: req.user.tenantId,
      isActive: true,
      OR: [{ storeId: req.user.storeId }, { storeId: null }],
    },
    include: { permissions: { include: { permission: true } } },
  });
  res.json(
    managers
      .filter((user) => hasPermission(user, "restaurant.approve"))
      .map((user) => ({
        id: user.id,
        name:
          [user.firstName, user.lastName].filter(Boolean).join(" ") || user.id,
      })),
  );
});
router.post("/approvals", async (req, res) =>
  res.json(await config.approve(req.user, req.body || {})),
);
router.get("/kitchen", permission("restaurant.kitchen"), async (req, res) =>
  res.json(
    (await core.list(req.user, {...req.query,includeClosedService:true})).filter(
      (order) =>
        order.status !== "CANCELED" &&
        order.items.some((item) => item.stage !== "SERVED"),
    ),
  ),
);
router.post(
  "/orders/:id/kitchen",
  permission("restaurant.kitchen"),
  async (req, res) =>
    res.json(await settlement.kitchen(req.user, req.params.id, req.body || {})),
);
router.get(
  "/orders/:id/account",
  permission("restaurant.pay"),
  async (req, res) =>
    res.json(await settlement.getAccount(req.user, req.params.id)),
);
router.post(
  "/orders/:id/settlements",
  permission("restaurant.pay"),
  async (req, res) =>
    res.json(await settlement.settle(req.user, req.params.id, req.body || {})),
);
router.get("/report-sessions",permission("restaurant.reports"),async(req,res)=>res.json(await require("../services/restaurantShiftTableService").sessions(req.user)));
router.get("/reports/:id/table",permission("restaurant.reports"),async(req,res)=>{
  const table=require("../services/restaurantShiftTableService");
  const result=await table.data(req.user,req.params.id,req.query);
  if(req.query.export){
    if(!["xlsx","pdf"].includes(req.query.export))return res.status(400).json({message:"Format d’export invalide."});
    return require("../utils/exporter").sendExport(res,result.rows,"rapport-service-restaurant",req.query.export,{columns:table.exportColumns});
  }
  const {rows,...payload}=result;
  return res.json(payload);
});
router.get(
  "/reports/current",
  permission("restaurant.reports"),
  async (req, res) => res.json(await reports.report(req.user)),
);
router.get("/reports/:id", permission("restaurant.reports"), async (req, res) =>
  res.json(await reports.report(req.user, req.params.id)),
);
router.use((error, req, res, next) => {
  if (error.status)
    return res
      .status(error.status)
      .json({
        message: error.message,
        approvalRequired: error.approvalRequired,
        action: error.action,
        orderId: error.orderId,
        revision: error.revision,
        openOrders: error.openOrders,
      });
  return next(error);
});
module.exports = router;
