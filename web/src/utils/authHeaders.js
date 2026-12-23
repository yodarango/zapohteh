export const AUTH_TOKEN_KEY = "auth";
export const VICARIOUS_AUTH_TOKEN_KEY = "auth_vicarious";

export const getPrimaryAuthToken = () =>
  localStorage.getItem(AUTH_TOKEN_KEY);

export const getAuthToken = () =>
  localStorage.getItem(VICARIOUS_AUTH_TOKEN_KEY) || getPrimaryAuthToken();

export const authHeaders = (contentType = "application/json") => {
  const headers = {
    Authorization: "Bearer " + getAuthToken(),
  };
  if (contentType) {
    headers["Content-Type"] = contentType;
  }
  return headers;
};
