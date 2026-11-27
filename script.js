/* ==========================================================================
   HARSHAL M. SONAR - INTERACTIVE BUSINESS & PORTFOLIO ENGINE (VANILLA ES6+)
   ========================================================================== */

document.addEventListener("DOMContentLoaded", function () {
    const navbar = document.querySelector(".custom-navbar");
    const navbarToggler = document.getElementById("navbarToggler");
    const navbarCollapse = document.getElementById("navbarNav");
    const navClickables = document.querySelectorAll(".nav-link, .nav-btn-hire");
    const contactForm = document.getElementById("contactForm");
    const formAlert = document.getElementById("formStatusAlert");
    const backToTopBtn = document.getElementById("backToTop");
    const scrollProgressBar = document.getElementById("scrollProgressBar");

    // Helper: Vanilla JS Mobile Menu State
    function setMobileMenuOpen(isOpen) {
        if (!navbarCollapse) return;
        navbarCollapse.classList.toggle("show", isOpen);
        if (navbarToggler) {
            navbarToggler.setAttribute("aria-expanded", String(isOpen));
        }
    }

    if (navbarToggler && navbarCollapse) {
        navbarToggler.addEventListener("click", function () {
            const currentlyOpen = navbarCollapse.classList.contains("show");
            setMobileMenuOpen(!currentlyOpen);
        });

        document.addEventListener("keydown", function (e) {
            if (e.key === "Escape" && navbarCollapse.classList.contains("show")) {
                setMobileMenuOpen(false);
                navbarToggler.focus();
            }
        });

        document.addEventListener("click", function (e) {
            if (
                navbarCollapse.classList.contains("show") &&
                navbar &&
                !navbar.contains(e.target)
            ) {
                setMobileMenuOpen(false);
            }
        });
    }

    // 1. Dynamic Navbar & Back-to-Top Styler on Scroll
    function handleScrollState() {
        const scrollY = window.scrollY || window.pageYOffset || 0;

        // Reading progress indicator
        if (scrollProgressBar) {
            const docHeight = document.documentElement.scrollHeight - window.innerHeight;
            const scrollPercent = docHeight > 0 ? Math.min(Math.max((scrollY / docHeight) * 100, 0), 100) : 0;
            scrollProgressBar.style.width = scrollPercent + "%";
            scrollProgressBar.setAttribute("aria-valuenow", String(Math.round(scrollPercent)));
        }

        // Navbar background toggle
        if (navbar) {
            if (scrollY > 40) {
                navbar.classList.add("scrolled");
            } else {
                navbar.classList.remove("scrolled");
            }
        }

        // Back to top button visibility
        if (backToTopBtn) {
            if (scrollY > 350) {
                backToTopBtn.classList.add("show");
            } else {
                backToTopBtn.classList.remove("show");
            }
        }
    }

    window.addEventListener("scroll", handleScrollState, { passive: true });
    handleScrollState(); // Initial check on load

    // 1b. Vanilla JS ScrollSpy via IntersectionObserver
    const navLinks = Array.from(document.querySelectorAll(".nav-link[href^='#']"));
    const observedSections = navLinks
        .map(function (link) {
            const id = link.getAttribute("href").slice(1);
            return document.getElementById(id);
        })
        .filter(Boolean);

    if (typeof IntersectionObserver === "function" && observedSections.length) {
        const spyObserver = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) return;
                const activeId = entry.target.id;
                navLinks.forEach(function (link) {
                    const matches = link.getAttribute("href") === `#${activeId}`;
                    link.classList.toggle("active", matches);
                });
            });
        }, {
            rootMargin: "-30% 0px -55% 0px",
            threshold: 0
        });

        observedSections.forEach(function (section) {
            spyObserver.observe(section);
        });
    }

    // 2. Smooth Back to Top Click
    if (backToTopBtn) {
        backToTopBtn.addEventListener("click", function (e) {
            e.preventDefault();
            window.scrollTo({
                top: 0,
                behavior: "smooth"
            });
        });
    }

    // 3. Auto-close Mobile Hamburger Nav on Link Click
    if (navbarCollapse) {
        navClickables.forEach(function (link) {
            link.addEventListener("click", function () {
                if (navbarCollapse.classList.contains("show")) {
                    setMobileMenuOpen(false);
                }
            });
        });
    }

    // 4. Smooth Direct Navigation to Contact Section with Event Delegation (works for dynamic project buttons too)
    document.addEventListener("click", function (e) {
        const link = e.target.closest ? e.target.closest('a[href="#contact"]') : null;
        if (!link) return;

        const contactSection = document.getElementById("contact");
        if (!contactSection) return;

        e.preventDefault();
        setMobileMenuOpen(false);

        const sectionHeader = contactSection.querySelector(".section-header") || contactSection;
        const navHeight = navbar ? navbar.offsetHeight : 75;
        const targetY = sectionHeader.getBoundingClientRect().top + (window.pageYOffset || window.scrollY || 0) - navHeight - 15;

        window.scrollTo({
            top: Math.max(targetY, 0),
            behavior: "smooth"
        });

        setTimeout(function () {
            const clientNameInput = document.getElementById("clientName");
            if (clientNameInput) {
                clientNameInput.focus({ preventScroll: true });
            }
        }, 500);
    });

    // 5. One-Click Copy Email to Clipboard with Floating Toast
    const copyEmailBtn = document.getElementById("copyEmailBtn");
    const copyBtnText = document.getElementById("copyBtnText");
    const globalToast = document.getElementById("globalToast");
    let toastTimer = null;
    let copyResetTimer = null;

    function displayToast(msg) {
        if (!globalToast) return;
        if (toastTimer) {
            clearTimeout(toastTimer);
        }
        globalToast.textContent = msg;
        globalToast.classList.add("show");
        toastTimer = setTimeout(function () {
            globalToast.classList.remove("show");
            toastTimer = null;
        }, 3200);
    }

    if (copyEmailBtn) {
        copyEmailBtn.addEventListener("click", function () {
            const emailAddress = "sonarharshal0609@gmail.com";
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(emailAddress).then(function () {
                    if (copyResetTimer) {
                        clearTimeout(copyResetTimer);
                    }
                    if (copyBtnText) copyBtnText.textContent = "Copied!";
                    copyEmailBtn.classList.add("copied");
                    displayToast("✓ Copied " + emailAddress + " to clipboard!");

                    copyResetTimer = setTimeout(function () {
                        if (copyBtnText) copyBtnText.textContent = "Copy";
                        copyEmailBtn.classList.remove("copied");
                        copyResetTimer = null;
                    }, 2500);
                }).catch(function () {
                    displayToast("Email: " + emailAddress);
                });
            } else {
                displayToast("Email: " + emailAddress);
            }
        });
    }

    // Helper: render inline validation error safely
    function showFormError(message, focusEl) {
        if (formAlert) {
            const wrapper = document.createElement("div");
            wrapper.className = "d-flex align-items-center gap-2";

            const icon = document.createElement("i");
            icon.className = "bi bi-exclamation-triangle-fill text-danger fs-5";

            const textSpan = document.createElement("span");
            textSpan.textContent = message;

            wrapper.appendChild(icon);
            wrapper.appendChild(textSpan);

            formAlert.replaceChildren(wrapper);
            formAlert.setAttribute("role", "alert");
            formAlert.className = "form-status-alert error";
            formAlert.style.display = "block";
        }
        if (focusEl && typeof focusEl.focus === "function") {
            focusEl.focus();
        }
    }

    // Helper: render inquiry confirmation safely using DOM nodes (no raw HTML injection)
    function showFormSuccess(clientName, projectService, mailtoUrl, whatsappUrl) {
        if (!formAlert) return;

        const container = document.createElement("div");
        container.className = "d-flex flex-column gap-2";

        const headerRow = document.createElement("div");
        headerRow.className = "d-flex align-items-center gap-2";

        const checkIcon = document.createElement("i");
        checkIcon.className = "bi bi-check-circle-fill text-success fs-5";

        const msgBox = document.createElement("div");
        const strongName = document.createElement("strong");
        strongName.textContent = `Thank you, ${clientName}!`;
        const emService = document.createElement("em");
        emService.textContent = projectService;

        msgBox.appendChild(strongName);
        msgBox.appendChild(document.createTextNode(" Your inquiry for "));
        msgBox.appendChild(emService);
        msgBox.appendChild(document.createTextNode(" is prepared."));

        headerRow.appendChild(checkIcon);
        headerRow.appendChild(msgBox);

        const actionsRow = document.createElement("div");
        actionsRow.className = "d-flex gap-2 mt-2 flex-wrap";

        const emailLink = document.createElement("a");
        emailLink.href = mailtoUrl;
        emailLink.className = "btn btn-sm btn-primary";
        const emailIcon = document.createElement("i");
        emailIcon.className = "bi bi-envelope-fill me-1";
        emailLink.appendChild(emailIcon);
        emailLink.appendChild(document.createTextNode(" Open in Email Client"));

        const waLink = document.createElement("a");
        waLink.href = whatsappUrl;
        waLink.target = "_blank";
        waLink.rel = "noopener noreferrer";
        waLink.className = "btn btn-sm btn-success";
        const waIcon = document.createElement("i");
        waIcon.className = "bi bi-whatsapp me-1";
        waLink.appendChild(waIcon);
        waLink.appendChild(document.createTextNode(" Send via WhatsApp"));

        actionsRow.appendChild(emailLink);
        actionsRow.appendChild(waLink);

        container.appendChild(headerRow);
        container.appendChild(actionsRow);

        formAlert.replaceChildren(container);
        formAlert.setAttribute("role", "status");
        formAlert.className = "form-status-alert success";
        formAlert.style.display = "block";
    }

    // 6. Client Project Inquiry & Lead Form Handler
    if (contactForm) {
        contactForm.addEventListener("submit", function (e) {
            e.preventDefault();

            const nameEl = document.getElementById("clientName");
            const emailEl = document.getElementById("clientEmail");
            const phoneEl = document.getElementById("clientPhone");
            const serviceEl = document.getElementById("projectService");
            const messageEl = document.getElementById("projectMessage");

            const clientName = nameEl ? nameEl.value.trim() : "";
            const clientEmail = emailEl ? emailEl.value.trim() : "";
            const clientPhone = phoneEl ? phoneEl.value.trim() : "";
            const projectService = serviceEl ? serviceEl.value : "";
            const projectMessage = messageEl ? messageEl.value.trim() : "";

            // Email validation regex
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!clientName || !clientEmail || !projectMessage) {
                const missingEl = !clientName ? nameEl : (!clientEmail ? emailEl : messageEl);
                showFormError("Please fill in your name, email, and project message.", missingEl);
                return;
            }

            if (!emailRegex.test(clientEmail)) {
                showFormError("Please enter a valid email address (e.g., name@domain.com).", emailEl);
                return;
            }

            // Build encoded mailto URL
            const emailSubject = encodeURIComponent(`Project Inquiry: ${projectService} from ${clientName}`);
            const rawBody = `Hello Harshal,\n\n` +
                `I would like to discuss a project with you.\n\n` +
                `• Name: ${clientName}\n` +
                `• Email: ${clientEmail}\n` +
                `• Phone/WhatsApp: ${clientPhone || 'Not provided'}\n` +
                `• Service Requested: ${projectService}\n\n` +
                `Project Details:\n${projectMessage}\n\n` +
                `Looking forward to connecting!`;

            const emailBody = encodeURIComponent(rawBody);
            const mailtoUrl = `mailto:sonarharshal0609@gmail.com?subject=${emailSubject}&body=${emailBody}`;

            // Build WhatsApp fallback URL
            const whatsappText = encodeURIComponent(
                `*New Project Inquiry*\n` +
                `*Name:* ${clientName}\n` +
                `*Email:* ${clientEmail}\n` +
                `*Service:* ${projectService}\n\n` +
                `*Message:* ${projectMessage}`
            );
            const whatsappUrl = `https://wa.me/918263989274?text=${whatsappText}`;

            // Show confirmation banner safely
            showFormSuccess(clientName, projectService, mailtoUrl, whatsappUrl);

            // Launch email client
            setTimeout(function () {
                window.location.href = mailtoUrl;
            }, 600);
        });
    }

    console.log("Harshal Sonar - Professional .NET Solutions Portfolio Engine Active.");
});
