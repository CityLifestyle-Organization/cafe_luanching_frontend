import api from "../api/axios";
import { normalizeBlobError } from "../utilits/apiError";

// "Form Links" module (sidebar) — admin side.
// target: "contact" (Guest List) | "member" (Contact Book)

export const createFormLinkApi = async (data) => {
  const response = await api.post("/form-links", data);
  return response.data;
};

// params: { page, limit, search, target, editionEventId (id or [ids]), sortBy, sortOrder }
export const getFormLinksApi = async (params) => {
  // editionEventId=a&editionEventId=b (several ticked editions)
  const response = await api.get("/form-links", { params, paramsSerializer: { indexes: null } });
  return response.data;
};

// data: { name?, quantity?, target?, status?: "active" | "closed" }
export const updateFormLinkApi = async (id, data) => {
  const response = await api.put(`/form-links/${id}`, data);
  return response.data;
};

export const deleteFormLinkApi = async (id) => {
  const response = await api.delete(`/form-links/${id}`);
  return response.data;
};

// The address people open to fill the form.
export const buildFormLinkUrl = (token) =>
  `${window.location.origin}/form?link=${token}`;

// Excel (.xlsx) of everyone who filled this link. Returns the axios response
// (blob) - use saveBlob() from utilits/download.js to save it.
export const exportFormLinkApi = async (id) => {
  try {
    return await api.get(`/form-links/${id}/export`, { responseType: "blob" });
  } catch (error) {
    // With responseType "blob" the server's JSON error arrives as a Blob.
    throw await normalizeBlobError(error);
  }
};

// Open / Close switches of the public forms: { contact: { open }, letsRun: { open } }
// contact = /form, letsRun = /lets-run
export const getFormSwitchesApi = async () => {
  const response = await api.get("/form-links/switches");
  return response.data;
};

// name: "contact" | "letsRun", open: true | false (admin only)
export const setFormSwitchApi = async (name, open) => {
  const response = await api.put(`/form-links/switches/${name}`, { open });
  return response.data;
};