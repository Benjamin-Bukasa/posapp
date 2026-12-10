const express = require("express");
const auth = require("../middlewares/auth");
const requirePermission = require("../middlewares/requirePermission");
const service = require("../services/restaurantOrderService");
const cashier = require("../services/restaurantCashierService");
const router = express.Router();
router.use(auth);
router.get("/print-backlog", requirePermission("restaurant.print","sales.read"), async(req,res)=>res.json(await require("../services/restaurantCancellationHistoryService").printBacklog(req.user)));
router.get("/cancellations", requirePermission("sales.read"), async (req,res) => res.json(await require("../services/restaurantCancellationHistoryService").cancellations(req.user,req.query)));
router.get("/", requirePermission("restaurant.read"), async (req, res) =>
  res.json(await service.list(req.user, req.query)),
);
router.post("/", requirePermission("restaurant.create"), async (req, res) =>
  res.status(201).json(await service.create(req.user, req.body || {})),
);
router.patch("/:id", requirePermission("restaurant.update"), async (req, res) =>
  res.json(
    await service.mutate(req.user, req.params.id, req.body || {}, "update"),
  ),
);
router.post(
  "/:id/cancel",
  requirePermission("restaurant.cancel"),
  async (req, res) =>
    res.json(
      await service.mutate(req.user, req.params.id, req.body || {}, "cancel"),
    ),
);
router.post(
  "/:id/courses/:course/:action",
  requirePermission("restaurant.courses"),
  async (req, res) => {
    if (!["send", "serve"].includes(req.params.action))
      return res.status(400).json({ message: "Action inconnue." });
    return res.json(
      await service.mutate(
        req.user,
        req.params.id,
        req.body || {},
        req.params.action,
        req.params.course,
      ),
    );
  },
);
router.post(
  "/:id/bill",
  requirePermission("restaurant.bill"),
  async (req, res) =>
    res.json(await service.bill(req.user, req.params.id, req.body || {})),
);
router.get(
  "/:id/print-jobs",
  requirePermission("restaurant.print"),
  async (req, res) => res.json(await service.jobs(req.user, req.params.id)),
);
router.post(
  "/:id/print-jobs/:jobId/:action",
  requirePermission("restaurant.print"),
  async (req, res) => {
    if (!["claim", "ack", "release"].includes(req.params.action))
      return res.status(400).json({ message: "Action inconnue." });
    return res.json(
      await service.printAction(
        req.user,
        req.params.id,
        req.params.jobId,
        req.params.action,
        req.body || {},
      ),
    );
  },
);
router.post(
  "/:id/void-bill",
  requirePermission("restaurant.void_bill"),
  async (req, res) =>
    res.json(await cashier.voidBill(req.user, req.params.id, req.body || {})),
);
router.post(
  "/:id/transfer",
  requirePermission("restaurant.transfer"),
  async (req, res) =>
    res.json(
      await cashier.redistribute(
        req.user,
        req.params.id,
        req.body || {},
        "transfer",
      ),
    ),
);
router.post(
  "/:id/split",
  requirePermission("restaurant.split"),
  async (req, res) =>
    res.json(
      await cashier.redistribute(
        req.user,
        req.params.id,
        req.body || {},
        "split",
      ),
    ),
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
      });
  next(error);
});
module.exports = router;
