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
router.post("/", permission("restaurant.manage_tables"), async (req, res) =>
  res.status(201).json(await saveTable(req.user, null, req.body || {})),
);
router.patch("/:id", permission("restaurant.manage_tables"), async (req, res) =>
  res.json(await saveTable(req.user, req.params.id, req.body || {})),
);
module.exports = router;
