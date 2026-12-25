import { USER_STATUS_ACTIVE, USER_STATUS_PENDING, API_NOTIFICATIONS, API_PRESENCE, API_BASE, ROUTE_HOME } from "@constants";
import { initialAppData, AppContext } from "./appContext";
import { useContext, useEffect, useState, useCallback, useRef } from "react";
import update from "immutability-helper";
import { Toast } from "@ds";
import { playNotificationSound, getPrimaryAuthToken, getAuthToken, clearLibraryImages, AUTH_TOKEN_KEY, VICARIOUS_AUTH_TOKEN_KEY } from "@utils";
import { refreshGardenTags } from "../../utils/gardenCatalog";

const decodeToken = (token) => {
  if (!token) return {};
  try {
    const payloadPart = token.split(".")[1];
    if (!payloadPart) return {};
    const base64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + (4 - (base64.length % 4)) % 4, "=");
    const payload = JSON.parse(atob(padded));
    return {
      first_name: payload.first_name,
      last_name: payload.last_name,
      username: payload.username,
      avatar: payload.avatar,
      status: payload.status,
      email: payload.email,
      id: payload.id,
      vicarious: !!payload.vicarious,
      vicarious_by: payload.vicarious_by,
      exp: payload.exp,
    };
  } catch {
    return {};
  }
};

const vicariousTokenIsUsable = (token) => {
  const decoded = decodeToken(token);
  const expired = decoded.exp && decoded.exp * 1000 <= Date.now();
  return !!(decoded.id && decoded.vicarious && decoded.vicarious_by && !expired);
};

export const AppContextProvider = (props) => {
  const { children } = props;

  const [state, setState] = useState(initialAppData.state);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const notificationCursor = useRef({ token: null, latestId: null, request: 0, applied: 0 });

  useEffect(() => { if (!state.isLoading) refreshGardenTags(state.isAuthenticated && !state.isVicarious ? getPrimaryAuthToken() : "", API_BASE); }, [state.isLoading, state.isAuthenticated, state.isVicarious, state.user.id]);

  const refreshNotifications = useCallback(async () => {
    if (!state.isAuthenticated || state.isVicarious) return;
    const token = getPrimaryAuthToken();
    if (!token) return;
    if (notificationCursor.current.token !== token) {
      notificationCursor.current = { token, latestId: null, request: 0, applied: 0 };
    }
    const cursor = notificationCursor.current;
    const request = ++cursor.request;
    try {
      const response = await fetch(`${API_NOTIFICATIONS}/unread-count`, {
        headers: { Authorization: "Bearer " + token },
      });
      const result = await response.json();
      if (response.ok && result.success && getPrimaryAuthToken() === token && notificationCursor.current === cursor) {
        const latestId = result.data.latestId;
        if (typeof latestId === "number") {
          if (cursor.latestId !== null && latestId > cursor.latestId) playNotificationSound();
          cursor.latestId = Math.max(cursor.latestId ?? 0, latestId);
        }
        if (request > cursor.applied) {
          cursor.applied = request;
          setUnreadNotifications(result.data.count);
        }
      }
    } catch {
      // Keep the previous count until the next successful refresh.
    }
  }, [state.isAuthenticated, state.isVicarious]);

  useEffect(() => {
    if (!state.isAuthenticated || state.isVicarious) return;
    refreshNotifications();
    const timer = setInterval(refreshNotifications, 15000);
    const onFocus = () => refreshNotifications();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [state.isAuthenticated, state.isVicarious, refreshNotifications]);

  // A visible authenticated tab sends best-effort heartbeats for the primary account.
  useEffect(() => {
    if (!state.isAuthenticated) return;
    const heartbeat = () => {
      if (document.visibilityState !== "visible") return;
      const token = getPrimaryAuthToken();
      if (!token) return;
      fetch(API_PRESENCE, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    };
    heartbeat();
    const timer = setInterval(heartbeat, 30000);
    document.addEventListener("visibilitychange", heartbeat);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", heartbeat);
    };
  }, [state.isAuthenticated, state.user.id]);

  function toggleMenu() {
    setState((prevState) =>
      update(prevState, {
        isModalOpen: { $set: !prevState.isModalOpen },
      }),
    );
  }

  function toggleLearnMenu() {
    setState((prevState) =>
      update(prevState, {
        isLearnMenuOpen: { $set: !prevState.isLearnMenuOpen },
      }),
    );
  }

  function openLearnMenu() {
    setState((prevState) =>
      update(prevState, {
        isLearnMenuOpen: { $set: true },
      }),
    );
  }

  function closeLearnMenu() {
    setState((prevState) =>
      update(prevState, {
        isLearnMenuOpen: { $set: false },
      }),
    );
  }

  // Read the primary login and, when present, the read-only visiting identity.
  function setupAuth() {
    const primaryToken = getPrimaryAuthToken();
    const primaryUser = decodeToken(primaryToken);
    if (!primaryToken || !primaryUser.id) {
      localStorage.removeItem(VICARIOUS_AUTH_TOKEN_KEY);
      setState((prevState) =>
        update(prevState, {
          isAuthenticated: { $set: false },
          isLoading: { $set: false },
          isVicarious: { $set: false },
          auth: { $set: {} },
          user: { $set: {} },
        }),
      );
      return;
    }
    let vicariousToken = localStorage.getItem(VICARIOUS_AUTH_TOKEN_KEY);
    let visiting = false;
    if (vicariousToken) {
      if (vicariousTokenIsUsable(vicariousToken)) visiting = true;
      else localStorage.removeItem(VICARIOUS_AUTH_TOKEN_KEY);
    }
    const userData = visiting ? decodeToken(vicariousToken) : primaryUser;
    setState((prevState) =>
      update(prevState, {
        isPending: {
          $set:
            userData.status === USER_STATUS_PENDING &&
            userData.status !== USER_STATUS_ACTIVE,
        },
        isActive: {
          $set:
            userData.status === USER_STATUS_ACTIVE &&
            userData.status !== USER_STATUS_PENDING,
        },
        isAuthenticated: { $set: true },
        isLoading: { $set: false },
        isVicarious: { $set: visiting },
        user: { $set: userData },
        auth: { $set: visiting ? vicariousToken : primaryToken },
      }),
    );
  }

  // Function to decode the effective JWT token and get user data
  function getUserFromToken() {
    const vicariousToken = localStorage.getItem(VICARIOUS_AUTH_TOKEN_KEY);
    if (vicariousToken) {
      if (vicariousTokenIsUsable(vicariousToken)) return decodeToken(vicariousToken);
      localStorage.removeItem(VICARIOUS_AUTH_TOKEN_KEY);
    }
    return decodeToken(getAuthToken());
  }

  // Logout removes the primary login and any active library visit.
  function logout() {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(VICARIOUS_AUTH_TOKEN_KEY);
    clearLibraryImages();
    notificationCursor.current = { token: null, latestId: null, request: 0, applied: 0 };
    setUnreadNotifications(0);
    setState((prevState) =>
      update(prevState, {
        isAuthenticated: { $set: false },
        isVicarious: { $set: false },
        auth: { $set: {} },
        user: { $set: {} },
      }),
    );
  }

  // Leave the visited library while keeping the primary account signed in.
  const exitVicarious = useCallback(() => {
    localStorage.removeItem(VICARIOUS_AUTH_TOKEN_KEY);
    notificationCursor.current = { token: null, latestId: null, request: 0, applied: 0 };
    setUnreadNotifications(0);
    if (typeof window !== "undefined") window.location.assign(ROUTE_HOME);
  }, []);

  useEffect(() => {
    if (!state.isAuthenticated || !state.isVicarious) return;
    const expiresAt = Number(state.user?.exp) * 1000;
    if (!expiresAt) return;
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) {
      exitVicarious();
      return;
    }
    const timer = setTimeout(exitVicarious, Math.min(remaining, 2147483647));
    return () => clearTimeout(timer);
  }, [state.isAuthenticated, state.isVicarious, state.user?.exp, exitVicarious]);

  // Show toast with given parameters
  const showToast = useCallback((toast) => {
    setState((prevState) =>
      update(prevState, {
        toast: { $set: toast },
      }),
    );
  }, []);

  // Hide toast
  const handleHideToast = useCallback(() => {
    setState((prevState) =>
      update(prevState, {
        toast: { $set: null },
      }),
    );
  }, []);

  useEffect(() => {
    setupAuth();
  }, []);

  return (
    <AppContext.Provider
      value={{
        getUserFromToken,
        toggleMenu,
        toggleLearnMenu,
        openLearnMenu,
        closeLearnMenu,
        setupAuth,
        showToast,
        unreadNotifications,
        refreshNotifications,
        logout,
        exitVicarious,
        state,
      }}
    >
      <Toast
        onClose={handleHideToast}
        resetKey={state.toast}
        type={state.toast?.type}
        open={!!state.toast}
      >
        {state.toast?.message}
      </Toast>
      {children}
    </AppContext.Provider>
  );
};

export function useAppContext() {
  const context = useContext(AppContext);

  if (!context) {
    throw new Error("useAppContext must be used within an AppContextProvider");
  }

  return context;
}
