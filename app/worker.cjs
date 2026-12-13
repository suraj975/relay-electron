const { parentPort, workerData } = require("node:worker_threads");
const { scan } = require("./catalog.cjs");
const cache = new Map();
let terminals = [],
  unavailable = false;
async function pollTerminals() {
  try {
    terminals = await require("./terminals.cjs").discover();
    unavailable = false;
  } catch {
    terminals = [];
    unavailable = true;
  }
  setTimeout(pollTerminals, 5000);
}
if (process.platform === "win32") pollTerminals();
function refresh() {
  try {
    const snapshot = scan(workerData, cache, Date.now(), terminals);
    if (unavailable)
      snapshot.warnings.push(
        "Windows terminal discovery unavailable. Retrying…",
      );
    parentPort.postMessage(snapshot);
  } catch {
    parentPort.postMessage({
      rows: [],
      warnings: ["Session scan unavailable. Retrying…"],
    });
  }
  setTimeout(refresh, 1000);
}
refresh();
