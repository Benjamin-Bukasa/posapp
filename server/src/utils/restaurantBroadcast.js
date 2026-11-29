const { emitToStore } = require("../socket");
module.exports =
  (operation) =>
  async (user, ...args) => {
    const result = await operation(user, ...args);
    emitToStore(user.storeId, "restaurant:changed", {
      id: result?.id || result?.order?.id || result?.source?.id,
      revision: result?.revision || result?.order?.revision,
    });
    return result;
  };
