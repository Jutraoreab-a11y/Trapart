/* Comptes FALT : inscription, connexion et données en base (API compatible Supabase, sans dépendance).
   Session gardée dans localStorage : « falt-auth » (jetons) et « falt-session » (jeton d'accès, lu par l'app). */
(function () {
  // Jamais de mot de passe ni de patrimoine en HTTP simple.
  if (location.protocol === "http:" && !/^(localhost|127\.0\.0\.1|.*\.localhost)$/.test(location.hostname)) { location.replace("https:" + location.href.slice(5)); return; }
  var CFG = null;
  var AUTH_KEY = "falt-auth";

  function config() {
    if (CFG) return Promise.resolve(CFG);
    return fetch("/api/config", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : { actif: false }; })
      .catch(function () { return { actif: false }; })
      .then(function (c) { CFG = c; return c; });
  }

  function lire() { try { return JSON.parse(localStorage.getItem(AUTH_KEY) || "null"); } catch (e) { return null; } }
  function ecrire(s) {
    try {
      if (s) { localStorage.setItem(AUTH_KEY, JSON.stringify(s)); localStorage.setItem("falt-session", s.access_token); }
      else { localStorage.removeItem(AUTH_KEY); localStorage.removeItem("falt-session"); }
    } catch (e) {}
  }
  function garder(j) {
    var s = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Math.floor(Date.now() / 1000) + (j.expires_in || 3600), user: j.user || null };
    ecrire(s);
    return s;
  }

  function messageErreur(j, defaut) {
    var m = (j && (j.msg || j.error_description || j.message || j.error)) || "";
    if (/invalid login|invalid_grant|invalid credentials/i.test(m)) return "E-mail ou mot de passe incorrect.";
    if (/already registered|already exists|user_already_exists/i.test(m)) return "Un compte existe déjà avec cet e-mail. Connectez-vous.";
    if (/not confirmed/i.test(m)) return "Confirmez d'abord votre adresse avec le lien reçu par e-mail.";
    if (/password/i.test(m)) return "Mot de passe refusé : choisissez-en un plus long.";
    return defaut;
  }

  function appel(chemin, opts) {
    return config().then(function (c) {
      if (!c.actif) throw new Error("Les comptes FALT ne sont pas encore activés sur ce site.");
      var h = Object.assign({ apikey: c.anon, "Content-Type": "application/json" }, (opts && opts.headers) || {});
      return fetch(c.url + chemin, Object.assign({}, opts, { headers: h }));
    });
  }

  function inscrire(email, motDePasse, donnees) {
    return appel("/auth/v1/signup", { method: "POST", body: JSON.stringify({ email: email, password: motDePasse, data: donnees || {} }) })
      .then(function (r) { return r.json().then(function (j) { return { r: r, j: j }; }); })
      .then(function (x) {
        if (!x.r.ok) throw new Error(messageErreur(x.j, "Inscription impossible pour le moment."));
        if (x.j.access_token) return { session: garder(x.j), confirmer: false };
        return { session: null, confirmer: true, user: x.j.user || x.j };
      });
  }

  function connecter(email, motDePasse) {
    return appel("/auth/v1/token?grant_type=password", { method: "POST", body: JSON.stringify({ email: email, password: motDePasse }) })
      .then(function (r) { return r.json().then(function (j) { return { r: r, j: j }; }); })
      .then(function (x) {
        if (!x.r.ok || !x.j.access_token) throw new Error(messageErreur(x.j, "Connexion impossible pour le moment."));
        return garder(x.j);
      });
  }

  // Connexion Google : départ vers Google, puis retour avec la session dans l'adresse (#access_token=…).
  var RETOUR = null;
  try {
    if (/[?&]google=1/.test(location.search)) {
      RETOUR = new URLSearchParams(location.hash.slice(1));
      history.replaceState(null, "", location.pathname);
    }
  } catch (e) {}
  function google() {
    return config().then(function (c) {
      if (!c.actif) throw new Error("Les comptes FALT ne sont pas encore activés sur ce site.");
      location.href = c.url + "/auth/v1/authorize?provider=google&redirect_to=" + encodeURIComponent(location.origin + "/connexion.html?google=1");
    });
  }
  // null si la page n'est pas un retour de Google ; sinon { session, nouveau }.
  function retourGoogle() {
    var q = RETOUR; RETOUR = null;
    if (!q) return Promise.resolve(null);
    var jeton = q.get("access_token");
    if (!jeton) return Promise.reject(new Error(q.get("error_description") || "La connexion Google n'a pas abouti. Réessayez."));
    return appel("/auth/v1/user", { headers: { Authorization: "Bearer " + jeton } })
      .then(function (r) { if (!r.ok) throw new Error("La connexion Google n'a pas abouti. Réessayez."); return r.json(); })
      .then(function (u) {
        var s = garder({ access_token: jeton, refresh_token: q.get("refresh_token"), expires_in: Number(q.get("expires_in")) || 3600, user: u });
        return { session: s, nouveau: Date.now() - new Date(u.created_at).getTime() < 120000 };
      });
  }

  function reinitialiser(email) {
    return appel("/auth/v1/recover?redirect_to=" + encodeURIComponent(location.origin + "/connexion.html"), { method: "POST", body: JSON.stringify({ email: email }) })
      .then(function (r) { if (!r.ok) throw new Error("Envoi impossible pour le moment."); });
  }

  // Retour du lien « mot de passe oublié » : #access_token=…&type=recovery
  var RECUP = null;
  try {
    var h = new URLSearchParams(location.hash.slice(1));
    if (h.get("type") === "recovery" && h.get("access_token")) { RECUP = h.get("access_token"); history.replaceState(null, "", location.pathname); }
  } catch (e) {}
  function changerMotDePasse(motDePasse) {
    return appel("/auth/v1/user", { method: "PUT", headers: { Authorization: "Bearer " + RECUP }, body: JSON.stringify({ password: motDePasse }) })
      .then(function (r) { if (!r.ok) throw new Error("Lien expiré ou déjà utilisé. Demandez-en un nouveau."); RECUP = null; });
  }

  // Appel d'une fonction serveur FALT avec la session du compte.
  function serveur(methode, chemin, corps) {
    return session().then(function (s) {
      if (!s) throw new Error("Connectez-vous pour continuer.");
      return fetch(chemin, { method: methode, cache: "no-store", headers: { "Content-Type": "application/json", Authorization: "Bearer " + s.access_token }, body: corps ? JSON.stringify(corps) : undefined });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.error || "Service indisponible pour le moment."); e.gerer = !!j.gerer; throw e; }
        return j;
      });
    });
  }
  function abonnement(sid) { return serveur("GET", "/api/abonnement" + (sid ? "?session=" + encodeURIComponent(sid) : "")); }
  function payer(plan, facturation, mvp) { return serveur("POST", "/api/checkout", { plan: plan, billing: facturation, mvp: !!mvp }).then(function (j) { location.href = j.url; }); }
  function gerer() { return serveur("POST", "/api/portal").then(function (j) { location.href = j.url; }); }

  // Session valide (rafraîchie si besoin), ou null.
  function session() {
    var s = lire();
    if (!s || !s.access_token) return Promise.resolve(null);
    if (s.expires_at - 60 > Date.now() / 1000) return Promise.resolve(s);
    if (!s.refresh_token) { ecrire(null); return Promise.resolve(null); }
    return appel("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: JSON.stringify({ refresh_token: s.refresh_token }) })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.access_token) return garder(j); ecrire(null); return null; })
      .catch(function () { return s; });
  }

  function deconnecter() {
    var s = lire();
    var fin = function () { ecrire(null); };
    if (!s) return Promise.resolve(fin());
    return appel("/auth/v1/logout", { method: "POST", headers: { Authorization: "Bearer " + s.access_token } }).catch(function () {}).then(fin, fin);
  }

  // Lecture et écriture des tables de l'utilisateur (protégées par la RLS).
  function lireLigne(table) {
    return session().then(function (s) {
      if (!s) return null;
      return appel("/rest/v1/" + table + "?select=*&user_id=eq." + encodeURIComponent(s.user && s.user.id || ""), { headers: { Authorization: "Bearer " + s.access_token } })
        .then(function (r) { if (!r.ok) throw new Error("Lecture " + r.status); return r.json(); })
        .then(function (rows) { return rows[0] || null; });
    });
  }
  function ecrireLigne(table, ligne) {
    return session().then(function (s) {
      if (!s) throw new Error("Session expirée");
      var row = Object.assign({ user_id: s.user && s.user.id }, ligne);
      return appel("/rest/v1/" + table + "?on_conflict=user_id", {
        method: "POST",
        headers: { Authorization: "Bearer " + s.access_token, Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(row),
      }).then(function (r) { if (!r.ok) throw new Error("Écriture " + r.status); });
    });
  }

  window.FaltCompte = {
    config: config, inscrire: inscrire, connecter: connecter, reinitialiser: reinitialiser, google: google, retourGoogle: retourGoogle,
    session: session, deconnecter: deconnecter, lireLigne: lireLigne, ecrireLigne: ecrireLigne,
    abonnement: abonnement, payer: payer, gerer: gerer,
    recuperation: function () { return !!RECUP; }, changerMotDePasse: changerMotDePasse,
    utilisateur: function () { var s = lire(); return s && s.user; },
  };
})();
