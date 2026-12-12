import api from "../api/axios";

// "Invitation QR Cards" (separate from Invitation Cards)
export const listInviteQrApi = async (params) => (await api.get("/invite-qr", { params })).data;

// body: { all: true } or { ids: [...] } (+ includeSent: true to re-send)
export const sendInviteQrApi = async (body) => (await api.post("/invite-qr/send", body)).data;

export const resetStuckInviteQrApi = async () => (await api.post("/invite-qr/reset-stuck")).data;

// JPG Blob: sample card with a sample QR
export const previewInviteQrApi = async (name) =>
  (await api.get("/invite-qr/preview", { params: { name }, responseType: "blob" })).data;
