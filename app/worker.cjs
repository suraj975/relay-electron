const { parentPort, workerData } = require("node:worker_threads");
const { scan } = require("./catalog.cjs");
const cache = new Map();
function refresh() {
  try {
    parentPort.postMessage(scan(workerData, cache));
  } catch {
    parentPort.postMessage({
      rows: [],
      warnings: ["Session scan unavailable. Retrying…"],
    });
  }
  setTimeout(refresh, 1000);
}
refresh();
