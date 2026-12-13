const $ = (s, root = document) => root.querySelector(s);
const ADMIN_EMAIL = "quentin.chd03@gmail.com";

const state = {
  theme: localStorage.getItem("fa-theme") || "light",
  user: null,
  isAdmin: false,
  activeModule: "templates",
  tplFormOpen: false,
  diagFormOpen: false,
  profiles: [],
  templates: [],
  diagnostics: [],
  editingTemplateId: null,
  editingDiagId: null,
  message: null
};

let supabaseClient = null;
let supabaseLoading = null;

function escHtml(v) {
  return String(v ?? "")
    .replaceAll("&", "&")
    .replaceAll("<", "<")
    .replaceAll(">", ">")
.replaceAll('"', "&quot;");
}

function setTheme(t) {
  state.theme = t;
  document.documentElement.dataset.theme = t;
  localStorage.setItem("fa-theme", t);
  const btn = $("#themeBtn");
  if (btn) {
    btn.textContent = t === "dark" ? "☀" : "☾";
    btn.setAttribute("aria-label", t === "dark" ? "Passer au thème clair" : "Passer au thème sombre");
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", t === "dark" ? "#101923" : "#172b42");
}

function withTimeout(promise, ms = 4500, label = "network-timeout") {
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

async function ensureSupabase() {
  if (supabaseClient) return supabaseClient;
  if (supabaseLoading) return supabaseLoading;
  supabaseLoading = (async () => {
    try {
      const cfg = window.FIBRO_CONFIG || {};
      if (!cfg.SUPABASE_URL || cfg.SUPABASE_URL.includes("TON-PROJET")) {
        throw new Error("Configuration Supabase manquante.");
      }
      await withTimeout(
        loadScriptOnce("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.106.0/dist/umd/supabase.js"),
        5000,
        "network-timeout"
      );
      supabaseClient = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY);
      return supabaseClient;
    } finally {
      supabaseLoading = null;
    }
  })();
  return supabaseLoading;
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

function parseQuestionsInput(text) {
  return String(text || "")
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (!lines.length) return null;
      const q = lines[0];
      const a = lines
        .slice(1)
        .map((l) => l.replace(/^[-*]\s*/, "").trim())
        .filter(Boolean);
      return q ? { q, a: a.length ? a : ["Oui", "Non"] } : null;
    })
    .filter(Boolean);
}

function formatQuestionsForTextarea(questions) {
  if (!Array.isArray(questions) || !questions.length) return "";
  return questions
    .map((item) => {
      const opts = Array.isArray(item.a) ? item.a.map((opt) => `- ${opt}`).join("\n") : "";
      return `${item.q}\n${opts}`;
    })
    .join("\n\n");
}

function parseLinesInput(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*]\s*/, "").trim())
    .filter(Boolean);
}

function slugifyId(raw, fallbackTitle) {
  return (raw || fallbackTitle || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function loadAllAdminData() {
  const client = await ensureSupabase();

  let roleAdmin = isFallbackAdmin(state.user);
  try {
    const { data: prof } = await client.from("profiles").select("is_admin").eq("id", state.user.id).maybeSingle();
    if (prof && typeof prof.is_admin === "boolean") {
      roleAdmin = Boolean(prof.is_admin || isFallbackAdmin(state.user));
    }
  } catch (_) {}

  state.isAdmin = roleAdmin;
  if (!state.isAdmin) {
    render();
    return;
  }

  try {
    const { data: usersData } = await client
      .from("profiles")
      .select("id,email,is_admin,created_at")
      .order("created_at", { ascending: false });
    state.profiles = Array.isArray(usersData) ? usersData : [];
  } catch (_) {
    state.profiles = [];
  }

  try {
    const { data: tplData } = await client
      .from("document_templates")
      .select("id,title,description,reason_label,details_label,reasons,sort_order")
      .order("sort_order", { ascending: true });
    state.templates = Array.isArray(tplData) ? tplData : [];
  } catch (_) {
    state.templates = [];
  }

  try {
    const { data: diagData } = await client
      .from("diagnostics")
      .select("id,title,description,questions,advice,caution,sort_order")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    state.diagnostics = Array.isArray(diagData) ? diagData : [];
  } catch (_) {
    state.diagnostics = [];
  }

  render();
}

function renderModuleBar() {
  const modules = [
    ["templates", "Modèles de fiches", `${state.templates.length} modèle(s)`],
    ["diagnostics", "Diagnostics", `${state.diagnostics.length} parcours`],
    ["users", "Utilisateurs", `${state.profiles.length} compte(s)`]
  ];
  return (
    '<div class="module-bar">' +
    modules
      .map(
        ([id, title, sub]) =>
          `<button class="module-btn ${state.activeModule === id ? "active" : ""}" data-module="${id}" type="button">` +
          `<b>${title}</b><small>${sub}</small></button>`
      )
      .join("") +
    "</div>"
  );
}

function renderTemplatesModule() {
  const editingTpl = state.templates.find((t) => String(t.id) === String(state.editingTemplateId)) || null;
  const showForm = state.tplFormOpen || Boolean(editingTpl);
  const reasonsText = editingTpl ? normalizeReasons(editingTpl.reasons).join("\n") : "";

  const formHtml = showForm
    ? '<div class="item-card" style="background:var(--surface);margin-top:16px">' +
      `<h3>${editingTpl ? "Modifier le modèle" : "Nouveau modèle de fiche"}</h3>` +
      '<div class="form-grid">' +
      `<div class="field"><label>Titre</label><input id="tplTitle" value="${escHtml(editingTpl?.title || "")}" placeholder="Ex. Fiche d'intervention"></div>` +
      `<div class="field"><label>Ordre</label><input id="tplOrder" type="number" value="${escHtml(editingTpl?.sort_order ?? state.templates.length + 1)}"></div>` +
      `<div class="field"><label>Libellé du motif</label><input id="tplReasonLabel" value="${escHtml(editingTpl?.reason_label || "Motif")}"></div>` +
      `<div class="field"><label>Libellé des détails</label><input id="tplDetailsLabel" value="${escHtml(editingTpl?.details_label || "Description et observations")}"></div>` +
      "</div>" +
      `<div class="field"><label>Description courte</label><input id="tplDesc" value="${escHtml(editingTpl?.description || "")}" placeholder="À quoi sert cette fiche"></div>` +
      `<div class="field"><label>Liste des motifs (1 par ligne)</label><textarea id="tplReasons" rows="4" placeholder="Motif 1
Motif 2
Autre">${escHtml(reasonsText)}</textarea></div>` +
      '<div class="row">' +
      `<button class="btn primary" id="saveTplBtn" type="button">${editingTpl ? "Enregistrer" : "Créer le modèle"}</button>` +
      '<button class="btn subtle" id="closeTplFormBtn" type="button">Fermer</button>' +
      "</div></div>"
    : "";

  return (
    '<div class="panel" style="margin-top:16px">' +
    '<div class="row between">' +
    '<div><span class="tag">Module actif • Modèles</span><h3 style="margin:8px 0 4px">Modèles de documents</h3><p class="muted" style="margin:0">Créez, modifiez ou supprimez les fiches disponibles dans la rubrique Documents.</p></div>' +
    `<button class="btn primary" id="openTplFormBtn" type="button">${showForm ? "Formulaire ouvert" : "+ Nouveau modèle"}</button>` +
    "</div>" +
    formHtml +
    (state.templates.length
      ? state.templates
          .map(
            (t, idx) =>
              '<div class="item-card"><div class="row between">' +
              `<div><b>${idx + 1}. ${escHtml(t.title)}</b><div class="muted" style="font-size:12px;margin-top:3px">${escHtml(t.description || "")}</div></div>` +
              '<div class="row">' +
              `<button class="btn" data-edit-tpl="${escHtml(t.id)}" type="button">Modifier</button>` +
              `<button class="btn danger" data-del-tpl="${escHtml(t.id)}" type="button">Supprimer</button>` +
              "</div></div></div>"
          )
          .join("")
      : '<p class="muted" style="margin-top:14px">Aucun modèle enregistré pour le moment.</p>') +
    "</div>"
  );
}

function renderDiagnosticsModule() {
  const editingDiag = state.diagnostics.find((d) => String(d.id) === String(state.editingDiagId)) || null;
  const showForm = state.diagFormOpen || Boolean(editingDiag);
  const adviceText = editingDiag && Array.isArray(editingDiag.advice) ? editingDiag.advice.join("\n") : "";
  const questionsText = editingDiag ? formatQuestionsForTextarea(editingDiag.questions) : "";

  const formHtml = showForm
    ? '<div class="item-card" style="background:var(--surface);margin-top:16px">' +
      `<h3>${editingDiag ? "Modifier le diagnostic" : "Nouveau diagnostic"}</h3>` +
      '<div class="form-grid">' +
      `<div class="field"><label>Identifiant (slug)</label><input id="diagId" value="${escHtml(editingDiag?.id || "")}" ${editingDiag ? "readonly" : ""} placeholder="ex. signal-faible-pbo"></div>` +
      `<div class="field"><label>Ordre d'affichage</label><input id="diagOrder" type="number" value="${escHtml(editingDiag?.sort_order ?? state.diagnostics.length + 1)}"></div>` +
      "</div>" +
      `<div class="field"><label>Titre du diagnostic</label><input id="diagTitle" value="${escHtml(editingDiag?.title || "")}" placeholder="Ex. Puissance faible au PBO"></div>` +
      `<div class="field"><label>Description courte</label><input id="diagDesc" value="${escHtml(editingDiag?.description || "")}" placeholder="Ex. Écart de signal relevé sur le point de branchement"></div>` +
      '<div class="field"><label>Questions et choix de réponse (1 question suivie de lignes "- Choix", bloc vide entre chaque question)</label>' +
      `<textarea id="diagQuestions" rows="6" placeholder="Le signal est-il présent en amont ?
- Oui
- Non

Les connecteurs ont-ils été nettoyés ?
- Oui
- Non">${escHtml(questionsText)}</textarea></div>` +
      '<div class="field"><label>Vérifications / conseils (1 ligne par conseil)</label>' +
      `<textarea id="diagAdvice" rows="4" placeholder="Vérifier la propreté des connecteurs
Contrôler le rayon de courbure">${escHtml(adviceText)}</textarea></div>` +
      `<div class="field"><label>Mise en garde / vigilance</label><input id="diagCaution" value="${escHtml(editingDiag?.caution || "")}" placeholder="Ex. Respecter les règles de sécurité optique et la procédure exploitant."></div>` +
      '<div class="row">' +
      `<button class="btn primary" id="saveDiagBtn" type="button">${editingDiag ? "Enregistrer" : "Créer le diagnostic"}</button>` +
      '<button class="btn subtle" id="closeDiagFormBtn" type="button">Fermer</button>' +
      "</div></div>"
    : "";

  return (
    '<div class="panel" style="margin-top:16px">' +
    '<div class="row between">' +
    '<div><span class="tag">Module actif • Diagnostics</span><h3 style="margin:8px 0 4px">Parcours de diagnostic</h3><p class="muted" style="margin:0">Créez, modifiez ou supprimez les diagnostics guidés.</p></div>' +
    `<button class="btn primary" id="openDiagFormBtn" type="button">${showForm ? "Formulaire ouvert" : "+ Nouveau diagnostic"}</button>` +
    "</div>" +
    formHtml +
    (state.diagnostics.length
      ? state.diagnostics
          .map((d, idx) => {
            const qCount = Array.isArray(d.questions) ? d.questions.length : 0;
            return (
              '<div class="item-card"><div class="row between">' +
              `<div><b>${idx + 1}. ${escHtml(d.title)}</b><div class="muted" style="font-size:12px;margin-top:3px">${escHtml(d.description || "")} • ${qCount} étape(s)</div></div>` +
              '<div class="row">' +
              `<button class="btn" data-edit-diag="${escHtml(d.id)}" type="button">Modifier</button>` +
              `<button class="btn danger" data-del-diag="${escHtml(d.id)}" type="button">Supprimer</button>` +
              "</div></div></div>"
            );
          })
          .join("")
      : '<p class="muted" style="margin-top:14px">Aucun diagnostic enregistré pour le moment. Cliquez sur <b>+ Nouveau diagnostic</b> pour en créer un.</p>') +
    "</div>"
  );
}

function renderUsersModule() {
  return (
    '<div class="panel" style="margin-top:16px">' +
    '<span class="tag">Module actif • Utilisateurs</span><h3 style="margin:8px 0 4px">Comptes inscrits</h3>' +
    '<p class="muted" style="margin:0 0 10px">Liste des profils enregistrés dans l\'application.</p>' +
    (state.profiles.length
      ? state.profiles
          .map(
            (p) =>
              '<div class="check">' +
              `<div><b>${escHtml(p.email || p.id)}</b><div class="muted" style="font-size:12px">${p.is_admin ? "Administrateur" : "Utilisateur"}</div></div>` +
              `<span class="tag">${p.is_admin ? "Admin" : "Membre"}</span>` +
              "</div>"
          )
          .join("")
      : '<p class="muted">Aucun profil chargé ou table profiles non accessible.</p>') +
    "</div>"
  );
}

function renderActiveModule() {
  if (state.activeModule === "diagnostics") return renderDiagnosticsModule();
  if (state.activeModule === "users") return renderUsersModule();
  return renderTemplatesModule();
}

function render() {
  const view = $("#adminView");
  if (!view) return;

  if (!state.user) {
    view.innerHTML =
      '<div class="section-head"><div><div class="eyebrow" style="color:var(--brand)">Administration</div><h2>Connexion administrateur</h2><p>Connectez-vous avec un compte administrateur pour ouvrir les modules.</p></div></div>' +
      '<div class="panel">' +
      (state.message ? `<div class="callout" style="margin-bottom:14px">${escHtml(state.message)}</div>` : "") +
      '<div class="field"><label>Adresse e-mail</label><input id="admEmail" type="email" autocomplete="email" placeholder="admin@exemple.fr"></div>' +
      '<div class="field"><label>Mot de passe</label><input id="admPass" type="password" autocomplete="current-password" placeholder="Mot de passe"></div>' +
      '<button class="btn primary" id="admLoginBtn" type="button" style="width:100%">Se connecter</button>' +
      "</div>";

    $("#admLoginBtn")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const email = $("#admEmail")?.value.trim();
      const password = $("#admPass")?.value;
      if (!email || !password) {
        state.message = "Renseignez l'adresse e-mail et le mot de passe.";
        render();
        return;
      }
      btn.disabled = true;
      btn.textContent = "Connexion…";
      try {
        const client = await ensureSupabase();
        const { data, error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
        state.user = data.user;
        state.message = null;
        await loadAllAdminData();
      } catch (err) {
        state.message = err.message || "Erreur de connexion.";
        render();
      }
    });
    return;
  }

  if (!state.isAdmin) {
    view.innerHTML =
      '<div class="section-head"><div><div class="eyebrow" style="color:var(--brand)">Administration</div><h2>Accès refusé</h2><p>Ce compte ne dispose pas des droits administrateur.</p></div></div>' +
      '<div class="panel"><p class="muted">Connecté en tant que <b>' +
      escHtml(state.user.email) +
      '</b>.</p><div class="row" style="margin-top:12px"><button class="btn" id="admLogoutBtn" type="button">Se déconnecter</button><a class="btn primary" href="./index.html">Retour à l\'accueil</a></div></div>';
    $("#admLogoutBtn")?.addEventListener("click", async () => {
      const client = await ensureSupabase().catch(() => null);
      await client?.auth.signOut();
      state.user = null;
      state.isAdmin = false;
      render();
    });
    return;
  }

  view.innerHTML =
    '<div class="section-head"><div><div class="eyebrow" style="color:var(--brand)">Administration</div><h2>Tableau de gestion FiBro</h2><p>Cliquez sur un module pour l\'ouvrir.</p></div></div>' +
    '<div class="panel"><div class="row between">' +
    `<div><b>${escHtml(state.user.email)}</b><div class="muted" style="font-size:12px">Administrateur connecté</div></div>` +
    '<button class="btn" id="admLogoutBtn" type="button">Se déconnecter</button>' +
    "</div>" +
    renderModuleBar() +
    "</div>" +
    (state.message
      ? `<div class="callout" style="margin-top:14px">${escHtml(state.message)}</div>`
      : "") +
    renderActiveModule();

  bindAdminEvents();
}

function bindAdminEvents() {
  document.querySelectorAll("[data-module]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeModule = btn.dataset.module;
      state.message = null;
      render();
    });
  });

  $("#admLogoutBtn")?.addEventListener("click", async () => {
    const client = await ensureSupabase().catch(() => null);
    await client?.auth.signOut();
    state.user = null;
    state.isAdmin = false;
    state.message = null;
    render();
  });

  $("#openTplFormBtn")?.addEventListener("click", () => {
    state.editingTemplateId = null;
    state.tplFormOpen = true;
    render();
  });

  $("#closeTplFormBtn")?.addEventListener("click", () => {
    state.editingTemplateId = null;
    state.tplFormOpen = false;
    render();
  });

  document.querySelectorAll("[data-edit-tpl]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.editingTemplateId = btn.dataset.editTpl;
      state.tplFormOpen = true;
      render();
    });
  });

  document.querySelectorAll("[data-del-tpl]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Supprimer ce modèle de document ?")) return;
      try {
        const client = await ensureSupabase();
        const { error } = await client.from("document_templates").delete().eq("id", btn.dataset.delTpl);
        if (error) throw error;
        if (String(state.editingTemplateId) === String(btn.dataset.delTpl)) {
          state.editingTemplateId = null;
          state.tplFormOpen = false;
        }
        state.message = "Modèle supprimé.";
        await loadAllAdminData();
      } catch (err) {
        state.message = err.message || "Erreur lors de la suppression.";
        render();
      }
    });
  });

  $("#saveTplBtn")?.addEventListener("click", async () => {
    const title = $("#tplTitle")?.value.trim();
    if (!title) {
      state.message = "Le titre du modèle est requis.";
      render();
      return;
    }
    const payload = {
      title,
      description: $("#tplDesc")?.value.trim() || "",
      reason_label: $("#tplReasonLabel")?.value.trim() || "Motif",
      details_label: $("#tplDetailsLabel")?.value.trim() || "Description et observations",
      reasons: parseLinesInput($("#tplReasons")?.value || ""),
      sort_order: Number($("#tplOrder")?.value) || state.templates.length + 1
    };
    if (state.editingTemplateId) payload.id = state.editingTemplateId;

    try {
      const client = await ensureSupabase();
      const query = state.editingTemplateId
        ? client.from("document_templates").update(payload).eq("id", state.editingTemplateId)
        : client.from("document_templates").insert(payload);
      const { error } = await query;
      if (error) throw error;
      state.editingTemplateId = null;
      state.tplFormOpen = false;
      state.message = "Modèle enregistré.";
      await loadAllAdminData();
    } catch (err) {
      state.message = err.message || "Erreur lors de l'enregistrement du modèle.";
      render();
    }
  });

  $("#openDiagFormBtn")?.addEventListener("click", () => {
    state.editingDiagId = null;
    state.diagFormOpen = true;
    render();
  });

  $("#closeDiagFormBtn")?.addEventListener("click", () => {
    state.editingDiagId = null;
    state.diagFormOpen = false;
    render();
  });

  document.querySelectorAll("[data-edit-diag]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.editingDiagId = btn.dataset.editDiag;
      state.diagFormOpen = true;
      render();
    });
  });

  document.querySelectorAll("[data-del-diag]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Supprimer ce diagnostic ?")) return;
      try {
        const client = await ensureSupabase();
        const { error } = await client.from("diagnostics").delete().eq("id", btn.dataset.delDiag);
        if (error) throw error;
        if (String(state.editingDiagId) === String(btn.dataset.delDiag)) {
          state.editingDiagId = null;
          state.diagFormOpen = false;
        }
        state.message = "Diagnostic supprimé.";
        await loadAllAdminData();
      } catch (err) {
        state.message = err.message || "Erreur lors de la suppression du diagnostic.";
        render();
      }
    });
  });

  $("#saveDiagBtn")?.addEventListener("click", async () => {
    const rawId = $("#diagId")?.value.trim();
    const title = $("#diagTitle")?.value.trim();
    const id = slugifyId(rawId, title);
    if (!id || !title) {
      state.message = "Indiquez un titre (et un identifiant valide) pour le diagnostic.";
      render();
      return;
    }

    const payload = {
      id,
      title,
      description: $("#diagDesc")?.value.trim() || "",
      questions: parseQuestionsInput($("#diagQuestions")?.value || ""),
      advice: parseLinesInput($("#diagAdvice")?.value || ""),
      caution: $("#diagCaution")?.value.trim() || "",
      sort_order: Number($("#diagOrder")?.value) || state.diagnostics.length + 1
    };

    try {
      const client = await ensureSupabase();
      const { error } = await client.from("diagnostics").upsert(payload, { onConflict: "id" });
      if (error) throw error;
      state.editingDiagId = null;
      state.diagFormOpen = false;
      state.message = "Diagnostic enregistré.";
      await loadAllAdminData();
    } catch (err) {
      state.message = err.message || "Erreur lors de l'enregistrement du diagnostic.";
      render();
    }
  });
}

$(".brand")?.addEventListener("click", () => {
  window.location.href = "./index.html";
});
$(".brand")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    window.location.href = "./index.html";
  }
});
$("#themeBtn")?.addEventListener("click", () => setTheme(state.theme === "dark" ? "light" : "dark"));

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

(async function initAdmin() {
  setTheme(state.theme);
  try {
    const client = await withTimeout(ensureSupabase(), 4500, "network-timeout");
    const { data } = await withTimeout(client.auth.getSession(), 4500, "network-timeout");
    state.user = data?.session?.user || null;
    if (state.user) {
      await loadAllAdminData();
      return;
    }
  } catch (err) {
    state.message = err.message || null;
  }
  render();
})();