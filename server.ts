import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {createSeedData} from './src/data/seedData.ts';
import type {ERPStateSnapshot, StoreConfig, SyncOperation, UserAccount, UserRole} from './src/types/erp.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, '.data');
const STORES_DIR = path.resolve(DATA_DIR, 'stores');
const AUTH_STORE_PATH = path.resolve(DATA_DIR, 'auth-store.json');

const SESSION_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

interface StoredUserRecord extends UserAccount {
  passwordHash: string;
  passwordSalt: string;
}

interface AuthStoreData {
  masterPasswordHash: string | null;
  masterPasswordSalt: string | null;
  stores: StoreConfig[];
  users: StoredUserRecord[];
}

interface SessionPayload {
  userId: string;
  username: string;
  role: UserRole;
  storeId: string | null;
  exp: number;
}

interface AuthenticatedRequest extends express.Request {
  auth?: SessionPayload;
}

function hashPassword(password: string, saltHex?: string): {hash: string; salt: string} {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return {hash, salt};
}

function verifyPasswordHash(password: string, storedHash: string, salt: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafeCompareText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signSessionToken(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
    if (!timingSafeCompareText(sig, expectedSig)) return null;
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload;
    if (!decoded || typeof decoded.exp !== 'number' || Date.now() > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function createInitialAuthStore(): AuthStoreData {
  const now = new Date().toISOString();
  return {
    masterPasswordHash: null,
    masterPasswordSalt: null,
    stores: [
      {
        id: 'store-matriz',
        code: 'LOJA-01',
        name: 'Matriz São Paulo',
        city: 'São Paulo, SP',
        spreadsheetId: null,
        spreadsheetTitle: null,
        spreadsheetUrl: null,
        lastSheetSyncAt: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'store-demo',
        code: 'DEMO-00',
        name: 'Loja Demonstração',
        city: 'Ambiente Sandbox',
        spreadsheetId: null,
        spreadsheetTitle: null,
        spreadsheetUrl: null,
        lastSheetSyncAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
    users: [],
  };
}

function loadAuthStore(): AuthStoreData {
  try {
    if (fs.existsSync(AUTH_STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(AUTH_STORE_PATH, 'utf-8')) as AuthStoreData;
      if (parsed && Array.isArray(parsed.stores) && Array.isArray(parsed.users)) {
        return parsed;
      }
    }
  } catch {
    // Fallback to initial store
  }
  const initial = createInitialAuthStore();
  saveAuthStore(initial);
  return initial;
}

function saveAuthStore(data: AuthStoreData): void {
  try {
    fs.mkdirSync(DATA_DIR, {recursive: true});
    fs.writeFileSync(AUTH_STORE_PATH, JSON.stringify(data, null, 2), 'utf-8');
  } catch {
    // Non-fatal in read-only environments
  }
}

let authStore: AuthStoreData = loadAuthStore();

function isMasterConfigured(): boolean {
  const envPass = process.env.MASTER_PASSCODE?.trim();
  if (envPass) return true;
  return Boolean(authStore.masterPasswordHash && authStore.masterPasswordSalt);
}

function sanitizeUser(u: StoredUserRecord): UserAccount {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    storeId: u.storeId,
    active: u.active,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function resolveSafeStoreFile(storeId: string): string | null {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(storeId)) return null;
  fs.mkdirSync(STORES_DIR, {recursive: true});
  const resolved = path.resolve(STORES_DIR, `${storeId}.json`);
  if (!resolved.startsWith(STORES_DIR + path.sep)) return null;
  return resolved;
}

function loadStoreSnapshot(storeId: string): ERPStateSnapshot {
  const filePath = resolveSafeStoreFile(storeId);
  if (filePath && fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as ERPStateSnapshot;
      if (parsed && Array.isArray(parsed.inventory)) {
        return parsed;
      }
    } catch {
      // Fallback to seed
    }
  }
  const seeded = createSeedData();
  saveStoreSnapshot(storeId, seeded);
  return seeded;
}

function saveStoreSnapshot(storeId: string, snapshot: ERPStateSnapshot): void {
  const filePath = resolveSafeStoreFile(storeId);
  if (!filePath) return;
  try {
    fs.writeFileSync(filePath, JSON.stringify(snapshot, null, 2), 'utf-8');
  } catch {
    // Ignore write failure
  }
}

function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ok: false, error: 'Autenticação necessária.'});
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ok: false, error: 'Sessão inválida ou expirada.'});
    return;
  }
  req.auth = payload;
  next();
}

function requireMaster(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): void {
  if (!req.auth || req.auth.role !== 'master') {
    res.status(403).json({ok: false, error: 'Acesso restrito ao usuário Master.'});
    return;
  }
  next();
}

const sseClients = new Map<express.Response, string>();

function broadcastStoreSync(storeId: string, sourceClientId: string | undefined, syncedAt: string): void {
  const payload = JSON.stringify({
    type: 'STATE_SYNCED',
    storeId,
    sourceClientId: sourceClientId ?? null,
    syncedAt,
  });
  for (const [res, clientStoreId] of sseClients.entries()) {
    if (clientStoreId === storeId) {
      res.write(`data: ${payload}\n\n`);
    }
  }
}

function canAccessStore(auth: SessionPayload, requestedStoreId: string): boolean {
  if (auth.role === 'master') return true;
  if (auth.role === 'demo') return requestedStoreId === 'store-demo';
  return auth.storeId === requestedStoreId;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.use(express.json({limit: '5mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({ok: true, timestamp: new Date().toISOString()});
  });

  // --- Rotas de Autenticação ---
  app.get('/api/auth/status', (_req, res) => {
    res.json({
      masterConfigured: isMasterConfigured(),
      storesCount: authStore.stores.filter((s) => s.id !== 'store-demo').length,
    });
  });

  app.post('/api/auth/setup-master', (req, res) => {
    if (isMasterConfigured()) {
      res.status(409).json({ok: false, error: 'A senha Master já foi configurada.'});
      return;
    }
    const {password, displayName} = req.body as {password?: string; displayName?: string};
    if (!password || typeof password !== 'string' || password.trim().length < 6) {
      res.status(400).json({ok: false, error: 'Defina uma senha Master com pelo menos 6 caracteres.'});
      return;
    }

    const {hash, salt} = hashPassword(password);
    authStore.masterPasswordHash = hash;
    authStore.masterPasswordSalt = salt;
    saveAuthStore(authStore);

    const now = new Date().toISOString();
    const defaultStore = authStore.stores[0] ?? null;
    const masterUser: UserAccount = {
      id: 'user-master',
      username: 'master',
      displayName: displayName?.trim() || 'Administrador Master',
      role: 'master',
      storeId: defaultStore?.id ?? null,
      active: true,
      createdAt: now,
      updatedAt: now,
    };

    const token = signSessionToken({
      userId: masterUser.id,
      username: masterUser.username,
      role: 'master',
      storeId: masterUser.storeId,
      exp: Date.now() + 1000 * 60 * 60 * 24,
    });

    res.json({ok: true, token, user: masterUser, assignedStore: defaultStore});
  });

  app.post('/api/auth/login', (req, res) => {
    const {username, password} = req.body as {username?: string; password?: string};
    const cleanUser = (username ?? '').trim().toLowerCase();
    const cleanPass = password ?? '';

    if (!cleanUser || !cleanPass) {
      res.status(400).json({ok: false, error: 'Informe usuário e senha.'});
      return;
    }

    // Login Master
    if (cleanUser === 'master' || cleanUser === 'adm' || cleanUser === 'admin') {
      const envPass = process.env.MASTER_PASSCODE?.trim();
      let valid = false;
      if (envPass) {
        valid = timingSafeCompareText(cleanPass, envPass);
      } else if (authStore.masterPasswordHash && authStore.masterPasswordSalt) {
        valid = verifyPasswordHash(cleanPass, authStore.masterPasswordHash, authStore.masterPasswordSalt);
      }

      if (!valid) {
        res.status(401).json({ok: false, error: 'Credenciais inválidas para o usuário Master.'});
        return;
      }

      const now = new Date().toISOString();
      const defaultStore = authStore.stores.find((s) => s.id !== 'store-demo') ?? authStore.stores[0] ?? null;
      const masterUser: UserAccount = {
        id: 'user-master',
        username: 'master',
        displayName: 'Administrador Master',
        role: 'master',
        storeId: defaultStore?.id ?? null,
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      const token = signSessionToken({
        userId: masterUser.id,
        username: 'master',
        role: 'master',
        storeId: masterUser.storeId,
        exp: Date.now() + 1000 * 60 * 60 * 24,
      });
      res.json({ok: true, token, user: masterUser, assignedStore: defaultStore});
      return;
    }

    // Login Usuário de Loja
    const found = authStore.users.find((u) => u.username.toLowerCase() === cleanUser);
    if (!found || !found.active) {
      res.status(401).json({ok: false, error: 'Usuário ou senha inválidos.'});
      return;
    }
    if (!verifyPasswordHash(cleanPass, found.passwordHash, found.passwordSalt)) {
      res.status(401).json({ok: false, error: 'Usuário ou senha inválidos.'});
      return;
    }

    const assignedStore = authStore.stores.find((s) => s.id === found.storeId) ?? null;
    if (!assignedStore) {
      res.status(403).json({ok: false, error: 'Este usuário não possui uma loja vinculada.'});
      return;
    }

    const token = signSessionToken({
      userId: found.id,
      username: found.username,
      role: found.role,
      storeId: found.storeId,
      exp: Date.now() + 1000 * 60 * 60 * 24,
    });

    res.json({ok: true, token, user: sanitizeUser(found), assignedStore});
  });

  app.post('/api/auth/demo', (_req, res) => {
    const demoStore = authStore.stores.find((s) => s.id === 'store-demo') ?? createInitialAuthStore().stores[1];
    const now = new Date().toISOString();
    const demoUser: UserAccount = {
      id: 'user-demo',
      username: 'demo',
      displayName: 'Usuário Demo (Sandbox)',
      role: 'demo',
      storeId: demoStore.id,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    const token = signSessionToken({
      userId: demoUser.id,
      username: 'demo',
      role: 'demo',
      storeId: demoStore.id,
      exp: Date.now() + 1000 * 60 * 60 * 12,
    });
    res.json({ok: true, token, user: demoUser, assignedStore: demoStore});
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    if (auth.role === 'master') {
      const stores = authStore.stores;
      res.json({
        ok: true,
        user: {
          id: 'user-master',
          username: 'master',
          displayName: 'Administrador Master',
          role: 'master',
          storeId: auth.storeId,
          active: true,
          createdAt: '',
          updatedAt: '',
        },
        stores,
      });
      return;
    }
    if (auth.role === 'demo') {
      const demoStore = authStore.stores.find((s) => s.id === 'store-demo') ?? null;
      res.json({
        ok: true,
        user: {
          id: 'user-demo',
          username: 'demo',
          displayName: 'Usuário Demo (Sandbox)',
          role: 'demo',
          storeId: 'store-demo',
          active: true,
          createdAt: '',
          updatedAt: '',
        },
        assignedStore: demoStore,
      });
      return;
    }
    const found = authStore.users.find((u) => u.id === auth.userId);
    if (!found || !found.active) {
      res.status(401).json({ok: false, error: 'Usuário inativo.'});
      return;
    }
    const assignedStore = authStore.stores.find((s) => s.id === found.storeId) ?? null;
    res.json({ok: true, user: sanitizeUser(found), assignedStore});
  });

  // --- Rotas do Painel Master (Lojas, Planilhas Google Sheets e Usuários) ---
  app.get('/api/master/overview', requireAuth, requireMaster, (_req, res) => {
    res.json({
      ok: true,
      stores: authStore.stores,
      users: authStore.users.map(sanitizeUser),
    });
  });

  app.post('/api/master/stores', requireAuth, requireMaster, (req, res) => {
    const {code, name, city, spreadsheetId, spreadsheetTitle, spreadsheetUrl} = req.body as {
      code?: string;
      name?: string;
      city?: string;
      spreadsheetId?: string | null;
      spreadsheetTitle?: string | null;
      spreadsheetUrl?: string | null;
    };

    if (!name || !name.trim()) {
      res.status(400).json({ok: false, error: 'Informe o nome da loja.'});
      return;
    }

    const now = new Date().toISOString();
    const id = `store-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const cleanCode = (code?.trim() || `LOJA-${Math.floor(10 + Math.random() * 89)}`).toUpperCase();

    const newStore: StoreConfig = {
      id,
      code: cleanCode,
      name: name.trim(),
      city: city?.trim() || 'Brasil',
      spreadsheetId: spreadsheetId?.trim() || null,
      spreadsheetTitle: spreadsheetTitle?.trim() || null,
      spreadsheetUrl: spreadsheetUrl?.trim() || null,
      lastSheetSyncAt: spreadsheetId ? now : null,
      createdAt: now,
      updatedAt: now,
    };

    authStore.stores.push(newStore);
    saveAuthStore(authStore);
    saveStoreSnapshot(id, createSeedData());

    res.json({ok: true, store: newStore});
  });

  app.patch('/api/master/stores/:storeId', requireAuth, requireMaster, (req, res) => {
    const {storeId} = req.params;
    const store = authStore.stores.find((s) => s.id === storeId);
    if (!store) {
      res.status(404).json({ok: false, error: 'Loja não encontrada.'});
      return;
    }

    const body = req.body as Partial<StoreConfig>;
    if (typeof body.name === 'string' && body.name.trim()) store.name = body.name.trim();
    if (typeof body.code === 'string' && body.code.trim()) store.code = body.code.trim().toUpperCase();
    if (typeof body.city === 'string') store.city = body.city.trim();
    if (body.spreadsheetId !== undefined) store.spreadsheetId = body.spreadsheetId;
    if (body.spreadsheetTitle !== undefined) store.spreadsheetTitle = body.spreadsheetTitle;
    if (body.spreadsheetUrl !== undefined) store.spreadsheetUrl = body.spreadsheetUrl;
    if (body.lastSheetSyncAt !== undefined) store.lastSheetSyncAt = body.lastSheetSyncAt;
    store.updatedAt = new Date().toISOString();

    saveAuthStore(authStore);
    res.json({ok: true, store});
  });

  app.delete('/api/master/stores/:storeId', requireAuth, requireMaster, (req, res) => {
    const {storeId} = req.params;
    if (storeId === 'store-demo') {
      res.status(400).json({ok: false, error: 'A loja Demo padrão não pode ser excluída.'});
      return;
    }
    const idx = authStore.stores.findIndex((s) => s.id === storeId);
    if (idx === -1) {
      res.status(404).json({ok: false, error: 'Loja não encontrada.'});
      return;
    }

    authStore.stores.splice(idx, 1);
    authStore.users = authStore.users.map((u) =>
      u.storeId === storeId ? {...u, storeId: null, active: false, updatedAt: new Date().toISOString()} : u
    );
    saveAuthStore(authStore);

    const filePath = resolveSafeStoreFile(storeId);
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // Ignore cleanup failure
      }
    }

    res.json({ok: true});
  });

  app.post('/api/master/users', requireAuth, requireMaster, (req, res) => {
    const {username, displayName, password, storeId} = req.body as {
      username?: string;
      displayName?: string;
      password?: string;
      storeId?: string;
    };

    const cleanUsername = (username ?? '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      res.status(400).json({
        ok: false,
        error: 'Usuário deve ter 3 a 32 caracteres (letras minúsculas, números, ponto, _ ou -).',
      });
      return;
    }
    if (['master', 'adm', 'admin', 'demo'].includes(cleanUsername)) {
      res.status(400).json({ok: false, error: 'Nome de usuário reservado pelo sistema.'});
      return;
    }
    if (authStore.users.some((u) => u.username.toLowerCase() === cleanUsername)) {
      res.status(409).json({ok: false, error: 'Já existe um usuário com este login.'});
      return;
    }
    if (!password || password.length < 4) {
      res.status(400).json({ok: false, error: 'A senha deve ter pelo menos 4 caracteres.'});
      return;
    }
    const targetStore = authStore.stores.find((s) => s.id === storeId);
    if (!targetStore) {
      res.status(400).json({ok: false, error: 'Selecione uma loja válida para este usuário.'});
      return;
    }

    const now = new Date().toISOString();
    const {hash, salt} = hashPassword(password);
    const created: StoredUserRecord = {
      id: `usr-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      username: cleanUsername,
      displayName: displayName?.trim() || cleanUsername,
      role: 'store',
      storeId: targetStore.id,
      active: true,
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: now,
      updatedAt: now,
    };

    authStore.users.push(created);
    saveAuthStore(authStore);
    res.json({ok: true, user: sanitizeUser(created)});
  });

  app.patch('/api/master/users/:userId', requireAuth, requireMaster, (req, res) => {
    const {userId} = req.params;
    const user = authStore.users.find((u) => u.id === userId);
    if (!user) {
      res.status(404).json({ok: false, error: 'Usuário não encontrado.'});
      return;
    }

    const {displayName, storeId, active, password} = req.body as {
      displayName?: string;
      storeId?: string;
      active?: boolean;
      password?: string;
    };

    if (typeof displayName === 'string' && displayName.trim()) {
      user.displayName = displayName.trim();
    }
    if (typeof storeId === 'string') {
      const storeExists = authStore.stores.some((s) => s.id === storeId);
      if (storeExists) user.storeId = storeId;
    }
    if (typeof active === 'boolean') {
      user.active = active;
    }
    if (typeof password === 'string' && password.length >= 4) {
      const {hash, salt} = hashPassword(password);
      user.passwordHash = hash;
      user.passwordSalt = salt;
    }
    user.updatedAt = new Date().toISOString();
    saveAuthStore(authStore);
    res.json({ok: true, user: sanitizeUser(user)});
  });

  app.delete('/api/master/users/:userId', requireAuth, requireMaster, (req, res) => {
    const {userId} = req.params;
    const idx = authStore.users.findIndex((u) => u.id === userId);
    if (idx === -1) {
      res.status(404).json({ok: false, error: 'Usuário não encontrado.'});
      return;
    }
    authStore.users.splice(idx, 1);
    saveAuthStore(authStore);
    res.json({ok: true});
  });

  // --- Rotas ERP por Loja (Protegidas por Token + Escopo de Loja) ---
  app.get('/api/state', requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const requestedStoreId = String(req.query.storeId || auth.storeId || 'store-matriz');
    if (!canAccessStore(auth, requestedStoreId)) {
      res.status(403).json({ok: false, error: 'Sem permissão para acessar esta loja.'});
      return;
    }
    const snapshot = loadStoreSnapshot(requestedStoreId);
    res.json(snapshot);
  });

  app.get('/api/events', (req, res) => {
    const token = String(req.query.token || '');
    const storeId = String(req.query.storeId || '');
    const payload = verifySessionToken(token);
    if (!payload || !storeId || !canAccessStore(payload, storeId)) {
      res.status(401).end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.write(`data: ${JSON.stringify({type: 'CONNECTED', storeId})}\n\n`);
    sseClients.set(res, storeId);

    const keepAlive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  app.post('/api/sync', requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const body = req.body as {
      storeId?: string;
      clientId?: string;
      operations?: SyncOperation[];
      snapshot?: ERPStateSnapshot;
    };

    const targetStoreId = body.storeId || auth.storeId || 'store-matriz';
    if (!canAccessStore(auth, targetStoreId)) {
      res.status(403).json({ok: false, error: 'Sem permissão para sincronizar esta loja.'});
      return;
    }

    if (!body || !body.snapshot) {
      res.status(400).json({ok: false, error: 'Snapshot de sincronização ausente.'});
      return;
    }

    const current = loadStoreSnapshot(targetStoreId);
    const now = new Date().toISOString();
    const nextState: ERPStateSnapshot = {
      inventory: Array.isArray(body.snapshot.inventory) ? body.snapshot.inventory : current.inventory,
      sales: Array.isArray(body.snapshot.sales) ? body.snapshot.sales : current.sales,
      purchaseOrders: Array.isArray(body.snapshot.purchaseOrders)
        ? body.snapshot.purchaseOrders
        : current.purchaseOrders,
      suppliers: Array.isArray(body.snapshot.suppliers) ? body.snapshot.suppliers : current.suppliers,
      movements: Array.isArray(body.snapshot.movements) ? body.snapshot.movements : current.movements,
      lastSyncedAt: now,
    };

    saveStoreSnapshot(targetStoreId, nextState);
    broadcastStoreSync(targetStoreId, body.clientId, now);

    res.json({
      ok: true,
      syncedCount: Array.isArray(body.operations) ? body.operations.length : 0,
      syncedAt: now,
      state: nextState,
    });
  });

  // Marca timestamp de sincronização do Google Sheets na loja (autenticado)
  app.post('/api/stores/:storeId/sheet-synced', requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const {storeId} = req.params;
    if (!canAccessStore(auth, storeId)) {
      res.status(403).json({ok: false, error: 'Sem permissão.'});
      return;
    }
    const store = authStore.stores.find((s) => s.id === storeId);
    if (!store) {
      res.status(404).json({ok: false, error: 'Loja não encontrada.'});
      return;
    }
    const now = new Date().toISOString();
    store.lastSheetSyncAt = now;
    store.updatedAt = now;
    saveAuthStore(authStore);
    res.json({ok: true, store});
  });

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StockLedger server listening on http://localhost:${PORT}`);
  });
}

startServer();
