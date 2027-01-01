import type { Express, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  clampNum,
  MAX_MODEL_BYTES,
  sanitizeModelCategory,
  sanitizeModelId,
  sanitizeModelName,
  type CustomModelMeta,
} from '../src/shared/customModels.ts';

interface AdminSession {
  tokenHash: string;
  expiresAt: number;
}

interface AdminAuthRecord {
  saltHex: string;
  hashHex: string;
  createdAt: number;
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const LOGIN_WINDOW_MS = 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;

const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function sha256Buf(val: string): Buffer {
  return crypto.createHash('sha256').update(val, 'utf8').digest();
}

function constantTimeEquals(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha256Buf(a), sha256Buf(b));
}

function hashPasswordScrypt(password: string, saltHex: string): string {
  return crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64).toString('hex');
}

function verifyScryptPassword(password: string, record: AdminAuthRecord): boolean {
  try {
    const derived = crypto.scryptSync(password, Buffer.from(record.saltHex, 'hex'), 64);
    const stored = Buffer.from(record.hashHex, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function validateGlbBufferHeader(buf: Buffer, totalSize: number): string | null {
  if (totalSize < 12) return 'File is too small to be a valid .glb model.';
  if (buf.length < 12) return 'Could not read .glb binary header.';
  // Magic must be ASCII 'glTF' (0x46546C67 LE)
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) {
    return 'Invalid file header. Only binary glTF (.glb) files are accepted.';
  }
  const version = buf.readUInt32LE(4);
  if (version !== 2) {
    return `Unsupported glTF binary version (${version}). Please upload glTF 2.0 (.glb).`;
  }
  const declaredLen = buf.readUInt32LE(8);
  if (declaredLen < 12 || declaredLen > MAX_MODEL_BYTES || Math.abs(declaredLen - totalSize) > 4) {
    return 'Corrupted .glb file length header.';
  }
  return null;
}

function decodeHeaderParam(req: Request, key: string, fallback = ''): string {
  const raw = req.header(key);
  if (!raw) return fallback;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function sanitizeOriginalFileName(raw: string): string {
  const base = path.basename(raw || 'model.glb').replace(/[^a-zA-Z0-9._\- ]/g, '_').trim();
  const capped = base.slice(0, 80) || 'model.glb';
  return capped.toLowerCase().endsWith('.glb') ? capped : `${capped}.glb`;
}

export function registerAdminModelRoutes(app: Express, rootDir: string): void {
  const dataDir = path.resolve(rootDir, 'data');
  const uploadsDir = path.resolve(dataDir, 'uploads');
  const modelsJsonPath = path.resolve(dataDir, 'models.json');
  const authJsonPath = path.resolve(dataDir, 'admin-auth.json');

  const ensureDirs = () => {
    fs.mkdirSync(uploadsDir, { recursive: true });
  };
  ensureDirs();

  const resolveUploadPath = (id: string): string | null => {
    if (!UUID_PATTERN.test(id)) return null;
    const candidate = path.resolve(uploadsDir, `${id}.glb`);
    if (!candidate.startsWith(uploadsDir + path.sep)) return null;
    return candidate;
  };

  let models: CustomModelMeta[] = [];
  const loadModels = () => {
    try {
      if (!fs.existsSync(modelsJsonPath)) {
        models = [];
        return;
      }
      const raw = JSON.parse(fs.readFileSync(modelsJsonPath, 'utf8'));
      if (Array.isArray(raw)) {
        models = raw.filter((item): item is CustomModelMeta => Boolean(item && typeof item.id === 'string' && UUID_PATTERN.test(item.id)));
      }
    } catch {
      models = [];
    }
  };
  const saveModels = () => {
    ensureDirs();
    const tmp = `${modelsJsonPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(models, null, 2), 'utf8');
    fs.renameSync(tmp, modelsJsonPath);
  };
  loadModels();

  const loadSavedAuth = (): AdminAuthRecord | null => {
    try {
      if (!fs.existsSync(authJsonPath)) return null;
      const parsed = JSON.parse(fs.readFileSync(authJsonPath, 'utf8')) as Partial<AdminAuthRecord>;
      if (
        typeof parsed.saltHex === 'string' &&
        typeof parsed.hashHex === 'string' &&
        /^[a-f0-9]+$/i.test(parsed.saltHex) &&
        /^[a-f0-9]+$/i.test(parsed.hashHex)
      ) {
        return {
          saltHex: parsed.saltHex,
          hashHex: parsed.hashHex,
          createdAt: Number(parsed.createdAt) || Date.now(),
        };
      }
    } catch {
      // ignore invalid auth record
    }
    return null;
  };

  const sessions = new Map<string, AdminSession>();
  const loginAttempts = new Map<string, { count: number; resetAt: number }>();

  const pruneSessions = () => {
    const now = Date.now();
    for (const [key, s] of sessions.entries()) {
      if (s.expiresAt <= now) sessions.delete(key);
    }
  };

  const getBearerToken = (req: Request): string | null => {
    const authHeader = req.header('authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    return token.length >= 32 && token.length <= 128 ? token : null;
  };

  const isAuthenticated = (req: Request): boolean => {
    pruneSessions();
    const token = getBearerToken(req);
    if (!token) return false;
    const key = sha256Buf(token).toString('hex');
    const sess = sessions.get(key);
    return Boolean(sess && sess.expiresAt > Date.now());
  };

  const requireAdmin = (req: Request, res: Response, next: NextFunction): void => {
    if (!isAuthenticated(req)) {
      res.status(401).json({ error: 'Admin authentication required.' });
      return;
    }
    next();
  };

  const issueSession = () => {
    pruneSessions();
    const token = crypto.randomBytes(32).toString('hex');
    const key = sha256Buf(token).toString('hex');
    const expiresAt = Date.now() + SESSION_TTL_MS;
    sessions.set(key, { tokenHash: key, expiresAt });
    return { token, expiresAt };
  };

  const getEnvPassword = (): string => {
    const val = process.env.ADMIN_PASSWORD;
    return typeof val === 'string' ? val.trim() : '';
  };

  const checkRateLimit = (ip: string): boolean => {
    const now = Date.now();
    const rec = loginAttempts.get(ip);
    if (!rec || rec.resetAt <= now) {
      loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
      return true;
    }
    rec.count += 1;
    return rec.count <= LOGIN_MAX_ATTEMPTS;
  };

  // --- Public read-only endpoints ---

  // Only enabled models are exposed to players/Garage
  app.get('/api/models', (_req, res) => {
    const enabled = models
      .filter((m) => m.enabled)
      .map((m) => ({
        ...m,
        url: `/api/models/${encodeURIComponent(m.id)}/file`,
      }));
    res.json({ models: enabled });
  });

  app.get('/api/models/:id/file', (req, res) => {
    const id = sanitizeModelId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid model ID.' });
      return;
    }
    const meta = models.find((m) => m.id === id);
    if (!meta) {
      res.status(404).json({ error: 'Model not found.' });
      return;
    }
    // Disabled models are only served to authenticated admins for previewing
    if (!meta.enabled && !isAuthenticated(req)) {
      res.status(403).json({ error: 'Model is disabled.' });
      return;
    }
    const filePath = resolveUploadPath(id);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Model file missing on server.' });
      return;
    }
    res.setHeader('Content-Type', 'model/gltf-binary');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', meta.enabled ? 'public, max-age=3600' : 'private, no-store');
    res.sendFile(filePath);
  });

  // --- Admin auth endpoints ---

  app.get('/api/admin/status', (req, res) => {
    const envConfigured = getEnvPassword().length > 0;
    const savedAuth = loadSavedAuth();
    res.json({
      configured: envConfigured || savedAuth !== null,
      envConfigured,
      needsSetup: !envConfigured && savedAuth === null,
      authenticated: isAuthenticated(req),
      storage: 'server-disk',
      maxBytes: MAX_MODEL_BYTES,
    });
  });

  // First-run setup only when ADMIN_PASSWORD env var is unset AND no hash has been claimed yet
  app.post('/api/admin/setup', (req, res) => {
    if (getEnvPassword().length > 0) {
      res.status(403).json({ error: 'ADMIN_PASSWORD is already configured on the server.' });
      return;
    }
    if (loadSavedAuth() !== null) {
      res.status(409).json({ error: 'Admin password has already been claimed.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Choose a password between 8 and 128 characters.' });
      return;
    }
    ensureDirs();
    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = hashPasswordScrypt(password, saltHex);
    const record: AdminAuthRecord = { saltHex, hashHex, createdAt: Date.now() };
    fs.writeFileSync(authJsonPath, JSON.stringify(record), { encoding: 'utf8', mode: 0o600 });

    const session = issueSession();
    res.status(201).json(session);
  });

  app.post('/api/admin/login', (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'Too many attempts. Please wait a minute and try again.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({ error: 'Enter the admin password.' });
      return;
    }

    const envPw = getEnvPassword();
    let valid = false;
    if (envPw.length > 0) {
      // Configured ADMIN_PASSWORD always takes precedence
      valid = constantTimeEquals(password, envPw);
    } else {
      const saved = loadSavedAuth();
      if (!saved) {
        res.status(409).json({ error: 'No admin password is set yet. Complete initial setup first.' });
        return;
      }
      valid = verifyScryptPassword(password, saved);
    }

    if (!valid) {
      res.status(401).json({ error: 'Incorrect admin password.' });
      return;
    }

    loginAttempts.delete(ip);
    const session = issueSession();
    res.json(session);
  });

  app.post('/api/admin/logout', (req, res) => {
    const token = getBearerToken(req);
    if (token) {
      sessions.delete(sha256Buf(token).toString('hex'));
    }
    res.json({ ok: true });
  });

  // --- Protected admin CRUD endpoints ---

  app.get('/api/admin/models', requireAdmin, (_req, res) => {
    const list = models.map((m) => ({
      ...m,
      url: `/api/models/${encodeURIComponent(m.id)}/file`,
    }));
    res.json({ models: list });
  });

  // Stream raw .glb upload directly to temp file with strict size + binary header validation
  app.post('/api/admin/models/upload', requireAdmin, (req, res) => {
    const rawFileName = decodeHeaderParam(req, 'x-file-name', 'model.glb');
    if (!rawFileName.toLowerCase().endsWith('.glb')) {
      res.status(400).json({ error: 'Only .glb files are allowed.' });
      return;
    }
    const contentLengthHeader = Number(req.header('content-length') || 0);
    if (Number.isFinite(contentLengthHeader) && contentLengthHeader > MAX_MODEL_BYTES) {
      res.status(413).json({ error: 'File exceeds the 20 MB maximum size.' });
      return;
    }

    ensureDirs();
    const id = crypto.randomUUID();
    const targetPath = resolveUploadPath(id);
    if (!targetPath) {
      res.status(500).json({ error: 'Failed to prepare upload destination.' });
      return;
    }
    const tmpPath = `${targetPath}.part`;
    const writeStream = fs.createWriteStream(tmpPath);

    let totalBytes = 0;
    let firstChunkBuf = Buffer.alloc(0);
    let aborted = false;

    const cleanupAndRespond = (status: number, error: string) => {
      if (aborted) return;
      aborted = true;
      writeStream.destroy();
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup error
      }
      if (!res.headersSent) {
        res.status(status).json({ error });
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_MODEL_BYTES) {
        cleanupAndRespond(413, 'File exceeds the 20 MB maximum size.');
        req.destroy();
        return;
      }
      if (firstChunkBuf.length < 12) {
        firstChunkBuf = Buffer.concat([firstChunkBuf, chunk.subarray(0, 12 - firstChunkBuf.length)]);
      }
      if (!writeStream.write(chunk)) {
        req.pause();
        writeStream.once('drain', () => {
          if (!aborted) req.resume();
        });
      }
    });

    req.on('error', () => {
      cleanupAndRespond(400, 'Upload stream interrupted.');
    });

    req.on('end', () => {
      if (aborted) return;
      const headerError = validateGlbBufferHeader(firstChunkBuf, totalBytes);
      if (headerError) {
        cleanupAndRespond(400, headerError);
        return;
      }

      writeStream.end(() => {
        if (aborted) return;
        try {
          fs.renameSync(tmpPath, targetPath);
        } catch {
          cleanupAndRespond(500, 'Failed to save uploaded .glb file.');
          return;
        }

        const now = Date.now();
        const fileName = sanitizeOriginalFileName(rawFileName);
        const rawName = decodeHeaderParam(req, 'x-model-name', fileName.replace(/\.glb$/i, ''));
        const entry: CustomModelMeta = {
          id,
          name: sanitizeModelName(rawName),
          category: sanitizeModelCategory(decodeHeaderParam(req, 'x-model-category', 'car')),
          fileName,
          fileSize: totalBytes,
          url: `/api/models/${encodeURIComponent(id)}/file`,
          scale: clampNum(decodeHeaderParam(req, 'x-model-scale', '1'), 0.05, 25, 1),
          rotationX: clampNum(decodeHeaderParam(req, 'x-model-rot-x', '0'), -180, 180, 0),
          rotationY: clampNum(decodeHeaderParam(req, 'x-model-rot-y', '0'), -180, 180, 0),
          rotationZ: clampNum(decodeHeaderParam(req, 'x-model-rot-z', '0'), -180, 180, 0),
          heightOffset: clampNum(decodeHeaderParam(req, 'x-model-height', '0'), -10, 10, 0),
          speed: clampNum(decodeHeaderParam(req, 'x-model-speed', '1'), 0.5, 2, 1),
          handling: clampNum(decodeHeaderParam(req, 'x-model-handling', '1'), 0.5, 2, 1),
          enabled: decodeHeaderParam(req, 'x-model-enabled', 'true') !== 'false',
          triangleCount: Math.max(0, Math.round(clampNum(decodeHeaderParam(req, 'x-model-triangles', '0'), 0, 50_000_000, 0))),
          createdAt: now,
          updatedAt: now,
        };

        models.unshift(entry);
        saveModels();
        res.status(201).json({ model: entry });
      });
    });

    writeStream.on('error', () => {
      cleanupAndRespond(500, 'Disk write error while saving model.');
    });
  });

  app.patch('/api/admin/models/:id', requireAdmin, (req, res) => {
    const id = sanitizeModelId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid model ID.' });
      return;
    }
    const target = models.find((m) => m.id === id);
    if (!target) {
      res.status(404).json({ error: 'Model not found.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (body && typeof body === 'object') {
      if ('name' in body) target.name = sanitizeModelName(body.name);
      if ('category' in body) target.category = sanitizeModelCategory(body.category);
      if ('scale' in body) target.scale = clampNum(body.scale, 0.05, 25, target.scale);
      if ('rotationX' in body) target.rotationX = clampNum(body.rotationX, -180, 180, target.rotationX);
      if ('rotationY' in body) target.rotationY = clampNum(body.rotationY, -180, 180, target.rotationY);
      if ('rotationZ' in body) target.rotationZ = clampNum(body.rotationZ, -180, 180, target.rotationZ);
      if ('heightOffset' in body) target.heightOffset = clampNum(body.heightOffset, -10, 10, target.heightOffset);
      if ('speed' in body) target.speed = clampNum(body.speed, 0.5, 2, target.speed);
      if ('handling' in body) target.handling = clampNum(body.handling, 0.5, 2, target.handling);
      if ('enabled' in body && typeof body.enabled === 'boolean') target.enabled = body.enabled;
      if ('triangleCount' in body) {
        target.triangleCount = Math.max(0, Math.round(clampNum(body.triangleCount, 0, 50_000_000, target.triangleCount)));
      }
    }

    target.updatedAt = Date.now();
    saveModels();
    res.json({ model: target });
  });

  app.delete('/api/admin/models/:id', requireAdmin, (req, res) => {
    const id = sanitizeModelId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid model ID.' });
      return;
    }
    const idx = models.findIndex((m) => m.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Model not found.' });
      return;
    }
    const filePath = resolveUploadPath(id);
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // ignore if already deleted
      }
    }
    models.splice(idx, 1);
    saveModels();
    res.json({ ok: true });
  });
}
