const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const FIBRO_REDIRECT_URL = "https://byquentin.github.io/fibro/";
const ADMIN_EMAIL = "quentin.chd03@gmail.com";
const PROTECTED_PAGES = new Set(["docs", "documents"]);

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
  page: "home",
  theme: localStorage.getItem("fa-theme") || "light",
  diag: null,
  diagStep: 0,
  diagAnswers: [],
  docSearch: "",
  templates: DEFAULT_DOC_TEMPLATES.slice(),
  templatesLoaded: false,
  admin: {
    activeModule: null,
    editingId: null,
    status: null,
    error: null,
    isAdmin: false,
    users: [],
    usersLoaded: false,
    userError: null,
    pendingAction: null
  },
  auth: {
    status: "idle",
    view: "login",
    user: null,
    error: null,
    notice: null
  }
};

const nav = [
  ["home", "⌂", "Accueil"],
  ["diagnostic", "◎", "Diagnostic"],
  ["tools", "▦", "Outils"],
  ["docs", "▤", "Documentation"],
  ["documents", "▧", "Documents"],
  ["safety", "＋", "Sécurité"],
  ["espace", "◐", "Mon espace"]
];

let supabaseClient = null;
let supabaseLoading = null;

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

function isAdmin() {
  return Boolean(state.admin.isAdmin || isFallbackAdmin(state.auth.user));
}

async function refreshCurrentUserRole() {
  const u = state.auth.user;
  if (!u) {
    state.admin.isAdmin = false;
    state.admin.users = [];
    state.admin.usersLoaded = false;
    return false;
  }
  state.admin.isAdmin = isFallbackAdmin(u);
  try {
    const client = await withTimeout(ensureSupabase(), 4000, "network-timeout");
    const { data, error } = await withTimeout(
      client.from("profiles").select("is_admin").eq("id", u.id).maybeSingle(),
      4000,
      "network-timeout"
    );
    if (!error && data) {
      state.admin.isAdmin = Boolean(data.is_admin || isFallbackAdmin(u));
    }
  } catch (_) {}
  return isAdmin();
}

async function loadUsersList(force = false) {
  if (!isAdmin()) {
    state.admin.users = [];
    state.admin.usersLoaded = false;
    return [];
  }
  if (state.admin.usersLoaded && !force) return state.admin.users;
  state.admin.userError = null;
  try {
    const client = await withTimeout(ensureSupabase(), 4000, "network-timeout");
    const { data, error } = await withTimeout(
      client.from("profiles").select("id,email,is_admin,created_at").order("created_at", { ascending: true }),
      4000,
      "network-timeout"
    );
    if (error) throw error;
    state.admin.users = Array.isArray(data) ? data : [];
    state.admin.usersLoaded = true;
  } catch (err) {
    state.admin.userError = err.message || "Impossible de charger les utilisateurs.";
  }
  if (state.page === "espace") render();
  return state.admin.users;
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
        5000,
        "network-timeout"
      );
      supabaseClient = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY);
      supabaseClient.auth.onAuthStateChange(async (_evt, session) => {
        state.auth.user = session?.user || null;
        if (state.auth.user) {
          await Promise.allSettled([
            refreshCurrentUserRole(),
            loadDocumentTemplates()
          ]);
          if (isAdmin()) await loadUsersList().catch(() => {});
        } else {
          state.admin.activeModule = null;
          state.admin.editingId = null;
          state.admin.pendingAction = null;
          state.admin.isAdmin = false;
          state.admin.users = [];
          state.admin.usersLoaded = false;
          state.templates = DEFAULT_DOC_TEMPLATES.slice();
          state.templatesLoaded = false;
        }
        if (state.page === "espace" || PROTECTED_PAGES.has(state.page)) render();
      });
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

async function loadDocumentTemplates(force = false) {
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
  if (state.page === "documents" || state.page === "espace") render();
  return state.templates;
}

function authErrorFr(err) {
  const m = (err && err.message) || "";
  if (/network-timeout/.test(m)) return "La connexion au service a pris trop de temps. Vérifiez votre réseau ou réessayez.";
  if (/Invalid login credentials/i.test(m)) return "E-mail ou mot de passe incorrect.";
  if (/User already registered/i.test(m)) return "Un compte existe déjà avec cet e-mail.";
  if (/Password should be at least/i.test(m)) return "Le mot de passe doit faire au moins 6 caractères.";
  if (/Unable to validate email address/i.test(m)) return "Adresse e-mail invalide.";
  if (/config-missing/.test(m)) return "Compte non configuré pour le moment. Réessayez plus tard.";
  if (/Failed to fetch|NetworkError/i.test(m)) return "Connexion impossible. Vérifiez votre réseau.";
  return m || "Une erreur est survenue.";
}

async function initEspace() {
  state.auth.error = null;
  try {
    const client = await withTimeout(ensureSupabase(), 4500, "network-timeout");
    const { data, error } = await withTimeout(client.auth.getSession(), 4500, "network-timeout");
    if (error) throw error;
    state.auth.user = data?.session?.user || null;
    if (state.auth.user) {
      await Promise.allSettled([
        refreshCurrentUserRole(),
        loadDocumentTemplates()
      ]);
      if (isAdmin()) await loadUsersList().catch(() => {});
    }
  } catch (e) {
    state.auth.error = authErrorFr(e);
  } finally {
    state.auth.status = "ready";
    if (state.page === "espace" || PROTECTED_PAGES.has(state.page)) render();
  }
}

function hasUnsavedDocumentDraft() {
  if (state.admin.activeModule !== "docs") return false;
  const titleEl = $("#admTitle");
  const descEl = $("#admDesc");
  const reasonLabelEl = $("#admReasonLabel");
  const detailsLabelEl = $("#admDetailsLabel");
  const orderEl = $("#admOrder");
  const reasonsEl = $("#admReasons");
  if (!titleEl || !descEl || !reasonLabelEl || !detailsLabelEl || !orderEl || !reasonsEl) return false;

  const editing = state.admin.editingId
    ? state.templates.find((t) => String(t.id) === String(state.admin.editingId))
    : null;

  const baseTitle = editing ? editing.title || "" : "";
  const baseDesc = editing ? editing.description || "" : "";
  const baseReasonLabel = editing ? editing.reason_label || "Motif" : "Motif";
  const baseDetailsLabel = editing ? editing.details_label || "Description et observations" : "Description et observations";
  const baseOrder = String(editing ? editing.sort_order : state.templates.length + 1);
  const baseReasons = editing ? editing.reasons.join("\n") : "";

  const curTitle = titleEl.value.trim();
  const curDesc = descEl.value.trim();
  const curReasonLabel = reasonLabelEl.value.trim();
  const curDetailsLabel = detailsLabelEl.value.trim();
  const curOrder = String(orderEl.value);
  const curReasons = reasonsEl.value.replace(/\r\n/g, "\n").trim();

  return (
    curTitle !== baseTitle.trim() ||
    curDesc !== baseDesc.trim() ||
    curReasonLabel !== baseReasonLabel.trim() ||
    curDetailsLabel !== baseDetailsLabel.trim() ||
    curOrder !== baseOrder ||
    curReasons !== baseReasons.trim()
  );
}

async function executeAdminPendingAction(action) {
  if (!action) return;
  if (action.type === "page") {
    state.admin.pendingAction = null;
    state.admin.editingId = null;
    state.admin.error = null;
    state.admin.status = null;
    state.page = action.page;
    state.diag = null;
    renderNav();
    render();
    if (action.page === "documents") loadDocumentTemplates();
    if ((action.page === "espace" || PROTECTED_PAGES.has(action.page)) && state.auth.status === "idle") {
      state.auth.status = "loading";
      render();
      initEspace();
    }
    return;
  }
  if (action.type === "module") {
    state.admin.pendingAction = null;
    state.admin.editingId = null;
    state.admin.error = null;
    state.admin.status = null;
    state.admin.userError = null;
    state.admin.activeModule = action.module;
    if (action.module === "users" && !state.admin.usersLoaded) {
      await loadUsersList(true).catch(() => {});
    }
    render();
    return;
  }
  if (action.type === "edit") {
    state.admin.pendingAction = null;
    state.admin.editingId = action.id;
    state.admin.error = null;
    state.admin.status = null;
    render();
    return;
  }
  if (action.type === "cancelEdit") {
    state.admin.pendingAction = null;
    state.admin.editingId = null;
    state.admin.error = null;
    state.admin.status = null;
    render();
    return;
  }
  if (action.type === "logout") {
    state.admin.pendingAction = null;
    const client = await ensureSupabase().catch(() => null);
    await client?.auth.signOut();
    state.auth.user = null;
    state.admin.activeModule = null;
    state.admin.editingId = null;
    state.admin.isAdmin = false;
    state.admin.users = [];
    state.admin.usersLoaded = false;
    render();
  }
}

function requestGuardedAction(action) {
  if (hasUnsavedDocumentDraft()) {
    state.admin.pendingAction = action;
    render();
    return;
  }
  executeAdminPendingAction(action);
}

function renderLockedSection(sectionTitle) {
  if (state.auth.status === "loading") {
    return `${header(sectionTitle, "Accès réservé", "Vérification de votre session…")}<div class="panel"><p class="muted">Vérification de votre compte en cours…</p></div>`;
  }
  return (
    `${header(sectionTitle, "Accès réservé aux utilisateurs inscrits", "Connectez-vous ou créez un compte pour accéder à cette rubrique.")}` +
    '<div class="panel">' +
    "<h3>Connexion requise</h3>" +
    '<p class="muted">Les rubriques <b>Documentation</b> et <b>Documents</b> sont réservées aux comptes inscrits sur FiBro.</p>' +
    '<div class="row" style="margin-top:14px">' +
    '<button class="btn primary" data-page="espace">Se connecter ou créer un compte →</button>' +
    '<button class="btn subtle" data-page="home">Retour à l\'accueil</button>' +
    "</div>" +
    "</div>"
  );
}

const diagnoses = [
  {
    id: "no-signal",
    title: "Absence totale de signal optique",
    desc: "Aucune puissance détectée au point de mesure.",
    questions: [
      { q: "Le signal est-il absent à la PTO ?", a: ["Oui, aucune puissance détectée", "Non, une puissance est mesurée"] },
      { q: "Le signal est-il également absent au PBO ?", a: ["Oui", "Non", "Point de mesure inaccessible"] },
      { q: "Les connecteurs ont-ils été contrôlés et nettoyés avec le matériel adapté ?", a: ["Oui", "Non", "Impossible à vérifier"] }
    ],
    advice: [
      "Vérifier le cordon de mesure, le sens de branchement et l'étalonnage de l'appareil.",
      "Contrôler visuellement les connecteurs avec un équipement adapté. Ne jamais regarder dans une fibre.",
      "Comparer la présence du signal entre PTO et PBO pour localiser le tronçon suspect.",
      "Si le signal est absent en amont, documenter le point exact de mesure et transmettre au gestionnaire d'infrastructure."
    ],
    caution: "Ne jamais conclure à une fibre coupée sur une seule mesure. Confirmer le résultat avec une seconde vérification."
  },
  {
    id: "low-power",
    title: "Puissance optique trop faible",
    desc: "Une puissance est présente mais semble hors plage attendue.",
    questions: [
      { q: "La mesure a-t-elle été réalisée avec un photomètre adapté et vérifié ?", a: ["Oui", "Non"] },
      { q: "Le connecteur a-t-il été inspecté et nettoyé ?", a: ["Oui", "Non"] },
      { q: "La mesure a-t-elle été comparée à une référence connue et à la spécification du réseau ?", a: ["Oui", "Non"] }
    ],
    advice: [
      "Confirmer la longueur d'onde et le mode de mesure utilisés.",
      "Inspecter/nettoyer les connecteurs avec les outils appropriés.",
      "Vérifier les jarretières, adaptateurs, rayons de courbure et points de raccordement accessibles.",
      "Comparer la valeur mesurée au budget optique et aux seuils contractuels propres au réseau."
    ],
    caution: "Il n'existe pas de seuil universel applicable à tous les réseaux FTTH. Utiliser les spécifications de l'opérateur et de l'infrastructure."
  },
  {
    id: "unstable",
    title: "Signal optique instable",
    desc: "La puissance varie anormalement entre plusieurs mesures.",
    questions: [
      { q: "La variation persiste-t-elle après stabilisation du cordon de mesure ?", a: ["Oui", "Non"] },
      { q: "Les connecteurs et adaptateurs ont-ils été contrôlés ?", a: ["Oui", "Non"] },
      { q: "Le cheminement présente-t-il une contrainte mécanique ou un rayon de courbure trop serré ?", a: ["Oui", "Non", "Non vérifié"] }
    ],
    advice: [
      "Écarter d'abord un défaut du cordon de mesure ou de l'adaptateur.",
      "Contrôler la propreté et le maintien des connecteurs.",
      "Inspecter les zones accessibles : pincement, traction, courbure, écrasement.",
      "Répéter les mesures dans des conditions identiques et consigner les valeurs."
    ],
    caution: "Ne pas manipuler une fibre sous contrainte ni intervenir sur un équipement sans autorisation."
  },
  {
    id: "weld",
    title: "Suspicion de défaut de soudure",
    desc: "Une perte anormale est suspectée sur une épissure.",
    questions: [
      { q: "Le défaut est-il localisé par réflectométrie ou mesure comparative ?", a: ["Oui", "Non"] },
      { q: "La protection et le lovage de l'épissure semblent-ils corrects ?", a: ["Oui", "Non", "Non accessible"] }
    ],
    advice: [
      "Vérifier la cohérence des mesures et les paramètres de l'OTDR.",
      "Examiner le boîtier et l'organisation des fibres si l'accès est autorisé.",
      "Contrôler la protection mécanique et l'absence de contrainte sur l'épissure.",
      "Si une reprise est autorisée, respecter la procédure de l'exploitant et refaire les mesures après intervention."
    ],
    caution: "Une anomalie OTDR n'identifie pas toujours à elle seule une soudure défectueuse. Interpréter la trace avec les paramètres adaptés."
  },
  {
    id: "continuity",
    title: "Défaut de continuité",
    desc: "La continuité optique attendue n'est pas confirmée.",
    questions: [
      { q: "Le bon cheminement et les bons points de connexion ont-ils été confirmés ?", a: ["Oui", "Non"] },
      { q: "Le contrôle a-t-il été effectué avec un équipement et une méthode adaptés ?", a: ["Oui", "Non"] }
    ],
    advice: [
      "Confirmer l'identification des fibres et des points de brassage.",
      "Vérifier les cordons et adaptateurs de test.",
      "Effectuer le contrôle selon la procédure autorisée, sans regarder dans les connecteurs.",
      "Tracer le dernier point où la continuité est confirmée et le premier point où elle ne l'est plus."
    ],
    caution: "Ne jamais utiliser une source optique non identifiée ou regarder dans une fibre pour vérifier la présence de lumière."
  },
  {
    id: "connector",
    title: "Problème de connectique",
    desc: "Défaut suspecté sur un connecteur ou un adaptateur.",
    questions: [
      { q: "Le type de connecteur et le polissage sont-ils compatibles ?", a: ["Oui", "Non", "À confirmer"] },
      { q: "Le contrôle de propreté a-t-il été réalisé ?", a: ["Oui", "Non"] }
    ],
    advice: [
      "Identifier précisément le connecteur : SC/APC, SC/UPC, LC, etc.",
      "Ne jamais accoupler des polissages incompatibles (APC/UPC).",
      "Inspecter et nettoyer avec les outils adaptés avant tout nouvel accouplement.",
      "Contrôler l'état mécanique de l'adaptateur et refaire une mesure."
    ],
    caution: "Un accouplement APC/UPC peut dégrader la liaison et endommager les faces optiques."
  },
  {
    id: "cut",
    title: "Fibre ou câble potentiellement endommagé",
    desc: "Une coupure, un écrasement ou une dégradation mécanique est suspecté.",
    questions: [
      { q: "Un dommage physique est-il visible ?", a: ["Oui", "Non", "Zone non accessible"] },
      { q: "La zone est-elle sécurisée et l'intervention autorisée ?", a: ["Oui", "Non"] }
    ],
    advice: [
      "Sécuriser la zone et ne pas manipuler un câble potentiellement endommagé sans habilitation.",
      "Repérer précisément l'emplacement et les références disponibles.",
      "Documenter les constats et les mesures avant toute action.",
      "Alerter le responsable ou le gestionnaire d'infrastructure selon la procédure."
    ],
    caution: "Ne pas ouvrir un ouvrage, un boîtier ou un équipement sans autorisation et sans respecter les règles de sécurité."
  },
  {
    id: "service",
    title: "Puissance correcte mais service indisponible",
    desc: "La mesure optique semble cohérente mais le service ne fonctionne pas.",
    questions: [
      { q: "La puissance est-elle conforme à la plage attendue pour cette ligne ?", a: ["Oui", "Non", "Plage inconnue"] },
      { q: "Les branchements et équipements côté client ont-ils été vérifiés ?", a: ["Oui", "Non"] },
      { q: "Un défaut de configuration ou d'activation a-t-il été écarté par l'opérateur ?", a: ["Oui", "Non", "Non vérifiable"] }
    ],
    advice: [
      "Confirmer la mesure optique avec la bonne longueur d'onde et la bonne référence.",
      "Vérifier les branchements et l'état des équipements dans le périmètre autorisé.",
      "Distinguer défaut optique et défaut de service/configuration.",
      "Transmettre à l'opérateur les mesures et vérifications effectuées."
    ],
    caution: "L'application ne remplace pas les outils de supervision ou d'activation de l'opérateur."
  }
];

const docs = [
  ["Architecture FTTH", "Comprendre le cheminement général du réseau, du NRO jusqu'à la PTO.", "Architecture", "Le réseau FTTH relie le réseau de collecte au logement via plusieurs points de distribution. Les appellations et responsabilités peuvent varier selon les opérateurs et les gestionnaires d'infrastructure.", "NRO : nœud de raccordement optique. SRO/PM : point de mutualisation ou de raccordement. PBO : point de branchement optique. PTO : prise terminale optique."],
  ["NRO, PM, PBO et PTO", "Repères des principaux points d'un réseau FTTH.", "Architecture", "Ces équipements structurent les différentes étapes de distribution de la fibre. Leur emplacement et leur organisation dépendent de l'architecture locale.", "Toujours confirmer les références et la nomenclature sur les plans ou outils de l'exploitant."],
  ["Connecteurs optiques", "Différencier les connecteurs et leurs polissages.", "Connectique", "SC/APC : connecteur SC avec polissage anglé. SC/UPC : connecteur SC avec polissage droit ultra-physique. LC : connecteur de plus petit format, utilisé notamment en équipements actifs.", "Ne pas accoupler APC et UPC. Inspecter et nettoyer avant connexion avec du matériel adapté."],
  ["Propreté des connecteurs", "Bonnes pratiques de contrôle et nettoyage.", "Connectique", "Les poussières et contaminations peuvent provoquer des pertes, des réflexions et des dommages lors de l'accouplement.", "Inspecter avec un microscope adapté, nettoyer avec un outil prévu pour la fibre, puis réinspecter. Ne jamais regarder dans un connecteur."],
  ["Mesure photométrique", "Principes de mesure de puissance optique.", "Mesures", "Un photomètre mesure la puissance reçue à une longueur d'onde donnée. La valeur peut être exprimée en dBm. Les résultats doivent être comparés aux spécifications de la liaison.", "Vérifier la longueur d'onde, la référence, l'état des cordons et l'étalonnage. Consigner le point de mesure."],
  ["Réflectométrie OTDR", "Comprendre les grandes lignes d'une trace OTDR.", "Mesures", "L'OTDR envoie des impulsions optiques et analyse les rétrodiffusions et réflexions pour estimer les événements et distances sur la fibre.", "La largeur d'impulsion, la portée, la zone morte et l'indice de groupe influencent la trace. Utiliser les paramètres adaptés au lien."],
  ["Soudure par fusion", "Étapes générales d'une épissure par fusion.", "Raccordement", "Une soudeuse aligne et fusionne deux fibres préparées. La qualité dépend notamment de la préparation, du clivage, de l'alignement et de la protection mécanique.", "Respecter la procédure du fabricant, les règles de sécurité et les exigences de l'exploitant. Contrôler le résultat selon la méthode prévue."],
  ["Code couleur 12 fibres", "Repères usuels pour identifier les fibres.", "Repérage", "Séquence courante de 12 couleurs : bleu, orange, vert, marron, gris, blanc, rouge, noir, jaune, violet, rose, turquoise.", "Les conventions peuvent varier selon le câble, le fabricant ou l'exploitant. Toujours vérifier la documentation du câble."],
  ["Rayon de courbure", "Prévenir les pertes et dommages mécaniques.", "Câblage", "Une courbure trop serrée peut augmenter les pertes et endommager durablement la fibre ou le câble.", "Respecter les rayons minimum du fabricant, en distinguant câble en traction et câble installé."],
  ["Budget optique", "Notions de pertes dans une liaison optique.", "Mesures", "Le budget optique correspond à la marge de puissance disponible entre émission et réception. Il prend en compte les pertes fibre, connecteurs, épissures et autres éléments.", "Les valeurs admissibles dépendent de la technologie et des spécifications du réseau. Ne pas appliquer une valeur générique sans référence."]
];

const safety = [
  ["Préparation de chantier", "Évaluer l'environnement, les accès, la circulation, la météo et les risques avant de commencer."],
  ["Balisage et circulation", "Mettre en place une signalisation adaptée à la situation, au site et aux règles applicables."],
  ["Chambres et ouvrages télécom", "Ne jamais pénétrer dans un ouvrage sans autorisation, évaluation des risques et procédure adaptée. Les risques d'atmosphère dangereuse, chute et circulation doivent être pris en compte."],
  ["Travail en hauteur", "Utiliser les moyens d'accès autorisés et vérifiés. Respecter les règles de prévention des chutes et les habilitations nécessaires."],
  ["Sécurité optique laser", "Ne jamais regarder dans une fibre ou un connecteur. Considérer toute fibre comme potentiellement active et utiliser les moyens de contrôle appropriés."],
  ["Fin d'intervention", "Retirer les déchets et chutes de fibre dans un contenant adapté, remettre les protections et laisser la zone propre et sécurisée."]
];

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
  $("#themeBtn").textContent = t === "dark" ? "☀" : "☾";
  $("#themeBtn").setAttribute("aria-label", t === "dark" ? "Passer au thème clair" : "Passer au thème sombre");
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", t === "dark" ? "#101923" : "#172b42");
}

function navHtml() {
  return nav
    .map(([id, ico, label]) => `<button class="nav-btn ${state.page === id ? "active" : ""}" data-page="${id}"><span class="nav-ico">${ico}</span>${label}</button>`)
    .join("");
}

function renderNav() {
  $("#sideNav").innerHTML =
    navHtml() +
    '<div class="sidebar-note">Version de démonstration V1<br>Contenus techniques à valider selon les procédures applicables.</div>';
  $("#mobileNav").innerHTML = nav
    .map(([id, ico, label]) => `<button data-page="${id}" class="${state.page === id ? "active" : ""}" aria-current="${state.page === id ? "page" : "false"}"><span>${ico}</span>${label}</button>`)
    .join("");
  $$("[data-page]").forEach((b) =>
    b.addEventListener("click", () => {
      const target = b.dataset.page;
      if (state.page === "espace" && isAdmin() && target !== "espace") {
        requestGuardedAction({ type: "page", page: target });
      } else {
        go(target);
      }
    })
  );
}

function go(page) {
  state.page = page;
  state.diag = null;
  renderNav();
  render();
  if (page === "documents") loadDocumentTemplates();
  if ((page === "espace" || PROTECTED_PAGES.has(page)) && state.auth.status === "idle") {
    state.auth.status = "loading";
    render();
    initEspace();
  }
}

function header(kicker, title, desc) {
  return `<div class="section-head"><div><div class="eyebrow" style="color:var(--brand)">${kicker}</div><h2>${title}</h2><p>${desc}</p></div></div>`;
}

function renderHome() {
  return (
    '<section class="hero"><div><div class="eyebrow">TON COÉQUIPIER SUR CHAQUE INTER</div><h1>La fibre, en plus simple.</h1><p>Diagnostics guidés, outils de mesure, documentation et documents pratiques réunis dans un seul espace.</p><div class="row" style="margin-top:18px"><span class="tag">✓ Sans compte</span><span class="tag">✓ Mobile & ordinateur</span><span class="tag">✓ Essentiel hors ligne</span></div></div><div class="hero-mark">⌁</div></section>' +
    header("Accès rapide", "Que souhaitez-vous faire ?", "Choisissez un espace pour commencer.") +
    '<div class="grid">' +
    [
      ["diagnostic", "◎", "Lancer un diagnostic", "Suivre une démarche de dépannage étape par étape."],
      ["tools", "▦", "Ouvrir les outils", "Conversions, budget optique et calculs de pertes."],
      ["docs", "▤", "Consulter la documentation", "Retrouver rapidement une notion FTTH."],
      ["documents", "▧", "Créer un document", "Préparer une fiche et l'imprimer ou l'enregistrer en PDF."],
      ["safety", "＋", "Consulter la sécurité", "Checklists et rappels de prévention terrain."]
    ]
      .map(([id, ic, t, d]) => `<button class="tile" data-page="${id}"><span class="tile-ico">${ic}</span><span><b>${t}</b><small>${d}</small></span></button>`)
      .join("") +
    "</div>" +
    '<div class="panel" style="margin-top:18px"><div class="row between"><h3>Un outil conçu pour tous</h3><span class="tag">Indépendant des opérateurs</span></div><p class="muted" style="margin:0">FiBro ne remplace pas les applications d\'intervention, les consignes de l\'employeur ni les procédures du gestionnaire d\'infrastructure. Il complète le quotidien du technicien.</p></div>'
  );
}

function renderDiagnostic() {
  if (!state.diag) {
    return (
      header("Diagnostic guidé", "Quel problème rencontrez-vous ?", "Sélectionnez la situation la plus proche de votre constat.") +
      '<div class="grid">' +
      diagnoses
        .map((d) => `<button class="tile" data-diag="${d.id}"><span class="tile-ico">◎</span><span><b>${d.title}</b><small>${d.desc}</small></span></button>`)
        .join("") +
      "</div>" +
      '<div class="callout" style="margin-top:16px">Le diagnostic fournit des pistes de vérification. Il ne constitue pas une expertise certifiée et ne remplace pas les procédures de l\'opérateur ou du gestionnaire de réseau.</div>'
    );
  }
  const d = diagnoses.find((x) => x.id === state.diag);
  if (state.diagStep < d.questions.length) {
    const q = d.questions[state.diagStep];
    return (
      header("Diagnostic guidé", d.title, d.desc) +
      '<div class="panel"><div class="row between"><span class="tag">Étape ' +
      (state.diagStep + 1) +
      " / " +
      d.questions.length +
      '</span><button class="btn subtle" id="diagBack">← Retour</button></div><div class="steps">' +
      d.questions.map((_, i) => `<span class="step-dot ${i <= state.diagStep ? "done" : ""}"></span>`).join("") +
      "</div><h3>" +
      q.q +
      "</h3>" +
      q.a.map((a) => `<label class="choice"><input type="radio" name="diagAnswer" value="${escHtml(a)}"> ${a}</label>`).join("") +
      '<div class="row between" style="margin-top:16px"><button class="btn" id="diagCancel">Annuler</button><button class="btn primary" id="diagNext">Continuer →</button></div></div>'
    );
  }
  return (
    header("Résultat du parcours", "Pistes de vérification", d.title) +
    '<div class="panel"><div class="tag success">Parcours terminé</div><h3 style="margin-top:12px">Vérifications recommandées</h3><ol>' +
    d.advice.map((x) => `<li style="margin:9px 0">${x}</li>`).join("") +
    '</ol><div class="callout">' +
    d.caution +
    '</div><h3 style="margin-top:18px">Vos réponses</h3>' +
    d.questions.map((q, i) => `<p><b>${q.q}</b><br><span class="muted">${state.diagAnswers[i] || "Non renseigné"}</span></p>`).join("") +
    '<div class="row"><button class="btn primary" id="diagRestart">Nouveau diagnostic</button></div></div>'
  );
}

function renderTools() {
  return (
    header("Boîte à outils", "Calculs et conversions", "Calculs locaux, sans compte et sans connexion.") +
    '<div class="grid three">' +
    '<div class="panel"><h3>dBm vers mW</h3><div class="field"><label>Puissance (dBm)</label><input id="dbmIn" type="number" step="any" value="-20"></div><div class="result" id="dbmOut">0,01 mW</div></div>' +
    '<div class="panel"><h3>mW vers dBm</h3><div class="field"><label>Puissance (mW)</label><input id="mwIn" type="number" min="0.000001" step="any" value="0.01"></div><div class="result" id="mwOut">-20 dBm</div></div>' +
    '<div class="panel"><h3>Écart entre mesures</h3><div class="field"><label>Mesure 1 (dBm)</label><input id="p1" type="number" step="any" value="-18"></div><div class="field"><label>Mesure 2 (dBm)</label><input id="p2" type="number" step="any" value="-21"></div><div class="result" id="diffOut">3 dB d\'écart</div></div>' +
    '<div class="panel"><h3>Atténuation linéique</h3><div class="field"><label>Perte mesurée (dB)</label><input id="loss" type="number" step="any" value="2"></div><div class="field"><label>Longueur (km)</label><input id="length" type="number" min="0.0001" step="any" value="1"></div><div class="result" id="attenOut">2 dB/km</div></div>' +
    '<div class="panel"><h3>Budget optique simplifié</h3><div class="field"><label>Puissance émission (dBm)</label><input id="tx" type="number" step="any" value="3"></div><div class="field"><label>Pertes totales estimées (dB)</label><input id="losses" type="number" min="0" step="any" value="25"></div><div class="result" id="budgetOut">Réception estimée : -22 dBm</div></div>' +
    '<div class="panel"><h3>Longueurs d\'onde usuelles</h3><p class="muted">Repères indicatifs, selon technologie et architecture.</p><div class="check"><b>1310 nm</b><span class="muted">Transmission selon systèmes</span></div><div class="check"><b>1490 nm</b><span class="muted">Downstream GPON courant</span></div><div class="check"><b>1550 nm</b><span class="muted">Vidéo RF / mesure selon réseau</span></div><div class="check"><b>1577 nm</b><span class="muted">Downstream XGS-PON courant</span></div></div>' +
    "</div>" +
    '<div class="panel"><h3>Code couleur — séquence courante 12 fibres</h3><div class="grid three">' +
    ["Bleu", "Orange", "Vert", "Marron", "Gris", "Blanc", "Rouge", "Noir", "Jaune", "Violet", "Rose", "Turquoise"]
      .map((c, i) => `<div class="row"><span class="tag">${i + 1}</span><b>${c}</b></div>`)
      .join("") +
    '</div><p class="muted" style="font-size:12px;margin-top:14px">Les conventions peuvent varier selon le câble et l\'exploitant. Vérifiez toujours la documentation du fabricant.</p></div>'
  );
}

function renderDocs() {
  if (!state.auth.user) return renderLockedSection("Documentation");
  const q = state.docSearch.toLowerCase();
  const list = docs.filter((d) => d.join(" ").toLowerCase().includes(q));
  return (
    header("Base de connaissances", "Documentation FTTH", "Des fiches courtes pour retrouver les notions essentielles.") +
    `<input class="search" id="docSearch" placeholder="Rechercher une notion, un équipement…" value="${escHtml(state.docSearch)}">` +
    '<div class="grid">' +
    (list
      .map((d) => `<article class="doc-card"><span class="tag">${d[2]}</span><h3 style="margin-top:10px">${d[0]}</h3><p>${d[1]}</p><button class="btn subtle" data-doc="${docs.indexOf(d)}">Lire la fiche →</button></article>`)
      .join("") || '<div class="empty">Aucune fiche trouvée.</div>') +
    '</div><div id="docDetail"></div><p class="muted" style="font-size:11px;margin-top:18px">Documentation introductive. Les normes, consignes et caractéristiques doivent être confirmées dans les documents applicables à votre réseau.</p>'
  );
}

function renderDocuments() {
  if (!state.auth.user) return renderLockedSection("Documents");
  const list = state.templates.length ? state.templates : DEFAULT_DOC_TEMPLATES;
  return (
    header("Documents", "Créer une fiche", "Modèles universels à compléter. Aucun envoi automatique de données.") +
    '<div class="grid">' +
    list
      .map((t, idx) => `<button class="tile" data-document="${idx}"><span class="tile-ico">▧</span><span><b>${escHtml(t.title)}</b><small>${escHtml(t.description)}</small></span></button>`)
      .join("") +
    '</div><div id="documentForm"></div><div class="callout" style="margin-top:16px">Les fiches sont des supports génériques. Vérifiez qu\'elles sont compatibles avec les exigences documentaires de votre employeur ou donneur d\'ordre avant utilisation officielle.</div>'
  );
}

function renderSafety() {
  return (
    header("Prévention", "Sécurité terrain", "Rappels généraux : la procédure de votre employeur et l'évaluation des risques du site restent prioritaires.") +
    '<div class="grid">' +
    safety
      .map((s, i) => `<article class="doc-card"><span class="tag">Fiche ${String(i + 1).padStart(2, "0")}</span><h3 style="margin-top:10px">${s[0]}</h3><p>${s[1]}</p><button class="btn subtle" data-safety="${i}">Ouvrir la checklist</button></article>`)
      .join("") +
    '</div><div id="safetyDetail"></div>'
  );
}

function renderUnsavedModal() {
  if (!state.admin.pendingAction) return "";
  return (
    '<div style="position:fixed;inset:0;z-index:60;background:rgba(10,20,32,.55);display:flex;align-items:center;justify-content:center;padding:16px">' +
    '<div class="panel" style="max-width:440px;width:100%;margin:0">' +
    '<span class="tag" style="color:var(--warn)">Modifications non enregistrées</span>' +
    '<h3 style="margin:10px 0 6px">Enregistrer vos modifications ?</h3>' +
    '<p class="muted" style="margin:0 0 16px">Vous avez modifié ou commencé un modèle sans enregistrer. Voulez-vous enregistrer avant de quitter ou ignorer ces changements ?</p>' +
    '<div class="row" style="justify-content:flex-end">' +
    '<button class="btn" id="unsavedIgnoreBtn">Ignorer</button>' +
    '<button class="btn primary" id="unsavedSaveBtn">Enregistrer</button>' +
    "</div>" +
    "</div>" +
    "</div>"
  );
}

function renderUsersModule() {
  const currentId = state.auth.user?.id || "";
  return (
    '<div class="panel" style="margin-top:14px">' +
    '<div class="row between">' +
    `<div><span class="tag">Module • Utilisateurs</span><h3 style="margin:8px 0 0">Utilisateurs & droits administrateur (${state.admin.users.length})</h3></div>` +
    '<div class="row"><button class="btn subtle" id="usersReloadBtn">Actualiser</button><button class="btn" id="closeAdminModule">Fermer</button></div>' +
    "</div>" +
    '<p class="muted" style="margin-top:6px">Consultez les comptes inscrits et accordez ou retirez le statut administrateur.</p>' +
    (state.admin.userError ? `<div class="callout" style="margin-bottom:12px">${escHtml(state.admin.userError)}</div>` : "") +
    (state.admin.users.length
      ? state.admin.users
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
  const editing = state.admin.editingId
    ? state.templates.find((t) => String(t.id) === String(state.admin.editingId))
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
    (state.admin.error ? `<div class="callout" style="margin-bottom:12px">${escHtml(state.admin.error)}</div>` : "") +
    (state.admin.status
      ? `<div class="callout" style="border-color:color-mix(in srgb,var(--good) 40%,var(--line));margin-bottom:12px">${escHtml(state.admin.status)}</div>`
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

function renderAdminPanel() {
  if (!isAdmin()) return "";
  const active = state.admin.activeModule;
  return (
    '<div class="panel" style="margin-top:18px">' +
    '<div class="row between"><div><span class="tag">Administration</span><h3 style="margin:8px 0 0">Modules</h3></div><span class="muted" style="font-size:12px">Cliquez sur un module pour l\'ouvrir</span></div>' +
    '<div class="grid" style="margin-top:12px">' +
    `<button class="tile" data-open-module="users" style="${active === "users" ? "border-color:var(--brand)" : ""}"><span class="tile-ico">◐</span><span><b>Utilisateurs</b><small>${state.admin.users.length} compte(s) • Gestion des droits</small></span></button>` +
    `<button class="tile" data-open-module="docs" style="${active === "docs" ? "border-color:var(--brand)" : ""}"><span class="tile-ico">▧</span><span><b>Gestion des Documents</b><small>${state.templates.length} modèle(s) • Création et édition</small></span></button>` +
    "</div>" +
    "</div>" +
    (active === "users" ? renderUsersModule() : active === "docs" ? renderDocumentsModule() : "") +
    renderUnsavedModal()
  );
}

function renderEspace() {
  const a = state.auth;
  if (a.status === "loading" || a.status === "idle") {
    return `${header("Mon espace", "Mon espace", "Chargement…")}<div class="panel"><p class="muted">Connexion au service en cours…</p></div>`;
  }
  if (a.status === "error" && !a.user) {
    return `${header("Mon espace", "Mon espace", "Le compte n'est pas disponible pour le moment.")}<div class="panel"><div class="callout">${escHtml(a.error)}</div><button class="btn" id="espaceRetry" style="margin-top:12px">Réessayer</button></div>`;
  }
  if (a.user) {
    return (
      `${header("Mon espace", "Bonjour", "Votre compte FiBro.")}` +
      `<div class="panel"><div class="row between"><div><b>${escHtml(a.user.email)}</b><div class="muted" style="font-size:12px;margin-top:3px">${isAdmin() ? "Connecté • Administrateur" : "Connecté"}</div></div><button class="btn" id="logoutBtn">Se déconnecter</button></div></div>` +
      '<div class="grid three">' +
      '<div class="panel"><h3>Favoris</h3><p class="muted">Vos outils et fiches épinglés apparaîtront ici.</p></div>' +
      '<div class="panel"><h3>Documents sauvegardés</h3><p class="muted">Bientôt disponible.</p></div>' +
      '<div class="panel"><h3>Abonnement Premium</h3><p class="muted">Aucun abonnement actif.</p><span class="tag">Gratuit</span></div>' +
      "</div>" +
      renderAdminPanel()
    );
  }
  const isSignup = a.view === "signup";
  const isForgot = a.view === "forgot";
  return (
    header("Mon espace", "Accéder à mon compte", "Créez un compte pour retrouver vos favoris et vos documents sauvegardés.") +
    '<div class="panel">' +
    (!isForgot
      ? `<div class="row" style="margin-bottom:16px"><button class="btn ${!isSignup ? "primary" : "subtle"}" id="tabLogin" style="flex:1">Connexion</button><button class="btn ${isSignup ? "primary" : "subtle"}" id="tabSignup" style="flex:1">Créer un compte</button></div>`
      : '<div class="row between" style="margin-bottom:10px"><b>Réinitialiser le mot de passe</b><button class="btn subtle" id="backLogin">← Retour</button></div>') +
    (a.error ? `<div class="callout" style="margin-bottom:14px">${escHtml(a.error)}</div>` : "") +
    (a.notice ? `<div class="callout" style="border-color:color-mix(in srgb,var(--good) 40%,var(--line));margin-bottom:14px">${escHtml(a.notice)}</div>` : "") +
    '<div class="field"><label>Adresse e-mail</label><input id="authEmail" type="email" autocomplete="email" placeholder="vous@exemple.fr"></div>' +
    (!isForgot
      ? `<div class="field"><label>Mot de passe</label><input id="authPassword" type="password" autocomplete="${isSignup ? "new-password" : "current-password"}" placeholder="6 caractères minimum"></div>`
      : "") +
    `<button class="btn primary" id="authSubmit" style="width:100%;margin-top:4px">${isForgot ? "Envoyer le lien" : isSignup ? "Créer mon compte" : "Se connecter"}</button>` +
    (!isForgot && !isSignup ? '<button class="btn subtle" id="forgotLink" style="width:100%;margin-top:8px">Mot de passe oublié ?</button>' : "") +
    "</div>" +
    '<div class="callout">Les fonctions gratuites restent utilisables sans compte. Un compte sert uniquement à retrouver vos favoris, vos documents sauvegardés et votre abonnement Premium.</div>'
  );
}

function render() {
  const v = $("#view");
  const pages = {
    home: renderHome,
    diagnostic: renderDiagnostic,
    tools: renderTools,
    docs: renderDocs,
    documents: renderDocuments,
    safety: renderSafety,
    espace: renderEspace
  };
  v.innerHTML = (pages[state.page] || renderHome)();
  bindPage();
}

async function saveDocumentTemplateFromForm() {
  if (!isAdmin()) return false;
  const title = $("#admTitle")?.value.trim();
  const description = $("#admDesc")?.value.trim() || "";
  const reason_label = $("#admReasonLabel")?.value.trim() || "Motif";
  const details_label = $("#admDetailsLabel")?.value.trim() || "Description et observations";
  const sort_order = Number($("#admOrder")?.value) || 1;
  const reasons = normalizeReasons($("#admReasons")?.value || "");
  if (!title) {
    state.admin.error = "Le titre du modèle est obligatoire.";
    state.admin.pendingAction = null;
    render();
    return false;
  }
  if (!reasons.length) {
    state.admin.error = "Ajoutez au moins un motif dans la liste déroulante.";
    state.admin.pendingAction = null;
    render();
    return false;
  }
  state.admin.error = null;
  state.admin.status = null;
  try {
    const client = await withTimeout(ensureSupabase(), 4500, "network-timeout");
    const payload = { title, description, reason_label, details_label, reasons, sort_order };
    if (state.admin.editingId) {
      const { error } = await client.from("document_templates").update(payload).eq("id", state.admin.editingId);
      if (error) throw error;
      state.admin.editingId = null;
      state.admin.status = "Modèle mis à jour.";
    } else {
      const { error } = await client.from("document_templates").insert(payload);
      if (error) throw error;
      state.admin.status = "Nouveau modèle ajouté.";
    }
    await loadDocumentTemplates(true);
    return true;
  } catch (err) {
    state.admin.error = err.message || "Enregistrement impossible.";
    state.admin.pendingAction = null;
    render();
    return false;
  }
}

function bindPage() {
  $$("[data-page]").forEach((b) =>
    b.addEventListener("click", () => {
      const target = b.dataset.page;
      if (state.page === "espace" && isAdmin() && target !== "espace") {
        requestGuardedAction({ type: "page", page: target });
      } else {
        go(target);
      }
    })
  );
  $$("[data-diag]").forEach((b) =>
    b.addEventListener("click", () => {
      state.diag = b.dataset.diag;
      state.diagStep = 0;
      state.diagAnswers = [];
      render();
    })
  );
  $("#diagBack")?.addEventListener("click", () => {
    if (state.diagStep > 0) {
      state.diagStep--;
      state.diagAnswers.pop();
      render();
    } else {
      state.diag = null;
      render();
    }
  });
  $("#diagCancel")?.addEventListener("click", () => {
    state.diag = null;
    render();
  });
  $("#diagNext")?.addEventListener("click", () => {
    const a = $('input[name="diagAnswer"]:checked');
    if (!a) {
      alert("Sélectionnez une réponse pour continuer.");
      return;
    }
    state.diagAnswers[state.diagStep] = a.value;
    state.diagStep++;
    render();
  });
  $("#diagRestart")?.addEventListener("click", () => {
    state.diag = null;
    state.diagStep = 0;
    state.diagAnswers = [];
    render();
  });

  const update = () => {
    const val = (id) => Number($("#" + id)?.value);
    const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString("fr-FR", { maximumFractionDigits: 4 }) : "—");
    if ($("#dbmOut")) $("#dbmOut").innerHTML = `<strong>${fmt(10 ** (val("dbmIn") / 10))} mW</strong>`;
    if ($("#mwOut")) $("#mwOut").innerHTML = `<strong>${val("mwIn") > 0 ? fmt(10 * Math.log10(val("mwIn"))) : "Valeur invalide"} dBm</strong>`;
    if ($("#diffOut")) $("#diffOut").innerHTML = `<strong>${fmt(Math.abs(val("p1") - val("p2")))} dB d'écart</strong>`;
    if ($("#attenOut")) $("#attenOut").innerHTML = `<strong>${val("length") > 0 ? fmt(val("loss") / val("length")) : "Longueur invalide"} dB/km</strong>`;
    if ($("#budgetOut")) $("#budgetOut").innerHTML = `Réception estimée<br><strong>${fmt(val("tx") - val("losses"))} dBm</strong>`;
  };
  ["dbmIn", "mwIn", "p1", "p2", "loss", "length", "tx", "losses"].forEach((id) => $("#" + id)?.addEventListener("input", update));
  update();

  $("#docSearch")?.addEventListener("input", (e) => {
    const pos = e.target.selectionStart;
    state.docSearch = e.target.value;
    const scroll = window.scrollY;
    render();
    const n = $("#docSearch");
    n?.focus();
    n?.setSelectionRange(pos, pos);
    window.scrollTo(0, scroll);
  });
  $$("[data-doc]").forEach((b) =>
    b.addEventListener("click", () => {
      const d = docs[Number(b.dataset.doc)];
      $("#docDetail").innerHTML = `<div class="panel" style="margin-top:16px"><div class="row between"><span class="tag">${d[2]}</span><button class="btn" id="closeDoc">Fermer</button></div><h3>${d[0]}</h3><p>${d[3]}</p><div class="result">${d[4]}</div></div>`;
      $("#closeDoc").onclick = () => {
        $("#docDetail").innerHTML = "";
      };
    })
  );
  $$("[data-document]").forEach((b) => b.addEventListener("click", () => documentForm(Number(b.dataset.document))));
  $$("[data-safety]").forEach((b) => b.addEventListener("click", () => safetyForm(Number(b.dataset.safety))));

  $("#espaceRetry")?.addEventListener("click", () => {
    state.auth.status = "loading";
    state.auth.error = null;
    render();
    initEspace();
  });
  $("#tabLogin")?.addEventListener("click", () => {
    state.auth.view = "login";
    state.auth.error = null;
    state.auth.notice = null;
    render();
  });
  $("#tabSignup")?.addEventListener("click", () => {
    state.auth.view = "signup";
    state.auth.error = null;
    state.auth.notice = null;
    render();
  });
  $("#forgotLink")?.addEventListener("click", () => {
    state.auth.view = "forgot";
    state.auth.error = null;
    state.auth.notice = null;
    render();
  });
  $("#backLogin")?.addEventListener("click", () => {
    state.auth.view = "login";
    state.auth.error = null;
    state.auth.notice = null;
    render();
  });
  $("#logoutBtn")?.addEventListener("click", () => {
    requestGuardedAction({ type: "logout" });
  });

  $("#authSubmit")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const email = $("#authEmail")?.value.trim();
    const password = $("#authPassword")?.value;
    if (!email) {
      state.auth.error = "Indiquez votre adresse e-mail.";
      render();
      return;
    }
    if (state.auth.view !== "forgot" && (!password || password.length < 6)) {
      state.auth.error = "Le mot de passe doit faire au moins 6 caractères.";
      render();
      return;
    }
    btn.disabled = true;
    btn.textContent = "Veuillez patienter…";
    try {
      const client = await withTimeout(ensureSupabase(), 4500, "network-timeout");
      if (state.auth.view === "signup") {
        const { error } = await client.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: FIBRO_REDIRECT_URL }
        });
        if (error) throw error;
        state.auth.view = "login";
        state.auth.error = null;
        state.auth.notice = "Compte créé. Vérifiez vos e-mails si une confirmation est demandée, puis connectez-vous.";
      } else if (state.auth.view === "forgot") {
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: FIBRO_REDIRECT_URL });
        if (error) throw error;
        state.auth.error = null;
        state.auth.notice = "Si un compte existe avec cet e-mail, un lien de réinitialisation a été envoyé.";
        state.auth.view = "login";
      } else {
        const { data, error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
        state.auth.user = data.user;
        state.auth.error = null;
        state.auth.notice = null;
        await Promise.allSettled([
          refreshCurrentUserRole(),
          loadDocumentTemplates(true)
        ]);
        if (isAdmin()) await loadUsersList(true).catch(() => {});
      }
    } catch (err) {
      state.auth.error = authErrorFr(err);
    }
    render();
  });

  $$("[data-open-module]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const targetMod = btn.dataset.openModule === "docs" ? "docs" : "users";
      const nextMod = state.admin.activeModule === targetMod ? null : targetMod;
      if (state.admin.activeModule === "docs" && nextMod !== "docs") {
        requestGuardedAction({ type: "module", module: nextMod });
      } else {
        executeAdminPendingAction({ type: "module", module: nextMod });
      }
    })
  );

  $("#closeAdminModule")?.addEventListener("click", () => {
    if (state.admin.activeModule === "docs") {
      requestGuardedAction({ type: "module", module: null });
    } else {
      executeAdminPendingAction({ type: "module", module: null });
    }
  });

  $("#unsavedIgnoreBtn")?.addEventListener("click", async () => {
    const act = state.admin.pendingAction;
    await executeAdminPendingAction(act);
  });

  $("#unsavedSaveBtn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const act = state.admin.pendingAction;
    const saved = await saveDocumentTemplateFromForm();
    if (saved && act) {
      await executeAdminPendingAction(act);
    }
  });

  $("#usersReloadBtn")?.addEventListener("click", async () => {
    await loadUsersList(true);
    render();
  });

  $$("[data-toggle-admin]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      if (!isAdmin()) return;
      const targetId = btn.dataset.toggleAdmin;
      const nextAdmin = btn.dataset.nextAdmin === "1";
      if (String(targetId) === String(state.auth.user?.id) && !nextAdmin) {
        state.admin.userError = "Vous ne pouvez pas retirer vos propres droits administrateur ici.";
        render();
        return;
      }
      btn.disabled = true;
      state.admin.userError = null;
      try {
        const client = await withTimeout(ensureSupabase(), 4000, "network-timeout");
        const { error } = await client.from("profiles").update({ is_admin: nextAdmin }).eq("id", targetId);
        if (error) throw error;
        await loadUsersList(true);
      } catch (err) {
        state.admin.userError = err.message || "Impossible de modifier le rôle.";
      }
      render();
    })
  );

  $("#adminReloadBtn")?.addEventListener("click", async () => {
    state.admin.error = null;
    await loadDocumentTemplates(true);
    state.admin.status = "Liste actualisée.";
    render();
  });

  $("#admCancelEdit")?.addEventListener("click", () => {
    requestGuardedAction({ type: "cancelEdit" });
  });

  $$("[data-adm-edit]").forEach((btn) =>
    btn.addEventListener("click", () => {
      requestGuardedAction({ type: "edit", id: btn.dataset.admEdit });
    })
  );

  $$("[data-adm-del]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      if (!isAdmin()) return;
      if (!confirm("Supprimer ce modèle de document ?")) return;
      state.admin.error = null;
      state.admin.status = null;
      try {
        const client = await withTimeout(ensureSupabase(), 4000, "network-timeout");
        const { error } = await client.from("document_templates").delete().eq("id", btn.dataset.admDel);
        if (error) throw error;
        if (String(state.admin.editingId) === String(btn.dataset.admDel)) state.admin.editingId = null;
        await loadDocumentTemplates(true);
        state.admin.status = "Modèle supprimé.";
      } catch (err) {
        state.admin.error = err.message || "Suppression impossible.";
      }
      render();
    })
  );

  $("#admSaveBtn")?.addEventListener("click", async (e) => {
    if (!isAdmin()) return;
    e.currentTarget.disabled = true;
    await saveDocumentTemplateFromForm();
  });
}

function documentForm(index) {
  const list = state.templates.length ? state.templates : DEFAULT_DOC_TEMPLATES;
  const t = list[index];
  if (!t) return;
  const reasons = normalizeReasons(t.reasons);
  const today = new Date().toISOString().slice(0, 10);
  $("#documentForm").innerHTML =
    '<div class="panel" id="docPrintable" style="margin-top:18px">' +
    `<div class="row between"><div><span class="tag">Modèle universel</span><h3 style="margin:8px 0 0">${escHtml(t.title)}</h3></div><button class="btn" id="closeForm">Fermer</button></div>` +
    '<div class="form-grid">' +
    '<div class="field"><label>Nom du technicien</label><input id="fTech" placeholder="Nom / prénom"></div>' +
    `<div class="field"><label>Date</label><input id="fDate" type="date" value="${today}"></div>` +
    '<div class="field"><label>Référence intervention (facultatif)</label><input id="fRef" placeholder="Référence interne"></div>' +
    '<div class="field"><label>Commune / lieu</label><input id="fPlace" placeholder="Lieu de l\'intervention"></div>' +
    `<div class="field"><label>${escHtml(t.reason_label || "Motif")}</label><select id="fReason"><option value="">Sélectionner…</option>${reasons.map((x) => `<option>${escHtml(x)}</option>`).join("")}</select></div>` +
    '<div class="field"><label>Point réseau concerné</label><input id="fPoint" placeholder="NRO / PM / PBO / PTO…"></div>' +
    "</div>" +
    `<div class="field"><label>${escHtml(t.details_label || "Description et observations")}</label><textarea id="fDetails" placeholder="Décrire les faits, les vérifications et les mesures utiles…"></textarea></div>` +
    '<div class="field"><label>Mesures / valeurs relevées (facultatif)</label><textarea id="fMeasures" placeholder="Ex. : puissance mesurée, longueur, appareil utilisé…"></textarea></div>' +
    '<div class="field"><label>Suite donnée / action demandée</label><textarea id="fAction" placeholder="Action à prévoir, service à solliciter, réserves…"></textarea></div>' +
    '<div class="row"><button class="btn primary" id="clearDoc">Effacer la fiche</button></div>' +
    "</div>";
  $("#closeForm").onclick = () => {
    $("#documentForm").innerHTML = "";
  };
  $("#clearDoc").onclick = () => {
    $$("#docPrintable input,#docPrintable textarea,#docPrintable select").forEach((x) => {
      if (x.type === "date") x.value = new Date().toISOString().slice(0, 10);
      else x.value = "";
    });
  };
  $("#docPrintable").scrollIntoView({ behavior: "smooth", block: "start" });
}

function safetyForm(i) {
  const s = safety[i];
  const items = [
    "Les risques spécifiques au site ont été identifiés.",
    "Les accès et autorisations nécessaires sont confirmés.",
    "Les équipements de protection adaptés sont disponibles et en bon état.",
    "La zone de travail est sécurisée et balisée si nécessaire.",
    "Les consignes de l'employeur et du gestionnaire sont connues.",
    "La zone est remise en sécurité en fin d'intervention."
  ];
  $("#safetyDetail").innerHTML =
    '<div class="panel" style="margin-top:18px">' +
    `<div class="row between"><h3>${s[0]}</h3><button class="btn" id="closeSafety">Fermer</button></div>` +
    `<p class="muted">${s[1]}</p>` +
    items.map((x) => `<label class="check"><input type="checkbox"> <span>${x}</span></label>`).join("") +
    '<div class="callout" style="margin-top:12px">Cette checklist est un aide-mémoire générique, pas une autorisation de travail ni une analyse de risques. Adapter au chantier et aux consignes applicables.</div>' +
    "</div>";
  $("#closeSafety").onclick = () => {
    $("#safetyDetail").innerHTML = "";
  };
  $("#safetyDetail").scrollIntoView({ behavior: "smooth", block: "start" });
}

$(".brand")?.addEventListener("click", () => {
  if (state.page === "espace" && isAdmin()) {
    requestGuardedAction({ type: "page", page: "home" });
  } else {
    go("home");
  }
});
$(".brand")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    if (state.page === "espace" && isAdmin()) {
      requestGuardedAction({ type: "page", page: "home" });
    } else {
      go("home");
    }
  }
});
$("#themeBtn").addEventListener("click", () => setTheme(state.theme === "dark" ? "light" : "dark"));
let deferredInstall = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
  $("#installBtn").hidden = false;
});
$("#installBtn").addEventListener("click", async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice;
  deferredInstall = null;
  $("#installBtn").hidden = true;
});
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
setTheme(state.theme);
renderNav();
render();