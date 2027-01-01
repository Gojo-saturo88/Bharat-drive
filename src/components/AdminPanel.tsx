import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  HardDrive,
  Loader2,
  Lock,
  LogOut,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ALL_MODEL_CATEGORIES,
  CATEGORY_LABELS,
  isVehicleCategory,
  MAX_MODEL_BYTES,
  TRIANGLE_WARN_THRESHOLD,
  type CustomModelMeta,
  type ModelCategory,
} from '../shared/customModels.ts';
import { ModelPreview3D } from './ModelPreview3D.tsx';

interface AdminStatus {
  configured: boolean;
  envConfigured: boolean;
  needsSetup: boolean;
  authenticated: boolean;
  storage: string;
  maxBytes: number;
}

interface EditorState {
  name: string;
  category: ModelCategory;
  scale: number;
  rotationX: number;
  rotationY: number;
  rotationZ: number;
  heightOffset: number;
  speed: number;
  handling: number;
  enabled: boolean;
  triangleCount: number;
}

const DEFAULT_EDITOR: EditorState = {
  name: '',
  category: 'car',
  scale: 1,
  rotationX: 0,
  rotationY: 0,
  rotationZ: 0,
  heightOffset: 0,
  speed: 1,
  handling: 1,
  enabled: true,
  triangleCount: 0,
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function goHome() {
  window.location.assign('/');
}

export function AdminPanel() {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  // Session token stays strictly in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [models, setModels] = useState<CustomModelMeta[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [editor, setEditor] = useState<EditorState>(DEFAULT_EDITOR);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showNotice = useCallback((kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => setNotice((curr) => (curr?.text === text ? null : curr)), 4000);
  }, []);

  const fetchStatus = useCallback(async (bearer?: string | null) => {
    try {
      const res = await fetch('/api/admin/status', {
        headers: bearer ? { Authorization: `Bearer ${bearer}` } : undefined,
      });
      if (!res.ok) throw new Error('Unable to reach server.');
      const data = (await res.json()) as AdminStatus;
      setStatus(data);
    } catch {
      setStatus(null);
      setAuthError('Could not connect to server.');
    }
  }, []);

  const fetchModels = useCallback(
    async (bearer: string) => {
      setLoadingModels(true);
      try {
        const res = await fetch('/api/admin/models', {
          headers: { Authorization: `Bearer ${bearer}` },
        });
        if (res.status === 401) {
          setToken(null);
          await fetchStatus(null);
          return;
        }
        if (!res.ok) throw new Error('Failed to load models.');
        const data = (await res.json()) as { models: CustomModelMeta[] };
        setModels(data.models ?? []);
      } catch (err) {
        showNotice('err', err instanceof Error ? err.message : 'Failed to load models.');
      } finally {
        setLoadingModels(false);
      }
    },
    [fetchStatus, showNotice],
  );

  useEffect(() => {
    void fetchStatus(null);
  }, [fetchStatus]);

  useEffect(() => {
    if (token) void fetchModels(token);
  }, [token, fetchModels]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const endpoint = status?.needsSetup ? '/api/admin/setup' : '/api/admin/login';
      if (status?.needsSetup) {
        if (password.length < 8) {
          setAuthError('Use at least 8 characters for the admin password.');
          return;
        }
        if (password !== confirmPassword) {
          setAuthError('Passwords do not match.');
          return;
        }
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Authentication failed.');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setToken(data.token);
      await fetchStatus(data.token);
    } catch {
      setAuthError('Network error during sign-in.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    if (token) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    setToken(null);
    setModels([]);
    setSelectedId(null);
    setPendingFile(null);
    setEditor(DEFAULT_EDITOR);
    await fetchStatus(null);
  };

  const handleSelectModel = (m: CustomModelMeta) => {
    setPendingFile(null);
    setSelectedId(m.id);
    setConfirmDeleteId(null);
    setEditor({
      name: m.name,
      category: m.category,
      scale: m.scale,
      rotationX: m.rotationX,
      rotationY: m.rotationY,
      rotationZ: m.rotationZ,
      heightOffset: m.heightOffset,
      speed: m.speed,
      handling: m.handling,
      enabled: m.enabled,
      triangleCount: m.triangleCount,
    });
  };

  const handlePickFile = (file: File | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.glb')) {
      showNotice('err', 'Only .glb files are supported.');
      return;
    }
    if (file.size > MAX_MODEL_BYTES) {
      showNotice('err', `File exceeds 20 MB limit (${formatBytes(file.size)}).`);
      return;
    }
    setSelectedId(null);
    setConfirmDeleteId(null);
    setPendingFile(file);
    setEditor({
      ...DEFAULT_EDITOR,
      name: file.name.replace(/\.glb$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 60) || 'Custom Model',
    });
  };

  const handleUpload = async () => {
    if (!token || !pendingFile) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/models/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/octet-stream',
          'x-file-name': encodeURIComponent(pendingFile.name),
          'x-model-name': encodeURIComponent(editor.name.trim() || pendingFile.name.replace(/\.glb$/i, '')),
          'x-model-category': encodeURIComponent(editor.category),
          'x-model-scale': String(editor.scale),
          'x-model-rot-x': String(editor.rotationX),
          'x-model-rot-y': String(editor.rotationY),
          'x-model-rot-z': String(editor.rotationZ),
          'x-model-height': String(editor.heightOffset),
          'x-model-speed': String(editor.speed),
          'x-model-handling': String(editor.handling),
          'x-model-enabled': String(editor.enabled),
          'x-model-triangles': String(editor.triangleCount),
        },
        body: pendingFile,
      });
      const data = (await res.json()) as { model?: CustomModelMeta; error?: string };
      if (!res.ok || !data.model) {
        showNotice('err', data.error || 'Upload failed.');
        return;
      }
      setModels((prev) => [data.model!, ...prev]);
      setPendingFile(null);
      setSelectedId(data.model.id);
      showNotice('ok', `Uploaded "${data.model.name}".`);
    } catch {
      showNotice('err', 'Network error while uploading model.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveChanges = async () => {
    if (!token || !selectedId) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/models/${encodeURIComponent(selectedId)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(editor),
      });
      const data = (await res.json()) as { model?: CustomModelMeta; error?: string };
      if (!res.ok || !data.model) {
        showNotice('err', data.error || 'Save failed.');
        return;
      }
      setModels((prev) => prev.map((m) => (m.id === data.model!.id ? data.model! : m)));
      showNotice('ok', `Saved "${data.model.name}".`);
    } catch {
      showNotice('err', 'Network error while saving changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (m: CustomModelMeta) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/admin/models/${encodeURIComponent(m.id)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ enabled: !m.enabled }),
      });
      const data = (await res.json()) as { model?: CustomModelMeta; error?: string };
      if (!res.ok || !data.model) {
        showNotice('err', data.error || 'Could not update status.');
        return;
      }
      setModels((prev) => prev.map((item) => (item.id === m.id ? data.model! : item)));
      if (selectedId === m.id) {
        setEditor((prev) => ({ ...prev, enabled: data.model!.enabled }));
      }
    } catch {
      showNotice('err', 'Network error updating status.');
    }
  };

  const handleDelete = async (id: string) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/admin/models/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        showNotice('err', data.error || 'Delete failed.');
        return;
      }
      setModels((prev) => prev.filter((m) => m.id !== id));
      if (selectedId === id) {
        setSelectedId(null);
        setEditor(DEFAULT_EDITOR);
      }
      setConfirmDeleteId(null);
      showNotice('ok', 'Model deleted.');
    } catch {
      showNotice('err', 'Network error deleting model.');
    }
  };

  const selectedModel = selectedId ? models.find((m) => m.id === selectedId) ?? null : null;
  const isVehicle = isVehicleCategory(editor.category);

  // Unauthenticated gate
  if (!token) {
    return (
      <div className="h-screen w-full bg-[#0B0E14] text-[#F4F6F9] overflow-y-auto admin-scroll flex flex-col items-center justify-center p-4">
        <div className="w-[min(420px,100%)] bg-[#111722] border border-white/12 rounded-2xl p-6 shadow-2xl space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-400/35">
                <Lock className="w-5 h-5 text-amber-400" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold leading-tight">Model Admin</h1>
                <p className="text-xs text-[#94A3B8]">Bharat Drive · /admin</p>
              </div>
            </div>
            <button
              type="button"
              onClick={goHome}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/12 text-xs text-[#CBD5E1] hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Game
            </button>
          </div>

          {!status ? (
            <div className="flex items-center justify-center py-8 text-xs text-[#94A3B8] gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
              <span>Checking server status…</span>
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-3.5">
              {status.needsSetup ? (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-100 leading-relaxed">
                  <strong>First-run setup:</strong> <code>ADMIN_PASSWORD</code> is not set yet. Choose an admin password now (8+ characters), or set <code>ADMIN_PASSWORD</code> in Settings → Secrets.
                </div>
              ) : (
                <p className="text-xs text-[#94A3B8]">
                  Enter your server admin password to upload, preview, and manage custom <code>.glb</code> models.
                </p>
              )}

              <div>
                <label htmlFor="admin-pw" className="block text-xs text-[#CBD5E1] mb-1">
                  {status.needsSetup ? 'Create Admin Password' : 'Admin Password'}
                </label>
                <input
                  id="admin-pw"
                  type="password"
                  autoComplete={status.needsSetup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm rounded-lg bg-white/5 border border-white/15 text-white focus:outline-none focus:border-amber-400"
                />
              </div>

              {status.needsSetup && (
                <div>
                  <label htmlFor="admin-pw-confirm" className="block text-xs text-[#CBD5E1] mb-1">
                    Confirm Password
                  </label>
                  <input
                    id="admin-pw-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white/5 border border-white/15 text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
              )}

              {authError && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-950/80 border border-red-400/40 text-xs text-red-200">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0E14] text-sm font-bold disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
              >
                {authBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{status.needsSetup ? 'Claim Admin Access' : 'Sign In'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-full bg-[#0B0E14] text-[#F4F6F9] overflow-y-scroll admin-scroll">
      {/* Shared hidden file input triggered by header Upload button & drop zone */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".glb,model/gltf-binary"
        className="hidden"
        onChange={(e) => {
          handlePickFile(e.target.files?.[0] ?? null);
          e.currentTarget.value = '';
        }}
      />

      {/* Top Bar */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#0B0E14]/95 border-b border-white/10">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={goHome}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/12 text-xs text-[#CBD5E1] hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Game
          </button>
          <div>
            <h1 className="font-display text-lg font-bold leading-tight">3D Model Admin Panel</h1>
            <p className="text-[11px] text-[#94A3B8]">Upload &amp; configure .glb assets (max 20 MB)</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0E14] text-xs font-bold shadow cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload .glb
          </button>
          <span className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/12 text-[11px] text-[#CBD5E1]">
            <HardDrive className="w-3.5 h-3.5 text-amber-400" />
            Server Disk Storage
          </span>
          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/12 text-xs text-[#CBD5E1] hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      {/* Notice toast */}
      {notice && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#111722] border border-white/15 shadow-2xl text-xs">
          {notice.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      <main className="max-w-7xl mx-auto p-5 pb-16 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Upload + Model List */}
        <section className="lg:col-span-5 space-y-4">
          {/* Upload drop area */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full block rounded-2xl border border-dashed border-amber-400/45 bg-amber-500/[0.05] hover:bg-amber-500/[0.09] transition-colors p-5 text-center cursor-pointer"
          >
            <Upload className="w-6 h-6 text-amber-400 mx-auto mb-2" />
            <div className="text-sm font-semibold text-white">Choose &amp; Upload .glb Model</div>
            <div className="text-xs text-[#94A3B8] mt-0.5">Binary glTF 2.0 · Max 20 MB · Validated on server</div>
          </button>

          {/* Storage notice */}
          <div className="px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/10 text-[11px] text-[#94A3B8] leading-relaxed">
            Firebase setup was declined, so files are saved on the server&apos;s disk and served read-only to players. Only authenticated admins can upload, edit, or delete.
          </div>

          {/* Model list */}
          <div className="bg-[#111722] border border-white/10 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                Uploaded Models ({models.length})
              </h2>
              {loadingModels && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />}
            </div>

            {models.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                No custom models uploaded yet. Pick a .glb file above to get started.
              </div>
            ) : (
              <div className="divide-y divide-white/8 max-h-[540px] overflow-y-auto admin-scroll">
                {models.map((m) => {
                  const active = selectedId === m.id && !pendingFile;
                  const highTris = m.triangleCount > TRIANGLE_WARN_THRESHOLD;
                  return (
                    <div
                      key={m.id}
                      className={`p-3.5 flex items-center justify-between gap-2 transition-colors ${
                        active ? 'bg-amber-500/12' : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectModel(m)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-white truncate">{m.name}</span>
                          {!m.enabled && (
                            <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] text-[#94A3B8]">Disabled</span>
                          )}
                          {highTris && (
                            <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-[10px] text-red-200 flex items-center gap-0.5">
                              <AlertTriangle className="w-2.5 h-2.5" />
                              &gt;100k
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#94A3B8] mt-0.5 font-mono">
                          {CATEGORY_LABELS[m.category]} · {formatBytes(m.fileSize)}
                          {m.triangleCount > 0 ? ` · ${m.triangleCount.toLocaleString()} tris` : ''}
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleEnabled(m)}
                          title={m.enabled ? 'Disable model' : 'Enable model'}
                          className={`p-1.5 rounded-lg border cursor-pointer ${
                            m.enabled
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-white/12 bg-white/5 text-[#64748B]'
                          }`}
                        >
                          {m.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>

                        {confirmDeleteId === m.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDelete(m.id)}
                              className="px-2 py-1 rounded-md bg-red-600 text-white text-[10px] font-semibold cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-md bg-white/10 text-[#CBD5E1] text-[10px] cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(m.id)}
                            title="Delete model"
                            className="p-1.5 rounded-lg border border-white/12 text-[#94A3B8] hover:text-red-300 hover:border-red-400/40 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Right: 3D Preview & Configuration Form */}
        <section className="lg:col-span-7 space-y-4">
          <div className="bg-[#111722] border border-white/10 rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">
                {pendingFile ? `New Upload: ${pendingFile.name}` : selectedModel ? `Editing: ${selectedModel.name}` : '3D Preview'}
              </h2>
              <div className="flex items-center gap-2">
                {pendingFile && (
                  <>
                    <span className="text-[11px] font-mono text-amber-300">{formatBytes(pendingFile.size)}</span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleUpload}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0E14] text-xs font-bold disabled:opacity-50 cursor-pointer"
                    >
                      {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      <span>Upload &amp; Save</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            <ModelPreview3D
              file={pendingFile}
              url={!pendingFile && selectedModel ? selectedModel.url : null}
              authToken={token}
              scale={editor.scale}
              rotationX={editor.rotationX}
              rotationY={editor.rotationY}
              rotationZ={editor.rotationZ}
              heightOffset={editor.heightOffset}
              onStats={({ triangles }) => {
                setEditor((prev) => (prev.triangleCount === triangles ? prev : { ...prev, triangleCount: triangles }));
              }}
            />

            {(pendingFile || selectedModel) && (
              <div className="space-y-4 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="model-name" className="block text-xs text-[#94A3B8] mb-1">
                      Model Name
                    </label>
                    <input
                      id="model-name"
                      type="text"
                      maxLength={60}
                      value={editor.name}
                      onChange={(e) => setEditor((prev) => ({ ...prev, name: e.target.value }))}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-white/5 border border-white/15 text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="model-category" className="block text-xs text-[#94A3B8] mb-1">
                      Category
                    </label>
                    <select
                      id="model-category"
                      value={editor.category}
                      onChange={(e) => setEditor((prev) => ({ ...prev, category: e.target.value as ModelCategory }))}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-[#0B0E14] border border-white/15 text-white"
                    >
                      {ALL_MODEL_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {CATEGORY_LABELS[cat]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Transform controls */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <NumberField
                    label="Scale"
                    value={editor.scale}
                    min={0.05}
                    max={25}
                    step={0.05}
                    onChange={(v) => setEditor((prev) => ({ ...prev, scale: v }))}
                  />
                  <NumberField
                    label="Rot X (°)"
                    value={editor.rotationX}
                    min={-180}
                    max={180}
                    step={1}
                    onChange={(v) => setEditor((prev) => ({ ...prev, rotationX: v }))}
                  />
                  <NumberField
                    label="Rot Y (°)"
                    value={editor.rotationY}
                    min={-180}
                    max={180}
                    step={1}
                    onChange={(v) => setEditor((prev) => ({ ...prev, rotationY: v }))}
                  />
                  <NumberField
                    label="Rot Z (°)"
                    value={editor.rotationZ}
                    min={-180}
                    max={180}
                    step={1}
                    onChange={(v) => setEditor((prev) => ({ ...prev, rotationZ: v }))}
                  />
                  <NumberField
                    label="Height (m)"
                    value={editor.heightOffset}
                    min={-10}
                    max={10}
                    step={0.05}
                    onChange={(v) => setEditor((prev) => ({ ...prev, heightOffset: v }))}
                  />
                </div>

                {/* Vehicle tuning controls */}
                {isVehicle && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3 rounded-xl bg-white/[0.03] border border-white/10">
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-[#CBD5E1]">Speed Multiplier</span>
                        <span className="font-mono text-amber-300">{editor.speed.toFixed(2)}×</span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={2.0}
                        step={0.05}
                        value={editor.speed}
                        onChange={(e) => setEditor((prev) => ({ ...prev, speed: Number(e.target.value) }))}
                        className="w-full accent-amber-400"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-[#CBD5E1]">Handling Multiplier</span>
                        <span className="font-mono text-amber-300">{editor.handling.toFixed(2)}×</span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={2.0}
                        step={0.05}
                        value={editor.handling}
                        onChange={(e) => setEditor((prev) => ({ ...prev, handling: Number(e.target.value) }))}
                        className="w-full accent-amber-400"
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editor.enabled}
                      onChange={(e) => setEditor((prev) => ({ ...prev, enabled: e.target.checked }))}
                      className="accent-emerald-400"
                    />
                    <span>Enabled (visible to players{isVehicle ? ' in Garage' : ''})</span>
                  </label>

                  {pendingFile ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPendingFile(null);
                          setEditor(DEFAULT_EDITOR);
                        }}
                        className="px-3 py-2 rounded-lg border border-white/15 text-xs text-[#CBD5E1] hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleUpload}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0E14] text-xs font-bold disabled:opacity-50 cursor-pointer"
                      >
                        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                        <span>Upload &amp; Save</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSaveChanges}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#0B0E14] text-xs font-bold disabled:opacity-50 cursor-pointer"
                    >
                      {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      <span>Save Changes</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (next: number) => void;
}) {
  return (
    <div>
      <label className="block text-[11px] text-[#94A3B8] mb-1">{label}</label>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
        }}
        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white/5 border border-white/15 text-white"
      />
    </div>
  );
}
