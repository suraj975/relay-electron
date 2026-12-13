const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("relay", {
  read: () => ipcRenderer.invoke("read"),
  act: (type, id) => ipcRenderer.invoke("action", type, id),
  observe: (fn) => ipcRenderer.on("snapshot", (_, s) => fn(s)),
  focus: (fn) => ipcRenderer.on("focus-session", (_, id) => fn(id)),
});
