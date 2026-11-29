const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
// A durable local receipt prevents retrying a spool submission after an HTTP response was lost.
const createPrintDispatcher = ({ printRaw, directory }) => {
  const pending = new Map();
  return async (job) => {
    if (!job.jobId) return printRaw(job);
    if (
      !/^[a-zA-Z0-9-]{8,128}$/.test(job.jobId) ||
      !String(job.printerName || "").trim()
    )
      throw Object.assign(
        new Error("Identifiant de ticket et imprimante nommée requis."),
        { status: 400 },
      );
    const fingerprint = createHash("sha256")
      .update(`${job.printerName}\n${job.contentBase64}`)
      .digest("hex");
    const key = createHash("sha256").update(job.jobId).digest("hex");
    if (pending.has(key)) {
      if (pending.get(key).fingerprint !== fingerprint)
        throw Object.assign(
          new Error("Le ticket a changé de contenu ou d’imprimante."),
          { status: 409 },
        );
      return pending.get(key).promise;
    }
    const promise = (async () => {
      await fs.mkdir(directory, { recursive: true });
      const filename = path.join(directory, `${key}.json`);
      let record;
      try {
        record = JSON.parse(await fs.readFile(filename, "utf8"));
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      if (record && record.fingerprint !== fingerprint)
        throw Object.assign(
          new Error("Le ticket a changé de contenu ou d’imprimante."),
          { status: 409 },
        );
      if (record?.state === "DONE")
        return { ...record.result, deduplicated: true };
      if (record && !job.forceReprint)
        throw Object.assign(
          new Error(
            "L’envoi précédent est incertain. Vérifiez l’imprimante avant toute réimpression manuelle.",
          ),
          { status: 409, uncertain: true },
        );
      await fs.writeFile(
        filename,
        JSON.stringify({ state: "STARTED", fingerprint }),
        { flag: record ? "w" : "wx" },
      );
      const result = await printRaw(job);
      await fs.writeFile(
        filename,
        JSON.stringify({ state: "DONE", fingerprint, result }),
      );
      return result;
    })();
    pending.set(key, { fingerprint, promise });
    try {
      return await promise;
    } finally {
      pending.delete(key);
    }
  };
};
module.exports = { createPrintDispatcher };
