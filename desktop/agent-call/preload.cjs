"use strict";
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("call", {
  run: (method, params) => ipcRenderer.invoke("private-call", method, params),
  events: listener => ipcRenderer.on("private-call-event", (_event, value) => listener(value)),
});
