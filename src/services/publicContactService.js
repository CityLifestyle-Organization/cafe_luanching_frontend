import publicApi from "../api/publicApi";

// Public (no login) contact form at /city-lifestyle.
// Uses publicApi (no auth header, no "401 -> go to login" redirect).

// Category dropdown: [{ _id, name }]
// `form` = "creator" for the /creator page (its only category is "Creator").
export const getPublicCategoriesApi = async (form = "") => {
  const response = await publicApi.get("/public/contact/categories", {
    params: form ? { form } : undefined,
  });
  return response.data;
};

// `formData` is the same multipart FormData the admin form builds.
// `linkToken` = the token of a "Share Form Link" (counts one place on it).
export const submitPublicContactApi = async (formData, linkToken = "", form = "") => {
  const params = {};
  if (linkToken) params.link = linkToken;
  if (form) params.form = form;
  const response = await publicApi.post("/public/contact", formData, {
    params: Object.keys(params).length ? params : undefined,
  });
  return response.data;
};

// Info for a shared form link: { name, quantity, usedCount, remaining,
// available, message }
export const getPublicFormLinkApi = async (token) => {
  const response = await publicApi.get(`/public/contact/link/${token}`);
  return response.data;
};

// Is the plain /form (no ?link=) open? -> { data: { open } }  (set from the admin panel)
export const getPublicFormStatusApi = async () => {
  const response = await publicApi.get("/public/contact/status");
  return response.data;
};