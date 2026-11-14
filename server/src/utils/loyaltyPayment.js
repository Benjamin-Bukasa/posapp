const calculateLoyaltyPayment = ({ total, points = 0, customer, pointValue, reservedPoints = 0 }) => {
  const fail = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  if (typeof points !== "number" || !Number.isSafeInteger(points) || points < 0) {
    fail("Le nombre de points à utiliser doit être un entier positif.");
  }
  if (!points) return { loyaltyPointsUsed: 0, loyaltyAmount: 0, total };
  if (!customer) fail("Sélectionnez un client pour payer avec ses points de fidélité.");
  if (!Number.isFinite(pointValue) || pointValue <= 0) fail("Configurez la valeur d’un point dans le programme de fidélité actif.");
  if (points + reservedPoints > Number(customer.points || 0)) fail("Le solde de points de fidélité est insuffisant.");
  const amountCents = Math.round(points * pointValue * 100);
  const totalCents = Math.round(total * 100);
  if (amountCents <= 0 || amountCents > totalCents) fail("La valeur des points doit être positive et ne pas dépasser le montant à payer.");
  return { loyaltyPointsUsed: points, loyaltyAmount: amountCents / 100, total: (totalCents - amountCents) / 100 };
};

const debitLoyaltyPoints = async (tx, { id, tenantId, points }) => {
  if (!points) return;
  const result = await tx.customer.updateMany({
    where: { id, tenantId, points: { gte: points } },
    data: { points: { decrement: points } },
  });
  if (result.count !== 1) throw Object.assign(new Error("Le solde de points a changé. Rechargez le client avant de réessayer."), { status: 409 });
};
module.exports = { calculateLoyaltyPayment, debitLoyaltyPoints };
