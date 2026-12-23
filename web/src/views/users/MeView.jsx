import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Input, Modal, Thumbnail } from "@ds";
import { AvatarPicker } from "@ds";
import { avatars } from "@images";
import {
  API_POST_UPDATE_PROFILE,
  API_POST_CHANGE_PASSWORD,
  API_PROFILE_SHARING,
  API_USERS,
  ROUTE_HOME,
} from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";

export const MeView = () => {
  const navigate = useNavigate();
  const { state, showToast, setupAuth } = useAppContext();
  const user = state?.user || {};
  const isVicarious = !!state?.isVicarious;

  const [firstName, setFirstName] = useState(user.first_name || "");
  const [lastName, setLastName] = useState(user.last_name || "");
  const [username, setUsername] = useState(user.username || "");
  const [email, setEmail] = useState(user.email || "");
  const [avatar, setAvatar] = useState(user.avatar || "");
  const [saving, setSaving] = useState(false);
  const [showAvatarModal, setShowAvatarModal] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);

  const [sharingVisibility, setSharingVisibility] = useState("private");
  const [selectedViewerIds, setSelectedViewerIds] = useState(() => new Set());
  const [sharingUsers, setSharingUsers] = useState([]);
  const [sharingLoading, setSharingLoading] = useState(false);
  const [sharingSaving, setSharingSaving] = useState(false);
  const [sharingError, setSharingError] = useState("");
  const [viewerSearch, setViewerSearch] = useState("");

  useEffect(() => {
    if (isVicarious) navigate(ROUTE_HOME, { replace: true });
  }, [isVicarious, navigate]);

  useEffect(() => {
    if (isVicarious) return;
    let active = true;
    const controller = new AbortController();
    setSharingLoading(true);
    setSharingError("");
    Promise.all([
      fetch(API_PROFILE_SHARING, { headers: authHeaders(), cache: "no-store", signal: controller.signal }),
      fetch(API_USERS, { headers: authHeaders(), cache: "no-store", signal: controller.signal }),
    ])
      .then(async ([sharingResponse, usersResponse]) => {
        const sharingResult = await sharingResponse.json();
        const usersResult = await usersResponse.json();
        if (!sharingResponse.ok || !sharingResult.success) throw new Error(sharingResult.errors || "Could not load sharing settings");
        if (!usersResponse.ok || !usersResult.success) throw new Error(usersResult.errors || "Could not load users");
        if (!active) return;
        setSharingVisibility(sharingResult.data?.visibility || "private");
        setSelectedViewerIds(new Set((sharingResult.data?.viewer_ids || []).map(String)));
        setSharingUsers((usersResult.data?.users || []).filter((item) => !item.is_self && item.status === "active"));
      })
      .catch((err) => {
        if (active && err.name !== "AbortError") setSharingError(err.message || "Could not load library sharing");
      })
      .finally(() => { if (active) setSharingLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [isVicarious]);

  const toggleViewer = (viewerId) => {
    const key = String(viewerId);
    setSelectedViewerIds((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSaveSharing = async () => {
    if (sharingSaving) return;
    setSharingSaving(true);
    setSharingError("");
    try {
      const viewerIds = sharingVisibility === "selected"
        ? Array.from(selectedViewerIds).map(Number).filter((id) => Number.isInteger(id) && id > 0)
        : [];
      const response = await fetch(API_PROFILE_SHARING, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ visibility: sharingVisibility, viewer_ids: viewerIds }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.errors || "Could not save library sharing");
      setSharingVisibility(result.data?.visibility || sharingVisibility);
      setSelectedViewerIds(new Set((result.data?.viewer_ids || []).map(String)));
      showToast({ type: "success", message: "Library sharing saved" });
    } catch (err) {
      const message = err.message || "Could not save library sharing";
      setSharingError(message);
      showToast({ type: "danger", message });
    } finally {
      setSharingSaving(false);
    }
  };

  const chosenAvatar = avatars.find((a) => a.pathName === avatar) || {};
  const displayName =
    [firstName, lastName].filter(Boolean).join(" ") || user.first_name || "User";

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!username.trim() || !email.trim()) {
      showToast({ type: "danger", message: "Username and email are required" });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(API_POST_UPDATE_PROFILE, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          username: username.trim(),
          email: email.trim(),
          avatar: avatar.trim(),
        }),
      });
      const result = await res.json();
      if (result.error || !result.success) {
        showToast({
          type: "danger",
          message: String(result.error || "Failed to update profile"),
        });
      } else {
        if (result.data?.AuthToken) {
          localStorage.setItem(
            "auth",
            result.data.AuthToken.replace("Bearer ", ""),
          );
          setupAuth();
        }
        showToast({ type: "success", message: "Profile updated" });
      }
    } catch (err) {
      showToast({ type: "danger", message: err.message || "Update failed" });
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!newPassword.trim() || newPassword.length < 6) {
      showToast({
        type: "danger",
        message: "Password must be at least 6 characters",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast({ type: "danger", message: "Passwords do not match" });
      return;
    }
    setChangingPassword(true);
    try {
      const res = await fetch(API_POST_CHANGE_PASSWORD, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ new_password: newPassword }),
      });
      const result = await res.json();
      if (result.error || !result.success) {
        showToast({
          type: "danger",
          message: String(result.error || "Failed to change password"),
        });
      } else {
        showToast({ type: "success", message: "Password changed" });
        setNewPassword("");
        setConfirmPassword("");
      }
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "Password change failed",
      });
    } finally {
      setChangingPassword(false);
    }
  };

  const viewerQuery = viewerSearch.trim().toLowerCase();
  const visibleSharingUsers = sharingUsers.filter((item) => {
    if (!viewerQuery) return true;
    const fullName = [item.first_name, item.last_name].filter(Boolean).join(" ").toLowerCase();
    return item.username.toLowerCase().includes(viewerQuery) || fullName.includes(viewerQuery);
  });

  const sharingOptions = [
    { value: "private", label: "Private", description: "Only you can access your library." },
    { value: "selected", label: "Selected users", description: "Only the users you choose can visit your library." },
    { value: "all", label: "Everyone", description: "Any signed-in user can visit your library." },
  ];

  return (
    <section>
      <h1 className='mb-1 text-2xl font-bold text-dr-text'>My Profile</h1>
      <p className='mb-6 text-sm text-dr-text-muted'>Manage your account.</p>

      <div className='mb-6 flex items-center gap-4'>
        <div className='flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-dr-accent-light text-2xl font-bold text-dr-accent'>
          {chosenAvatar.image ? (
            <Thumbnail
              src={chosenAvatar.image}
              alt={displayName}
              className='h-full w-full rounded-full object-cover'
            />
          ) : (
            displayName.charAt(0).toUpperCase()
          )}
        </div>
        <Button secondary onClick={() => setShowAvatarModal(true)}>
          Change avatar
        </Button>
      </div>

      <form
        onSubmit={handleSaveProfile}
        className='mb-8 rounded-2xl border border-dr-border bg-dr-surface p-4'
      >
        <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
          <div>
            <label className='mb-1 block text-sm font-medium text-dr-text'>
              First name
            </label>
            <Input
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
            />
          </div>
          <div>
            <label className='mb-1 block text-sm font-medium text-dr-text'>
              Last name
            </label>
            <Input
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
            />
          </div>
          <div>
            <label className='mb-1 block text-sm font-medium text-dr-text'>
              Username
            </label>
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div>
            <label className='mb-1 block text-sm font-medium text-dr-text'>
              Email
            </label>
            <Input value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        </div>
        <div className='mt-4 flex justify-end'>
          <Button primary isLoading={saving}>
            Save profile
          </Button>
        </div>
      </form>

      <section className='mb-8 rounded-2xl border border-dr-border bg-dr-surface p-4'>
        <h2 className='mb-1 text-lg font-semibold text-dr-text'>Library sharing</h2>
        <p className='mb-4 text-sm text-dr-text-muted'>
          Let other people visit your library in read-only mode. Visitors never see private notes, highlights, or quotes and cannot change anything.
        </p>
        {sharingError && <p className='mb-3 text-sm text-dr-danger' role='alert'>{sharingError}</p>}
        <div className='space-y-2'>
          {sharingOptions.map((option) => (
            <label
              key={option.value}
              className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-3 transition-colors ${sharingVisibility === option.value ? "border-dr-accent bg-dr-accent-light" : "border-dr-border bg-dr-surface hover:bg-dr-surface-light"}`}
            >
              <input
                type='radio'
                name='library-sharing'
                value={option.value}
                checked={sharingVisibility === option.value}
                onChange={() => setSharingVisibility(option.value)}
                className='mt-1 accent-dr-accent'
              />
              <span className='min-w-0'>
                <span className='block text-sm font-semibold text-dr-text'>{option.label}</span>
                <span className='block text-xs text-dr-text-muted'>{option.description}</span>
              </span>
            </label>
          ))}
        </div>
        {sharingVisibility === "selected" && (
          <div className='mt-4 rounded-xl border border-dr-border bg-dr-surface-light p-3'>
            <label className='mb-2 block text-sm font-medium text-dr-text' htmlFor='sharing-user-search'>
              Choose who can visit
            </label>
            <Input
              id='sharing-user-search'
              value={viewerSearch}
              onChange={(e) => setViewerSearch(e.target.value)}
              placeholder='Search users by name or username'
            />
            {sharingLoading ? (
              <p className='mt-3 text-sm text-dr-text-muted'>Loading users…</p>
            ) : visibleSharingUsers.length === 0 ? (
              <p className='mt-3 text-sm text-dr-text-muted'>No matching users.</p>
            ) : (
              <div className='mt-3 grid max-h-64 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2'>
                {visibleSharingUsers.map((item) => {
                  const selected = selectedViewerIds.has(String(item.id));
                  const memberName = [item.first_name, item.last_name].filter(Boolean).join(" ") || item.username;
                  return (
                    <label
                      key={item.id}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${selected ? "border-dr-accent bg-dr-accent-light" : "border-dr-border bg-dr-surface"}`}
                    >
                      <input
                        type='checkbox'
                        checked={selected}
                        onChange={() => toggleViewer(item.id)}
                        className='accent-dr-accent'
                      />
                      <span className='min-w-0'>
                        <span className='block truncate font-medium text-dr-text'>{memberName}</span>
                        <span className='block truncate text-xs text-dr-text-muted'>@{item.username}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <div className='mt-4 flex justify-end'>
          <Button type='button' primary isLoading={sharingSaving} disabled={sharingLoading} onClick={handleSaveSharing}>
            Save sharing
          </Button>
        </div>
      </section>

      <form
        onSubmit={handleChangePassword}
        className='rounded-2xl border border-dr-border bg-dr-surface p-4'
      >
        <h2 className='mb-4 text-lg font-semibold text-dr-text'>Password</h2>
        <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
          <div>
            <label className='mb-1 block text-sm font-medium text-dr-text'>
              New password
            </label>
            <Input
              type='password'
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div>
            <label className='mb-1 block text-sm font-medium text-dr-text'>
              Confirm password
            </label>
            <Input
              type='password'
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
        </div>
        <div className='mt-4 flex justify-end'>
          <Button primary isLoading={changingPassword}>
            Change password
          </Button>
        </div>
      </form>

      <Modal
        title='Choose an avatar'
        open={showAvatarModal}
        onClose={() => setShowAvatarModal(false)}
        showWaves={false}
      >
        <AvatarPicker
          onSave={(path) => {
            setAvatar(path);
            setShowAvatarModal(false);
          }}
        />
      </Modal>
    </section>
  );
};
