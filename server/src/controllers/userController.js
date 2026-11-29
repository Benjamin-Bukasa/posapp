const prisma = require("../config/prisma");
const { sendWorkbook, readSheetRows } = require("../utils/xlsxTemplates");
const { hashPassword } = require("../utils/password");
const { generateTempPassword } = require("../utils/tokens");
const { sendEmail, sendSms, isEmailConfigured } = require("../services/notificationService");
const { buildAccountCreationEmail } = require("../utils/emailTemplates");
const {
  assignProfileToUser,
  getProfileById,
  getAssignedProfileByUserId,
  getAssignedProfilesMap,
  ensurePermissionProfileTables,
  ensureDefaultProfilesForTenant,
} = require("../utils/permissionProfileStore");
const {
  hasPermission,
  getGrantedPermissions,
  SELLER_DEFAULT_PERMISSION_CODES,
} = require("../utils/permissionAccess");
const {
  parseListParams,
  buildOrderBy,
  contains,
  buildMeta,
  buildDateRangeFilter,
} = require("../utils/listing");
const { sendExport } = require("../utils/exporter");
const {
  getUserPreferences,
  upsertUserPreferences,
  ensureUserPreferenceTable,
} = require("../utils/userPreferenceStore");
const { normalizeError } = require("../utils/httpErrors");

const queueAccountCreationNotification = ({
  email,
  phone,
  sendVia,
  tenantName,
  tempPassword,
}) => {
  const identifier = email || phone;
  const channel = sendVia === "sms" && phone ? "sms" : email ? "email" : phone ? "sms" : "none";
  const { subject, text, html } = buildAccountCreationEmail({
    tenantName: tenantName || "POSapp",
    identifier,
    tempPassword,
  });

  Promise.resolve()
    .then(async () => {
      console.log("[USER_CREATE_NOTIFICATION_START]", {
        identifier,
        channel,
        hasEmail: Boolean(email),
        hasPhone: Boolean(phone),
        smtpConfigured: isEmailConfigured(),
      });

      if (sendVia === "sms" && phone) {
        await sendSms({ to: phone, message: text });
        return;
      }

      if (email) {
        const result = await sendEmail({
          to: email,
          subject,
          text,
          html,
        });
        if (result?.skipped) {
          console.warn("[USER_CREATE_NOTIFICATION_SKIPPED]", {
            identifier,
            reason: "smtp_not_configured",
          });
        }
        return;
      }

      if (phone) {
        await sendSms({ to: phone, message: text });
        return;
      }

      console.warn("[USER_CREATE_NOTIFICATION_SKIPPED]", {
        identifier,
        reason: "no_email_or_phone",
      });
    })
    .catch((error) => {
      console.error("[USER_CREATE_NOTIFICATION_ERROR]", {
        identifier,
        message: error?.message || "Notification failed.",
      });
    });
};

const USER_ROLE_VALUES = ["SUPERADMIN", "ADMIN", "MANAGER", "USER", "SELLER", "DRIVER"];
const normalizeOptionalText = (value) => {
  const trimmed = String(value || "").trim();
  return trimmed || null;
};

const ensureUserIdentityAvailable = async ({
  email,
  phone,
  excludeUserId = null,
}) => {
  const normalizedEmail = normalizeOptionalText(email);
  const normalizedPhone = normalizeOptionalText(phone);
  const orClauses = [];

  if (normalizedEmail) {
    orClauses.push({ email: normalizedEmail });
  }

  if (normalizedPhone) {
    orClauses.push({ phone: normalizedPhone });
  }

  if (!orClauses.length) {
    return;
  }

  const existing = await prisma.user.findFirst({
    where: {
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
      OR: orClauses,
    },
    select: {
      id: true,
      email: true,
      phone: true,
    },
  });

  if (!existing) {
    return;
  }

  if (
    normalizedEmail &&
    existing.email &&
    String(existing.email).toLowerCase() === normalizedEmail.toLowerCase()
  ) {
    throw Object.assign(new Error("Cet email existe deja."), { status: 409 });
  }

  if (
    normalizedPhone &&
    existing.phone &&
    String(existing.phone).trim() === normalizedPhone
  ) {
    throw Object.assign(new Error("Ce numero de telephone existe deja."), {
      status: 409,
    });
  }

  throw Object.assign(new Error("Utilisateur deja existant."), { status: 409 });
};

const resolveUserScope = async ({
  tenantId,
  storeId,
  defaultStorageZoneId,
}) => {
  let resolvedStoreId = storeId || null;
  let resolvedDefaultStorageZoneId = defaultStorageZoneId || null;

  let store = null;
  if (resolvedStoreId) {
    store = await prisma.store.findFirst({
      where: {
        id: resolvedStoreId,
        tenantId,
      },
      select: { id: true },
    });

    if (!store) {
      throw Object.assign(new Error("Boutique invalide."), { status: 400 });
    }
  }

  if (resolvedDefaultStorageZoneId) {
    const zone = await prisma.storageZone.findFirst({
      where: {
        id: resolvedDefaultStorageZoneId,
        tenantId,
      },
      select: {
        id: true,
        storeId: true,
      },
    });

    if (!zone) {
      throw Object.assign(new Error("Zone par defaut invalide."), { status: 400 });
    }

    if (resolvedStoreId && zone.storeId && zone.storeId !== resolvedStoreId) {
      throw Object.assign(
        new Error("La zone par defaut doit appartenir a la boutique selectionnee."),
        { status: 400 },
      );
    }

    if (!resolvedStoreId && zone.storeId) {
      resolvedStoreId = zone.storeId;
    }

    resolvedDefaultStorageZoneId = zone.id;
  }

  return {
    storeId: resolvedStoreId,
    defaultStorageZoneId: resolvedDefaultStorageZoneId,
  };
};

const createUserRecord = async ({
  tenantId,
  tenantName,
  email,
  phone,
  firstName,
  lastName,
  role,
  storeId,
  defaultStorageZoneId,
  sendVia,
  permissions,
  permissionProfileId,
}) => {
  if (!email && !phone) {
    throw Object.assign(new Error("Email ou telephone requis."), { status: 400 });
  }

  const subscription = await prisma.subscription.findUnique({
    where: { tenantId },
  });

  const userCount = await prisma.user.count({
    where: { tenantId },
  });

  if (subscription && userCount >= subscription.maxUsers) {
    throw Object.assign(
      new Error("Limite d'utilisateurs atteinte pour votre abonnement."),
      { status: 403 },
    );
  }

  await ensureUserIdentityAvailable({ email, phone });

  if (permissionProfileId) {
    const profile = await getProfileById(tenantId, permissionProfileId);
    if (!profile) {
      throw Object.assign(new Error("Profil de permissions introuvable."), {
        status: 404,
      });
    }
  }

  let resolvedPermissionProfileId = permissionProfileId || null;
  if (!resolvedPermissionProfileId && role === "SELLER") {
    await ensureDefaultProfilesForTenant(tenantId);
    const defaultSellerProfile = await prisma.$queryRawUnsafe(
      `
        SELECT id
        FROM permission_profiles
        WHERE tenant_id = $1 AND role = 'SELLER' AND name = 'Vendeur'
        LIMIT 1
      `,
      tenantId,
    );
    resolvedPermissionProfileId = defaultSellerProfile?.[0]?.id || null;
  }

  const tempPassword = generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);
  const userScope = await resolveUserScope({
    tenantId,
    storeId,
    defaultStorageZoneId,
  });
  const effectivePermissions =
    Array.isArray(permissions) && permissions.length
      ? permissions
      : !resolvedPermissionProfileId && role === "SELLER"
        ? [...SELLER_DEFAULT_PERMISSION_CODES]
        : [];

  const user = await prisma.user.create({
    data: {
      tenantId,
      email,
      phone,
      firstName,
      lastName,
      role: role || "USER",
      storeId: userScope.storeId,
      defaultStorageZoneId: userScope.defaultStorageZoneId,
      passwordHash,
      mustChangePassword: true,
    },
  });

  if (resolvedPermissionProfileId) {
    await assignProfileToUser({
      tenantId,
      profileId: resolvedPermissionProfileId,
      userId: user.id,
      db: prisma,
    });
  } else if (effectivePermissions.length) {
    const permissionRecords = await prisma.permission.findMany({
      where: { code: { in: effectivePermissions } },
    });

    await prisma.userPermission.createMany({
      data: permissionRecords.map((perm) => ({
        userId: user.id,
        permissionId: perm.id,
      })),
      skipDuplicates: true,
    });
  }

  queueAccountCreationNotification({
    email,
    phone,
    sendVia,
    tenantName,
    tempPassword,
  });

  return user;
};

const createUser = async (req, res) => {
  const {
    email,
    phone,
    firstName,
    lastName,
    role,
    storeId,
    defaultStorageZoneId,
    sendVia,
    permissions,
    permissionProfileId,
  } = req.body || {};

  let user;
  try {
    user = await createUserRecord({
      tenantId: req.user.tenantId,
      tenantName: req.user.tenantName,
      email,
      phone,
      firstName,
      lastName,
      role,
      storeId,
      defaultStorageZoneId,
      sendVia,
      permissions,
      permissionProfileId,
    });
  } catch (error) {
    const normalized = normalizeError(error);
    return res.status(normalized.status).json({ message: normalized.message });
  }

  return res.status(201).json({
    id: user.id,
    email: user.email,
    phone: user.phone,
    role: user.role,
  });
};

const downloadUsersTemplate = async (_req, res) =>
  sendWorkbook(res, "template-utilisateurs", [
    {
      name: "Users",
      rows: [
        {
          firstName: "Benjamin",
          lastName: "Bukasa",
          email: "benjamin@example.com",
          phone: "+243900000001",
          role: "ADMIN",
          storeName: "Pharma Centrale",
          defaultStorageZoneName: "Magasin",
          sendVia: "email",
        },
      ],
    },
  ]);

const importUsers = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ message: "Fichier Excel requis." });
  }

  try {
    const rows = readSheetRows(req.file.buffer, "Users");
    const stores = await prisma.store.findMany({
      where: { tenantId: req.user.tenantId },
      select: { id: true, name: true, code: true },
    });
    const zones = await prisma.storageZone.findMany({
      where: { tenantId: req.user.tenantId },
      select: { id: true, name: true, code: true },
    });
    const storeMap = new Map(
      stores.flatMap((store) => [
        [String(store.name || "").toLowerCase(), store],
        [String(store.code || "").toLowerCase(), store],
      ]),
    );
    const zoneMap = new Map(
      zones.flatMap((zone) => [
        [String(zone.name || "").toLowerCase(), zone],
        [String(zone.code || "").toLowerCase(), zone],
      ]),
    );

    let created = 0;
    const errors = [];

    for (const [index, row] of rows.entries()) {
      const email = String(row.email || row.Email || "").trim() || null;
      const phone = String(row.phone || row.Phone || "").trim() || null;
      const firstName = String(row.firstName || row.FirstName || "").trim() || null;
      const lastName = String(row.lastName || row.LastName || "").trim() || null;
      const role = String(row.role || row.Role || "USER").trim().toUpperCase() || "USER";
      const sendVia = String(row.sendVia || row.SendVia || "email").trim().toLowerCase() || "email";
      const storeKey = String(row.storeName || row.storeCode || row.Store || "").trim().toLowerCase();
      const zoneKey = String(
        row.defaultStorageZoneName || row.defaultStorageZoneCode || row.Zone || "",
      )
        .trim()
        .toLowerCase();

      if (!email && !phone) {
        continue;
      }

      const store = storeKey ? storeMap.get(storeKey) : null;
      const zone = zoneKey ? zoneMap.get(zoneKey) : null;

      try {
        await createUserRecord({
          tenantId: req.user.tenantId,
          tenantName: req.user.tenantName,
          email,
          phone,
          firstName,
          lastName,
          role,
          storeId: store?.id,
          defaultStorageZoneId: zone?.id,
          sendVia,
        });
        created += 1;
      } catch (error) {
        errors.push({
          line: index + 2,
          message: error.message,
          identifier: email || phone || `ligne-${index + 2}`,
        });
      }
    }

    return res.json({
      message: "Import utilisateurs termine.",
      created,
      failed: errors.length,
      errors,
    });
  } catch (error) {
    return res.status(500).json({
      message: error.message || "Impossible d'importer les utilisateurs.",
    });
  }
};

const listUsers = async (req, res) => {
  const { role, storeId } = req.query || {};
  const isActive =
    req.query?.isActive === undefined
      ? undefined
      : String(req.query.isActive).toLowerCase() === "true";
  const { page, pageSize, paginate, sortBy, sortDir, search, exportType } =
    parseListParams(req.query);
  const createdAtFilter = buildDateRangeFilter(req.query, "createdAt");

  const normalizedSearch = String(search || "").trim().toUpperCase();
  const matchingRoles = normalizedSearch
    ? USER_ROLE_VALUES.filter((value) => value.includes(normalizedSearch))
    : [];

  const searchFilter = search
    ? {
        OR: [
          { firstName: contains(search) },
          { lastName: contains(search) },
          { email: contains(search) },
          { phone: contains(search) },
          ...(matchingRoles.length
            ? matchingRoles.map((value) => ({ role: value }))
            : []),
        ],
      }
    : {};

  const where = {
    tenantId: req.user.tenantId,
    ...(role ? { role } : {}),
    ...(storeId ? { storeId } : {}),
    ...(isActive === undefined ? {} : { isActive }),
    ...createdAtFilter,
    ...searchFilter,
  };

  const orderBy =
    buildOrderBy(sortBy, sortDir, {
      createdAt: "createdAt",
      firstName: "firstName",
      lastName: "lastName",
      email: "email",
      role: "role",
    }) || { createdAt: "desc" };

  const selectFields = {
    id: true,
    firstName: true,
    lastName: true,
    email: true,
    phone: true,
    role: true,
    isActive: true,
    storeId: true,
    store: {
      select: {
        id: true,
        name: true,
      },
    },
    defaultStorageZoneId: true,
    createdAt: true,
    permissions: {
      include: {
        permission: {
          select: {
            code: true,
            label: true,
          },
        },
      },
    },
  };

  const enrichUsersWithAccessData = async (users = []) => {
    const profileMap = await getAssignedProfilesMap(
      req.user.tenantId,
      users.map((user) => user.id),
    );

    return users.map((user) => ({
      ...user,
      permissions: getGrantedPermissions(user),
      permissionProfile: profileMap.get(user.id) || null,
      permissionProfileId: profileMap.get(user.id)?.id || null,
    }));
  };

  if (exportType) {
    const data = await prisma.user.findMany({
      where,
      orderBy,
      select: selectFields,
    });
    const enriched = await enrichUsersWithAccessData(data);

    const rows = enriched.map((item) => ({
      id: item.id,
      firstName: item.firstName,
      lastName: item.lastName,
      email: item.email,
      phone: item.phone,
      role: item.role,
      isActive: item.isActive,
      storeId: item.storeId,
      storeName: item.store?.name || "",
      permissionProfileName: item.permissionProfile?.name || "",
      permissionCount: item.permissions?.length || 0,
      createdAt: item.createdAt,
    }));

    return sendExport(res, rows, "users", exportType);
  }

  if (!paginate) {
    const users = await prisma.user.findMany({
      where,
      orderBy,
      select: selectFields,
    });

    return res.json(await enrichUsersWithAccessData(users));
  }

  const [total, users] = await prisma.$transaction([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy,
      select: selectFields,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return res.json({
    data: await enrichUsersWithAccessData(users),
    meta: buildMeta({ page, pageSize, total, sortBy, sortDir }),
  });
};

const getUser = async (req, res) => {
  const { id } = req.params;

  if (id !== req.user.id && !hasPermission(req.user, "users.read")) {
    return res.status(403).json({
      message: "Vous n'avez pas la permission de consulter cet utilisateur.",
    });
  }

  const user = await prisma.user.findFirst({
    where: { id, tenantId: req.user.tenantId },
    include: {
      tenant: {
        select: {
          name: true,
        },
      },
      store: true,
      permissions: {
        include: {
          permission: {
            select: {
              code: true,
              label: true,
            },
          },
        },
      },
    },
  });

  if (!user) {
    return res.status(404).json({ message: "User not found." });
  }

  const permissionProfile = await getAssignedProfileByUserId(req.user.tenantId, id);

  return res.json({
    ...user,
    tenantName: user.tenant?.name || req.user.tenantName || null,
    permissions: getGrantedPermissions(user),
    permissionProfile,
    permissionProfileId: permissionProfile?.id || null,
  });
};

const updateUser = async (req, res) => {
  const { id } = req.params;
  const {
    firstName,
    lastName,
    email,
    phone,
    role,
    storeId,
    defaultStorageZoneId,
    isActive,
    permissionProfileId,
    permissions,
  } = req.body || {};

  const user = await prisma.user.findFirst({
    where: { id, tenantId: req.user.tenantId },
  });

  if (!user) {
    return res.status(404).json({ message: "User not found." });
  }

  const hasStoreId = Object.prototype.hasOwnProperty.call(req.body || {}, "storeId");
  const hasDefaultStorageZoneId = Object.prototype.hasOwnProperty.call(
    req.body || {},
    "defaultStorageZoneId",
  );

  let userScope;
  try {
    await ensureUserIdentityAvailable({
      email: email === undefined ? user.email : email,
      phone: phone === undefined ? user.phone : phone,
      excludeUserId: id,
    });
    userScope = await resolveUserScope({
      tenantId: req.user.tenantId,
      storeId: hasStoreId ? storeId : user.storeId,
      defaultStorageZoneId: hasDefaultStorageZoneId
        ? defaultStorageZoneId
        : user.defaultStorageZoneId,
    });
  } catch (error) {
    const normalized = normalizeError(error);
    return res.status(normalized.status).json({ message: normalized.message });
  }

  let updated;
  try {
    updated = await prisma.user.update({
      where: { id },
      data: {
        firstName,
        lastName,
        email,
        phone,
        role,
        storeId: hasStoreId || hasDefaultStorageZoneId ? userScope.storeId : undefined,
        defaultStorageZoneId:
          hasStoreId || hasDefaultStorageZoneId ? userScope.defaultStorageZoneId : undefined,
        isActive,
      },
    });
  } catch (error) {
    const normalized = normalizeError(error);
    return res.status(normalized.status).json({ message: normalized.message });
  }

  if (Object.prototype.hasOwnProperty.call(req.body || {}, "permissionProfileId")) {
    await assignProfileToUser({
      tenantId: req.user.tenantId,
      profileId: permissionProfileId || null,
      userId: id,
      db: prisma,
    });
  } else if (Array.isArray(permissions)) {
    const permissionRecords = await prisma.permission.findMany({
      where: { code: { in: permissions } },
    });

    await prisma.userPermission.deleteMany({ where: { userId: id } });
    await prisma.$executeRawUnsafe(
      `DELETE FROM user_permission_profiles WHERE user_id = $1`,
      id,
    );
    if (permissionRecords.length) {
      await prisma.userPermission.createMany({
        data: permissionRecords.map((perm) => ({
          userId: id,
          permissionId: perm.id,
        })),
      });
    }
  }
  const permissionProfile = await getAssignedProfileByUserId(req.user.tenantId, id);

  return res.json({
    ...updated,
    permissions: Array.isArray(permissions) ? permissions : undefined,
    permissionProfile,
    permissionProfileId: permissionProfile?.id || null,
  });
};

const deactivateUser = async (req, res) => {
  const { id } = req.params;

  const user = await prisma.user.findFirst({
    where: { id, tenantId: req.user.tenantId },
  });

  if (!user) {
    return res.status(404).json({ message: "User not found." });
  }

  const updated = await prisma.user.update({
    where: { id },
    data: { isActive: false },
  });

  return res.json(updated);
};

const isMissingRelationError = (error) => {
  if (error?.code === "P2021") return true;

  const message = String(error?.message || "");
  return (
    message.includes('does not exist') &&
    (message.includes("relation") || message.includes("table"))
  );
};

const safeCount = async (label, operation) => {
  try {
    return await operation();
  } catch (error) {
    if (isMissingRelationError(error)) {
      console.warn("[USER_HARD_DELETE_USAGE_SKIPPED]", {
        label,
        code: error?.code || null,
        message: error?.message || "Missing relation",
      });
      return 0;
    }

    throw error;
  }
};

const getUserHardDeleteUsage = async (tenantId, userId) => {
  const [
    orders,
    deliveries,
    messages,
    auditLogs,
    supplyRequests,
    supplyRequestApprovals,
    purchaseRequests,
    purchaseRequestApprovals,
    purchaseOrders,
    deliveryNotes,
    approvalSteps,
    productTransfers,
    stockEntries,
    inventoryMovements,
  ] = await Promise.all([
    safeCount("orders", () => prisma.order.count({ where: { tenantId, createdById: userId } })),
    safeCount("deliveries", () => prisma.delivery.count({ where: { tenantId, driverId: userId } })),
    safeCount("messages", () =>
      prisma.message.count({
        where: {
          tenantId,
          OR: [{ senderId: userId }, { recipientId: userId }],
        },
      })),
    safeCount("auditLogs", () => prisma.auditLog.count({ where: { tenantId, userId } })),
    safeCount("supplyRequests", () =>
      prisma.supplyRequest.count({ where: { tenantId, requestedById: userId } })),
    safeCount("supplyRequestApprovals", () =>
      prisma.supplyRequestApproval.count({ where: { tenantId, approverId: userId } })),
    safeCount("purchaseRequests", () =>
      prisma.purchaseRequest.count({ where: { tenantId, requestedById: userId } })),
    safeCount("purchaseRequestApprovals", () =>
      prisma.purchaseRequestApproval.count({ where: { tenantId, approverId: userId } })),
    safeCount("purchaseOrders", () =>
      prisma.purchaseOrder.count({ where: { tenantId, orderedById: userId } })),
    safeCount("deliveryNotes", () =>
      prisma.deliveryNote.count({ where: { tenantId, receivedById: userId } })),
    safeCount("approvalSteps", () =>
      prisma.approvalFlowStep.count({ where: { tenantId, approverUserId: userId } })),
    safeCount("productTransfers", () =>
      prisma.productTransfer.count({ where: { tenantId, requestedById: userId } })),
    safeCount("stockEntries", () =>
      prisma.stockEntry.count({
        where: {
          tenantId,
          OR: [{ createdById: userId }, { approvedById: userId }],
        },
      })),
    safeCount("inventoryMovements", () =>
      prisma.inventoryMovement.count({ where: { tenantId, createdById: userId } })),
  ]);

  let cashSessions = 0;
  try {
    cashSessions =
      (
        await prisma.$queryRawUnsafe(
          `
            SELECT COUNT(*)::int AS count
            FROM "cashSessions"
            WHERE "tenantId" = $1
              AND "userId" = $2
          `,
          tenantId,
          userId,
        )
      )?.[0]?.count || 0;
  } catch (error) {
    if (!isMissingRelationError(error)) {
      throw error;
    }
  }

  const ownerTenants = await safeCount("ownerTenants", () =>
    prisma.tenant.count({
      where: { id: tenantId, ownerId: userId },
    }));

  return {
    orders,
    deliveries,
    messages,
    auditLogs,
    supplyRequests,
    supplyRequestApprovals,
    purchaseRequests,
    purchaseRequestApprovals,
    purchaseOrders,
    deliveryNotes,
    approvalSteps,
    productTransfers,
    stockEntries,
    inventoryMovements,
    cashSessions,
    ownerTenants,
  };
};

const buildUserHardDeleteBlockers = (usage) => {
  const blockers = [];

  if (usage.orders > 0) blockers.push("vente(s)");
  if (usage.deliveries > 0) blockers.push("livraison(s)");
  if (usage.messages > 0) blockers.push("message(s)");
  if (usage.auditLogs > 0) blockers.push("journal d'audit");
  if (usage.supplyRequests > 0) blockers.push("requisition(s)");
  if (usage.supplyRequestApprovals > 0) blockers.push("validation(s) de requisitions");
  if (usage.purchaseRequests > 0) blockers.push("demande(s) d'achat");
  if (usage.purchaseRequestApprovals > 0) blockers.push("validation(s) de demandes d'achat");
  if (usage.purchaseOrders > 0) blockers.push("commande(s) fournisseur");
  if (usage.deliveryNotes > 0) blockers.push("bon(s) de livraison");
  if (usage.approvalSteps > 0) blockers.push("niveau(x) de validation");
  if (usage.productTransfers > 0) blockers.push("transfert(s)");
  if (usage.stockEntries > 0) blockers.push("entree(s) de stock");
  if (usage.inventoryMovements > 0) blockers.push("mouvement(s) d'inventaire");
  if (usage.cashSessions > 0) blockers.push("session(s) de caisse");
  if (usage.ownerTenants > 0) blockers.push("proprietaire du tenant");

  return blockers;
};

const hardDeleteUser = async (req, res) => {
  const { id } = req.params;

  try {
    if (id === req.user.id) {
      return res.status(400).json({
        message: "Vous ne pouvez pas supprimer definitivement votre propre compte.",
      });
    }

    const user = await prisma.user.findFirst({
      where: { id, tenantId: req.user.tenantId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
      },
    });

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    const label =
      [user.firstName, user.lastName].filter(Boolean).join(" ").trim() ||
      user.email ||
      user.phone ||
      "cet utilisateur";

    const usage = await getUserHardDeleteUsage(req.user.tenantId, id);
    const blockers = buildUserHardDeleteBlockers(usage);

    if (blockers.length) {
      return res.status(409).json({
        message: `Suppression definitive impossible pour ${label}. References detectees : ${blockers.join(
          ", ",
        )}.`,
      });
    }

    await ensurePermissionProfileTables();
    await ensureUserPreferenceTable();

    await prisma.$transaction(async (tx) => {
      try {
        await tx.$executeRawUnsafe(
          `DELETE FROM user_permission_profiles WHERE user_id = $1`,
          id,
        );
      } catch (error) {
        if (!isMissingRelationError(error)) {
          throw error;
        }
      }

      await tx.$executeRawUnsafe(
        `DELETE FROM user_preferences WHERE "tenantId" = $1 AND "userId" = $2`,
        req.user.tenantId,
        id,
      );
      await tx.user.delete({
        where: { id },
      });
    });

    return res.json({ message: "Utilisateur supprime definitivement." });
  } catch (error) {
    console.error("[USER_HARD_DELETE_ERROR]", {
      userId: id,
      tenantId: req.user?.tenantId || null,
      code: error?.code || null,
      message: error?.message || "Unknown error",
      meta: error?.meta || null,
    });

    if (error?.code === "P2003") {
      return res.status(409).json({
        message:
          "Suppression definitive impossible car le compte est encore reference dans des donnees liees.",
      });
    }

    return res.status(500).json({
      message: "Impossible de supprimer definitivement cet utilisateur.",
    });
  }
};

const updateUserPermissions = async (req, res) => {
  const { id } = req.params;
  const { permissions } = req.body || {};

  if (!Array.isArray(permissions)) {
    return res.status(400).json({ message: "permissions array required." });
  }

  const user = await prisma.user.findFirst({
    where: { id, tenantId: req.user.tenantId },
  });

  if (!user) {
    return res.status(404).json({ message: "User not found." });
  }

  const permissionRecords = await prisma.permission.findMany({
    where: { code: { in: permissions } },
  });

  await prisma.userPermission.deleteMany({ where: { userId: id } });
  await prisma.$executeRawUnsafe(
    `DELETE FROM user_permission_profiles WHERE user_id = $1`,
    id,
  );
  if (permissionRecords.length) {
    await prisma.userPermission.createMany({
      data: permissionRecords.map((perm) => ({
        userId: id,
        permissionId: perm.id,
      })),
    });
  }

  return res.json({ message: "Permissions updated." });
};

const getMyPreferences = async (req, res) => {
  const preferences = await getUserPreferences({
    tenantId: req.user.tenantId,
    userId: req.user.id,
  });

  return res.json(preferences);
};

const updateMyPreferences = async (req, res) => {
  const body = req.body || {};
  const allowedThemes = new Set(["light", "dark"]);
  const allowedPrinterModes = new Set(["browser", "local_service"]);
  const allowedColors = new Set(["blue", "red", "orange", "green", "purple", "beige", "palePink", "paleGreen"]);

  const preferences = {
    theme: allowedThemes.has(String(body.theme || "").trim())
      ? String(body.theme).trim()
      : null,
    primaryColor: allowedColors.has(String(body.primaryColor || "").trim())
      ? String(body.primaryColor).trim()
      : "green",
    secondaryColor: allowedColors.has(String(body.secondaryColor || "").trim())
      ? String(body.secondaryColor).trim()
      : "green",
    accentColor: allowedColors.has(String(body.accentColor || "").trim())
      ? String(body.accentColor).trim()
      : "green",
    printerMode: allowedPrinterModes.has(String(body.printerMode || "").trim())
      ? String(body.printerMode).trim()
      : "browser",
    printerServiceUrl: body.printerServiceUrl
      ? String(body.printerServiceUrl).trim()
      : "",
    printerName: body.printerName ? String(body.printerName).trim() : "",
    autoPrintReceipt:
      body.autoPrintReceipt === undefined ? true : Boolean(body.autoPrintReceipt),
    autoPrintClosureTicket:
      body.autoPrintClosureTicket === undefined
        ? true
        : Boolean(body.autoPrintClosureTicket),
    autoPrintGeneralClosureTicket:
      body.autoPrintGeneralClosureTicket === undefined
        ? true
        : Boolean(body.autoPrintGeneralClosureTicket),
    showSecondaryAmounts:
      body.showSecondaryAmounts === undefined
        ? true
        : Boolean(body.showSecondaryAmounts),
  };

  const updated = await upsertUserPreferences({
    tenantId: req.user.tenantId,
    userId: req.user.id,
    preferences,
  });

  return res.json(updated);
};

module.exports = {
  createUser,
  downloadUsersTemplate,
  importUsers,
  listUsers,
  getUser,
  updateUser,
  deactivateUser,
  hardDeleteUser,
  updateUserPermissions,
  getMyPreferences,
  updateMyPreferences,
};
