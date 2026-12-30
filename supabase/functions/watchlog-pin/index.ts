import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.4";
import { getUKAvailability } from "./uk-availability.mjs";
import { getTitleDetails } from "./title-details.mjs";
import { getEpisodeArtwork } from "./episode-artwork.mjs";
import { passkeyAction } from "./passkeys.mjs";
import { getRecommendations } from "./recommendations.mjs";
import { introducedDuplicate, mayChangeTitleIdentity } from "./duplicate-titles.mjs";
import { searchTMDbArtwork } from "./catalogue-artwork.mjs";

const cors = {
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-watchlog-session",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const enc = new TextEncoder();
const PIN_ITERATIONS = 350000;
const SESSION_DAYS = 30;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const MAINTENANCE_ADMIN_HASH = Deno.env.get("WATCHLOG_MAINTENANCE_ADMIN_HASH") ?? "";
const DEFAULT_MAINTENANCE_MESSAGE = "Watched Logger is currently under maintenance. Please try again shortly.";
const MAINTENANCE_CACHE_MS = 2_000;
const CATALOG_CACHE_MS = 5 * 60 * 1000;
const CATALOG_TIMEOUT_MS = 6_000;
const MAX_CATALOG_RESULTS_PER_SOURCE = 40;

let maintenanceCache: {
  value: { enabled: boolean; message: string; updatedAt: string };
  expiresAt: number;
} | null = null;
const catalogCache = new Map<string, { value: unknown[]; expiresAt: number }>();

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}
function normalizeEmail(v: unknown) { return String(v ?? "").trim().toLowerCase(); }
function validEmail(v: string) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }
function validPin(v: unknown) { return /^\d{4}$/.test(String(v ?? "")); }
function b64(bytes: Uint8Array) { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); }
function unb64(value: string) { const s = atob(value); const out = new Uint8Array(s.length); for (let i=0;i<s.length;i++) out[i] = s.charCodeAt(i); return out; }
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(value));
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2,"0")).join("");
}
async function derivePin(pin: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const saltBuffer = Uint8Array.from(salt).buffer;
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: saltBuffer, iterations: PIN_ITERATIONS, hash: "SHA-256" }, material, 256);
  return b64(new Uint8Array(bits));
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0; for (let i=0;i<a.length;i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i); return diff === 0;
}
function randomToken() { return Array.from(crypto.getRandomValues(new Uint8Array(32))).map(b => b.toString(16).padStart(2,"0")).join(""); }

function catalogText(value: unknown, maximum = 160) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, maximum);
}

async function fetchCatalogJSON(url: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CATALOG_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "WatchedLogger/1.0" },
    });
    if (!response.ok) throw new Error(`Catalogue request failed (${response.status})`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

function imdbSuggestion(row: any) {
  const id = catalogText(row?.id, 24);
  if (!/^tt\d{5,12}$/.test(id)) return null;
  const kind = catalogText(row?.qid || row?.q, 48).toLowerCase();
  let format = "Film";
  if (/tvseries|tvminiseries|series|mini-series|television series|tv series/.test(kind)) format = "Series";
  else if (/video game|videogame|game/.test(kind)) format = "Game";
  return {
    source: "imdb", externalId: id, imdbId: id,
    posterUrl: /^https:\/\/m\.media-amazon\.com\//.test(String(row?.i?.imageUrl || "")) ? String(row.i.imageUrl).slice(0, 2000) : "",
    title: catalogText(row?.l || row?.title), format,
    year: Number.isFinite(Number(row?.y)) ? String(row.y).slice(0, 4) : "",
    releaseDate: "", platform: "", detail: catalogText(row?.q || row?.qid || format, 64).replace(/_/g, " "),
  };
}

async function searchCatalog(query: string, country: string, includeArtwork = false, tmdbToken = "") {
  const normalized = query.normalize("NFKC").toLocaleLowerCase("en");
  const key = `${country}:${includeArtwork ? "artwork:" : ""}${normalized}`;
  const cached = catalogCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  if (cached) catalogCache.delete(key);

  const imdbURL = `https://v3.sg.media-imdb.com/suggestion/titles/x/${encodeURIComponent(query.toLowerCase())}.json`;
  const appleURL = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&country=${country}&media=movie&entity=movie&limit=${MAX_CATALOG_RESULTS_PER_SOURCE}&lang=en_gb&explicit=Yes`;
  const tvMazeURL = `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query)}`;
  const [providers, tmdbRows] = await Promise.all([
    Promise.allSettled([fetchCatalogJSON(imdbURL), fetchCatalogJSON(appleURL), fetchCatalogJSON(tvMazeURL)]),
    includeArtwork ? searchTMDbArtwork(query, fetch, tmdbToken) : Promise.resolve([]),
  ]);
  const [imdbResult, appleResult, tvMazeResult] = providers;
  if ([imdbResult, appleResult, tvMazeResult].every(result => result.status === "rejected") && !tmdbRows.length) {
    catalogCache.delete(key);
    const unavailable = new Error("Catalogue providers are temporarily unavailable.");
    (unavailable as Error & { code?: string }).code = "catalog_unavailable";
    throw unavailable;
  }
  const results: unknown[] = [];

  if (imdbResult.status === "fulfilled") {
    for (const row of (Array.isArray(imdbResult.value?.d) ? imdbResult.value.d : []).slice(0, MAX_CATALOG_RESULTS_PER_SOURCE)) {
      const item = imdbSuggestion(row);
      if (item?.title) results.push(item);
    }
  }
  if (appleResult.status === "fulfilled") {
    for (const row of (Array.isArray(appleResult.value?.results) ? appleResult.value.results : []).slice(0, MAX_CATALOG_RESULTS_PER_SOURCE)) {
      const title = catalogText(row?.trackName || row?.collectionName);
      if (!title) continue;
      const releaseDate = /^\d{4}-\d{2}-\d{2}/.test(String(row?.releaseDate || "")) ? String(row.releaseDate).slice(0, 10) : "";
      results.push({
        source: "apple", externalId: catalogText(row?.trackId || row?.collectionId, 32), title, format: "Film",
        year: releaseDate.slice(0, 4), releaseDate, platform: "", detail: catalogText(row?.primaryGenreName || "Film", 64),
        description: catalogText(row?.longDescription || row?.shortDescription, 8000),
        posterUrl: /^https:\/\/[a-z0-9.-]+\.mzstatic\.com\//i.test(String(row?.artworkUrl100 || "")) ? String(row.artworkUrl100).replace(/100x100[^/]*\.(jpg|png)$/i, "400x600bb.$1").slice(0, 2000) : "",
        country: country.toUpperCase(), storeUrl: /^https:\/\//.test(String(row?.trackViewUrl || row?.collectionViewUrl || "")) ? String(row.trackViewUrl || row.collectionViewUrl).slice(0, 500) : "",
      });
    }
  }
  if (tvMazeResult.status === "fulfilled") {
    for (const row of (Array.isArray(tvMazeResult.value) ? tvMazeResult.value : []).slice(0, MAX_CATALOG_RESULTS_PER_SOURCE)) {
      const show = row?.show || {};
      const title = catalogText(show.name);
      if (!title) continue;
      results.push({
        source: "tvmaze", externalId: catalogText(show.id, 32), tvmazeId: catalogText(show.id, 32),
        imdbId: catalogText(show?.externals?.imdb, 24), title, format: "Series",
        year: /^\d{4}/.test(String(show?.premiered || "")) ? String(show.premiered).slice(0, 4) : "",
        releaseDate: "", platform: catalogText(show?.network?.name || show?.webChannel?.name, 100),
        detail: catalogText(show?.type || "Series", 64), status: catalogText(show?.status, 32),
        description: catalogText(show.summary,8000),
        posterUrl: /^https:\/\/static\.tvmaze\.com\//.test(String(show?.image?.medium || show?.image?.original || "")) ? String(show.image.medium || show.image.original).slice(0, 2000) : "",
        updated: Number.isFinite(Number(show?.updated)) ? Number(show.updated) : 0,
      });
    }
  }
  results.push(...tmdbRows);

  catalogCache.delete(key);
  catalogCache.set(key, { value: results, expiresAt: Date.now() + CATALOG_CACHE_MS });
  while (catalogCache.size > 100) catalogCache.delete(catalogCache.keys().next().value!);
  return results;
}

async function readMaintenance(fresh = false) {
  if (!fresh && maintenanceCache && maintenanceCache.expiresAt > Date.now()) {
    return maintenanceCache.value;
  }
  const { data, error } = await db
    .from("watchlog_app_config")
    .select("maintenance_enabled,maintenance_message,updated_at")
    .eq("singleton", true)
    .single();
  if (error) throw error;
  const value = {
    enabled: data.maintenance_enabled === true,
    message: String(data.maintenance_message || DEFAULT_MAINTENANCE_MESSAGE),
    updatedAt: String(data.updated_at),
  };
  maintenanceCache = { value, expiresAt: Date.now() + MAINTENANCE_CACHE_MS };
  return value;
}

function matchesMaintenanceAdmin(candidate: string) {
  if (!MAINTENANCE_ADMIN_HASH) return false;
  return safeEqual(candidate, MAINTENANCE_ADMIN_HASH);
}

async function isMaintenanceAdmin(accountId: string) {
  if (!MAINTENANCE_ADMIN_HASH) return false;
  const { data, error } = await db
    .from("watchlog_pin_accounts")
    .select("email")
    .eq("id", accountId)
    .single();
  if (error || !data) return false;
  const candidate = await sha256(`watchlog-maintenance-admin:${normalizeEmail(data.email)}`);
  return matchesMaintenanceAdmin(candidate);
}

async function validAdminSession(accountId: string, token: string) {
  if (!token || token.length < 32) return false;
  const tokenHash = await sha256(token);
  const { data, error } = await db.from("watchlog_admin_sessions")
    .select("token_hash").eq("token_hash", tokenHash)
    .eq("owner_account_id", accountId).gt("expires_at", new Date().toISOString()).maybeSingle();
  return !error && Boolean(data);
}

async function createSession(accountId: string) {
  const token = randomToken();
  const tokenHash = await sha256(token);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  const { error } = await db.from("watchlog_pin_sessions").insert({ token_hash: tokenHash, account_id: accountId, expires_at: expires });
  if (error) throw error;
  // Scope housekeeping to this account and never fail a successful sign-in.
  try {
    const { error: cleanupError } = await db.from("watchlog_pin_sessions").delete().eq("account_id", accountId).lt("expires_at", new Date().toISOString());
    if (cleanupError) console.warn("Expired PIN session cleanup failed", cleanupError);
  } catch (cleanupError) {
    console.warn("Expired PIN session cleanup failed", cleanupError);
  }
  return { token, expiresAt: expires };
}

// PIN verification happens outside PostgreSQL. Recheck the verified
// credential and lock inside the transaction that issues the session.
async function createVerifiedPinSession(accountId: string, pinHash: string, pinSalt: string) {
  const token = randomToken();
  const tokenHash = await sha256(token);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  const {data,error} = await db.rpc("watchlog_create_pin_session", {
    p_account:accountId, p_pin_hash:pinHash, p_pin_salt:pinSalt,
    p_token_hash:tokenHash, p_expires_at:expiresAt,
  });
  if(error)throw error;
  if(data?.ok!==true)return {ok:false as const,code:String(data?.code||"invalid_login"),retryAfter:Math.max(1,Number(data?.retryAfter)||1)};
  return {ok:true as const,token,expiresAt};
}

async function getSession(req: Request) {
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  const token = req.headers.get("x-watchlog-session")?.trim() || bearer || "";
  if (!token) return null;
  const tokenHash = await sha256(token);
  const { data, error } = await db.from("watchlog_pin_sessions").select("token_hash,account_id,expires_at").eq("token_hash", tokenHash).maybeSingle();
  if (error || !data) return null;
  if (new Date(data.expires_at).getTime() <= Date.now()) {
    await db.from("watchlog_pin_sessions").delete().eq("token_hash", tokenHash);
    return null;
  }
  return { accountId: data.account_id as string, tokenHash };
}

async function readLibrary(accountId: string) {
  const {data,error}=await db.rpc("watchlog_read_libraries",{p_accounts:[accountId]});
  if(error)throw error;
  return data?.[0]||{items:[],revision:0,updated_at:null};
}
function recoveryCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("").toUpperCase().match(/.{4}/g)!.join("-");
}
function normalizeRecoveryCode(value: unknown) { return String(value||"").toLowerCase().replace(/[\s-]/g,""); }
async function recoveryHash(code: string) { return sha256("watchlog-recovery:"+normalizeRecoveryCode(code)); }
function replacementChanges(before: any[],after: any[]) {
  const previous=new Map(before.map(item=>[String(item.id),item]));
  const changes:any[]=[];
  for(const item of after){
    const id=String(item?.id||""),old=previous.get(id);previous.delete(id);
    if(!old)changes.push({id,create:item});
    else if(JSON.stringify(old)!==JSON.stringify(item))changes.push({id,set:item,unset:Object.keys(old).filter(key=>!(key in item))});
  }
  for(const id of previous.keys())changes.push({id,delete:true});
  return changes;
}

function allowedOrigin(origin: string | null): string | null {
  if (origin === "https://cryptic011.github.io" || origin === "https://watch-tracker-cmn.pages.dev" || origin === "https://watch-tracker.pages.dev") return origin;
  if (!origin || !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/.test(origin)) return null;
  return Number(origin.split(":")[2] ?? 80) <= 65535 ? origin : null;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  const allowed = allowedOrigin(origin);
  // Jobs and non-browser clients send no Origin and still require normal authentication.
  if (origin !== null && !allowed) return json({ error: "Origin not allowed" }, 403);
  const response = await handleRequest(req);
  if (allowed) response.headers.set("Access-Control-Allow-Origin", allowed);
  return response;
});

async function handleRequest(req: Request) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
  const action = String(body?.action || "");

  try {
    if (action === "passkey_auth_options" || action === "passkey_auth_verify") {
      const result=await passkeyAction(req,body,{db,createSession,readLibrary,readMaintenance,isMaintenanceAdmin});
      return json(result.body,result.status);
    }
    if (action === "app_status") {
      const maintenance = await readMaintenance();
      return json({ ok: true, maintenance: maintenance.enabled, message: maintenance.message, updatedAt: maintenance.updatedAt });
    }

    if (action === "recover") {
      const email=normalizeEmail(body.email),code=normalizeRecoveryCode(body.code),pin=String(body.pin||"");
      if(!validEmail(email)||!validPin(pin)||!/^([0-9a-f]{32})$/.test(code))return json({error:"Email or recovery code is incorrect.",code:"invalid_recovery"},401);
      const nextCode=recoveryCode(),salt=crypto.getRandomValues(new Uint8Array(16));
      const {data,error}=await db.rpc("watchlog_recover_account",{p_email:email,p_code_hash:await recoveryHash(code),p_pin_hash:await derivePin(pin,salt),p_pin_salt:b64(salt),p_next_code_hash:await recoveryHash(nextCode)});
      if(error)throw error;
      if(!data?.ok)return json({error:data?.locked?"Too many attempts. Try again in 15 minutes.":"Email or recovery code is incorrect.",code:data?.locked?"locked":"invalid_recovery"},data?.locked?429:401);
      // PIN replacement revokes every existing session atomically. The user
      // signs in with the new PIN; recovery never grants maintenance bypass.
      return json({ok:true,recoveryCode:nextCode});
    }

    if (action === "register") {
      const maintenance = await readMaintenance();
      if (maintenance.enabled) {
        return json({ error: maintenance.message, code: "maintenance", maintenance: true }, 503);
      }
      const email = normalizeEmail(body.email);
      const pin = String(body.pin ?? "");
      const displayName = String(body.displayName ?? "User").trim().slice(0, 64) || "User";
      if (!validEmail(email)) return json({ error: "Enter a valid email address." }, 400);
      if (!validPin(pin)) return json({ error: "PIN must be exactly 4 digits." }, 400);
      const initialItems = Array.isArray(body.items) ? body.items : [];
      if (JSON.stringify(initialItems).length > 3_000_000) return json({ error: "Library is too large to sync." }, 413);

      const { data: existing } = await db.from("watchlog_pin_accounts").select("id").eq("email", email).maybeSingle();
      if (existing) return json({ error: "An account already exists for that email. Sign in instead.", code: "account_exists" }, 409);

      const salt = crypto.getRandomValues(new Uint8Array(16));
      const pinHash = await derivePin(pin, salt);
      const { data: account, error } = await db.from("watchlog_pin_accounts").insert({ email, display_name: displayName, pin_hash: pinHash, pin_salt: b64(salt) }).select("id,email,display_name").single();
      if (error) throw error;
      try {
        const initialUpdatedAt = new Date().toISOString();
        const { data: library, error: libraryError } = await db.from("watchlog_pin_library")
          .upsert({ account_id: account.id, items: initialItems, updated_at: initialUpdatedAt, revision: 0 })
          .select("updated_at,revision")
          .single();
        if (libraryError) throw libraryError;
        const session = await createVerifiedPinSession(account.id,pinHash,b64(salt));
        if(!session.ok)return json({error:"Account credential changed during registration. Sign in again.",code:"invalid_login"},409);
        return json({ ok: true, account: { id: account.id, email: account.email, displayName: account.display_name }, updatedAt: library.updated_at, revision: Number(library.revision || 0), sessionToken: session.token, expiresAt: session.expiresAt });
      } catch (registrationError) {
        await db.from("watchlog_pin_library").delete().eq("account_id", account.id);
        await db.from("watchlog_pin_accounts").delete().eq("id", account.id);
        throw registrationError;
      }
    }

    if (action === "login") {
      const maintenance = await readMaintenance();
      const email = normalizeEmail(body.email);
      const pin = String(body.pin ?? "");
      if (!validEmail(email) || !validPin(pin)) return json({ error: "Email or PIN is incorrect.", code: "invalid_login" }, 401);

      const { data: account, error } = await db.from("watchlog_pin_accounts").select("id,email,display_name,pin_hash,pin_salt,failed_attempts,locked_until").eq("email", email).maybeSingle();
      if (error || !account) return json({ error: "Email or PIN is incorrect.", code: "invalid_login" }, 401);

      if (account.locked_until && new Date(account.locked_until).getTime() > Date.now()) {
        const retryAfter = Math.max(1, Math.ceil((new Date(account.locked_until).getTime() - Date.now()) / 1000));
        return json({ error: `Too many incorrect PIN attempts. Try again in ${Math.ceil(retryAfter / 60)} minute(s).`, code: "locked", retryAfter }, 429);
      }

      const candidate = await derivePin(pin, unb64(account.pin_salt));
      if (!safeEqual(candidate, account.pin_hash)) {
        const { data: failureRows, error: failureError } = await db.rpc("watchlog_record_pin_failure", {
          p_account_id: account.id,
          p_max_attempts: MAX_FAILED_ATTEMPTS,
          p_lock_minutes: LOCK_MINUTES,
        });
        if (failureError) throw failureError;
        if (failureRows?.[0]?.locked === true) {
          const retryAfter = Math.max(1, Number(failureRows[0].retry_after) || LOCK_MINUTES * 60);
          return json({ error: `Too many incorrect PIN attempts. Try again in ${Math.ceil(retryAfter / 60)} minute(s).`, code: "locked", retryAfter }, 429);
        }
        return json({ error: "Email or PIN is incorrect.", code: "invalid_login" }, 401);
      }

      // Do not reveal which email is allowed through maintenance before the PIN
      // has been verified successfully.
      const ownerCandidate = await sha256(`watchlog-maintenance-admin:${email}`);
      const isOwnerLogin = matchesMaintenanceAdmin(ownerCandidate);
      if (maintenance.enabled && !isOwnerLogin) {
        return json({ error: maintenance.message, code: "maintenance", maintenance: true }, 503);
      }

      const session = await createVerifiedPinSession(account.id,account.pin_hash,account.pin_salt);
      if(!session.ok){
        if(session.code==="locked")return json({error:`Too many incorrect PIN attempts. Try again in ${Math.ceil(session.retryAfter/60)} minute(s).`,code:"locked",retryAfter:session.retryAfter},429);
        return json({error:"Email or PIN is incorrect. Try signing in again.",code:"invalid_login"},401);
      }
      const library=await readLibrary(account.id);
      return json({ ok: true, account: { id: account.id, email: account.email, displayName: account.display_name }, items: Array.isArray(library?.items) ? library!.items : [], updatedAt: library?.updated_at || null, revision: Number(library?.revision || 0), sessionToken: session.token, expiresAt: session.expiresAt });
    }

    const session = await getSession(req);
    if (!session) return json({ error: "Session expired. Sign in again.", code: "session_expired" }, 401);

    // Maintenance applies to already-open sessions as well as new sign-ins.
    // Logout remains available, and the owner account retains full access.
    let maintenanceAdmin = false;
    if (action !== "logout") {
      const maintenance = await readMaintenance();
      if (maintenance.enabled) {
        maintenanceAdmin = await isMaintenanceAdmin(session.accountId);
        if (!maintenanceAdmin) {
          return json({ error: maintenance.message, code: "maintenance", maintenance: true }, 503);
        }
      }
    }

    if (action === "admin_pin_status" || action === "admin_pin_setup" || action === "admin_pin_verify") {
      if (!(await isMaintenanceAdmin(session.accountId))) return json({error:"This account is not authorised for administration.",code:"forbidden"},403);
      const {data:credential,error:credentialError}=await db.from("watchlog_admin_credentials").select("*").eq("singleton",true).maybeSingle();
      if(credentialError)throw credentialError;
      if(action==="admin_pin_status")return json({ok:true,configured:Boolean(credential),locked:Boolean(credential?.locked_until&&new Date(credential.locked_until).getTime()>Date.now())});
      const pin=String(body.pin||"");
      if(!/^\d{6}$/.test(pin))return json({error:"Admin PIN must contain exactly 6 digits.",code:"invalid_pin"},400);
      if(action==="admin_pin_setup"){
        if(credential)return json({error:"Admin PIN is already configured. Verify it instead.",code:"already_configured"},409);
        const salt=crypto.getRandomValues(new Uint8Array(16)),pinHash=await derivePin(pin,salt);
        const {error}=await db.from("watchlog_admin_credentials").insert({singleton:true,owner_account_id:session.accountId,pin_salt:b64(salt),pin_hash:pinHash});
        if(error)throw error;
        await db.from("watchlog_admin_audit").insert({owner_account_id:session.accountId,action:"admin_pin_created",detail:{}});
        return json({ok:true,configured:true});
      }
      if(!credential||credential.owner_account_id!==session.accountId)return json({error:"Admin PIN has not been configured.",code:"not_configured"},409);
      if(credential.locked_until&&new Date(credential.locked_until).getTime()>Date.now()){
        const retryAfter=Math.max(1,Math.ceil((new Date(credential.locked_until).getTime()-Date.now())/1000));
        return json({error:"Admin access is temporarily locked. Try again later.",code:"locked",retryAfter},429);
      }
      const candidate=await derivePin(pin,unb64(credential.pin_salt));
      if(!safeEqual(candidate,credential.pin_hash)){
        const attempts=Number(credential.failed_attempts||0)+1,locked=attempts>=5;
        await db.from("watchlog_admin_credentials").update({failed_attempts:locked?0:attempts,locked_until:locked?new Date(Date.now()+15*60*1000).toISOString():null,updated_at:new Date().toISOString()}).eq("singleton",true);
        await db.from("watchlog_admin_audit").insert({owner_account_id:session.accountId,action:"admin_pin_failed",detail:{locked}});
        return json({error:locked?"Five incorrect admin PIN attempts. Access is locked for 15 minutes.":"Incorrect admin PIN.",code:locked?"locked":"invalid_pin"},locked?429:401);
      }
      const token=randomToken(),tokenHash=await sha256(token),expiresAt=new Date(Date.now()+20*60*1000).toISOString();
      await db.from("watchlog_admin_credentials").update({failed_attempts:0,locked_until:null,updated_at:new Date().toISOString()}).eq("singleton",true);
      await db.from("watchlog_admin_sessions").delete().eq("owner_account_id",session.accountId).lt("expires_at",new Date().toISOString());
      const {error}=await db.from("watchlog_admin_sessions").insert({token_hash:tokenHash,owner_account_id:session.accountId,expires_at:expiresAt});
      if(error)throw error;
      await db.from("watchlog_admin_audit").insert({owner_account_id:session.accountId,action:"admin_unlocked",detail:{}});
      return json({ok:true,adminToken:token,expiresAt});
    }

    if (action === "admin_pin_change") {
      if (!(await validAdminSession(session.accountId,String(body.adminToken||"")))) return json({error:"Admin verification expired. Unlock Admin again.",code:"admin_locked"},403);
      const pin=String(body.pin||"");
      if(!/^\d{6}$/.test(pin))return json({error:"Admin PIN must contain exactly 6 digits.",code:"invalid_pin"},400);
      const salt=crypto.getRandomValues(new Uint8Array(16)),pinHash=await derivePin(pin,salt);
      const {error}=await db.from("watchlog_admin_credentials").update({pin_salt:b64(salt),pin_hash:pinHash,failed_attempts:0,locked_until:null,updated_at:new Date().toISOString()}).eq("singleton",true).eq("owner_account_id",session.accountId);
      if(error)throw error;
      await db.from("watchlog_admin_sessions").delete().eq("owner_account_id",session.accountId);
      const token=randomToken(),tokenHash=await sha256(token),expiresAt=new Date(Date.now()+20*60*1000).toISOString();
      const {error:sessionError}=await db.from("watchlog_admin_sessions").insert({token_hash:tokenHash,owner_account_id:session.accountId,expires_at:expiresAt});
      if(sessionError)throw sessionError;
      await db.from("watchlog_admin_audit").insert({owner_account_id:session.accountId,action:"admin_pin_changed",detail:{}});
      return json({ok:true,adminToken:token,expiresAt});
    }

    if (action === "admin_dashboard") {
      if (!(await validAdminSession(session.accountId,String(body.adminToken||"")))) return json({error:"Admin verification expired. Unlock Admin again.",code:"admin_locked"},403);
      const [{data:accounts,error:accountsError,count:accountCount},{data:libraries,error:librariesError},{data:sessions,error:sessionsError},{data:audit,error:auditError}] = await Promise.all([
        db.from("watchlog_pin_accounts").select("id,email,display_name,created_at",{count:"exact"}).order("created_at",{ascending:false}).limit(100),
        db.from("watchlog_pin_library").select("account_id,items,revision,updated_at"),
        db.from("watchlog_pin_sessions").select("account_id").gt("expires_at",new Date().toISOString()),
        db.from("watchlog_admin_audit").select("action,detail,created_at").eq("owner_account_id",session.accountId).order("created_at",{ascending:false}).limit(30)
      ]);
      if(accountsError||librariesError||sessionsError||auditError)throw accountsError||librariesError||sessionsError||auditError;
      const libraryByAccount=new Map((libraries||[]).map(row=>[row.account_id,row]));
      const users=(accounts||[]).map(account=>{const library=libraryByAccount.get(account.id);return {id:account.id,email:account.email,displayName:account.display_name,createdAt:account.created_at,titleCount:Array.isArray(library?.items)?library.items.length:0,revision:Number(library?.revision||0),lastSync:library?.updated_at||null,activeSessions:(sessions||[]).filter(row=>row.account_id===account.id).length};});
      return json({ok:true,stats:{accounts:Number(accountCount||0),titles:(libraries||[]).reduce((sum,row)=>sum+(Array.isArray(row.items)?row.items.length:0),0),activeSessions:(sessions||[]).length,accountsShown:users.length},health:{api:"Operational",database:"Operational"},users,audit:audit||[]});
    }

    if (action === "admin_revoke_sessions") {
      if (!(await validAdminSession(session.accountId,String(body.adminToken||"")))) return json({error:"Admin verification expired. Unlock Admin again.",code:"admin_locked"},403);
      const target=String(body.accountId||"");
      if(!/^[0-9a-f-]{36}$/i.test(target))return json({error:"Choose a valid account.",code:"invalid_account"},400);
      const {data:account,error:accountError}=await db.from("watchlog_pin_accounts").select("id,email").eq("id",target).maybeSingle();
      if(accountError)throw accountError;
      if(!account)return json({error:"Account not found.",code:"not_found"},404);
      const {count,error}=await db.from("watchlog_pin_sessions").delete({count:"exact"}).eq("account_id",target);
      if(error)throw error;
      await db.from("watchlog_admin_audit").insert({owner_account_id:session.accountId,action:"sessions_revoked",detail:{targetAccountId:target}});
      return json({ok:true,revoked:Number(count||0)});
    }

    if(action.startsWith("passkey_")){
      const result=await passkeyAction(req,body,{db,session,derivePin,unb64,safeEqual});
      return json(result.body,result.status);
    }
    if(action==="recommendations"){
      return json({ok:true,results:await getRecommendations(body.seeds,fetchCatalogJSON,{exclude:body.exclude,country:body.country})});
    }
    if(action==="preferences"){
      if(body.patch){
        const patch=body.patch;
        if(typeof patch!=="object"||Array.isArray(patch)||Object.keys(patch).some(key=>!["appearance","sort"].includes(key))||
          (patch.appearance&&!["system","light","dark"].includes(patch.appearance))||
          (patch.sort&&!["current","recent","release","title","platform","watched","shows","latest","lastViewed","completion"].includes(patch.sort)))return json({error:"Invalid preferences"},400);
        const {data,error}=await db.rpc("watchlog_patch_preferences",{p_account:session.accountId,p_patch:patch});
        if(error)throw error;
        return json({ok:true,preferences:data||{}});
      }
      const {data,error}=await db.from("watchlog_pin_accounts").select("preferences").eq("id",session.accountId).single();
      if(error)throw error;
      return json({ok:true,preferences:data.preferences||{}});
    }
    if (action === "maintenance_admin_status" || action === "set_maintenance") {
      if (!(await isMaintenanceAdmin(session.accountId))) return json({ error: "This account cannot manage maintenance mode.", code: "forbidden" }, 403);
      if (!(await validAdminSession(session.accountId,String(body.adminToken||"")))) return json({error:"Admin verification expired. Unlock Admin again.",code:"admin_locked"},403);
      if (action === "set_maintenance") {
        const enabled = body.enabled === true;
        const message = String(body.message || DEFAULT_MAINTENANCE_MESSAGE).trim().slice(0, 240);
        if (message.length < 8) return json({ error: "Maintenance message must be at least 8 characters." }, 400);
        const { error } = await db
          .from("watchlog_app_config")
          .update({ maintenance_enabled: enabled, maintenance_message: message, updated_at: new Date().toISOString() })
          .eq("singleton", true);
        if (error) throw error;
        maintenanceCache = null;
        await db.from("watchlog_admin_audit").insert({owner_account_id:session.accountId,action:"maintenance_updated",detail:{enabled}});
      }
      const maintenance = await readMaintenance(true);
      return json({ ok: true, canManage: true, maintenance: maintenance.enabled, message: maintenance.message, updatedAt: maintenance.updatedAt });
    }

    if (action === "uk_availability") {
      try {
        const availability = await getUKAvailability(body, Deno.env.get("TMDB_API_READ_TOKEN"));
        return json({ ok: true, ...availability });
      } catch (_) {
        return json({ error: "UK availability could not be checked. Try again shortly.", code: "availability_unavailable" }, 503);
      }
    }

    if (action === "episode_artwork") {
      return json({ ok: true, ...await getEpisodeArtwork(body,fetch,{tmdbToken:Deno.env.get("TMDB_API_READ_TOKEN")||""}) });
    }

    if (action === "catalog_details") {
      if (!new Set(["Film", "Series"]).has(body.type)) return json({ error: "Choose a film or series.", code: "invalid_type" }, 400);
      const details = await getTitleDetails(body,fetch,{tmdbToken:Deno.env.get("TMDB_API_READ_TOKEN")||""});
      return json({ ok: true, details });
    }

    if (action === "catalog_search") {
      const query = catalogText(body.query, 100);
      const country = String(body.country || "gb").trim().toLowerCase();
      if (query.length < 2) return json({ error: "Enter at least two characters.", code: "invalid_query" }, 400);
      if (!new Set(["gb", "us"]).has(country)) return json({ error: "Invalid catalogue country.", code: "invalid_country" }, 400);
      const results = await searchCatalog(query, country, body.artwork === true, Deno.env.get("TMDB_API_READ_TOKEN") || "");
      return json({ ok: true, results });
    }

    if (action === "load") {
      if(Number.isSafeInteger(body.knownRevision)&&body.knownRevision>=0){
        const [{data:account,error:aerr},{data:header,error:herr}]=await Promise.all([
          db.from("watchlog_pin_accounts").select("id,email,display_name").eq("id",session.accountId).single(),
          db.from("watchlog_pin_library").select("revision").eq("account_id",session.accountId).maybeSingle(),
        ]);
        if(aerr||herr)throw aerr||herr;
        if(Number(header?.revision||0)===body.knownRevision)return json({ok:true,unchanged:true,revision:body.knownRevision,account:{id:account.id,email:account.email,displayName:account.display_name}});
      }
      const [{ data: account, error: aerr }, library] = await Promise.all([
        db.from("watchlog_pin_accounts").select("id,email,display_name").eq("id", session.accountId).single(),
        readLibrary(session.accountId),
      ]);
      if (aerr) throw aerr;
      return json({ ok: true, account: { id: account.id, email: account.email, displayName: account.display_name }, items: Array.isArray(library?.items) ? library!.items : [], updatedAt: library?.updated_at || null, revision: Number(library?.revision || 0) });
    }

    if (action === "recovery_generate") {
      const {data:account,error}=await db.from("watchlog_pin_accounts").select("id,pin_hash,pin_salt,locked_until").eq("id",session.accountId).single();
      if(error)throw error;
      const pin=String(body.pin||"");
      if(account.locked_until&&new Date(account.locked_until).getTime()>Date.now())return json({error:"Too many attempts. Try again later."},429);
      if(!validPin(pin)||!safeEqual(await derivePin(pin,unb64(account.pin_salt)),account.pin_hash)){
        await db.rpc("watchlog_record_pin_failure",{p_account_id:account.id,p_max_attempts:5,p_lock_minutes:15});
        return json({error:"PIN is incorrect."},401);
      }
      const code=recoveryCode();
      const {data:saved,error:saveError}=await db.rpc("watchlog_set_recovery",{p_account:session.accountId,p_pin_hash:account.pin_hash,p_code_hash:await recoveryHash(code)});
      if(saveError)throw saveError;
      if(!saved)return json({error:"Account changed. Sign in again."},409);
      return json({ok:true,recoveryCode:code});
    }

    if (action === "save") {
      if(!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0||body.expectedRevision>=Number.MAX_SAFE_INTEGER)return json({error:"Reload the latest library before saving.",code:"revision_required"},428);
      let changes=body.changes;
      if(!Array.isArray(changes)){
        if(!Array.isArray(body.items))return json({error:"Invalid library."},400);
        const current=await readLibrary(session.accountId);
        if(Number(current.revision)!==body.expectedRevision)return json({error:"Library changed on another device.",code:"revision_conflict",...current},409);
        changes=replacementChanges(current.items,body.items);
      }
      if(JSON.stringify(changes).length>3_000_000)return json({error:"Changes are too large to sync."},413);
      if(changes.length>10000||changes.some((change:any)=>!change||typeof change.id!=="string"||change.id.length<1||change.id.length>200))return json({error:"Invalid title changes."},400);
      const positiveArray=(value:any)=>Array.isArray(value)&&value.length<=10000&&value.every(number=>Number.isSafeInteger(number)&&number>0);
      for(const change of changes){
        if(change.watched!==undefined&&(change.watched===null||Array.isArray(change.watched)||typeof change.watched!=="object"||Object.entries(change.watched).some(([season,delta]:[string,any])=>!/^[1-9][0-9]*$/.test(season)||!delta||!positiveArray(delta.add)||!positiveArray(delta.remove))))return json({error:"Invalid episode changes."},400);
        if(change.unset!==undefined&&(!Array.isArray(change.unset)||change.unset.some((key:any)=>typeof key!=="string"||key==="id")))return json({error:"Invalid removed fields."},400);
      }
      if(mayChangeTitleIdentity(changes)){
        const current=await readLibrary(session.accountId);
        // A stale request must still reach the receipt RPC: it may be a retry
        // of a write that already committed and lost its HTTP acknowledgement.
        if(Number(current.revision)===body.expectedRevision){
          const duplicate=introducedDuplicate(current.items,changes);
          if(duplicate)return json({error:`“${duplicate.title}” is already in your library.`,code:"duplicate_title",duplicateId:duplicate.duplicateId,...current},409);
        }
      }
      const confirmedDeletes=body.confirmedDeletes;
      if(confirmedDeletes!==undefined&&(!Array.isArray(confirmedDeletes)||confirmedDeletes.length>10000||confirmedDeletes.some((id:any)=>typeof id!=="string"||id.length<1||id.length>200)))return json({error:"Invalid confirmed removals."},400);
      const confirmed=Array.isArray(confirmedDeletes)&&confirmedDeletes.length>0;
      const requestHash=await sha256(JSON.stringify({expectedRevision:body.expectedRevision,changes,...(confirmed?{confirmedDeletes}:{})}));
      const {data:saved,error}=await db.rpc(confirmed?"watchlog_patch_confirmed_once":"watchlog_patch_library_once",{p_account:session.accountId,p_revision:body.expectedRevision,p_changes:changes,p_request_hash:requestHash,...(confirmed?{p_confirmed_deletes:confirmedDeletes}:{})});
      if(error)throw error;
      if(!saved?.ok)return json({error:"Library changed on another device. Both changes will be kept.",...saved},409);
      return json(saved);
    }

    if (action === "profile") {
      const displayName = String(body.displayName ?? "").trim().slice(0,64);
      if (!displayName) return json({ error: "Name is required." }, 400);
      const { error } = await db.from("watchlog_pin_accounts").update({ display_name: displayName, updated_at: new Date().toISOString() }).eq("id", session.accountId);
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === "change_pin") {
      const pin = String(body.pin ?? "");
      if (!validPin(pin)) return json({ error: "PIN must be exactly 4 digits." }, 400);
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const pinHash = await derivePin(pin, salt);
      const { data: changed, error } = await db.rpc("watchlog_change_pin", { p_account: session.accountId, p_token_hash: session.tokenHash, p_pin_hash: pinHash, p_pin_salt: b64(salt) });
      if (error) throw error;
      if (!changed) return json({ error: "Session expired. Sign in again." }, 401);
      return json({ ok: true });
    }

    if (action === "logout") {
      const { error } = await db.from("watchlog_pin_sessions").delete().eq("token_hash", session.tokenHash);
      if (error) throw error;
      return json({ ok: true });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error(error);
    if ((error as { code?: string })?.code === "catalog_unavailable") {
      return json({ error: "Catalogue providers are temporarily unavailable. Try searching again shortly.", code: "catalog_unavailable" }, 503);
    }
    return json({ error: "WatchLog cloud service error." }, 500);
  }
}
