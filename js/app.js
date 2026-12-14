/**
 * Tech Dada - Main App Controller & State Manager (English Edition)
 * Connects User & Admin Roles, Routing, Modals, and Sub-Modules
 */

const AppState = {
  isAdminMode: false,
  currentView: "home",
  pendingAdminProblemId: null,
  highlightedProblemId: null,

  getClientId() {
    const key = "techdada_client_id";
    let id = localStorage.getItem(key);
    if (!id) {
      const rand =
        window.crypto && window.crypto.randomUUID
          ? window.crypto.randomUUID()
          : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      id = `user_${rand}`;
      try {
        localStorage.setItem(key, id);
      } catch (e) {}
    }
    return id;
  },

  async init() {
    // 0. Auto-upgrade cache check (v3.4 Fresh Project)
    const currentVersion = "3.4";
    const isFreshUpgrade = localStorage.getItem("techdada_app_v") !== currentVersion;
    if (isFreshUpgrade) {
      TechDadaData.AppStorage.reset();
      localStorage.removeItem("techdada_ai_history");
      localStorage.setItem("techdada_app_v", currentVersion);
    } else {
      TechDadaData.AppStorage.init();
    }

    // Initialize IndexedDB for real PDF storage
    try {
      if (window.AppDB) {
        await AppDB.init();
        if (isFreshUpgrade) {
          await AppDB.clearAllPDFs();
        }
      }
    } catch (e) {
      console.warn("AppDB init warning:", e);
    }

    this.getClientId();

    NotesModule.init();
    ProblemsModule.init();
    NotificationsModule.init();
    AIChatModule.init();

    if (window.CloudSyncModule) {
      await CloudSyncModule.init();
    }

    try {
      const params = new URLSearchParams(window.location.search);
      const adminProblemId = params.get("adminProblem");
      if (adminProblemId) {
        this.pendingAdminProblemId = adminProblemId;
      }
    } catch (e) {}

    this.setupNavigation();
    this.updateRoleUI();
    this.renderAdminOverview();

    if (this.pendingAdminProblemId) {
      if (this.isAdminMode) {
        this.openPendingAdminProblem();
      } else {
        this.openRoleSwitcherModal(true);
      }
    }

    if (window.lucide) {
      lucide.createIcons();
    }
  },

  // 1. Role Switching (Student vs Admin)
  openRoleSwitcherModal(fromEmailLink = false) {
    const modal = document.getElementById("roleSwitcherModal");
    const pinInput = document.getElementById("adminPinInput");
    const pinError = document.getElementById("adminPinError");
    const deepLinkNotice = document.getElementById("adminDeepLinkNotice");

    if (pinInput) pinInput.value = "";
    if (pinError) pinError.classList.add("hidden");
    if (deepLinkNotice) {
      deepLinkNotice.classList.toggle("hidden", !(fromEmailLink || this.pendingAdminProblemId));
    }

    if (modal) {
      modal.classList.remove("hidden");
      modal.classList.add("flex");
      if (pinInput && (fromEmailLink || this.pendingAdminProblemId)) {
        setTimeout(() => pinInput.focus(), 120);
      }
    }
  },

  closeRoleSwitcherModal() {
    const modal = document.getElementById("roleSwitcherModal");
    if (modal) {
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    }
  },

  switchToUserMode() {
    this.isAdminMode = false;
    this.closeRoleSwitcherModal();
    this.updateRoleUI();
    this.switchView("home");
    NotificationsModule.updateBadgeCounts();
    NotificationsModule.showToast("Student Mode activated! 🎓", "info");

    if (NotesModule.currentStandard && NotesModule.currentMedium) {
      NotesModule.renderNotesHeader();
      NotesModule.renderNotesList();
    }
    if (window.CloudSyncModule) {
      CloudSyncModule.onRoleChanged();
    }
  },

  async switchToAdminMode() {
    const pinInput = document.getElementById("adminPinInput");
    const pinError = document.getElementById("adminPinError");
    const pin = pinInput ? pinInput.value.trim() : "";

    if (pin === "ssyy1109") {
      this.isAdminMode = true;
      this.closeRoleSwitcherModal();
      this.updateRoleUI();
      NotificationsModule.updateBadgeCounts();
      NotificationsModule.showToast("Welcome Tech Dada! Admin Mode enabled. 👑", "success");

      if (NotesModule.currentStandard && NotesModule.currentMedium) {
        NotesModule.renderNotesHeader();
        NotesModule.renderNotesList();
      }
      this.renderAdminOverview();
      if (window.CloudSyncModule && CloudSyncModule.isConfigured()) {
        await CloudSyncModule.syncAll({ announceNew: false });
        CloudSyncModule.onRoleChanged();
      }
      if (this.pendingAdminProblemId) {
        this.openPendingAdminProblem();
      }
    } else {
      if (pinError) {
        pinError.classList.remove("hidden");
        pinError.innerText = "Incorrect PIN! Please try again.";
      }
    }
  },

  openPendingAdminProblem() {
    const targetProblemId = this.pendingAdminProblemId;
    if (!targetProblemId) return;

    this.highlightedProblemId = targetProblemId;
    this.pendingAdminProblemId = null;

    this.switchView("admin-panel");
    ProblemsModule.renderAdminProblemsList(targetProblemId);
    NotificationsModule.openDrawer();

    // Scroll to the target problem card in the Admin Problems Inbox
    setTimeout(() => {
      const card = document.querySelector(`[data-problem-id="${CSS.escape(targetProblemId)}"]`);
      if (card) {
        card.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 250);

    // Clean ?adminProblem= from the address bar without reloading
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("adminProblem")) {
        url.searchParams.delete("adminProblem");
        window.history.replaceState({}, "", url.toString());
      }
    } catch (e) {}
  },

  updateRoleUI() {
    const roleBadge = document.getElementById("currentRoleBadge");
    const roleText = document.getElementById("currentRoleText");
    const adminTabBtn = document.getElementById("navAdminTabBtn");
    const mobileAdminTabBtn = document.getElementById("mobileNavAdminTabBtn");

    if (this.isAdminMode) {
      if (roleBadge) {
        roleBadge.className = "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-sm ring-2 ring-amber-300/50";
      }
      if (roleText) roleText.innerText = "Admin (Tech Dada)";
      if (adminTabBtn) adminTabBtn.classList.remove("hidden");
      if (mobileAdminTabBtn) mobileAdminTabBtn.classList.remove("hidden");
    } else {
      if (roleBadge) {
        roleBadge.className = "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer border border-slate-200";
      }
      if (roleText) roleText.innerText = "Student Mode";
      if (adminTabBtn) adminTabBtn.classList.add("hidden");
      if (mobileAdminTabBtn) mobileAdminTabBtn.classList.add("hidden");
    }

    if (window.lucide) {
      lucide.createIcons();
    }
  },

  // 2. Navigation View Switcher
  switchView(viewName) {
    this.currentView = viewName;

    const views = {
      "home": document.getElementById("mainHomeView"),
      "admin-panel": document.getElementById("adminDashboardView")
    };

    Object.values(views).forEach(v => {
      if (v) v.classList.add("hidden");
    });

    if (views[viewName]) {
      views[viewName].classList.remove("hidden");
    } else if (views["home"]) {
      views["home"].classList.remove("hidden");
    }

    window.scrollTo({ top: 0, behavior: "smooth" });

    this.updateActiveNavLinks(viewName);

    if (viewName === "admin-panel") {
      this.renderAdminOverview();
      ProblemsModule.renderAdminProblemsList();
      NotesModule.renderAdminNotesList();
      if (window.CloudSyncModule) {
        CloudSyncModule.updateStatusUI();
      }
    }

    if (window.lucide) lucide.createIcons();
  },

  updateActiveNavLinks(viewName) {
    const navLinks = document.querySelectorAll("[data-nav-view]");
    navLinks.forEach(link => {
      const target = link.getAttribute("data-nav-view");
      if (target === viewName) {
        link.classList.add("text-indigo-600", "font-bold");
        link.classList.remove("text-slate-600");
      } else {
        link.classList.remove("text-indigo-600", "font-bold");
        link.classList.add("text-slate-600");
      }
    });
  },

  // 3. Admin Overview Dashboard Stats
  renderAdminOverview() {
    const allNotes = TechDadaData.AppStorage.get("notes", TechDadaData.INITIAL_NOTES);
    const allProblems = TechDadaData.AppStorage.get("problems", TechDadaData.INITIAL_PROBLEMS);

    const totalNotesEl = document.getElementById("adminStatTotalNotes");
    const totalDownloadsEl = document.getElementById("adminStatTotalDownloads");
    const pendingProblemsEl = document.getElementById("adminStatPendingProblems");

    const totalDownloads = allNotes.reduce((acc, n) => acc + (n.downloads || 0), 0);
    const pendingCount = allProblems.filter(p => p.status === "pending").length;

    if (totalNotesEl) totalNotesEl.innerText = allNotes.length;
    if (totalDownloadsEl) totalDownloadsEl.innerText = totalDownloads.toLocaleString();
    if (pendingProblemsEl) pendingProblemsEl.innerText = pendingCount;
  },

  switchToAdminTab(tabName) {
    this.switchView("admin-panel");
    const problemSection = document.getElementById("adminProblemsSectionWrapper");
    if (problemSection && tabName === "problems") {
      problemSection.scrollIntoView({ behavior: "smooth" });
    }
  },

  // 4. Reset All Project Data
  async resetAllData() {
    if (confirm("Reset all project data? This will clear all uploaded notes, questions, and notifications.")) {
      TechDadaData.AppStorage.reset();
      if (window.AppDB) {
        try {
          await AppDB.clearAllPDFs();
        } catch (e) {}
      }
      if (window.CloudSyncModule) {
        try {
          await CloudSyncModule.resetCloudData();
        } catch (e) {}
      }
      NotesModule.renderStandards();
      NotesModule.renderAdminNotesList();
      ProblemsModule.renderAdminProblemsList();
      ProblemsModule.renderMyProblemsList();
      NotificationsModule.updateBadgeCounts();
      this.renderAdminOverview();
      NotificationsModule.showToast("All project data has been reset! 🔄", "info");
      this.switchView("home");
    }
  },

  setupNavigation() {
    const mobileMenuBtn = document.getElementById("mobileMenuBtn");
    const mobileNav = document.getElementById("mobileNavDrawer");
    const mobileOverlay = document.getElementById("mobileNavOverlay");

    if (mobileMenuBtn && mobileNav) {
      mobileMenuBtn.addEventListener("click", () => {
        mobileNav.classList.remove("-translate-x-full");
        if (mobileOverlay) mobileOverlay.classList.remove("hidden");
      });
    }

    if (mobileOverlay && mobileNav) {
      mobileOverlay.addEventListener("click", () => {
        mobileNav.classList.add("-translate-x-full");
        mobileOverlay.classList.add("hidden");
      });
    }

    const adminPinInput = document.getElementById("adminPinInput");
    if (adminPinInput) {
      adminPinInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          this.switchToAdminMode();
        }
      });
    }
  }
};

window.AppState = AppState;

document.addEventListener("DOMContentLoaded", () => {
  AppState.init();
});
