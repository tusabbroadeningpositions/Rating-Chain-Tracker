import React, { useState, useRef, useEffect } from "react";
import { auth } from "../lib/firebase";
import { 
  GoogleAuthProvider, 
  signInWithPopup, 
  signOut, 
  User, 
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  updateEmail,
  deleteUser
} from "firebase/auth";
import {
  setAccountMigrationInProgress,
  exportAccountDataForMigration,
  commitAccountMigration,
  cleanupOldAccountData
} from "../lib/firebaseService";
import { LogIn, LogOut, User as UserIcon, Shield, Key, ChevronDown, Loader2, Settings, X, CheckCircle2, AlertCircle, Eye, EyeOff } from "lucide-react";

interface AuthProps {
  user: User | null;
  isSharedView?: boolean;
  activeSchemeId?: string | null;
  authRefreshTick?: number;
  onAccountUpdated?: (updatedUser: User | null, newActiveSchemeId?: string) => void;
}

const INTERNAL_DOMAIN = "@armyratings.internal";

export default function Auth({ user, isSharedView, activeSchemeId, authRefreshTick, onAccountUpdated }: AuthProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [loginMode, setLoginMode] = useState<"google" | "username">("username");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Manage Account modal state
  const [isManageOpen, setIsManageOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [manageLoading, setManageLoading] = useState(false);
  const [manageStatus, setManageStatus] = useState<string | null>(null);
  const [manageError, setManageError] = useState<string | null>(null);
  const [manageSuccess, setManageSuccess] = useState<string | null>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const isUsernameAccount = !!user?.email?.toLowerCase().endsWith(INTERNAL_DOMAIN);
  const currentUsername = isUsernameAccount
    ? (user?.displayName || user?.email?.split("@")[0] || "")
    : (user?.displayName || user?.email?.split("@")[0] || "User");

  const openManageModal = () => {
    setNewUsername(
      isUsernameAccount
        ? (user?.email?.replace(/@armyratings\.internal$/i, "") || currentUsername)
        : currentUsername
    );
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowCurrentPw(false);
    setShowNewPw(false);
    setManageError(null);
    setManageSuccess(null);
    setManageStatus(null);
    setIsManageOpen(true);
  };

  const closeManageModal = () => {
    if (manageLoading) return;
    setIsManageOpen(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setManageError(null);
    setManageSuccess(null);
    setManageStatus(null);
  };

  const handleManageAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.email || !isUsernameAccount) return;

    setManageError(null);
    setManageSuccess(null);

    const currentLoginUsername = user.email.replace(/@armyratings\.internal$/i, "").toLowerCase().trim();
    const rawNewUsername = newUsername.trim();
    const cleanNewUsername = rawNewUsername.toLowerCase();

    if (!currentPassword) {
      setManageError("Please enter your current password to verify your identity.");
      return;
    }

    if (!cleanNewUsername) {
      setManageError("Username cannot be empty.");
      return;
    }

    if (!/^[a-zA-Z0-9._-]+$/.test(cleanNewUsername)) {
      setManageError("Username may only contain letters, numbers, periods, hyphens, and underscores (no spaces or @).");
      return;
    }

    const isChangingUsername = cleanNewUsername !== currentLoginUsername;
    const isChangingPassword = newPassword.length > 0;

    if (!isChangingUsername && !isChangingPassword) {
      setManageError("Please enter a new username or a new password to update your account.");
      return;
    }

    if (isChangingPassword) {
      if (newPassword.length < 6) {
        setManageError("New password must be at least 6 characters.");
        return;
      }
      if (newPassword !== confirmPassword) {
        setManageError("New passwords do not match.");
        return;
      }
    }

    setManageLoading(true);
    try {
      setManageStatus("Verifying current credentials...");
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);

      if (!isChangingUsername && isChangingPassword) {
        setManageStatus("Updating password...");
        await updatePassword(user, newPassword);
        setManageSuccess("Password updated successfully. All your rating schemes and records remain intact.");
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        onAccountUpdated?.(auth.currentUser);
        return;
      }

      // Username is changing
      const newInternalEmail = `${cleanNewUsername}${INTERNAL_DOMAIN}`;
      setManageStatus("Updating username...");

      try {
        await updateEmail(user, newInternalEmail);
        await updateProfile(user, { displayName: rawNewUsername });
        if (isChangingPassword) {
          setManageStatus("Updating password...");
          await updatePassword(user, newPassword);
        }
        await user.reload();
        onAccountUpdated?.(auth.currentUser);
        setManageSuccess(
          isChangingPassword
            ? `Username changed to "${rawNewUsername}" and password updated. All your data remains intact.`
            : `Username changed to "${rawNewUsername}". All your data remains intact.`
        );
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      } catch (emailErr: any) {
        if (emailErr?.code === "auth/email-already-in-use") {
          throw new Error("That username is already taken. Please choose a different username.");
        }

        const shouldMigrate =
          emailErr?.code === "auth/operation-not-allowed" ||
          (typeof emailErr?.message === "string" && emailErr.message.toLowerCase().includes("verify"));

        if (!shouldMigrate) {
          throw emailErr;
        }

        // Seamless data-preserving migration when Firebase requires email verification on updateEmail
        const oldEmail = user.email;
        const oldUid = user.uid;
        const targetPassword = isChangingPassword ? newPassword : currentPassword;

        setManageStatus("Backing up your rating schemes, records, and notes...");
        const snapshot = await exportAccountDataForMigration(oldUid);

        setAccountMigrationInProgress(true);
        try {
          setManageStatus("Creating updated username credentials...");
          let newUserCred;
          try {
            newUserCred = await createUserWithEmailAndPassword(auth, newInternalEmail, targetPassword);
          } catch (createErr: any) {
            if (createErr?.code === "auth/email-already-in-use") {
              throw new Error("That username is already taken. Please choose a different username.");
            }
            throw createErr;
          }

          await updateProfile(newUserCred.user, { displayName: rawNewUsername });

          setManageStatus("Transferring rating schemes, records, history, and notes...");
          const migrationResult = await commitAccountMigration(
            snapshot,
            newUserCred.user.uid,
            activeSchemeId
          );

          setManageStatus("Finalizing update and removing old credentials...");
          try {
            await signInWithEmailAndPassword(auth, oldEmail, currentPassword);
            await cleanupOldAccountData(snapshot);
            if (auth.currentUser && auth.currentUser.uid === oldUid) {
              await deleteUser(auth.currentUser);
            }
          } catch (cleanupErr) {
            console.warn("Cleanup warning after successful account transfer:", cleanupErr);
          }

          if (!auth.currentUser || auth.currentUser.uid !== newUserCred.user.uid) {
            await signInWithEmailAndPassword(auth, newInternalEmail, targetPassword);
          }

          setAccountMigrationInProgress(false);
          onAccountUpdated?.(auth.currentUser, migrationResult.newActiveSchemeId || undefined);

          setManageSuccess(
            isChangingPassword
              ? `Account updated! Sign in with username "${rawNewUsername}" and your new password. All rating schemes, records, and notes were preserved.`
              : `Username updated to "${rawNewUsername}"! All rating schemes, records, and notes were preserved.`
          );
          setCurrentPassword("");
          setNewPassword("");
          setConfirmPassword("");
        } finally {
          setAccountMigrationInProgress(false);
        }
      }
    } catch (err: any) {
      console.error("Manage account error:", err);
      let msg = err?.message || "Unable to update account credentials.";
      if (err?.code === "auth/wrong-password" || err?.code === "auth/invalid-credential") {
        msg = "Current password is incorrect.";
      } else if (err?.code === "auth/weak-password") {
        msg = "New password should be at least 6 characters.";
      } else if (err?.code === "auth/too-many-requests") {
        msg = "Too many attempts. Please wait a moment and try again.";
      } else if (err?.code === "auth/email-already-in-use") {
        msg = "That username is already taken. Please choose a different username.";
      }
      setManageError(msg);
    } finally {
      setManageLoading(false);
      setManageStatus(null);
    }
  };

  const handleGoogleLogin = async () => {
    const provider = new GoogleAuthProvider();
    setLoading(true);
    setError(null);
    try {
      await signInWithPopup(auth, provider);
      setIsOpen(false);
    } catch (error: any) {
      console.error("Login failed:", error);
      setError(error.message || "Google login failed");
    } finally {
      setLoading(false);
    }
  };

  const handleUsernameLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) {
      setError("Please enter both username and password");
      return;
    }

    setLoading(true);
    setError(null);
    const internalEmail = `${username.toLowerCase().trim()}${INTERNAL_DOMAIN}`;

    try {
      // First try to sign in
      try {
        await signInWithEmailAndPassword(auth, internalEmail, password);
      } catch (signInErr: any) {
        // In modern Firebase, invalid-credential is often returned instead of user-not-found.
        // To support "just giving a username/password", we try to create the user if sign-in fails.
        if (signInErr.code === "auth/user-not-found" || signInErr.code === "auth/invalid-credential") {
          try {
            const userCred = await createUserWithEmailAndPassword(auth, internalEmail, password);
            await updateProfile(userCred.user, { displayName: username });
          } catch (createErr: any) {
            // If creation fails with email-already-in-use, it means the user exists 
            // and the original sign-in error was truly an "incorrect password" case.
            if (createErr.code === "auth/email-already-in-use") {
              throw signInErr;
            }
            throw createErr;
          }
        } else {
          throw signInErr;
        }
      }
      setIsOpen(false);
    } catch (err: any) {
      console.error("Username login failed:", err);
      let msg = "Login failed";
      if (err.code === "auth/wrong-password" || err.code === "auth/invalid-credential") {
        msg = "Incorrect password for this username";
      } else if (err.code === "auth/weak-password") {
        msg = "Password should be at least 6 characters";
      } else if (err.code === "auth/operation-not-allowed") {
        msg = "Email/Password login is not enabled in Firebase Console. Please enable it in Authentication > Sign-in method.";
      } else {
        msg = err.message || "Authentication error";
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Logout failed:", error);
    }
  };

  // Suppress unused lint warnings while keeping refresh prop reactivity
  void isSharedView;
  void authRefreshTick;

  if (user && !user.isAnonymous) {
    const displayName = user.displayName || user.email?.split("@")[0] || "User";
    return (
      <>
        <div className="flex items-center gap-1.5 bg-slate-800/30 px-2 py-1 rounded border border-slate-700/50">
          <div className="flex items-center gap-1.5 border-r border-slate-700 pr-2 mr-0.5">
            {user.photoURL ? (
              <img src={user.photoURL} alt={displayName} className="w-5 h-5 rounded-full border border-slate-600" referrerPolicy="no-referrer" />
            ) : (
              <div className="w-5 h-5 rounded-full bg-slate-600 flex items-center justify-center">
                <UserIcon className="w-2.5 h-2.5 text-slate-300" />
              </div>
            )}
            <span className="text-[10px] font-bold text-slate-300 hidden sm:inline max-w-[100px] truncate uppercase tracking-wider">{displayName}</span>
          </div>
          <button
            type="button"
            onClick={openManageModal}
            className="flex items-center gap-1 px-1.5 py-1 text-[10px] font-bold text-amber-400 hover:text-amber-300 hover:bg-slate-700 rounded transition-all uppercase tracking-wider cursor-pointer"
            title="Manage Account"
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Manage Account</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="p-1 text-slate-400 hover:text-white hover:bg-slate-700 rounded transition-all cursor-pointer"
            title="Logout"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>

        {isManageOpen && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4">
            <div className="bg-slate-900 border border-slate-700 rounded-xl shadow-2xl w-full max-w-md overflow-hidden text-slate-100">
              <div className="px-5 py-4 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
                    <Settings className="w-4 h-4 text-amber-400" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-white uppercase tracking-wider">Manage Account</h2>
                    <p className="text-[11px] text-slate-400">
                      {isUsernameAccount ? "Update your username or password" : "Google Account session"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeManageModal}
                  disabled={manageLoading}
                  className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-40 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5">
                {!isUsernameAccount ? (
                  <div className="space-y-4">
                    <div className="p-3.5 rounded-lg bg-slate-800/60 border border-slate-700/80 space-y-1">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Signed In With Google</p>
                      <p className="text-sm font-semibold text-white">{user.displayName || user.email}</p>
                      {user.email && <p className="text-xs text-slate-400">{user.email}</p>}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      This profile uses Google Sign-In. Email and password changes for Google accounts are managed directly in your Google Account settings.
                    </p>
                    <div className="flex justify-end pt-2">
                      <button
                        type="button"
                        onClick={closeManageModal}
                        className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleManageAccountSubmit} className="space-y-4">
                    <div className="px-3 py-2.5 rounded-lg bg-slate-800/50 border border-slate-700/70 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Current Username</span>
                        <span className="text-xs font-bold text-amber-400">{currentUsername}</span>
                      </div>
                      <span className="text-[10px] font-semibold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded">
                        Data Preserved
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                        Current Password <span className="text-rose-400">*</span>
                      </label>
                      <div className="relative">
                        <Key className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                        <input
                          type={showCurrentPw ? "text" : "password"}
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          placeholder="Enter current password"
                          disabled={manageLoading}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg py-2 pl-9 pr-9 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500/60 transition-colors disabled:opacity-60"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCurrentPw(!showCurrentPw)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 cursor-pointer"
                          tabIndex={-1}
                        >
                          {showCurrentPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                        New Username
                      </label>
                      <div className="relative">
                        <UserIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                        <input
                          type="text"
                          value={newUsername}
                          onChange={(e) => setNewUsername(e.target.value)}
                          placeholder="Enter username"
                          disabled={manageLoading}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500/60 transition-colors disabled:opacity-60"
                        />
                      </div>
                      <p className="text-[10px] text-slate-500">Leave unchanged to keep your current username.</p>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                        New Password
                      </label>
                      <div className="relative">
                        <Key className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                        <input
                          type={showNewPw ? "text" : "password"}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Leave blank to keep current password"
                          disabled={manageLoading}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg py-2 pl-9 pr-9 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500/60 transition-colors disabled:opacity-60"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPw(!showNewPw)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 cursor-pointer"
                          tabIndex={-1}
                        >
                          {showNewPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                      <p className="text-[10px] text-slate-500">Minimum 6 characters if changing password.</p>
                    </div>

                    {newPassword.length > 0 && (
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                          Confirm New Password
                        </label>
                        <div className="relative">
                          <Key className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                          <input
                            type={showNewPw ? "text" : "password"}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Re-enter new password"
                            disabled={manageLoading}
                            className="w-full bg-slate-950 border border-slate-800 rounded-lg py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500/60 transition-colors disabled:opacity-60"
                          />
                        </div>
                      </div>
                    )}

                    {manageStatus && (
                      <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span>{manageStatus}</span>
                      </div>
                    )}

                    {manageError && (
                      <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs leading-snug">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                        <span>{manageError}</span>
                      </div>
                    )}

                    {manageSuccess && (
                      <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs leading-snug">
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                        <span>{manageSuccess}</span>
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={closeManageModal}
                        disabled={manageLoading}
                        className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {manageSuccess ? "Done" : "Cancel"}
                      </button>
                      <button
                        type="submit"
                        disabled={manageLoading}
                        className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-900 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {manageLoading ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Saving...</span>
                          </>
                        ) : (
                          <>
                            <Shield className="w-3.5 h-3.5" />
                            <span>Save Changes</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        className="main-login-trigger flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-slate-900 px-2.5 py-1.5 rounded font-bold text-[10px] transition-all shadow active:scale-95 uppercase tracking-wider"
        onClick={() => setIsOpen(!isOpen)}
      >
        <LogIn className="w-3 h-3" />
        Sign In
        <ChevronDown className={`w-3 h-3 ml-0.5 transition-transform ${isOpen ? "rotate-180" : ""}`} />
      </button>

      {isOpen && (
        <div className="absolute top-full right-0 mt-2 w-64 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl z-50 overflow-hidden">
          <div className="flex border-b border-slate-800">
            <button 
              onClick={() => { setLoginMode("google"); setError(null); }}
              className={`flex-1 py-3 text-[10px] font-bold uppercase tracking-widest transition-colors ${loginMode === "google" ? "bg-slate-800 text-amber-400" : "text-slate-500 hover:text-slate-300"}`}
            >
              Google
            </button>
            <button 
              onClick={() => { setLoginMode("username"); setError(null); }}
              className={`flex-1 py-3 text-[10px] font-bold uppercase tracking-widest transition-colors ${loginMode === "username" ? "bg-slate-800 text-amber-400" : "text-slate-500 hover:text-slate-300"}`}
            >
              Username
            </button>
          </div>

          <div className="p-4">
            {loginMode === "google" ? (
              <div className="space-y-4">
                <p className="text-[10px] text-slate-400 text-center leading-relaxed">
                  Quick and secure access using your Google account.
                </p>
                <button
                  onClick={handleGoogleLogin}
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 bg-white hover:bg-slate-100 text-slate-900 py-2 rounded font-bold text-[10px] transition-all disabled:opacity-50 uppercase tracking-wider"
                >
                  {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <img src="https://www.google.com/favicon.ico" className="w-3 h-3" alt="G" />}
                  Continue with Google
                </button>
              </div>
            ) : (
              <form onSubmit={handleUsernameLogin} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-widest ml-1">Username</label>
                  <div className="relative">
                    <UserIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-500" />
                    <input
                      type="text"
                      placeholder="e.g. leader1"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded py-2 pl-8 pr-3 text-[11px] text-white placeholder:text-slate-700 focus:outline-none focus:border-amber-500/50 transition-colors"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-[9px] font-bold text-slate-500 uppercase tracking-widest ml-1">Password</label>
                  <div className="relative">
                    <Key className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-500" />
                    <input
                      type="password"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded py-2 pl-8 pr-3 text-[11px] text-white placeholder:text-slate-700 focus:outline-none focus:border-amber-500/50 transition-colors"
                    />
                  </div>
                </div>
                {error && (
                  <p className="text-[9px] text-rose-400 bg-rose-500/10 border border-rose-500/20 px-2 py-1.5 rounded leading-tight">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-600 text-slate-900 py-2 rounded font-bold text-[10px] transition-all disabled:opacity-50 uppercase tracking-wider mt-2"
                >
                  {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Shield className="w-3 h-3" />}
                  Sign In
                </button>
              </form>
            )}
          </div>
          
          <div className="bg-slate-950/50 p-2.5 border-t border-slate-800 text-center">
            <p className="text-[8px] text-slate-600 uppercase tracking-widest font-medium">
              Secure Profile Session
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
