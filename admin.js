const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const FIBRO_REDIRECT_URL = "https://byquentin.github.io/fibro/";
const ADMIN_EMAIL = "quentin.chd03@gmail.com";

const DEFAULT_DOC_TEMPLATES = [
  {
    id: "refusal",
    title: "Fiche de refus de travaux",
    description: "Formaliser un blocage ou un refus.",
    reason_label: "Motif du refus",
    details_label: "Commentaires et circonstances",
    reasons: [
      "Infrastructure inaccessible",
      "Fourreau obstrué",
      "Absence de continuité",
      "Accès ou autorisation impossible",
      "Risque identifié",
      "Refus du client / propriétaire",
      "Autre"
    ],
    sort_order: 1
  },
  {
    id: "failure",
    title: "Compte rendu d'échec",
    description: "Tracer une intervention non aboutie.",
    reason_label: "Motif de l'échec",
    details_label: "Constatations et actions réalisées",
    reasons: [
      "Échec de raccordement",
      "Défaut de continuité",
      "Signal optique absent",
      "Signal hors spécification",
      "Accès impossible",
      "Autre"
    ],
    sort_order: 2
  },
  {
    id: "defect",
    title: "Signalement défaut infrastructure",
    description: "Décrire une anomalie réseau constatée.",
    reason_label: "Nature du défaut",
    details_label: "Localisation et description détaillée",
    reasons: [
      "Câble endommagé",
      "Boîtier détérioré",
      "Chambre / regard dégradé",
      "PBO inaccessible",
      "Défaut de cheminement",
      "Autre"
    ],
    sort_order: 3
  },
  {
    id: "work",
    title: "Compte rendu de travaux",
    description: "Conserver les éléments essentiels d'une intervention.",
    reason_label: "Nature des travaux",
    details_label: "Travaux réalisés et observations",
    reasons: [
      "Raccordement client",
      "Reprise de connectique",
      "Remise en conformité",
      "Contrôle / mesure",
      "Autre"
    ],
    sort_order: 4
  }
];

const state = {
  theme: localStorage.getItem("fa-theme") || "light",
  authStatus: "loading",
  user: null,
  authError: null,
  isAdmin: false,
  activeModule: null,
  editingId: null,
  status: null,
  error: null,
  users: [],
  usersLoaded: false,
  userError: null,
  templates: DEFAULT_DOC_TEMPLATES.slice(),
  templatesLoaded: false,
  pendingAction: null
};

let supabaseClient = null;
let supabaseLoading = null;

function escHtml(v) {
  return String(v ?? "")
    .replaceAll("&", "&")
    .replaceAll("<", "<")
    .replaceAll(">", ">")
.replaceAll('"', "&quot;");}

function setTheme(t) {
  state.theme = t;
  document.documentElement.dataset.theme = t;
  localStorage.setItem("fa-theme", t);
  const btn = $("#admThemeBtn");
  if (btn) {
    btn.textContent = t === "dark" ? "☀" : "☾";
    btn.setAttribute("aria-label", t === "dark" ? "Passer au thème clair" : "Passer au thème sombre");
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", t === "dark" ? "#101923" : "#172b42");
}

function withTimeout(promise, ms = 4000, label = "network-timeout") {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(label)), ms))
  ]);
}

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve();
      return;
    }
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error("Chargement impossible"));
    document.head.appendChild(s);
  });
}

function isFallbackAdmin(user) {
  return Boolean(user && user.email && ADMIN_EMAIL && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase());
}

function hasAdminAccess() {
  return Boolean(state.user && (state.isAdmin || isFallbackAdmin(state.user)));
}

function normalizeReasons(raw) {
  if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x).trim()).filter(Boolean);
    } catch (_) {}
    return raw.split(/\r?\n|,/).map((x) => x.trim()).filter(Boolean);
  }
  return ["Autre"];
}

function authErrorFr(err) {
  const m = (err && err.message) || "";
  if (/network-timeout/.test(m)) return "La connexion au service a pris trop de temps. Vérifiez votre réseau ou réessayez.";
  if (/Invalid login credentials/i.test(m)) return "E-mail ou mot de passe incorrect.";
  if (/config-missing/.test(m)) return "Configuration Supabase manquante.";
  if (/Failed to fetch|NetworkError/i.test(m)) return "Connexion impossible. Vérifiez votre réseau.";
  return m || "Une erreur est survenue.";
}

async function ensureSupabase() {
  if (supabaseClient) return supabaseClient;
  if (supabaseLoading) return supabaseLoading;
  supabaseLoading = (async () => {
    try {
      const cfg = window.FIBRO_CONFIG || {};
      if (!cfg.SUPABASE_URL || cfg.SUPABASE_URL.includes("TON-PROJET")) {
        throw new Error("config-missing");
      }
      await withTimeout(
        loadScriptOnce("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.106.0/dist/umd/supabase.js"),
        4500,
        "network-timeout"
      );
      supabaseClient = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY);
      supabaseClient.auth.onAuthStateChange(async (_evt, session) => {
        state.user = session?.user || null;
        if (state.user) {
          await Promise.allSettled([refreshRole(), loadTemplates()]);
          if (hasAdminAccess()) await loadUsers().catch(() => {});
        } else {
          state.isAdmin = false;
          state.activeModule = null;
          state.editingId = null;
          state.pendingAction = null;
          state.users = [];
          state.usersLoaded = false;
        }
        render();
      });
      return supabaseClient;
    } finally {
      supabaseLoading = null;
    }
  })();
  return supabaseLoading;
}

async function refreshRole() {
  const u = state.user;
  if (!u) {
    state.isAdmin = false;
    return false;
  }
  state.isAdmin = isFallbackAdmin(u);
  try {
    const client = await withTimeout(ensureSupabase(), 4000, "network-timeout");
    const { data, error } = await withTimeout(
      client.from("profiles").select("is_admin").eq("id", u.id).maybeSingle(),
      4000,
      "network-timeout"
    );
    if (!error && data) {
      state.isAdmin = Boolean(data.is_admin || isFallbackAdmin(u));
    }
  } catch (_) {}
  return hasAdminAccess();
}

async function loadUsers(force = false) {
  if (!hasAdminAccess()) {
    state.users = [];
    state.usersLoaded = false;
    return [];
  }
  if (state.usersLoaded && !force) return state.users;
  state.userError = null;
  try {
    const client = await withTimeout(ensureSupabase(), 4000, "network-timeout");
    const { data, error } = await withTimeout(
      client.from("profiles").select("id,email,is_admin,created_at").order("created_at", { ascending: true }),
      4000,
      "network-timeout"
    );
    if (error) throw error;
    state.users = Array.isArray(data) ? data : [];
    state.usersLoaded = true;
  } catch (err) {
    state.userError = err.message || "Impossible de charger les utilisateurs.";
  }
  render();
  return state.users;
}

async function loadTemplates(force = false) {
  if (state.templatesLoaded && !force) return state.templates;
  try {
    const client = await withTimeout(ensureSupabase(), 4000, "network-timeout");
    const { data, error } = await withTimeout(
      client
        .from("document_templates")
        .select("id,title,description,reason_label,details_label,reasons,sort_order")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      4000,
      "network-timeout"
    );
    if (error) throw error;
    if (Array.isArray(data) && data.length) {
      state.templates = data.map((row, idx) => ({
        id: row.id,
        title: row.title || "Modèle sans titre",
        description: row.description || "",
        reason_label: row.reason_label || "Motif",
        details_label: row.details_label || "Description et observations",
        reasons: normalizeReasons(row.reasons).length ? normalizeReasons(row.reasons) : ["Autre"],
        sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : idx + 1
      }));
    } else if (Array.isArray(data) && data.length === 0) {
      state.templates = [];
    }
    state.templatesLoaded = true;
  } catch (_e) {
    if (!state.templates.length) state.templates = DEFAULT_DOC_TEMPLATES.slice();
  }
  render();
  return state.templates;
}

async function initAdmin() {
  state.authError = null;
  try {
    const client = await withTimeout(ensureSupabase(), 4500, "network-timeout");
    const { data, error } = await withTimeout(client.auth.getSession(), 4500, "network-timeout");
    if (error) throw error;
    state.user = data?.session?.user || null;
    if (state.user) {
      await Promise.allSettled([refreshRole(), loadTemplates()]);
      if (hasAdminAccess()) await loadUsers().catch(() => {});
    }
  } catch (e) {
    state.authError = authErrorFr(e);
  } finally {
    state.authStatus = "ready";
    render();
  }
}

function hasUnsavedDocumentDraft() {
  if (state.activeModule !== "docs") return false;
  const titleEl = $("#admTitle");
  const descEl = $("#admDesc");
  const reasonLabelEl = $("#admReasonLabel");
  const detailsLabelEl = $("#admDetailsLabel");
  const orderEl = $("#admOrder");
  const reasonsEl = $("#admReasons");
  if (!titleEl || !descEl || !reasonLabelEl || !detailsLabelEl || !orderEl || !reasonsEl) return false;

  const editing = state.editingId
    ? state.templates.find((t) => String(t.id) === String(state.editingId))
    : null;

  const baseTitle = editing ? editing.title || "" : "";
  const baseDesc = editing ? editing.description || "" : "";
  const baseReasonLabel = editing ? editing.reason_label || "Motif" : "Motif";
  const baseDetailsLabel = editing ? editing.details_label || "Description et observations" : "Description et observations";
  const baseOrder = String(editing ? editing.sort_order : state.templates.length + 1);
  const baseReasons = editing ? editing.reasons.join("\n") : "";

  return (
    titleEl.value.trim() !== baseTitle.trim() ||
    descEl.value.trim() !== baseDesc.trim() ||
    reasonLabelEl.value.trim() !== baseReasonLabel.trim() ||
    detailsLabelEl.value.trim() !== baseDetailsLabel.trim() ||
    String(orderEl.value) !== baseOrder ||
    reasonsEl.value.replace(/\r\n/g, "\n").trim() !== baseReasons.trim()
  );
}

async function runAdminAction(action) {
  if (!action) return;
  state.pendingAction = null;
  if (action.type === "module") {
    state.editingId = null;
    state.error = null;
    state.status = null;
    state.userError = null;
    state.activeModule = action.module;
    if (action.module === "users" && !state.usersLoaded) {
      await loadUsers(true).catch(() => {});
    }
    render();
    return;
  }
  if (action.type === "edit") {
    state.editingId = action.id;
    state.error = null;
    state.status = null;
    render();
    return;
  }
  if (action.type === "cancelEdit") {
    state.editingId = null;
    state.error = null;
    state.status = null;
    render();
    return;
  }
  if (action.type === "logout") {
    const client = await ensureSupabase().catch(() => null);
    await client?.auth.signOut();
    state.user = null;
    state.isAdmin = false;
    state.activeModule = null;
    state.editingId = null;
    render();
  }
}

function requestAction(action) {
  if (hasUnsavedDocumentDraft()) {
    state.pendingAction = action;
    render();
    return;
  }
  runAdminAction(action);
}

async function saveTemplateFromForm() {
  if (!hasAdminAccess()) return false;
  const title = $("#admTitle")?.value.trim();
  const description = $("#admDesc")?.value.trim() || "";
  const reason_label = $("#admReasonLabel")?.value.trim() || "Motif";
  const details_label = $("#admDetailsLabel")?.value.trim() || "Description et observations";
  const sort_order = Number($("#admOrder")?.value) || 1;
  const reasons = normalizeReasons($("#admReasons")?.value || "");
  if (!title) {
    state.error = "Le titre du modèle est obligatoire.";
    state.pendingAction = null;
    render();
    return false;
  }
  if (!reasons.length) {
    state.error = "Ajoutez au moins un motif dans la liste déroulante.";
    state.pendingAction = null;
    render();
    return false;
  }
  state.error = null;
  state.status = null;
  try {
    const client = await withTimeout(ensureSupabase(), 4500, "network-timeout");
    const payload = { title, description, reason_label, details_label, reasons, sort_order };
    if (state.editingId) {
      const { error } = await client.from("document_templates").update(payload).eq("id", state.editingId);
      if (error) throw error;
      state.editingId = null;
      state.status = "Modèle mis à jour.";
    } else {
      const { error } = await client.from("document_templates").insert(payload);
      if (error) throw error;
      state.status = "Nouveau modèle ajouté.";
    }
    await loadTemplates(true);
    return true;
  } catch (err) {
    state.error = err.message || "Enregistrement impossible.";
    state.pendingAction = null;
    render();
    return false;
  }
}

function renderUnsavedModal() {
  if (!state.pendingAction) return "";
  return (
    '<div style="position:fixed;inset:0;z-index:60;background:rgba(10,20,32,.55);display:flex;align-items:center;justify-content:center;padding:16px">' +
    '<div class="panel" style="max-width:440px;width:100%;margin:0">' +
    '<span class="tag" style="color:var(--warn)">Modifications non enregistrées</span>' +
    '<h3 style="margin:10px 0 6px">Enregistrer vos modifications ?</h3>' +
    '<p class="muted" style="margin:0 0 16px">Vous avez modifié ou commencé un modèle sans enregistrer. Voulez-vous enregistrer avant de continuer ou ignorer ces changements ?</p>' +
    '<div class="row" style="justify-content:flex-end">' +
    '<button class="btn" id="unsavedIgnoreBtn">Ignorer</button>' +
    '<button class="btn primary" id="unsavedSaveBtn">Enregistrer</button>' +
    "</div>" +
    "</div>" +
    "</div>"
  );
}

function renderUsersModule() {
  const currentId = state.user?.id || "";
  return (
    '<div class="panel" style="margin-top:14px">' +
    '<div class="row between">' +
    `<div><span class="tag">Module • Utilisateurs</span><h3 style="margin:8px 0 0">Utilisateurs & droits administrateur (${state.users.length})</h3></div>` +
    '<div class="row"><button class="btn subtle" id="usersReloadBtn">Actualiser</button><button class="btn" id="closeAdminModule">Fermer</button></div>' +
    "</div>" +
    '<p class="muted" style="margin-top:6px">Consultez les comptes inscrits et accordez ou retirez le statut administrateur.</p>' +
    (state.userError ? `<div class="callout" style="margin-bottom:12px">${escHtml(state.userError)}</div>` : "") +
    (state.users.length
      ? state.users
          .map((u) => {
            const isSelf = String(u.id) === String(currentId);
            const badge = u.is_admin
              ? '<span class="tag" style="color:var(--good)">Administrateur</span>'
              : '<span class="tag">Utilisateur</span>';
            const titleAttr = isSelf && u.is_admin ? ' title="Vous ne pouvez pas retirer vos propres droits ici"' : "";
            return (
              '<div class="check" style="justify-content:space-between;align-items:center;gap:12px">' +
              `<div><b>${escHtml(u.email || "Sans e-mail")}</b><div class="row" style="margin-top:4px;gap:6px">${badge}${isSelf ? '<span class="tag">Vous</span>' : ""}</div></div>` +
              `<button class="btn ${u.is_admin ? "subtle" : "primary"}" data-toggle-admin="${escHtml(u.id)}" data-next-admin="${u.is_admin ? "0" : "1"}"${titleAttr}>${u.is_admin ? "Retirer admin" : "Passer admin"}</button>` +
              "</div>"
            );
          })
          .join("")
      : '<p class="muted">Aucun utilisateur chargé pour le moment.</p>') +
    "</div>"
  );
}

function renderDocumentsModule() {
  const editing = state.editingId
    ? state.templates.find((t) => String(t.id) === String(state.editingId))
    : null;
  const reasonsText = editing ? editing.reasons.join("\n") : "";
  const saveLabel = editing ? "Enregistrer les modifications" : "Ajouter le modèle";
  const orderVal = editing ? editing.sort_order : state.templates.length + 1;

  return (
    '<div class="panel" style="margin-top:14px">' +
    '<div class="row between">' +
    `<div><span class="tag">Module • Gestion des Documents</span><h3 style="margin:8px 0 0">Modèles de documents (${state.templates.length})</h3></div>` +
    '<div class="row"><button class="btn subtle" id="adminReloadBtn">Actualiser</button><button class="btn" id="closeAdminModule">Fermer</button></div>' +
    "</div>" +
    '<p class="muted" style="margin-top:6px">Créez, modifiez ou supprimez les modèles disponibles dans la rubrique <b>Documents</b>.</p>' +
    (state.error ? `<div class="callout" style="margin-bottom:12px">${escHtml(state.error)}</div>` : "") +
    (state.status
      ? `<div class="callout" style="border-color:color-mix(in srgb,var(--good) 40%,var(--line));margin-bottom:12px">${escHtml(state.status)}</div>`
      : "") +
    '<div class="form-grid">' +
    `<div class="field"><label>Titre du modèle</label><input id="admTitle" type="text" value="${escHtml(editing?.title || "")}" placeholder="Ex. : Constat anomalie PBO"></div>` +
    `<div class="field"><label>Ordre d'affichage</label><input id="admOrder" type="number" value="${escHtml(orderVal)}"></div>` +
    `<div class="field"><label>Courte description</label><input id="admDesc" type="text" value="${escHtml(editing?.description || "")}" placeholder="Résumé affiché sur la carte"></div>` +
    `<div class="field"><label>Libellé de la liste déroulante</label><input id="admReasonLabel" type="text" value="${escHtml(editing?.reason_label || "Motif")}" placeholder="Ex. : Motif du refus"></div>` +
    `<div class="field"><label>Libellé du champ principal</label><input id="admDetailsLabel" type="text" value="${escHtml(editing?.details_label || "Description et observations")}" placeholder="Ex. : Commentaires et circonstances"></div>` +
    `<div class="field"><label>Choix de la liste déroulante (1 par ligne)</label><textarea id="admReasons" placeholder="Option 1 / Option 2 / Autre">${escHtml(reasonsText)}</textarea></div>` +
    "</div>" +
    '<div class="row" style="margin-top:6px">' +
    `<button class="btn primary" id="admSaveBtn">${escHtml(saveLabel)}</button>` +
    (editing ? '<button class="btn subtle" id="admCancelEdit">Annuler la modification</button>' : "") +
    "</div>" +
    '<div style="margin-top:20px;border-top:1px solid var(--line);padding-top:14px">' +
    `<h3 style="margin-bottom:10px">Modèles actuels (${state.templates.length})</h3>` +
    (state.templates.length
      ? state.templates
          .map(
            (t) =>
              '<div class="check" style="justify-content:space-between;align-items:center;gap:12px">' +
              `<div><b>${escHtml(t.title)}</b><div class="muted" style="font-size:12px">${escHtml(t.description || "Sans description")} • ${t.reasons.length} choix</div></div>` +
              '<div class="row">' +
              `<button class="btn subtle" data-adm-edit="${escHtml(t.id)}">Modifier</button>` +
              `<button class="btn" data-adm-del="${escHtml(t.id)}">Supprimer</button>` +
              "</div>" +
              "</div>"
          )
          .join("")
      : '<p class="muted">Aucun modèle enregistré dans Supabase pour le moment.</p>') +
    "</div>" +
    "</div>"
  );
}

function render() {
  const root = $("#adminView");
  if (!root) return;

  if (state.authStatus === "loading") {
    root.innerHTML = '<div class="panel"><p class="muted">Vérification de votre session administrateur…</p></div>';
    return;
  }

  if (!state.user) {
    root.innerHTML =
      '<div class="panel">' +
      "<h3>Connexion administrateur</h3>" +
      '<p class="muted">Connectez-vous avec votre compte administrateur pour accéder aux modules.</p>' +
      (state.authError ? `<div class="callout" style="margin-bottom:12px">${escHtml(state.authError)}</div>` : "") +
      '<div class="field"><label>Adresse e-mail</label><input id="admLoginEmail" type="email" autocomplete="email" placeholder="vous@exemple.fr"></div>' +
      '<div class="field"><label>Mot de passe</label><input id="admLoginPass" type="password" autocomplete="current-password"></div>' +
      '<button class="btn primary" id="admLoginBtn">Se connecter</button>' +
      "</div>";
    bindEvents();
    return;
  }

  if (!hasAdminAccess()) {
    root.innerHTML =
      '<div class="panel">' +
      "<h3>Accès refusé</h3>" +
      `<p class="muted">Le compte <b>${escHtml(state.user.email || "")}</b> ne dispose pas des droits administrateur.</p>` +
      '<div class="row" style="margin-top:12px"><a class="btn primary" href="./index.html">Retourner sur FiBro</a><button class="btn" id="admLogoutBtn">Se déconnecter</button></div>' +
      "</div>";
    bindEvents();
    return;
  }

  const active = state.activeModule;
  root.innerHTML =
    '<div class="panel">' +
    '<div class="row between"><div>' +
    `<span class="tag" style="color:var(--good)">Administrateur • ${escHtml(state.user.email || "")}</span>` +
    '<h2 style="margin:8px 0 4px">Modules</h2>' +
    '<p class="muted" style="margin:0">Cliquez sur un module pour l\'ouvrir.</p>' +
    '</div><button class="btn" id="admLogoutBtn">Se déconnecter</button></div>' +
    '<div class="grid" style="margin-top:14px">' +
    `<button class="tile" data-open-module="users" style="${active === "users" ? "border-color:var(--brand)" : ""}"><span class="tile-ico">◐</span><span><b>Utilisateurs</b><small>${state.users.length} compte(s) • Gestion des droits</small></span></button>` +
    `<button class="tile" data-open-module="docs" style="${active === "docs" ? "border-color:var(--brand)" : ""}"><span class="tile-ico">▧</span><span><b>Gestion des Documents</b><small>${state.templates.length} modèle(s) • Création et édition</small></span></button>` +
    "</div>" +
    "</div>" +
    (active === "users" ? renderUsersModule() : active === "docs" ? renderDocumentsModule() : "") +
    renderUnsavedModal();

  bindEvents();
}

function bindEvents() {
  $("#admLogoutBtn")?.addEventListener("click", () => requestAction({ type: "logout" }));

  $("#admLoginBtn")?.addEventListener("click", async (e) => {
    const email = $("#admLoginEmail")?.value.trim();
    const password = $("#admLoginPass")?.value;
    if (!email || !password) {
      state.authError = "Renseignez l'adresse e-mail et le mot de passe.";
      render();
      return;
    }
    e.currentTarget.disabled = true;
    state.authError = null;
    try {
      const client = await withTimeout(ensureSupabase(), 4500, "network-timeout");
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      state.user = data.user;
      await Promise.allSettled([refreshRole(), loadTemplates(true)]);
      if (hasAdminAccess()) await loadUsers(true).catch(() => {});
    } catch (err) {
      state.authError = authErrorFr(err);
    }
    render();
  });

  $$("[data-open-module]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const target = btn.dataset.openModule === "docs" ? "docs" : "users";
      const next = state.activeModule === target ? null : target;
      if (state.activeModule === "docs" && next !== "docs") {
        requestAction({ type: "module", module: next });
      } else {
        runAdminAction({ type: "module", module: next });
      }
    })
  );

  $("#closeAdminModule")?.addEventListener("click", () => {
    if (state.activeModule === "docs") {
      requestAction({ type: "module", module: null });
    } else {
      runAdminAction({ type: "module", module: null });
    }
  });

  $("#unsavedIgnoreBtn")?.addEventListener("click", async () => {
    await runAdminAction(state.pendingAction);
  });

  $("#unsavedSaveBtn")?.addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    const act = state.pendingAction;
    const saved = await saveTemplateFromForm();
    if (saved && act) await runAdminAction(act);
  });

  $("#usersReloadBtn")?.addEventListener("click", async () => {
    await loadUsers(true);
    render();
  });

  $$("[data-toggle-admin]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      if (!hasAdminAccess()) return;
      const targetId = btn.dataset.toggleAdmin;
      const nextAdmin = btn.dataset.nextAdmin === "1";
      if (String(targetId) === String(state.user?.id) && !nextAdmin) {
        state.userError = "Vous ne pouvez pas retirer vos propres droits administrateur ici.";
        render();
        return;
      }
      btn.disabled = true;
      state.userError = null;
      try {
        const client = await withTimeout(ensureSupabase(), 4000, "network-timeout");
        const { error } = await client.from("profiles").update({ is_admin: nextAdmin }).eq("id", targetId);
        if (error) throw error;
        await loadUsers(true);
      } catch (err) {
        state.userError = err.message || "Impossible de modifier le rôle.";
      }
      render();
    })
  );

  $("#adminReloadBtn")?.addEventListener("click", async () => {
    state.error = null;
    await loadTemplates(true);
    state.status = "Liste actualisée.";
    render();
  });

  $("#admCancelEdit")?.addEventListener("click", () => requestAction({ type: "cancelEdit" }));
  $$("[data-adm-edit]").forEach((btn) =>
    btn.addEventListener("click", () => requestAction({ type: "edit", id: btn.dataset.admEdit }))
  );

  $$("[data-adm-del]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      if (!hasAdminAccess()) return;
      if (!confirm("Supprimer ce modèle de document ?")) return;
      state.error = null;
      state.status = null;
      try {
        const client = await withTimeout(ensureSupabase(), 4000, "network-timeout");
        const { error } = await client.from("document_templates").delete().eq("id", btn.dataset.admDel);
        if (error) throw error;
        if (String(state.editingId) === String(btn.dataset.admDel)) state.editingId = null;
        await loadTemplates(true);
        state.status = "Modèle supprimé.";
      } catch (err) {
        state.error = err.message || "Suppression impossible.";
      }
      render();
    })
  );

  $("#admSaveBtn")?.addEventListener("click", async (e) => {
    if (!hasAdminAccess()) return;
    e.currentTarget.disabled = true;
    await saveTemplateFromForm();
  });
}

$("#admThemeBtn")?.addEventListener("click", () => setTheme(state.theme === "dark" ? "light" : "dark"));
setTheme(state.theme);
initAdmin();

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener("load", async () => {
    try {
      const reg = await navigator.serviceWorker.register("./sw.js");
      reg.update();
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") reg.update();
      });
    } catch (_) {}
  });
} 