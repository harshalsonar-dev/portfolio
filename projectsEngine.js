/* ==========================================================================
   HARSHAL M. SONAR - MODULAR VANILLA JS PROJECTS ENGINE (ES6+)
   ========================================================================== */

(function () {
    "use strict";

    const STORAGE_VIEW_KEY = "harshal_portfolio_projects_view";
    const DATA_URL = "data/projects.json";

    const state = {
        projects: [],
        activeFilter: "all",
        viewMode: "grid",
        lastTriggerEl: null,
        closeTimer: null,
        imageObserver: null,
        listenersBound: false
    };

    function isSafeHttpUrl(url) {
        if (typeof url !== "string" || !url.trim()) return false;
        return /^https?:\/\//i.test(url.trim());
    }

    function getSavedViewMode() {
        try {
            const saved = window.localStorage ? window.localStorage.getItem(STORAGE_VIEW_KEY) : null;
            return saved === "list" ? "list" : "grid";
        } catch (err) {
            return "grid";
        }
    }

    function saveViewMode(mode) {
        try {
            if (window.localStorage) {
                window.localStorage.setItem(STORAGE_VIEW_KEY, mode);
            }
        } catch (err) {
            // Ignore storage quota / privacy mode errors
        }
    }

    function createIcon(iconClass) {
        const icon = document.createElement("i");
        icon.className = iconClass;
        icon.setAttribute("aria-hidden", "true");
        return icon;
    }

    function matchesFilter(project, filterValue) {
        if (!filterValue || filterValue === "all") return true;
        if (project.category === filterValue) return true;
        if (Array.isArray(project.filterTags) && project.filterTags.includes(filterValue)) {
            return true;
        }
        if (Array.isArray(project.techStack) && project.techStack.includes(filterValue)) {
            return true;
        }
        return false;
    }

    function createSvgFallback(project) {
        const wrap = document.createElement("div");
        wrap.className = "project-media-fallback";

        const svgNS = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(svgNS, "svg");
        svg.setAttribute("viewBox", "0 0 64 64");
        svg.setAttribute("aria-hidden", "true");

        const rect = document.createElementNS(svgNS, "rect");
        rect.setAttribute("x", "6");
        rect.setAttribute("y", "10");
        rect.setAttribute("width", "52");
        rect.setAttribute("height", "44");
        rect.setAttribute("rx", "10");
        rect.setAttribute("fill", "rgba(56, 189, 248, 0.08)");
        rect.setAttribute("stroke", "#38bdf8");
        rect.setAttribute("stroke-width", "2");

        const line1 = document.createElementNS(svgNS, "path");
        line1.setAttribute("d", "M22 26 L16 32 L22 38 M42 26 L48 32 L42 38 M35 23 L29 41");
        line1.setAttribute("fill", "none");
        line1.setAttribute("stroke", "#818cf8");
        line1.setAttribute("stroke-width", "2.5");
        line1.setAttribute("stroke-linecap", "round");
        line1.setAttribute("stroke-linejoin", "round");

        svg.appendChild(rect);
        svg.appendChild(line1);

        const label = document.createElement("span");
        label.className = "project-media-fallback-label";
        label.textContent = `${project.badge || project.category} • ${project.number || "ARCHITECTURE"}`;

        wrap.appendChild(svg);
        wrap.appendChild(label);
        return wrap;
    }

    function createMediaElement(project, isModal) {
        const container = document.createElement("div");
        container.className = isModal ? "project-media modal-media" : "project-media";

        const fallback = createSvgFallback(project);
        container.appendChild(fallback);

        const imageSrc = typeof project.image === "string" ? project.image.trim() : "";
        if (imageSrc) {
            const img = document.createElement("img");
            img.className = "project-media-img";
            img.alt = `${project.title} architecture preview`;
            img.setAttribute("loading", "lazy");
            img.setAttribute("decoding", "async");

            img.addEventListener("load", function () {
                img.classList.add("is-loaded");
                fallback.style.display = "none";
            });
            img.addEventListener("error", function () {
                img.remove();
                fallback.style.display = "flex";
            });

            if (isModal || typeof IntersectionObserver !== "function") {
                img.src = imageSrc;
            } else {
                img.setAttribute("data-src", imageSrc);
            }
            container.appendChild(img);
        }

        return container;
    }

    function observeLazyImages(rootEl) {
        if (!rootEl) return;
        if (state.imageObserver) {
            state.imageObserver.disconnect();
            state.imageObserver = null;
        }
        const lazyImgs = rootEl.querySelectorAll("img[data-src]");
        if (!lazyImgs.length) return;

        if (typeof IntersectionObserver !== "function") {
            lazyImgs.forEach(function (img) {
                img.src = img.getAttribute("data-src");
                img.removeAttribute("data-src");
            });
            return;
        }

        state.imageObserver = new IntersectionObserver(function (entries, obs) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) return;
                const img = entry.target;
                const src = img.getAttribute("data-src");
                if (src) {
                    img.src = src;
                    img.removeAttribute("data-src");
                }
                obs.unobserve(img);
            });
        }, { rootMargin: "120px 0px" });

        lazyImgs.forEach(function (img) {
            state.imageObserver.observe(img);
        });
    }

    function buildProjectCard(project) {
        const card = document.createElement("article");
        card.className = "project-card project-item";
        card.setAttribute("data-project-id", project.id);
        card.setAttribute("data-category", project.category || "");
        card.setAttribute("tabindex", "0");
        card.setAttribute("aria-label", `${project.title} — click to inspect architecture`);

        // Main / Meta block (used in both Grid & List layouts)
        const mainWrap = document.createElement("div");
        mainWrap.className = "project-list-main";

        const headerRow = document.createElement("div");
        headerRow.className = "project-header-row";

        const badge = document.createElement("span");
        badge.className = "project-tag-badge";
        badge.textContent = project.badge || project.category;

        const number = document.createElement("span");
        number.className = "project-number";
        number.textContent = project.number || "";

        headerRow.appendChild(badge);
        headerRow.appendChild(number);

        const title = document.createElement("h3");
        title.className = "project-title";
        title.textContent = project.title;

        const subtitle = document.createElement("div");
        subtitle.className = "project-client-type";
        subtitle.textContent = project.subtitle || project.category;

        mainWrap.appendChild(headerRow);
        mainWrap.appendChild(title);
        mainWrap.appendChild(subtitle);
        card.appendChild(createMediaElement(project, false));
        card.appendChild(mainWrap);

        // Compact summary shown in List View
        const listSummary = document.createElement("p");
        listSummary.className = "project-list-summary";
        listSummary.textContent = project.impact || project.solution || "";
        card.appendChild(listSummary);

        // Detailed bullets shown in Grid View
        const bulletsList = document.createElement("ul");
        bulletsList.className = "project-bullets";
        const bulletIcons = [
            "bi bi-shield-check",
            "bi bi-database-check",
            "bi bi-layers-fill",
            "bi bi-lightning-charge-fill"
        ];
        const highlights = Array.isArray(project.architectureHighlights) ? project.architectureHighlights : [];
        highlights.forEach(function (text, idx) {
            const li = document.createElement("li");
            li.appendChild(createIcon(bulletIcons[idx % bulletIcons.length]));
            const span = document.createElement("span");
            span.textContent = text;
            li.appendChild(span);
            bulletsList.appendChild(li);
        });
        card.appendChild(bulletsList);

        // Tech stack badges
        const techRow = document.createElement("div");
        techRow.className = "tech-stack-row";
        const techStack = Array.isArray(project.techStack) ? project.techStack : [];
        techStack.forEach(function (tech) {
            const tag = document.createElement("span");
            tag.className = "tech-tag";
            tag.textContent = tech;
            techRow.appendChild(tag);
        });
        card.appendChild(techRow);

        // Action buttons
        const actionsRow = document.createElement("div");
        actionsRow.className = "project-actions";

        const archBtn = document.createElement("button");
        archBtn.type = "button";
        archBtn.className = "btn-project-link";
        archBtn.setAttribute("data-action", "open-architecture");
        archBtn.setAttribute("data-project-id", project.id);
        archBtn.appendChild(createIcon("bi bi-diagram-3-fill"));
        archBtn.appendChild(document.createTextNode(" View Architecture"));
        actionsRow.appendChild(archBtn);

        if (isSafeHttpUrl(project.githubUrl)) {
            const ghLink = document.createElement("a");
            ghLink.href = project.githubUrl.trim();
            ghLink.target = "_blank";
            ghLink.rel = "noopener noreferrer";
            ghLink.className = "btn-project-link";
            ghLink.appendChild(createIcon("bi bi-github"));
            ghLink.appendChild(document.createTextNode(" Repository"));
            actionsRow.appendChild(ghLink);
        }

        if (isSafeHttpUrl(project.liveUrl)) {
            const liveLink = document.createElement("a");
            liveLink.href = project.liveUrl.trim();
            liveLink.target = "_blank";
            liveLink.rel = "noopener noreferrer";
            liveLink.className = "btn-project-link";
            liveLink.appendChild(createIcon("bi bi-box-arrow-up-right"));
            liveLink.appendChild(document.createTextNode(" Live Demo"));
            actionsRow.appendChild(liveLink);
        } else {
            const inquireLink = document.createElement("a");
            inquireLink.href = "#contact";
            inquireLink.className = "btn-project-link";
            inquireLink.appendChild(createIcon("bi bi-chat-text"));
            inquireLink.appendChild(document.createTextNode(" Request Demo"));
            actionsRow.appendChild(inquireLink);
        }

        card.appendChild(actionsRow);
        return card;
    }

    function applyViewMode(container, toolbar, mode) {
        state.viewMode = mode === "list" ? "list" : "grid";
        if (container) {
            container.setAttribute("data-view", state.viewMode);
            container.classList.remove("projects-grid", "projects-list");
            container.classList.add(state.viewMode === "list" ? "projects-list" : "projects-grid");
        }
        if (toolbar) {
            const toggleBtns = toolbar.querySelectorAll("[data-view-toggle]");
            toggleBtns.forEach(function (btn) {
                const isActive = btn.getAttribute("data-view-toggle") === state.viewMode;
                btn.classList.toggle("active", isActive);
                btn.setAttribute("aria-pressed", String(isActive));
            });
        }
    }

    function updateFilterButtons(toolbar, activeFilter) {
        if (!toolbar) return;
        const filterBtns = toolbar.querySelectorAll(".project-filter-btn");
        filterBtns.forEach(function (btn) {
            const isSelected = btn.getAttribute("data-filter") === activeFilter;
            btn.classList.toggle("active", isSelected);
            btn.setAttribute("aria-selected", String(isSelected));
        });
    }

    function renderProjects(container, countEl) {
        if (!container) return;

        const filtered = state.projects.filter(function (project) {
            return matchesFilter(project, state.activeFilter);
        });

        if (countEl) {
            countEl.textContent = `Showing ${filtered.length} of ${state.projects.length} projects`;
        }

        const fragment = document.createDocumentFragment();

        if (filtered.length === 0) {
            const empty = document.createElement("div");
            empty.className = "projects-empty-state";
            empty.textContent = "No projects match the selected category filter.";
            fragment.appendChild(empty);
        } else {
            filtered.forEach(function (project) {
                fragment.appendChild(buildProjectCard(project));
            });
        }

        container.replaceChildren(fragment);
        observeLazyImages(container);
    }

    function populateProjectModal(project) {
        const badgeEl = document.getElementById("modalProjectBadge");
        const numberEl = document.getElementById("modalProjectNumber");
        const titleEl = document.getElementById("modalProjectTitle");
        const subtitleEl = document.getElementById("modalProjectSubtitle");
        const mediaEl = document.getElementById("modalMediaContainer");
        const problemEl = document.getElementById("modalProblem");
        const solutionEl = document.getElementById("modalSolution");
        const highlightsEl = document.getElementById("modalHighlights");
        const impactEl = document.getElementById("modalImpact");
        const techEl = document.getElementById("modalTechStack");
        const actionsEl = document.getElementById("modalActions");

        if (badgeEl) badgeEl.textContent = project.badge || project.category || "";
        if (numberEl) numberEl.textContent = project.number || "";
        if (titleEl) titleEl.textContent = project.title || "";
        if (subtitleEl) subtitleEl.textContent = project.subtitle || project.category || "";
        if (mediaEl) {
            const builtMedia = createMediaElement(project, true);
            mediaEl.replaceChildren(...builtMedia.children);
        }
        if (problemEl) problemEl.textContent = project.problem || "";
        if (solutionEl) solutionEl.textContent = project.solution || "";
        if (impactEl) impactEl.textContent = project.impact || "";

        if (highlightsEl) {
            const hlFragment = document.createDocumentFragment();
            const highlights = Array.isArray(project.architectureHighlights) ? project.architectureHighlights : [];
            highlights.forEach(function (item) {
                const li = document.createElement("li");
                li.appendChild(createIcon("bi bi-check2-circle"));
                const span = document.createElement("span");
                span.textContent = item;
                li.appendChild(span);
                hlFragment.appendChild(li);
            });
            highlightsEl.replaceChildren(hlFragment);
        }

        if (techEl) {
            const techFragment = document.createDocumentFragment();
            const stack = Array.isArray(project.techStack) ? project.techStack : [];
            stack.forEach(function (tech) {
                const tag = document.createElement("span");
                tag.className = "tech-tag";
                tag.textContent = tech;
                techFragment.appendChild(tag);
            });
            techEl.replaceChildren(techFragment);
        }

        if (actionsEl) {
            const actionsFragment = document.createDocumentFragment();

            if (isSafeHttpUrl(project.githubUrl)) {
                const ghBtn = document.createElement("a");
                ghBtn.href = project.githubUrl.trim();
                ghBtn.target = "_blank";
                ghBtn.rel = "noopener noreferrer";
                ghBtn.className = "btn-primary-custom";
                ghBtn.appendChild(createIcon("bi bi-github"));
                ghBtn.appendChild(document.createTextNode(" View GitHub Repository"));
                actionsFragment.appendChild(ghBtn);
            }

            if (isSafeHttpUrl(project.liveUrl)) {
                const liveBtn = document.createElement("a");
                liveBtn.href = project.liveUrl.trim();
                liveBtn.target = "_blank";
                liveBtn.rel = "noopener noreferrer";
                liveBtn.className = "btn-secondary-custom";
                liveBtn.appendChild(createIcon("bi bi-box-arrow-up-right"));
                liveBtn.appendChild(document.createTextNode(" Launch Live Demo"));
                actionsFragment.appendChild(liveBtn);
            }

            const contactBtn = document.createElement("a");
            contactBtn.href = "#contact";
            contactBtn.className = "btn-secondary-custom";
            contactBtn.setAttribute("data-modal-dismiss", "true");
            contactBtn.appendChild(createIcon("bi bi-chat-text"));
            contactBtn.appendChild(document.createTextNode(" Discuss Similar Architecture"));
            actionsFragment.appendChild(contactBtn);

            actionsEl.replaceChildren(actionsFragment);
        }
    }

    function openProjectModal(project, triggerEl) {
        const modal = document.getElementById("projectModal");
        if (!modal || !project) return;

        if (state.closeTimer) {
            clearTimeout(state.closeTimer);
            state.closeTimer = null;
        }

        state.lastTriggerEl = triggerEl || document.activeElement;
        populateProjectModal(project);

        modal.classList.remove("is-closing", "is-open");
        if (typeof modal.showModal === "function") {
            if (!modal.open) {
                modal.showModal();
            }
        } else {
            modal.setAttribute("open", "");
        }

        document.body.style.overflow = "hidden";

        const activateOpenClass = function () {
            modal.classList.add("is-open");
        };
        if (typeof window.requestAnimationFrame === "function") {
            window.requestAnimationFrame(activateOpenClass);
        } else {
            activateOpenClass();
        }

        const closeBtn = document.getElementById("closeProjectModal");
        if (closeBtn && typeof closeBtn.focus === "function") {
            closeBtn.focus();
        }
    }

    function closeProjectModal(restoreFocus) {
        const shouldRestoreFocus = restoreFocus !== false;
        const modal = document.getElementById("projectModal");
        if (!modal || (!modal.open && !modal.hasAttribute("open"))) return;

        if (state.closeTimer) {
            clearTimeout(state.closeTimer);
        }

        modal.classList.remove("is-open");
        modal.classList.add("is-closing");

        const finalizeClose = function () {
            modal.classList.remove("is-closing");
            if (typeof modal.close === "function") {
                if (modal.open) modal.close();
            } else {
                modal.removeAttribute("open");
            }
            document.body.style.overflow = "";
            if (shouldRestoreFocus && state.lastTriggerEl && typeof state.lastTriggerEl.focus === "function") {
                state.lastTriggerEl.focus();
            }
            state.lastTriggerEl = null;
            state.closeTimer = null;
        };

        const prefersReduced = typeof window.matchMedia === "function" &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (prefersReduced) {
            finalizeClose();
        } else {
            state.closeTimer = setTimeout(finalizeClose, 220);
        }
    }

    function setupModalListeners() {
        const modal = document.getElementById("projectModal");
        const closeBtn = document.getElementById("closeProjectModal");
        if (!modal) return;

        document.addEventListener("portfolio:openProjectModal", function (e) {
            if (e && e.detail && e.detail.project) {
                openProjectModal(e.detail.project, e.detail.triggerEl);
            }
        });

        if (closeBtn) {
            closeBtn.addEventListener("click", function () {
                closeProjectModal(true);
            });
        }

        // Click outside panel (backdrop) dismisses modal
        modal.addEventListener("click", function (e) {
            if (e.target === modal) {
                closeProjectModal(true);
                return;
            }
            const dismissLink = e.target.closest ? e.target.closest('[data-modal-dismiss="true"]') : null;
            if (dismissLink) {
                // Navigating to #contact: do not pull focus back to card
                closeProjectModal(false);
            }
        });

        // Intercept native <dialog> Esc cancel so GPU close animation runs cleanly
        modal.addEventListener("cancel", function (e) {
            e.preventDefault();
            closeProjectModal(true);
        });

        // Fallback Escape handler when showModal() is polyfilled via [open] attribute
        document.addEventListener("keydown", function (e) {
            if (e.key === "Escape" && (modal.open || modal.hasAttribute("open"))) {
                e.preventDefault();
                closeProjectModal(true);
            }
        });
    }

    function dispatchArchitectureEvent(projectId, triggerEl) {
        const project = state.projects.find(function (p) {
            return p.id === projectId;
        });
        if (!project) return;

        if (typeof CustomEvent === "function") {
            document.dispatchEvent(new CustomEvent("portfolio:openProjectModal", {
                detail: { project: project, triggerEl: triggerEl }
            }));
        } else {
            openProjectModal(project, triggerEl);
        }
    }

    async function initProjectsEngine() {
        const container = document.getElementById("projectsContainer");
        const toolbar = document.getElementById("projectsToolbar");
        const countEl = document.getElementById("projectsCount");

        if (!state.listenersBound) {
            state.listenersBound = true;
            setupModalListeners();

            // Event Delegation on Toolbar (Filters + Grid/List toggle + WAI-ARIA tab arrow keys)
            if (toolbar && container) {
                toolbar.addEventListener("click", function (e) {
                    const filterBtn = e.target.closest ? e.target.closest(".project-filter-btn") : null;
                    if (filterBtn) {
                        const nextFilter = filterBtn.getAttribute("data-filter") || "all";
                        if (nextFilter !== state.activeFilter) {
                            state.activeFilter = nextFilter;
                            updateFilterButtons(toolbar, state.activeFilter);
                            renderProjects(container, countEl);
                        }
                        return;
                    }

                    const viewBtn = e.target.closest ? e.target.closest("[data-view-toggle]") : null;
                    if (viewBtn) {
                        const nextView = viewBtn.getAttribute("data-view-toggle") || "grid";
                        if (nextView !== state.viewMode) {
                            applyViewMode(container, toolbar, nextView);
                            saveViewMode(state.viewMode);
                        }
                    }
                });

                toolbar.addEventListener("keydown", function (e) {
                    const currentTab = e.target.closest ? e.target.closest('.project-filter-btn[role="tab"]') : null;
                    if (!currentTab) return;
                    const tabs = Array.from(toolbar.querySelectorAll('.project-filter-btn[role="tab"]'));
                    const idx = tabs.indexOf(currentTab);
                    if (idx === -1) return;

                    let nextIdx = -1;
                    if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
                    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
                    else if (e.key === "Home") nextIdx = 0;
                    else if (e.key === "End") nextIdx = tabs.length - 1;
                    if (nextIdx === -1) return;

                    e.preventDefault();
                    const nextTab = tabs[nextIdx];
                    if (typeof nextTab.focus === "function") nextTab.focus();
                    const nextFilter = nextTab.getAttribute("data-filter") || "all";
                    if (nextFilter !== state.activeFilter) {
                        state.activeFilter = nextFilter;
                        updateFilterButtons(toolbar, state.activeFilter);
                        renderProjects(container, countEl);
                    }
                });
            }

            // Event Delegation on Projects Container
            if (container) {
                container.addEventListener("click", function (e) {
                    const target = e.target;
                    const actionBtn = target.closest ? target.closest('[data-action="open-architecture"]') : null;
                    if (actionBtn) {
                        e.preventDefault();
                        dispatchArchitectureEvent(actionBtn.getAttribute("data-project-id"), actionBtn);
                        return;
                    }

                    // Ignore clicks on external/contact links inside the card
                    const anchor = target.closest ? target.closest("a") : null;
                    if (anchor) return;

                    const card = target.closest ? target.closest(".project-card") : null;
                    if (card) {
                        dispatchArchitectureEvent(card.getAttribute("data-project-id"), card);
                    }
                });

                container.addEventListener("keydown", function (e) {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    const card = e.target.closest ? e.target.closest(".project-card") : null;
                    if (card && e.target === card) {
                        e.preventDefault();
                        dispatchArchitectureEvent(card.getAttribute("data-project-id"), card);
                    }
                });
            }
        }

        if (!container) return;

        // Restore persisted view mode ("grid" or "list")
        applyViewMode(container, toolbar, getSavedViewMode());

        // Fetch projects data
        try {
            const response = await fetch(DATA_URL, { headers: { Accept: "application/json" } });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            const data = await response.json();
            state.projects = Array.isArray(data) ? data : [];
            renderProjects(container, countEl);
        } catch (err) {
            if (countEl) {
                countEl.textContent = "Unable to load projects";
            }
            const errorBox = document.createElement("div");
            errorBox.className = "projects-empty-state";
            errorBox.textContent = "Could not load project data. Please refresh or run via a local HTTP server.";
            container.replaceChildren(errorBox);
        }
    }

    document.addEventListener("DOMContentLoaded", initProjectsEngine);

    // Expose clean read-only state hook for testing & Phase 3 modal integration
    window.PortfolioProjectsEngine = {
        getState: function () {
            return {
                projects: state.projects.slice(),
                activeFilter: state.activeFilter,
                viewMode: state.viewMode
            };
        },
        init: initProjectsEngine
    };
})();
