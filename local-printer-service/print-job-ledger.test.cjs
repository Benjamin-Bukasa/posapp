const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createPrintDispatcher } = require("./src/printJobLedger");
const job = {
  jobId: "job-12345678",
  printerName: "Cuisine",
  contentBase64: "SGVsbG8=",
};
const setup = async (t) => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "posapp-print-ledger-"),
  );
  t.after(async () => {
    if (!directory.startsWith(path.join(os.tmpdir(), "posapp-print-ledger-")))
      throw Error("Unexpected cleanup path");
    await fs.rm(directory, { recursive: true, force: true });
  });
  return directory;
};
test("concurrent submissions and a new process reuse the same accepted print job", async (t) => {
  const directory = await setup(t);
  let calls = 0;
  const printRaw = async () => {
    calls++;
    return { accepted: true };
  };
  const dispatch = createPrintDispatcher({ printRaw, directory });
  await Promise.all([dispatch(job), dispatch(job)]);
  assert.equal(calls, 1);
  const restarted = createPrintDispatcher({ printRaw, directory });
  assert.equal((await restarted(job)).deduplicated, true);
  assert.equal(calls, 1);
});
test("an uncertain submission is not retried automatically and needs explicit manual confirmation", async (t) => {
  const directory = await setup(t);
  let calls = 0;
  const dispatch = createPrintDispatcher({
    directory,
    printRaw: async () => {
      calls++;
      if (calls === 1) throw Error("Disconnected during spool");
      return { accepted: true };
    },
  });
  await assert.rejects(dispatch(job));
  await assert.rejects(
    dispatch(job),
    (error) => error.status === 409 && error.uncertain,
  );
  assert.equal(calls, 1);
  await dispatch({ ...job, forceReprint: true });
  assert.equal(calls, 2);
});
test("a job cannot silently switch from the kitchen to the cashier printer", async (t) => {
  const directory = await setup(t);
  const dispatch = createPrintDispatcher({
    directory,
    printRaw: async () => ({ accepted: true }),
  });
  await dispatch(job);
  await assert.rejects(
    dispatch({ ...job, printerName: "Caisse" }),
    (error) => error.status === 409,
  );
  await assert.rejects(
    dispatch({ ...job, jobId: "job-empty-printer", printerName: "" }),
    (error) => error.status === 400,
  );
});
