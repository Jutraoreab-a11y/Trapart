/* Comptes FALT : inscription, connexion et données en base (API compatible Supabase, sans dépendance).
   Session gardée dans localStorage : « falt-auth » (jetons) et « falt-session » (jeton d'accès, lu par l'app). */
(function () {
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

  function reinitialiser(email) {
    return config().then(function (c) {
      return appel("/auth/v1/recover", { method: "POST", body: JSON.stringify({ email: email, redirect_to: location.origin + "/connexion.html" }) });
    }).then(function (r) { if (!r.ok) throw new Error("Envoi impossible pour le moment."); });
  }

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
    config: config, inscrire: inscrire, connecter: connecter, reinitialiser: reinitialiser,
    session: session, deconnecter: deconnecter, lireLigne: lireLigne, ecrireLigne: ecrireLigne,
    utilisateur: function () { var s = lire(); return s && s.user; },
  };
})();
