/**
 * Tech Dada - Cross-Device Cloud Sync Module (Firebase Realtime Database REST + SSE)
 * Enables real-time sync across any devices & browsers on static hosting (GitHub Pages / Netlify / Vercel):
 * - Student problems & direct admin notifications appear immediately on Admin's device
 * - Admin replies & notifications are delivered ONLY to the student clientId who sent the problem
 * - Admin uploaded PDF notes (metadata + PDF binary) sync across all devices
 */

const CloudSyncModule = {
  storageKey: "techdada_firebase_url",
  eventSource: null,
  pollTimer: null,
  isConnected: false,
  lastError: null,
  syncCache: { notes: {}, problems: {}, notifications: {} },
  toastedNotifIds: new Set(),
  pendingLocalNotes: {},

  normalizeUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    let cleaned = rawUrl.trim().replace(/\/+$/, "").replace(/\.json$/i, "");
    if (!cleaned) return "";
    if (!/^https:\/\/[a-zA-Z0-9.-]+\.(firebaseio\.com|firebasedatabase\.app)$/i.test(cleaned)) {
      return "";
    }
    return cleaned;
  },

  getDbUrl() {
    // 1. Check ?db= URL parameter (useful for instant cross-device sharing)
    try {
      const params = new URLSearchParams(window.location.search);
      const paramUrl = this.normalizeUrl(params.get("db") || "");
      if (paramUrl) {
        localStorage.setItem(this.storageKey, paramUrl);
        return paramUrl;
      }
    } catch (e) {}

    // 2. Check hardcoded CLOUD_CONFIG in js/data.js (recommended for GitHub Pages)
    const configUrl = this.normalizeUrl(
      window.TechDadaData && window.TechDadaData.CLOUD_CONFIG
        ? window.TechDadaData.CLOUD_CONFIG.firebaseDbUrl
        : ""
    );
    if (configUrl) return configUrl;

    // 3. Check saved URL in localStorage
    try {
      return this.normalizeUrl(localStorage.getItem(this.storageKey) || "");
    } catch (e) {
      return "";
    }
  },

  isConfigured() {
    return !!this.getDbUrl();
  },

  async init() {
    // Seed toastedNotifIds with already-read notifications so old items never re-alert
    const existingNotifs = TechDadaData.AppStorage.get("notifications", []);
    existingNotifs.forEach((n) => {
      if (n && n.read) this.toastedNotifIds.add(n.id);
    });

    const dbUrl = this.getDbUrl();
    if (!dbUrl) {
      this.isConnected = false;
      this.updateStatusUI();
      return false;
    }

    await this.syncAll({ announceNew: true });
    this.startRealtime();
    this.setupVisibilitySync();
    this.updateStatusUI();
    return true;
  },

  setupVisibilitySync() {
    if (this._visibilityBound) return;
    this._visibilityBound = true;

    const refresh = () => {
      if (document.visibilityState === "visible" && this.isConfigured()) {
        this.syncAll({ announceNew: true });
      }
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
  },

  async request(path, options = {}) {
    const dbUrl = this.getDbUrl();
    if (!dbUrl) return null;

    const res = await fetch(`${dbUrl}${path}.json`, {
      method: options.method || "GET",
      headers: options.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store"
    });

    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        if (errJson && errJson.error) msg = errJson.error;
      } catch (e) {}
      throw new Error(msg);
    }

    if (options.method === "DELETE") return true;
    return res.json();
  },

  async syncAll({ announceNew = true } = {}) {
    if (!this.isConfigured()) return false;
    try {
      const data = await this.request("/sync");
      this.syncCache = {
        notes: (data && data.notes) || {},
        problems: (data && data.problems) || {},
        notifications: (data && data.notifications) || {}
      };
      this.isConnected = true;
      this.lastError = null;
      this.applyTreeFromSync(this.syncCache, { announceNew });
      this.updateStatusUI();
      return true;
    } catch (err) {
      console.warn("Cloud sync error:", err);
      this.isConnected = false;
      this.lastError = err.message;
      this.updateStatusUI();
      return false;
    }
  },

  startRealtime() {
    this.stopRealtime();
    const dbUrl = this.getDbUrl();
    if (!dbUrl) return;

    if (typeof EventSource !== "undefined") {
      try {
        const es = new EventSource(`${dbUrl}/sync.json`);
        this.eventSource = es;

        es.addEventListener("put", (event) => {
          try {
            const payload = JSON.parse(event.data);
            this.applyStreamEvent("put", payload.path, payload.data);
            this.isConnected = true;
            this.lastError = null;
            this.updateStatusUI();
          } catch (e) {}
        });

        es.addEventListener("patch", (event) => {
          try {
            const payload = JSON.parse(event.data);
            this.applyStreamEvent("patch", payload.path, payload.data);
            this.isConnected = true;
            this.lastError = null;
            this.updateStatusUI();
          } catch (e) {}
        });

        es.onerror = () => {
          this.isConnected = false;
          this.updateStatusUI();
        };
      } catch (e) {
        console.warn("EventSource fallback to polling:", e);
      }
    }

    // Reliable fallback poll (catches mobile background wakeups or dropped SSE)
    this.pollTimer = setInterval(() => {
      if (this.isConfigured()) {
        this.syncAll({ announceNew: true });
      }
    }, 8000);
  },

  stopRealtime() {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  },

  applyStreamEvent(type, path, data) {
    const cleanPath = (path || "/").replace(/^\/+|\/+$/g, "");
    const parts = cleanPath ? cleanPath.split("/") : [];

    if (parts.length === 0) {
      if (type === "put") {
        this.syncCache = {
          notes: (data && data.notes) || {},
          problems: (data && data.problems) || {},
          notifications: (data && data.notifications) || {}
        };
      } else if (type === "patch" && data && typeof data === "object") {
        Object.keys(data).forEach((k) => {
          this.setNestedValue(this.syncCache, k.split("/"), data[k]);
        });
      }
    } else if (type === "put") {
      this.setNestedValue(this.syncCache, parts, data);
    } else if (type === "patch" && data && typeof data === "object") {
      Object.keys(data).forEach((k) => {
        this.setNestedValue(this.syncCache, parts.concat(k.split("/")), data[k]);
      });
    }

    this.applyTreeFromSync(this.syncCache, { announceNew: true });
  },

  setNestedValue(root, parts, value) {
    let curr = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const key = parts[i];
      if (!curr[key] || typeof curr[key] !== "object") {
        curr[key] = {};
      }
      curr = curr[key];
    }
    const lastKey = parts[parts.length - 1];
    if (value === null || value === undefined) {
      delete curr[lastKey];
    } else {
      curr[lastKey] = value;
    }
  },

  mapToSortedArray(mapObj) {
    if (!mapObj || typeof mapObj !== "object") return [];
    return Object.values(mapObj)
      .filter((item) => item && typeof item === "object" && item.id)
      .sort((a, b) => {
        const ta = Number(a.createdAt) || 0;
        const tb = Number(b.createdAt) || 0;
        if (tb !== ta) return tb - ta;
        return String(b.id).localeCompare(String(a.id));
      });
  },

  applyTreeFromSync(syncTree, { announceNew = true } = {}) {
    const mergedNotesMap = { ...(syncTree.notes || {}), ...this.pendingLocalNotes };
    const notes = this.mapToSortedArray(mergedNotesMap).map((n) => {
      const copy = { ...n };
      delete copy.pdfData; // Keep localStorage lightweight
      return copy;
    });
    const problems = this.mapToSortedArray(syncTree.problems);
    const notifications = this.mapToSortedArray(syncTree.notifications);

    TechDadaData.AppStorage.set("notes", notes);
    TechDadaData.AppStorage.set("problems", problems);
    TechDadaData.AppStorage.set("notifications", notifications);

    if (announceNew && window.NotificationsModule) {
      this.announceUnseenNotifications(notifications);
    }

    this.refreshAllViews();
  },

  announceUnseenNotifications(notifications) {
    const newForMe = notifications.filter(
      (n) =>
        !n.read &&
        !this.toastedNotifIds.has(n.id) &&
        NotificationsModule.isNotificationForCurrentSession(n)
    );

    if (newForMe.length > 0) {
      newForMe.forEach((n) => this.toastedNotifIds.add(n.id));
      NotificationsModule.playNotificationSound();
      const latest = newForMe[0];
      NotificationsModule.showToast(`${latest.title}: ${latest.message}`, "info");
    }
  },

  onRoleChanged() {
    const notifications = TechDadaData.AppStorage.get("notifications", []);
    this.announceUnseenNotifications(notifications);
    this.refreshAllViews();
  },

  refreshAllViews() {
    if (window.NotesModule) {
      NotesModule.renderStandards();
      if (NotesModule.currentStandard && NotesModule.currentMedium) {
        NotesModule.renderSubjectFilterPills();
        NotesModule.renderNotesList();
      }
      if (typeof NotesModule.renderAdminNotesList === "function") {
        NotesModule.renderAdminNotesList();
      }
    }
    if (window.ProblemsModule) {
      ProblemsModule.renderAdminProblemsList();
      ProblemsModule.renderMyProblemsList();
    }
    if (window.NotificationsModule) {
      NotificationsModule.updateBadgeCounts();
      const drawer = document.getElementById("notificationsDrawer");
      if (drawer && !drawer.classList.contains("translate-x-full")) {
        NotificationsModule.renderNotificationsList();
      }
    }
    if (window.AppState) {
      AppState.renderAdminOverview();
    }
  },

  // ================= WRITE OPERATIONS =================

  async saveProblem(problem) {
    if (!this.isConfigured()) return false;
    this.syncCache.problems[problem.id] = problem;
    await this.request(`/sync/problems/${encodeURIComponent(problem.id)}`, {
      method: "PUT",
      body: problem
    });
    return true;
  },

  async updateProblem(problemId, patchData) {
    if (!this.isConfigured()) return false;
    if (this.syncCache.problems[problemId]) {
      Object.assign(this.syncCache.problems[problemId], patchData);
    }
    await this.request(`/sync/problems/${encodeURIComponent(problemId)}`, {
      method: "PATCH",
      body: patchData
    });
    return true;
  },

  async saveNotification(notif) {
    if (!this.isConfigured()) return false;
    this.toastedNotifIds.add(notif.id);
    this.syncCache.notifications[notif.id] = notif;
    await this.request(`/sync/notifications/${encodeURIComponent(notif.id)}`, {
      method: "PUT",
      body: notif
    });
    return true;
  },

  async markNotificationRead(notifId) {
    if (!this.isConfigured()) return false;
    if (this.syncCache.notifications[notifId]) {
      this.syncCache.notifications[notifId].read = true;
    }
    await this.request(`/sync/notifications/${encodeURIComponent(notifId)}`, {
      method: "PATCH",
      body: { read: true }
    });
    return true;
  },

  async markAllNotificationsRead(notifIds) {
    if (!this.isConfigured() || !notifIds || notifIds.length === 0) return false;
    const patch = {};
    notifIds.forEach((id) => {
      patch[`${id}/read`] = true;
      if (this.syncCache.notifications[id]) {
        this.syncCache.notifications[id].read = true;
      }
    });
    await this.request("/sync/notifications", {
      method: "PATCH",
      body: patch
    });
    return true;
  },

  async saveNote(noteMeta, pdfDataUrl, onProgress = null) {
    if (!this.isConfigured()) return false;
    this.pendingLocalNotes[noteMeta.id] = noteMeta;

    try {
      if (pdfDataUrl) {
        const CHUNK_SIZE = 512 * 1024; // 512 KB chunks keep every PUT well below Firebase RTDB ~10MB limit
        if (pdfDataUrl.length <= 1024 * 1024) {
          if (onProgress) onProgress(30);
          await this.request(`/pdf_files/${encodeURIComponent(noteMeta.id)}`, {
            method: "PUT",
            body: {
              fileName: noteMeta.pdfName || "study_notes.pdf",
              dataUrl: pdfDataUrl,
              updatedAt: Date.now()
            }
          });
          if (onProgress) onProgress(85);
        } else {
          // Clear any previous chunks before uploading new version
          try {
            await this.request(`/pdf_files/${encodeURIComponent(noteMeta.id)}`, { method: "DELETE" });
          } catch (e) {}

          const totalChunks = Math.ceil(pdfDataUrl.length / CHUNK_SIZE);
          for (let i = 0; i < totalChunks; i++) {
            const slice = pdfDataUrl.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
            await this.request(`/pdf_files/${encodeURIComponent(noteMeta.id)}/chunks/${i}`, {
              method: "PUT",
              body: slice
            });
            if (onProgress) {
              onProgress(Math.round(((i + 1) / totalChunks) * 85));
            }
          }

          await this.request(`/pdf_files/${encodeURIComponent(noteMeta.id)}/meta`, {
            method: "PUT",
            body: {
              fileName: noteMeta.pdfName || "study_notes.pdf",
              totalChunks: totalChunks,
              totalLength: pdfDataUrl.length,
              updatedAt: Date.now()
            }
          });
        }
      }

      this.syncCache.notes[noteMeta.id] = noteMeta;
      await this.request(`/sync/notes/${encodeURIComponent(noteMeta.id)}`, {
        method: "PUT",
        body: noteMeta
      });
      if (onProgress) onProgress(100);
      return true;
    } finally {
      delete this.pendingLocalNotes[noteMeta.id];
    }
  },

  async incrementNoteDownloads(noteId, newCount) {
    if (!this.isConfigured()) return false;
    if (this.syncCache.notes[noteId]) {
      this.syncCache.notes[noteId].downloads = newCount;
    }
    try {
      await this.request(`/sync/notes/${encodeURIComponent(noteId)}`, {
        method: "PATCH",
        body: { downloads: newCount }
      });
    } catch (e) {}
    return true;
  },

  async deleteNote(noteId) {
    if (!this.isConfigured()) return false;
    delete this.pendingLocalNotes[noteId];
    delete this.syncCache.notes[noteId];
    await Promise.all([
      this.request(`/sync/notes/${encodeURIComponent(noteId)}`, { method: "DELETE" }),
      this.request(`/pdf_files/${encodeURIComponent(noteId)}`, { method: "DELETE" })
    ]);
    return true;
  },

  async fetchPDF(noteId) {
    if (!this.isConfigured()) return null;
    try {
      const res = await this.request(`/pdf_files/${encodeURIComponent(noteId)}`);
      if (!res) return null;

      if (res.dataUrl) {
        return res;
      }

      if (res.meta && res.chunks) {
        const total = Number(res.meta.totalChunks) || 0;
        let combined = "";
        for (let i = 0; i < total; i++) {
          const chunk = res.chunks[i];
          if (typeof chunk === "string") {
            combined += chunk;
          }
        }
        if (combined) {
          return {
            fileName: res.meta.fileName || "study_notes.pdf",
            dataUrl: combined
          };
        }
      }
    } catch (e) {
      console.warn("Cloud PDF fetch failed:", e);
    }
    return null;
  },

  async resetCloudData() {
    if (!this.isConfigured()) return false;
    this.syncCache = { notes: {}, problems: {}, notifications: {} };
    await Promise.all([
      this.request("/sync", { method: "DELETE" }),
      this.request("/pdf_files", { method: "DELETE" })
    ]);
    return true;
  },

  buildAdminDeepLink(problemId) {
    const cfg = (window.TechDadaData && window.TechDadaData.CLOUD_CONFIG) || {};
    const baseUrl = window.location.protocol.startsWith("http")
      ? `${window.location.origin}${window.location.pathname}`
      : (cfg.publicSiteUrl || "https://yyss112009.github.io/techdada/");
    return `${baseUrl}?adminProblem=${encodeURIComponent(problemId)}`;
  },

  async sendAdminEmailNotification(problem) {
    const cfg = (window.TechDadaData && window.TechDadaData.CLOUD_CONFIG) || {};
    const adminEmail = cfg.adminEmail || "yogeshchitte1109@gmail.com";
    const directLink = this.buildAdminDeepLink(problem.id);

    const res = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(adminEmail)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        _subject: `Tech Dada: New Problem from ${problem.studentName} (${problem.standard})`,
        _template: "table",
        _captcha: "false",
        Student_Name: problem.studentName,
        Standard_Medium: problem.standard,
        Problem_Message: problem.message,
        Attached_Image: problem.image ? "Yes (view in Tech Dada Admin Panel)" : "No",
        Submitted_At: problem.timestamp,
        Open_In_Tech_Dada: directLink
      })
    });

    if (!res.ok) {
      throw new Error(`Email service HTTP ${res.status}`);
    }
    return res.json();
  },

  // ================= ADMIN SETUP UI HELPERS =================

  async testAndSaveUrl() {
    const input = document.getElementById("cloudSyncUrlInput");
    const raw = input ? input.value : "";
    const normalized = this.normalizeUrl(raw);

    if (!normalized) {
      NotificationsModule.showToast(
        "Enter a valid Firebase Realtime Database URL (https://...-rtdb.firebaseio.com or .firebasedatabase.app).",
        "error"
      );
      return;
    }

    try {
      const testRes = await fetch(`${normalized}/sync.json`, { cache: "no-store" });
      if (!testRes.ok) {
        throw new Error(`HTTP ${testRes.status} — Make sure Firebase RTDB Rules allow read/write.`);
      }
      const existingCloud = await testRes.json();
      localStorage.setItem(this.storageKey, normalized);

      if (!existingCloud) {
        const localNotes = TechDadaData.AppStorage.get("notes", []);
        const localProblems = TechDadaData.AppStorage.get("problems", []);
        const localNotifs = TechDadaData.AppStorage.get("notifications", []);

        for (const note of localNotes) {
          let pdfDataUrl = null;
          if (window.AppDB) {
            const stored = await AppDB.getPDFFile(note.id);
            if (stored && stored.dataUrl) pdfDataUrl = stored.dataUrl;
          }
          await this.saveNote(note, pdfDataUrl);
        }
        for (const prob of localProblems) {
          await this.saveProblem(prob);
        }
        for (const notif of localNotifs) {
          await this.saveNotification(notif);
        }
      }

      await this.syncAll({ announceNew: false });
      this.startRealtime();
      this.updateStatusUI();
      NotificationsModule.showToast("Cloud Sync connected! All devices using this DB will now sync live. ☁️✅", "success");
    } catch (err) {
      NotificationsModule.showToast(`Connection failed: ${err.message}`, "error");
    }
  },

  disconnect() {
    this.stopRealtime();
    localStorage.removeItem(this.storageKey);
    this.isConnected = false;
    this.lastError = null;
    this.updateStatusUI();
    NotificationsModule.showToast("Cloud Sync disconnected from this browser.", "info");
  },

  copyShareLink() {
    const dbUrl = this.getDbUrl();
    if (!dbUrl) {
      NotificationsModule.showToast("Connect a Firebase Database URL first.", "error");
      return;
    }
    const base = window.location.origin + window.location.pathname;
    const shareUrl = `${base}?db=${encodeURIComponent(dbUrl)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(shareUrl).then(() => {
        NotificationsModule.showToast("Shareable Sync Link copied! Open it on any device. 🔗", "success");
      });
    } else {
      prompt("Copy this link to open on other devices:", shareUrl);
    }
  },

  updateStatusUI() {
    const badge = document.getElementById("cloudSyncStatusBadge");
    const input = document.getElementById("cloudSyncUrlInput");
    const shareBtn = document.getElementById("cloudSyncCopyLinkBtn");
    const disconnectBtn = document.getElementById("cloudSyncDisconnectBtn");
    const hintEl = document.getElementById("cloudSyncErrorHint");
    const dbUrl = this.getDbUrl();

    if (input && dbUrl && document.activeElement !== input) {
      input.value = dbUrl;
    }

    if (badge) {
      if (dbUrl && this.isConnected) {
        badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200";
        badge.textContent = "● Live Cloud Sync Connected";
      } else if (dbUrl && this.lastError) {
        badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-200";
        badge.textContent = "● Connection Error";
      } else if (dbUrl) {
        badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-200";
        badge.textContent = "● Connecting...";
      } else {
        badge.className = "px-3 py-1 rounded-full text-xs font-bold bg-slate-200 text-slate-700";
        badge.textContent = "○ Local Device Only (Not Connected)";
      }
    }

    if (hintEl) {
      if (this.lastError) {
        hintEl.textContent = `Sync error: ${this.lastError}`;
        hintEl.classList.remove("hidden");
      } else {
        hintEl.classList.add("hidden");
      }
    }

    if (shareBtn) shareBtn.classList.toggle("hidden", !dbUrl);
    if (disconnectBtn) {
      const hardcoded = !!(
        window.TechDadaData &&
        window.TechDadaData.CLOUD_CONFIG &&
        this.normalizeUrl(window.TechDadaData.CLOUD_CONFIG.firebaseDbUrl)
      );
      disconnectBtn.classList.toggle("hidden", !dbUrl || hardcoded);
    }
  }
};

window.CloudSyncModule = CloudSyncModule;
