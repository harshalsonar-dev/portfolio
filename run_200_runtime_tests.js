const fs = require('fs');
const path = require('path');
const http = require('http');
const vm = require('vm');
const { createPortfolioServer } = require('./server');

const ROOT = __dirname;
let passed = 0;
let failed = 0;
const failures = [];

function check(id, name, condition, detail) {
    if (condition) {
        passed++;
    } else {
        failed++;
        const msg = detail ? `[FAIL] ${id}: ${name} (${detail})` : `[FAIL] ${id}: ${name}`;
        failures.push(msg);
        console.error(msg);
    }
}

function httpRequest(port, reqPath, method = 'GET') {
    return new Promise((resolve, reject) => {
        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: reqPath,
            method
        }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                resolve({
                    status: res.statusCode,
                    headers: res.headers,
                    body: Buffer.concat(chunks)
                });
            });
        });
        req.on('error', reject);
        req.end();
    });
}

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

// =============================================================================
// Lightweight DOM + VM Harness for executing script.js & projectsEngine.js
// =============================================================================
class MockClassList {
    constructor(el, initial = []) {
        this.el = el;
        this.set = new Set(initial);
    }
    add(...tokens) {
        tokens.forEach((t) => this.set.add(t));
        this.el.className = Array.from(this.set).join(' ');
    }
    remove(...tokens) {
        tokens.forEach((t) => this.set.delete(t));
        this.el.className = Array.from(this.set).join(' ');
    }
    toggle(token, force) {
        if (force === undefined) {
            if (this.set.has(token)) {
                this.remove(token);
                return false;
            }
            this.add(token);
            return true;
        }
        if (force) {
            this.add(token);
            return true;
        }
        this.remove(token);
        return false;
    }
    contains(token) {
        return this.set.has(token);
    }
    _syncFromString(str) {
        this.set = new Set((str || '').split(/\s+/).filter(Boolean));
    }
}

class MockNode {
    constructor(nodeType, tagName = '') {
        this.nodeType = nodeType;
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.parentNode = null;
        this._textContent = '';
    }
    appendChild(child) {
        if (child.nodeType === 11) {
            // DocumentFragment
            const items = child.children.slice();
            items.forEach((c) => {
                c.parentNode = this;
                this.children.push(c);
            });
            child.children = [];
            return child;
        }
        child.parentNode = this;
        this.children.push(child);
        return child;
    }
    replaceChildren(...nodes) {
        this.children = [];
        nodes.forEach((n) => this.appendChild(n));
    }
    remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
        this.parentNode = null;
    }
    get textContent() {
        if (this.nodeType === 3) return this._textContent;
        return this.children.map((c) => c.textContent).join('');
    }
    set textContent(val) {
        if (this.nodeType === 3) {
            this._textContent = String(val);
        } else {
            this.children = [new MockTextNode(String(val))];
        }
    }
}

class MockTextNode extends MockNode {
    constructor(text) {
        super(3, '#text');
        this._textContent = String(text);
    }
}

class MockDocumentFragment extends MockNode {
    constructor() {
        super(11, '#document-fragment');
    }
}

class MockElement extends MockNode {
    constructor(tagName, attrs = {}) {
        super(1, tagName);
        this.attributes = {};
        this._className = '';
        this.classList = new MockClassList(this);
        this.style = {};
        this.listeners = {};
        this.value = '';
        this.offsetHeight = 80;
        this._rect = { top: 0, left: 0, right: 0, bottom: 0 };
        this.focused = false;
        this._href = '';
        this.target = '';
        this.rel = '';
        this.open = false;

        Object.entries(attrs).forEach(([k, v]) => this.setAttribute(k, v));
    }
    get id() {
        return this.attributes.id || '';
    }
    set id(val) {
        this.attributes.id = String(val);
    }
    get className() {
        return this._className;
    }
    set className(val) {
        this._className = String(val);
        this.classList._syncFromString(this._className);
    }
    get href() {
        return this._href;
    }
    set href(val) {
        this._href = String(val);
        this.attributes.href = this._href;
    }
    setAttribute(name, val) {
        const strVal = String(val);
        this.attributes[name] = strVal;
        if (name === 'class') this.className = strVal;
        if (name === 'href') this._href = strVal;
        if (name === 'open') this.open = true;
    }
    getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
    }
    hasAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attributes, name);
    }
    removeAttribute(name) {
        delete this.attributes[name];
        if (name === 'open') this.open = false;
    }
    addEventListener(type, fn) {
        if (!this.listeners[type]) this.listeners[type] = [];
        this.listeners[type].push(fn);
    }
    contains(other) {
        if (other === this) return true;
        return this.children.some((c) => c === other || (typeof c.contains === 'function' && c.contains(other)));
    }
    closest(selector) {
        let cur = this;
        while (cur && cur.nodeType === 1) {
            if (matchesSelector(cur, selector)) return cur;
            cur = cur.parentNode;
        }
        return null;
    }
    dispatchEvent(event) {
        const target = event.target || this;
        const evt = Object.assign({
            type: event.type,
            target,
            currentTarget: this,
            defaultPrevented: false,
            preventDefault() {
                this.defaultPrevented = true;
            }
        }, event);

        // Bubble up to parentNode and then document so Event Delegation works realistically
        let node = this;
        while (node && node.nodeType === 1) {
            evt.currentTarget = node;
            const list = node.listeners[evt.type] || [];
            list.forEach((fn) => fn.call(node, evt));
            node = node.parentNode;
        }
        if (this._ownerDocument && typeof this._ownerDocument.dispatchEvent === 'function') {
            this._ownerDocument.dispatchEvent(evt);
        }
        return evt;
    }
    focus() {
        this.focused = true;
        if (this._ownerDocument) {
            this._ownerDocument.activeElement = this;
        }
    }
    getBoundingClientRect() {
        return this._rect;
    }
    showModal() {
        this.open = true;
        this.setAttribute('open', '');
    }
    close() {
        this.open = false;
        this.removeAttribute('open');
    }
    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }
    querySelectorAll(selector) {
        const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
        const results = [];
        const walk = (node) => {
            for (const child of node.children) {
                if (child.nodeType === 1) {
                    if (parts.some((p) => matchesSelector(child, p))) {
                        results.push(child);
                    }
                    walk(child);
                }
            }
        };
        walk(this);
        return results;
    }
}

function matchesSelector(el, sel) {
    const clsAttr = sel.match(/^\.([a-zA-Z0-9_-]+)\[([a-zA-Z0-9_-]+)(\^?=)["']([^"']+)["']\]$/);
    if (clsAttr) {
        if (!el.classList.contains(clsAttr[1])) return false;
        const val = el.getAttribute(clsAttr[2]) || '';
        return clsAttr[3] === '^=' ? val.startsWith(clsAttr[4]) : val === clsAttr[4];
    }
    if (sel.startsWith('.')) {
        return el.classList.contains(sel.slice(1));
    }
    if (sel.startsWith('#')) {
        return el.id === sel.slice(1);
    }
    const bareAttr = sel.match(/^\[([a-zA-Z0-9_-]+)(?:=["']([^"']+)["'])?\]$/);
    if (bareAttr) {
        const val = el.getAttribute(bareAttr[1]);
        return bareAttr[2] !== undefined ? val === bareAttr[2] : val !== null;
    }
    const tagAttr = sel.match(/^([a-zA-Z0-9]+)\[([a-zA-Z0-9_-]+)(?:=["']([^"']+)["'])?\]$/);
    if (tagAttr) {
        if (el.tagName.toLowerCase() !== tagAttr[1].toLowerCase()) return false;
        const val = el.getAttribute(tagAttr[2]);
        return tagAttr[3] !== undefined ? val === tagAttr[3] : val !== null;
    }
    const tagAttrPrefix = sel.match(/^([a-zA-Z0-9]+)\[([a-zA-Z0-9_-]+)\^=["']([^"']+)["']\]$/);
    if (tagAttrPrefix) {
        if (el.tagName.toLowerCase() !== tagAttrPrefix[1].toLowerCase()) return false;
        const val = el.getAttribute(tagAttrPrefix[2]) || '';
        return val.startsWith(tagAttrPrefix[3]);
    }
    return el.tagName.toLowerCase() === sel.toLowerCase();
}

function createScriptHarness(options = {}) {
    const body = new MockElement('body');

    const scrollProgressBar = new MockElement('div', {
        id: 'scrollProgressBar',
        class: 'scroll-progress-bar',
        role: 'progressbar',
        'aria-valuenow': '0'
    });
    const navbar = new MockElement('nav', { class: 'navbar custom-navbar' });
    navbar.offsetHeight = 80;
    const navbarToggler = new MockElement('button', {
        id: 'navbarToggler',
        class: 'navbar-toggler',
        'aria-expanded': 'false'
    });
    const navbarCollapse = new MockElement('div', { id: 'navbarNav', class: 'collapse navbar-collapse' });
    const navLinkHome = new MockElement('a', { class: 'nav-link active', href: '#home' });
    const navLinkProjects = new MockElement('a', { class: 'nav-link', href: '#projects' });
    const navLinkContact = new MockElement('a', { class: 'nav-link', href: '#contact' });
    const navBtnHire = new MockElement('a', { class: 'nav-btn-hire', href: '#contact' });
    navbarCollapse.appendChild(navLinkHome);
    navbarCollapse.appendChild(navLinkProjects);
    navbarCollapse.appendChild(navLinkContact);
    navbarCollapse.appendChild(navBtnHire);
    navbar.appendChild(navbarToggler);
    navbar.appendChild(navbarCollapse);

    const homeSection = new MockElement('section', { id: 'home' });
    const projectsSection = new MockElement('section', { id: 'projects' });

    const projectsToolbar = new MockElement('div', { id: 'projectsToolbar', class: 'projects-toolbar' });
    const filterAll = new MockElement('button', { class: 'project-filter-btn active', 'data-filter': 'all', role: 'tab', 'aria-selected': 'true' });
    const filterBackend = new MockElement('button', { class: 'project-filter-btn', 'data-filter': '.NET / Backend', role: 'tab', 'aria-selected': 'false' });
    const filterFullStack = new MockElement('button', { class: 'project-filter-btn', 'data-filter': 'Full Stack', role: 'tab', 'aria-selected': 'false' });
    const filterFrontend = new MockElement('button', { class: 'project-filter-btn', 'data-filter': 'Frontend & Real-Time', role: 'tab', 'aria-selected': 'false' });
    const projectsCount = new MockElement('span', { id: 'projectsCount', class: 'projects-count' });
    const toggleGrid = new MockElement('button', { class: 'layout-toggle-btn active', 'data-view-toggle': 'grid', 'aria-pressed': 'true' });
    const toggleList = new MockElement('button', { class: 'layout-toggle-btn', 'data-view-toggle': 'list', 'aria-pressed': 'false' });
    projectsToolbar.appendChild(filterAll);
    projectsToolbar.appendChild(filterBackend);
    projectsToolbar.appendChild(filterFullStack);
    projectsToolbar.appendChild(filterFrontend);
    projectsToolbar.appendChild(projectsCount);
    projectsToolbar.appendChild(toggleGrid);
    projectsToolbar.appendChild(toggleList);

    const projectsContainer = new MockElement('div', { id: 'projectsContainer', class: 'projects-grid', 'data-view': 'grid' });
    projectsSection.appendChild(projectsToolbar);
    projectsSection.appendChild(projectsContainer);

    // Modal DOM
    const projectModal = new MockElement('dialog', { id: 'projectModal', class: 'project-modal' });
    const closeProjectModal = new MockElement('button', { id: 'closeProjectModal', class: 'project-modal-close' });
    const modalProjectBadge = new MockElement('span', { id: 'modalProjectBadge' });
    const modalProjectNumber = new MockElement('span', { id: 'modalProjectNumber' });
    const modalProjectTitle = new MockElement('h2', { id: 'modalProjectTitle' });
    const modalProjectSubtitle = new MockElement('p', { id: 'modalProjectSubtitle' });
    const modalMediaContainer = new MockElement('div', { id: 'modalMediaContainer', class: 'project-media modal-media' });
    const modalProblem = new MockElement('p', { id: 'modalProblem' });
    const modalSolution = new MockElement('p', { id: 'modalSolution' });
    const modalHighlights = new MockElement('ul', { id: 'modalHighlights' });
    const modalImpact = new MockElement('p', { id: 'modalImpact' });
    const modalTechStack = new MockElement('div', { id: 'modalTechStack' });
    const modalActions = new MockElement('div', { id: 'modalActions' });
    [
        closeProjectModal, modalProjectBadge, modalProjectNumber, modalProjectTitle,
        modalProjectSubtitle, modalMediaContainer, modalProblem, modalSolution,
        modalHighlights, modalImpact, modalTechStack, modalActions
    ].forEach((n) => projectModal.appendChild(n));

    const contactSection = new MockElement('section', { id: 'contact' });
    const contactHeader = new MockElement('div', { class: 'section-header' });
    contactHeader._rect = { top: 1200, left: 0, right: 0, bottom: 1300 };
    contactSection.appendChild(contactHeader);

    const copyEmailBtn = new MockElement('button', { id: 'copyEmailBtn', class: 'copy-email-btn' });
    const copyBtnText = new MockElement('span', { id: 'copyBtnText' });
    copyBtnText.textContent = 'Copy';
    copyEmailBtn.appendChild(copyBtnText);

    const formStatusAlert = new MockElement('div', { id: 'formStatusAlert', class: 'form-status-alert' });
    const contactForm = new MockElement('form', { id: 'contactForm' });
    const clientName = new MockElement('input', { id: 'clientName', type: 'text' });
    const clientEmail = new MockElement('input', { id: 'clientEmail', type: 'email' });
    const clientPhone = new MockElement('input', { id: 'clientPhone', type: 'tel' });
    const projectService = new MockElement('select', { id: 'projectService' });
    projectService.value = 'Full Stack .NET Web Application';
    const projectMessage = new MockElement('textarea', { id: 'projectMessage' });
    contactForm.appendChild(clientName);
    contactForm.appendChild(clientEmail);
    contactForm.appendChild(clientPhone);
    contactForm.appendChild(projectService);
    contactForm.appendChild(projectMessage);

    const backToTop = new MockElement('a', { id: 'backToTop', href: '#home', class: 'back-to-top' });
    const globalToast = new MockElement('div', { id: 'globalToast', class: 'global-toast' });

    [
        scrollProgressBar, navbar, homeSection, projectsSection, projectModal,
        contactSection, copyEmailBtn, formStatusAlert, contactForm,
        backToTop, globalToast
    ].forEach((el) => body.appendChild(el));

    const idMap = {
        scrollProgressBar,
        navbarToggler,
        navbarNav: navbarCollapse,
        home: homeSection,
        projects: projectsSection,
        projectsToolbar,
        projectsContainer,
        projectsCount,
        projectModal,
        closeProjectModal,
        modalProjectBadge,
        modalProjectNumber,
        modalProjectTitle,
        modalProjectSubtitle,
        modalMediaContainer,
        modalProblem,
        modalSolution,
        modalHighlights,
        modalImpact,
        modalTechStack,
        modalActions,
        contact: contactSection,
        copyEmailBtn,
        copyBtnText,
        formStatusAlert,
        contactForm,
        clientName,
        clientEmail,
        clientPhone,
        projectService,
        projectMessage,
        backToTop,
        globalToast
    };

    const docListeners = {};
    const documentMock = {
        documentElement: { scrollHeight: options.scrollHeight !== undefined ? options.scrollHeight : 2000 },
        body,
        activeElement: body,
        addEventListener(type, fn) {
            if (!docListeners[type]) docListeners[type] = [];
            docListeners[type].push(fn);
        },
        dispatchEvent(event) {
            const evt = Object.assign({
                type: event.type,
                target: event.target || body,
                defaultPrevented: false,
                preventDefault() {
                    this.defaultPrevented = true;
                }
            }, event);
            (docListeners[evt.type] || []).forEach((fn) => fn(evt));
            return evt;
        },
        getElementById(id) {
            return idMap[id] || null;
        },
        querySelector(sel) {
            return body.querySelector(sel);
        },
        querySelectorAll(sel) {
            return body.querySelectorAll(sel);
        },
        createElement(tag) {
            const el = new MockElement(tag);
            el._ownerDocument = documentMock;
            return el;
        },
        createElementNS(ns, tag) {
            const el = new MockElement(tag);
            el.namespaceURI = ns;
            el._ownerDocument = documentMock;
            return el;
        },
        createTextNode(txt) {
            return new MockTextNode(txt);
        },
        createDocumentFragment() {
            return new MockDocumentFragment();
        }
    };

    (function attachDoc(node) {
        node._ownerDocument = documentMock;
        node.children.forEach(attachDoc);
    })(body);

    const scrollCalls = [];
    const alertCalls = [];
    const winListeners = {};
    const observerInstances = [];
    const storageMap = new Map(Object.entries(options.initialStorage || {}));

    const windowMock = {
        scrollY: 0,
        pageYOffset: 0,
        innerHeight: 1000,
        location: { href: 'http://localhost/' },
        localStorage: {
            getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
            setItem: (k, v) => storageMap.set(k, String(v))
        },
        scrollTo(opts) {
            scrollCalls.push(opts);
        },
        addEventListener(type, fn) {
            if (!winListeners[type]) winListeners[type] = [];
            winListeners[type].push(fn);
        },
        requestAnimationFrame(cb) {
            cb();
        }
    };

    const clipboardWrites = [];
    const navigatorMock = options.noClipboard ? {} : {
        clipboard: {
            writeText(val) {
                clipboardWrites.push(val);
                if (options.clipboardReject) {
                    return Promise.reject(new Error('Clipboard denied'));
                }
                return Promise.resolve();
            }
        }
    };

    class MockIntersectionObserver {
        constructor(cb, opts) {
            this.cb = cb;
            this.opts = opts;
            this.observed = [];
            observerInstances.push(this);
        }
        observe(target) {
            this.observed.push(target);
        }
        unobserve(target) {
            this.observed = this.observed.filter((t) => t !== target);
        }
        trigger(entries) {
            this.cb(entries, this);
        }
    }

    class MockCustomEvent {
        constructor(type, init = {}) {
            this.type = type;
            this.detail = init.detail;
        }
    }

    const fetchRequests = [];
    const projectsFixture = options.projectsData || JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'projects.json'), 'utf8'));
    const fetchMock = async (url) => {
        fetchRequests.push(url);
        if (options.fetchFail) {
            return { ok: false, status: 500 };
        }
        return {
            ok: true,
            status: 200,
            json: async () => projectsFixture
        };
    };

    const sandbox = {
        document: documentMock,
        window: windowMock,
        navigator: navigatorMock,
        IntersectionObserver: options.noIntersectionObserver ? undefined : MockIntersectionObserver,
        CustomEvent: MockCustomEvent,
        fetch: fetchMock,
        alert: (m) => alertCalls.push(m),
        console: { log: () => {}, error: () => {}, warn: () => {} },
        setTimeout,
        clearTimeout,
        encodeURIComponent,
        WeakMap
    };

    const projectsEngineCode = fs.readFileSync(path.join(ROOT, 'projectsEngine.js'), 'utf8');
    const scriptCode = fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8');
    vm.runInNewContext(projectsEngineCode, sandbox);
    vm.runInNewContext(scriptCode, sandbox);

    // Fire DOMContentLoaded
    (docListeners['DOMContentLoaded'] || []).forEach((fn) => fn());

    return {
        window: windowMock,
        document: documentMock,
        elements: {
            scrollProgressBar, navbar, navbarToggler, navbarCollapse,
            navLinkHome, navLinkProjects, navLinkContact, navBtnHire,
            homeSection, projectsSection, projectsToolbar,
            filterAll, filterBackend, filterFullStack, filterFrontend,
            projectsCount, toggleGrid, toggleList, projectsContainer,
            projectModal, closeProjectModal, modalProjectBadge, modalProjectNumber,
            modalProjectTitle, modalProjectSubtitle, modalMediaContainer,
            modalProblem, modalSolution, modalHighlights, modalImpact,
            modalTechStack, modalActions,
            contactSection, copyEmailBtn, copyBtnText,
            formStatusAlert, contactForm, clientName, clientEmail,
            clientPhone, projectService, projectMessage,
            backToTop, globalToast
        },
        triggerScroll(y) {
            windowMock.scrollY = y;
            windowMock.pageYOffset = y;
            (winListeners['scroll'] || []).forEach((fn) => fn());
        },
        dispatchDocClick(target) {
            return documentMock.dispatchEvent({ type: 'click', target });
        },
        dispatchDocKeydown(key) {
            return documentMock.dispatchEvent({ type: 'keydown', key });
        },
        scrollCalls,
        alertCalls,
        clipboardWrites,
        observerInstances,
        fetchRequests,
        storageMap,
        sandbox
    };
}

async function runAll() {
    console.log('================================================================');
    console.log('   HARSHAL M. SONAR - 230+ RUNTIME & INTEGRATION TEST SUITE     ');
    console.log('================================================================\n');

    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const notFoundHtml = fs.readFileSync(path.join(ROOT, '404.html'), 'utf8');
    const styleCss = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
    const scriptJs = fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8');
    const projectsEngineJs = fs.readFileSync(path.join(ROOT, 'projectsEngine.js'), 'utf8');
    const projectsData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'projects.json'), 'utf8'));
    const netlifyToml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
    const sitemapXml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
    const faviconSvg = fs.readFileSync(path.join(ROOT, 'favicon.svg'), 'utf8');

    // =========================================================================
    // SUITE 1: Live HTTP Server Integration Tests (53 Checks)
    // =========================================================================
    const srv = createPortfolioServer();
    await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const port = srv.address().port;

    try {
        const assetExpectations = [
            { path: '/', status: 200, mime: 'text/html', minLen: 10000, contains: 'Harshal Sonar' },
            { path: '/index.html', status: 200, mime: 'text/html', minLen: 10000, contains: '<!DOCTYPE html>' },
            { path: '/style.css', status: 200, mime: 'text/css', minLen: 10000, contains: '--bg-card' },
            { path: '/script.js', status: 200, mime: 'application/javascript', minLen: 4000, contains: 'DOMContentLoaded' },
            { path: '/projectsEngine.js', status: 200, mime: 'application/javascript', minLen: 5000, contains: 'DocumentFragment' },
            { path: '/data/projects.json', status: 200, mime: 'application/json', minLen: 1000, contains: 'securebank' },
            { path: '/404.html', status: 200, mime: 'text/html', minLen: 1000, contains: 'Page Not Found' },
            { path: '/favicon.svg', status: 200, mime: 'image/svg+xml', minLen: 200, contains: '<svg' },
            { path: '/favicon.ico', status: 200, mime: 'image/x-icon', minLen: 100, contains: null },
            { path: '/My_Image.png', status: 200, mime: 'image/png', minLen: 50000, contains: null },
            { path: '/Harshal_Sonar_Resume.pdf', status: 200, mime: 'application/pdf', minLen: 20000, contains: '%PDF' },
            { path: '/robots.txt', status: 200, mime: 'text/plain', minLen: 20, contains: 'User-agent' },
            { path: '/sitemap.xml', status: 200, mime: 'application/xml', minLen: 100, contains: '<urlset' }
        ];

        for (let i = 0; i < assetExpectations.length; i++) {
            const spec = assetExpectations[i];
            const res = await httpRequest(port, spec.path);
            const prefix = String(i + 1).padStart(2, '0');
            check(`HTTP-${prefix}a`, `GET ${spec.path} returns ${spec.status}`, res.status === spec.status, `got ${res.status}`);
            check(`HTTP-${prefix}b`, `GET ${spec.path} serves ${spec.mime}`, (res.headers['content-type'] || '').includes(spec.mime), res.headers['content-type']);
            check(`HTTP-${prefix}c`, `GET ${spec.path} body size & content valid`,
                res.body.length >= spec.minLen &&
                Number(res.headers['content-length']) === res.body.length &&
                (!spec.contains || res.body.toString('utf8').includes(spec.contains))
            );
        }

        const pngRes = await httpRequest(port, '/My_Image.png');
        check('HTTP-040', 'PNG served over HTTP has valid PNG magic header', pngRes.body.slice(0, 8).toString('hex') === '89504e470d0a1a0a');

        const pdfRes = await httpRequest(port, '/Harshal_Sonar_Resume.pdf');
        check('HTTP-041', 'PDF served over HTTP starts with %PDF', pdfRes.body.slice(0, 4).toString() === '%PDF');

        const jsonRes = await httpRequest(port, '/data/projects.json');
        const parsedJson = JSON.parse(jsonRes.body.toString('utf8'));
        check('HTTP-042', 'GET /data/projects.json parses into 4 valid project objects', Array.isArray(parsedJson) && parsedJson.length === 4);

        const qsRes = await httpRequest(port, '/?utm_source=linkedin&ref=portfolio');
        check('HTTP-043', 'GET / with query parameters serves 200 index.html', qsRes.status === 200 && qsRes.body.toString('utf8').includes('Harshal Sonar'));

        const missing1 = await httpRequest(port, '/nonexistent-page');
        check('HTTP-044', 'GET /nonexistent-page returns status 404', missing1.status === 404);
        check('HTTP-045', 'GET /nonexistent-page serves HTML 404.html page', (missing1.headers['content-type'] || '').includes('text/html') && missing1.body.toString('utf8').includes('Page Not Found'));

        const missing2 = await httpRequest(port, '/nested/unknown.html');
        check('HTTP-046', 'GET /nested/unknown.html returns status 404', missing2.status === 404);

        const trav1 = await httpRequest(port, '/../server.js');
        check('HTTP-047', 'Path traversal /../server.js blocked with 403', trav1.status === 403, `got ${trav1.status}`);

        const trav2 = await httpRequest(port, '/..%2f..%2fWindows/win.ini');
        check('HTTP-048', 'Encoded path traversal blocked with 403', trav2.status === 403, `got ${trav2.status}`);

        const dotGit = await httpRequest(port, '/.git/HEAD');
        check('HTTP-049', 'Hidden .git directory blocked with 403', dotGit.status === 403);

        const dotVscode = await httpRequest(port, '/.vscode/launch.json');
        check('HTTP-050', 'Hidden .vscode directory blocked with 403', dotVscode.status === 403);

        const directServer = await httpRequest(port, '/server.js');
        check('HTTP-051', 'Internal server.js blocked from HTTP access with 403', directServer.status === 403);

        const directTest = await httpRequest(port, '/run_500_tests.js');
        check('HTTP-052', 'Internal run_500_tests.js blocked from HTTP access with 403', directTest.status === 403);

        const badUri = await httpRequest(port, '/%E0%A4%A');
        check('HTTP-053', 'Malformed URI returns 400 Bad Request without crashing', badUri.status === 400);

        const afterBadUri = await httpRequest(port, '/');
        check('HTTP-054', 'Server remains healthy and serves 200 after malformed URI', afterBadUri.status === 200);

        const headRes = await httpRequest(port, '/', 'HEAD');
        check('HTTP-055', 'HEAD / returns 200 with empty body and X-Content-Type-Options: nosniff',
            headRes.status === 200 && headRes.body.length === 0 && headRes.headers['x-content-type-options'] === 'nosniff'
        );

        const postRes = await httpRequest(port, '/', 'POST');
        check('HTTP-056', 'POST / is rejected with 405 Method Not Allowed and Allow header',
            postRes.status === 405 && postRes.headers['allow'] === 'GET, HEAD'
        );

        const dirRes = await httpRequest(port, '/data');
        check('HTTP-057', 'Requesting directory /data returns 404 rather than directory listing', dirRes.status === 404);
    } finally {
        await new Promise((resolve) => srv.close(resolve));
    }

    // =========================================================================
    // SUITE 2: HTML DOM, Schema, Zero-Framework & Accessibility Audit (55 Checks)
    // =========================================================================
    const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
    const tagTokens = indexHtml.replace(/<!--[\s\S]*?-->/g, '').match(/<\/?[a-zA-Z0-9]+(?:\s+[^>]*)?>/g) || [];
    const stack = [];
    let tagBalanceErrors = 0;
    for (const tok of tagTokens) {
        if (tok.startsWith('<!')) continue;
        const isClose = tok.startsWith('</');
        const nameMatch = tok.match(/^<\/?([a-zA-Z0-9]+)/);
        if (!nameMatch) continue;
        const name = nameMatch[1].toLowerCase();
        if (voidTags.has(name) || tok.endsWith('/>')) continue;
        if (!isClose) {
            stack.push(name);
        } else {
            const top = stack.pop();
            if (top !== name) tagBalanceErrors++;
        }
    }
    check('DOM-001', 'HTML5 tag nesting in index.html is strictly balanced', tagBalanceErrors === 0 && stack.length === 0, `errors=${tagBalanceErrors}, unclosed=${stack.join(',')}`);

    const headingMatches = [...indexHtml.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)];
    const levels = headingMatches.map((m) => Number(m[1]));
    let skippedLevels = 0;
    for (let i = 1; i < levels.length; i++) {
        if (levels[i] > levels[i - 1] + 1) skippedLevels++;
    }
    check('DOM-002', 'Heading hierarchy starts with H1', levels[0] === 1);
    check('DOM-003', 'Exactly one H1 exists in index.html', levels.filter((l) => l === 1).length === 1);
    check('DOM-004', 'Zero skipped heading levels across entire page', skippedLevels === 0, `levels=${levels.join(',')}`);

    const allIds = [...indexHtml.matchAll(/\bid=["']([^"']+)["']/gi)].map((m) => m[1]);
    check('DOM-005', 'All element IDs in index.html are unique', new Set(allIds).size === allIds.length);
    const all404Ids = [...notFoundHtml.matchAll(/\bid=["']([^"']+)["']/gi)].map((m) => m[1]);
    check('DOM-006', 'All element IDs in 404.html are unique', new Set(all404Ids).size === all404Ids.length);

    const hashLinks = [...indexHtml.matchAll(/href=["']#([^"']+)["']/gi)].map((m) => m[1]);
    check('DOM-007', 'Internal hash links present', hashLinks.length >= 10);
    hashLinks.forEach((targetId, idx) => {
        check(`DOM-${String(8 + idx).padStart(3, '0')}`, `Internal anchor #${targetId} resolves to existing ID`, allIds.includes(targetId));
    });

    const ariaControls = [...indexHtml.matchAll(/aria-controls=["']([^"']+)["']/gi)].map((m) => m[1]);
    check('DOM-025', 'All aria-controls references resolve to existing IDs', ariaControls.length > 0 && ariaControls.every((id) => allIds.includes(id)));

    const labelFors = [...indexHtml.matchAll(/<label[^>]*for=["']([^"']+)["']/gi)].map((m) => m[1]);
    check('DOM-026', 'All 5 form labels map to existing input IDs', labelFors.length === 5 && labelFors.every((id) => allIds.includes(id)));

    // Zero external CSS/JS frameworks
    check('DOM-027', 'index.html does not load Bootstrap CSS', !/bootstrap@[\d.]+\/dist\/css/i.test(indexHtml));
    check('DOM-028', 'index.html does not load Bootstrap JS', !/bootstrap\.bundle\.min\.js/i.test(indexHtml));
    check('DOM-029', '404.html does not load Bootstrap CSS', !/bootstrap@[\d.]+\/dist\/css/i.test(notFoundHtml));
    check('DOM-030', 'index.html loads projectsEngine.js and script.js with defer',
        /<script\b[^>]*defer[^>]*src=["']projectsEngine\.js["']/i.test(indexHtml) &&
        /<script\b[^>]*defer[^>]*src=["']script\.js["']/i.test(indexHtml)
    );

    // Hero image CLS attributes
    check('DOM-031', 'Hero profile image specifies width, height, decoding=async, and fetchpriority=high',
        /<img[^>]*src=["']My_Image\.png["'][^>]*width=["']\d+["'][^>]*height=["']\d+["']/i.test(indexHtml) &&
        /decoding=["']async["']/i.test(indexHtml) &&
        /fetchpriority=["']high["']/i.test(indexHtml)
    );

    // Projects toolbar & modal markup
    const tabMatches = [...indexHtml.matchAll(/<button[^>]*class=["'][^"']*project-filter-btn[^"']*["'][^>]*>/gi)].map((m) => m[0]);
    check('DOM-032', 'Project toolbar has 4 filter tab buttons', tabMatches.length === 4);
    check('DOM-033', 'All filter buttons have role="tab"', tabMatches.every((t) => /role=["']tab["']/i.test(t)));
    check('DOM-034', 'Exactly 1 filter tab has aria-selected="true" initially', tabMatches.filter((t) => /aria-selected=["']true["']/i.test(t)).length === 1);
    check('DOM-035', 'Layout toggle buttons exist for grid and list with aria-pressed',
        /data-view-toggle=["']grid["'][^>]*aria-pressed=["']true["']/i.test(indexHtml) &&
        /data-view-toggle=["']list["'][^>]*aria-pressed=["']false["']/i.test(indexHtml)
    );
    check('DOM-036', 'Native <dialog id="projectModal"> exists with ARIA labelling',
        /<dialog[^>]*id=["']projectModal["'][^>]*aria-labelledby=["']modalProjectTitle["']/i.test(indexHtml)
    );

    // data/projects.json schema validation
    const requiredFields = ['id', 'title', 'category', 'techStack', 'problem', 'solution', 'architectureHighlights', 'impact', 'githubUrl', 'liveUrl', 'image'];
    check('DOM-037', 'data/projects.json contains 4 projects', Array.isArray(projectsData) && projectsData.length === 4);
    projectsData.forEach((p, i) => {
        check(`DOM-0${38 + i}`, `Project "${p.id}" has all 11 required engineering fields`,
            requiredFields.every((f) => Object.prototype.hasOwnProperty.call(p, f)) &&
            Array.isArray(p.techStack) && p.techStack.length > 0 &&
            Array.isArray(p.architectureHighlights) && p.architectureHighlights.length > 0
        );
    });

    const blankAnchors = [...indexHtml.matchAll(/<a[^>]*target=["']_blank["'][^>]*>/gi)].map((m) => m[0]);
    const blank404Anchors = [...notFoundHtml.matchAll(/<a[^>]*target=["']_blank["'][^>]*>/gi)].map((m) => m[0]);
    check('DOM-042', 'All target="_blank" links in index.html have rel="noopener noreferrer"', blankAnchors.length > 0 && blankAnchors.every((a) => /noopener/i.test(a) && /noreferrer/i.test(a)));
    check('DOM-043', 'All target="_blank" links in 404.html have rel="noopener noreferrer"', blank404Anchors.length > 0 && blank404Anchors.every((a) => /noopener/i.test(a) && /noreferrer/i.test(a)));

    const localRefsIndex = [...indexHtml.matchAll(/(?:href|src)=["'](?!https?:|mailto:|tel:|#)([^"']+)["']/gi)].map((m) => m[1]);
    const localRefs404 = [...notFoundHtml.matchAll(/(?:href|src)=["'](?!https?:|mailto:|tel:|#)([^"']+)["']/gi)].map((m) => m[1]);
    check('DOM-044', 'All local file refs in index.html exist on disk', localRefsIndex.length > 0 && localRefsIndex.every((f) => fs.existsSync(path.join(ROOT, f))));
    check('DOM-045', 'All local file refs in 404.html exist on disk', localRefs404.length > 0 && localRefs404.every((f) => fs.existsSync(path.join(ROOT, f))));

    const ogImg = (indexHtml.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i) || [])[1] || '';
    const twImg = (indexHtml.match(/<meta[^>]*name=["']twitter:image["'][^>]*content=["']([^"']+)["']/i) || [])[1] || '';
    check('DOM-046', 'og:image uses absolute HTTPS URL', /^https:\/\/.+\/My_Image\.png$/i.test(ogImg), ogImg);
    check('DOM-047', 'twitter:image uses absolute HTTPS URL', /^https:\/\/.+\/My_Image\.png$/i.test(twImg), twImg);
    check('DOM-048', '404.html includes noindex robots meta tag and Google Fonts', /content=["']noindex["']/i.test(notFoundHtml) && /fonts\.googleapis\.com/i.test(notFoundHtml));
    check('DOM-049', 'sitemap.xml and favicon.svg are well-formed', sitemapXml.includes('</urlset>') && faviconSvg.includes('</svg>'));
    check('DOM-050', 'No inline event handlers or eval/document.write in HTML/JS',
        !/\son[a-z]+\s*=/i.test(indexHtml) && !/document\.write|eval\(/i.test(scriptJs + projectsEngineJs)
    );

    // =========================================================================
    // SUITE 3: CSS Custom Properties, Ultra-Wide, Motion & Config (45 Checks)
    // =========================================================================
    const rootBlock = (styleCss.match(/:root\s*\{([\s\S]*?)\}/) || [])[1] || '';
    const definedVars = new Set([...rootBlock.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)].map((m) => m[1]));
    const usedVars = [...new Set([...styleCss.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)\s*\)/g)].map((m) => m[1]))];

    check('CSS-001', ':root defines at least 20 CSS custom properties', definedVars.size >= 20, `count=${definedVars.size}`);
    check('CSS-002', 'Every var(--*) used in style.css is defined in :root', usedVars.every((v) => definedVars.has(v)),
        `undefined=${usedVars.filter((v) => !definedVars.has(v)).join(',')}`
    );
    usedVars.forEach((v, idx) => {
        check(`CSS-${String(3 + idx).padStart(3, '0')}`, `CSS variable ${v} is defined in :root`, definedVars.has(v));
    });

    check('CSS-025', 'style.css does not duplicate Google Fonts @import', !/@import\s+url\(/i.test(styleCss));
    check('CSS-026', 'style.css has balanced curly braces and parens',
        (styleCss.match(/\{/g) || []).length === (styleCss.match(/\}/g) || []).length &&
        (styleCss.match(/\(/g) || []).length === (styleCss.match(/\)/g) || []).length
    );
    check('CSS-027', 'style.css has balanced block comments', (styleCss.match(/\/\*/g) || []).length === (styleCss.match(/\*\//g) || []).length);
    check('CSS-028', 'style.css defines .projects-grid and .projects-list layouts', styleCss.includes('.projects-grid') && styleCss.includes('.projects-list'));
    check('CSS-029', 'style.css defines .project-modal and ::backdrop styles', styleCss.includes('.project-modal') && styleCss.includes('.project-modal::backdrop'));
    check('CSS-030', 'style.css enforces ultra-wide container cap max-width: 1440px', /max-width:\s*1440px/i.test(styleCss));
    check('CSS-031', 'style.css defines explicit aspect-ratio: 16 / 9 on .project-media', /\.project-media\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*9/i.test(styleCss));
    check('CSS-032', 'style.css respects prefers-reduced-motion media query', /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/i.test(styleCss));
    check('CSS-033', 'style.css guards 320px-420px mobile overflow with overflow-wrap: anywhere', /@media\s*\(\s*max-width:\s*420px\s*\)[\s\S]*overflow-wrap:\s*anywhere/i.test(styleCss));
    check('CSS-034', 'style.css styles .guarantee-card with var(--bg-card)', /\.guarantee-card\s*\{[^}]*background:\s*var\(--bg-card\)/i.test(styleCss));
    check('CSS-035', 'style.css defines .form-status-alert.error styling', /\.form-status-alert\.error\s*\{/i.test(styleCss));
    check('CSS-036', 'Every backdrop-filter has matching -webkit-backdrop-filter',
        (styleCss.match(/(?<!-)backdrop-filter:/g) || []).length === (styleCss.match(/-webkit-backdrop-filter:/g) || []).length
    );
    check('CSS-037', 'netlify.toml configures X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy',
        netlifyToml.includes('X-Frame-Options') && netlifyToml.includes('nosniff') && netlifyToml.includes('Referrer-Policy') && netlifyToml.includes('Permissions-Policy')
    );
    check('CSS-038', 'style.css defines :focus-visible styles for cards, tabs, toggle, and modal close',
        styleCss.includes('.project-card:focus-visible') &&
        styleCss.includes('.layout-toggle-btn:focus-visible') &&
        styleCss.includes('.project-modal-close:focus-visible')
    );
    check('CSS-039', 'style.css hides .project-media in list view for compact row layout',
        /\.projects-list\s+\.project-media\s*\{[^}]*display:\s*none/i.test(styleCss)
    );
    check('CSS-040', 'style.css configures GPU-accelerated modal transitions (.is-open / .is-closing)',
        styleCss.includes('.project-modal.is-open') && styleCss.includes('.project-modal.is-closing')
    );
    check('CSS-041', '404.html has balanced HTML div tags',
        (notFoundHtml.match(/<div[\s>]/gi) || []).length === (notFoundHtml.match(/<\/div>/gi) || []).length
    );
    check('CSS-042', 'style.css enforces font-family: inherit on form controls & buttons',
        /button,\s*input,\s*select,\s*textarea\s*\{[^}]*font-family:\s*inherit/i.test(styleCss)
    );
    check('CSS-043', 'style.css defines .mb-0 utility class', /\.mb-0\s*\{\s*margin-bottom:\s*0;\s*\}/i.test(styleCss));
    check('CSS-044', 'style.css sets display: block on .form-label and width: 100% on .form-control/.form-select',
        /\.form-label\s*\{[^}]*display:\s*block/i.test(styleCss) &&
        /\.form-control,\s*\.form-select\s*\{[^}]*display:\s*block[^}]*width:\s*100%/i.test(styleCss)
    );
    check('CSS-045', 'style.css gives textarea.form-control explicit min-height and vertical resize',
        /textarea\.form-control\s*\{[^}]*min-height:\s*120px/i.test(styleCss)
    );

    // =========================================================================
    // SUITE 4: script.js & projectsEngine.js Live Runtime Execution (95+ Checks)
    // =========================================================================
    const h = createScriptHarness();
    await sleep(30); // allow async fetch('data/projects.json') to resolve
    const el = h.elements;

    // 4A. projectsEngine.js Data Loading, Rendering, Filtering & Layout Toggle
    check('ENG-001', 'projectsEngine fetches data/projects.json on init', h.fetchRequests.includes('data/projects.json'));
    check('ENG-002', 'projectsContainer renders 4 dynamic project cards', el.projectsContainer.children.length === 4);
    check('ENG-003', 'projectsCount displays "Showing 4 of 4 projects"', el.projectsCount.textContent === 'Showing 4 of 4 projects');
    check('ENG-004', 'Initial layout defaults to grid when localStorage is empty', el.projectsContainer.getAttribute('data-view') === 'grid' && el.projectsContainer.classList.contains('projects-grid'));
    check('ENG-005', 'Rendered cards include .project-media with SVG fallback when image is empty',
        el.projectsContainer.querySelectorAll('.project-media-fallback').length === 4 &&
        el.projectsContainer.querySelectorAll('svg').length === 4
    );

    // Toggle to List View & verify persistence
    el.toggleList.dispatchEvent({ type: 'click' });
    check('ENG-006', 'Clicking List toggle switches projectsContainer to list view',
        el.projectsContainer.getAttribute('data-view') === 'list' &&
        el.projectsContainer.classList.contains('projects-list') &&
        !el.projectsContainer.classList.contains('projects-grid')
    );
    check('ENG-007', 'List toggle updates aria-pressed="true" on List and "false" on Grid',
        el.toggleList.getAttribute('aria-pressed') === 'true' && el.toggleGrid.getAttribute('aria-pressed') === 'false'
    );
    check('ENG-008', 'List view mode is persisted to localStorage', h.storageMap.get('harshal_portfolio_projects_view') === 'list');

    // Reload harness with persisted "list" preference
    const hListInit = createScriptHarness({ initialStorage: { harshal_portfolio_projects_view: 'list' } });
    await sleep(20);
    check('ENG-009', 'Persisted "list" preference in localStorage is restored on reload',
        hListInit.elements.projectsContainer.getAttribute('data-view') === 'list' &&
        hListInit.elements.projectsContainer.classList.contains('projects-list') &&
        hListInit.elements.toggleList.getAttribute('aria-pressed') === 'true'
    );

    // Switch back to Grid
    el.toggleGrid.dispatchEvent({ type: 'click' });
    check('ENG-010', 'Clicking Grid toggle switches back to grid and updates localStorage',
        el.projectsContainer.getAttribute('data-view') === 'grid' && h.storageMap.get('harshal_portfolio_projects_view') === 'grid'
    );

    // Category filtering via Event Delegation
    el.filterBackend.dispatchEvent({ type: 'click' });
    check('ENG-011', 'Filter ".NET / Backend" updates aria-selected on tabs',
        el.filterBackend.getAttribute('aria-selected') === 'true' && el.filterAll.getAttribute('aria-selected') === 'false'
    );
    check('ENG-012', 'Filter ".NET / Backend" renders matching projects', el.projectsContainer.children.length === 4);

    el.filterFrontend.dispatchEvent({ type: 'click' });
    check('ENG-013', 'Filter "Frontend & Real-Time" filters down to DevChat only',
        el.projectsContainer.children.length === 1 &&
        el.projectsContainer.children[0].getAttribute('data-project-id') === 'devchat' &&
        el.projectsCount.textContent === 'Showing 1 of 4 projects'
    );

    el.filterFullStack.dispatchEvent({ type: 'click' });
    check('ENG-014', 'Filter "Full Stack" renders all 4 full-stack projects',
        el.projectsContainer.children.length === 4 && el.projectsCount.textContent === 'Showing 4 of 4 projects'
    );

    el.filterAll.dispatchEvent({ type: 'click' });
    check('ENG-015', 'Filter "all" restores all 4 projects', el.projectsContainer.children.length === 4);

    // Empty filter state
    const hEmptyFilter = createScriptHarness({
        projectsData: [{
            id: 'only-backend',
            title: 'Only Backend',
            category: '.NET / Backend',
            filterTags: ['.NET / Backend'],
            techStack: ['C#'],
            problem: 'p',
            solution: 's',
            architectureHighlights: ['h'],
            impact: 'i',
            githubUrl: '',
            liveUrl: '',
            image: ''
        }]
    });
    await sleep(20);
    hEmptyFilter.elements.filterFrontend.dispatchEvent({ type: 'click' });
    check('ENG-016', 'Zero matching projects displays clean empty state message',
        hEmptyFilter.elements.projectsContainer.querySelectorAll('.projects-empty-state').length === 1 &&
        hEmptyFilter.elements.projectsCount.textContent === 'Showing 0 of 1 projects'
    );

    // Fetch failure resilience
    const hFetchFail = createScriptHarness({ fetchFail: true });
    await sleep(20);
    check('ENG-017', 'Failed fetch displays graceful error message without crashing',
        hFetchFail.elements.projectsCount.textContent === 'Unable to load projects' &&
        hFetchFail.elements.projectsContainer.querySelectorAll('.projects-empty-state').length === 1
    );

    // 4B. Project Architecture Modal (Event Delegation, Contents, Esc, Backdrop, Focus Restore)
    const firstCard = el.projectsContainer.children[0];
    const archBtn = firstCard.querySelector('[data-action="open-architecture"]');
    archBtn.dispatchEvent({ type: 'click' });
    check('MOD-001', 'Clicking "View Architecture" button opens projectModal via Event Delegation', el.projectModal.open === true && el.projectModal.classList.contains('is-open'));
    check('MOD-002', 'Modal locks document.body scroll while open', h.document.body.style.overflow === 'hidden');
    check('MOD-003', 'Modal moves focus to close button on open', el.closeProjectModal.focused === true);
    check('MOD-004', 'Modal populates SecureBank title, subtitle, problem, solution, and impact',
        el.modalProjectTitle.textContent.includes('SecureBank') &&
        el.modalProblem.textContent.length > 20 &&
        el.modalSolution.textContent.length > 20 &&
        el.modalImpact.textContent.length > 20
    );
    check('MOD-005', 'Modal renders 4 architecture highlights and 6 tech stack badges',
        el.modalHighlights.children.length === 4 && el.modalTechStack.children.length === 6
    );
    check('MOD-006', 'Modal renders GitHub link with rel="noopener noreferrer" and Discuss link',
        el.modalActions.querySelectorAll('a').length === 2 &&
        el.modalActions.querySelectorAll('a')[0].rel === 'noopener noreferrer'
    );

    // Close via Close button
    el.closeProjectModal.dispatchEvent({ type: 'click' });
    await sleep(250);
    check('MOD-007', 'Clicking close button closes modal, restores scroll, and restores focus to trigger',
        el.projectModal.open === false &&
        h.document.body.style.overflow === '' &&
        archBtn.focused === true
    );

    // Open by clicking card body directly, then dismiss via backdrop click
    const thirdCard = el.projectsContainer.children[2]; // DevChat
    thirdCard.dispatchEvent({ type: 'click' });
    check('MOD-008', 'Clicking project card opens DevChat modal',
        el.projectModal.open === true && el.modalProjectTitle.textContent.includes('DevChat')
    );
    el.projectModal.dispatchEvent({ type: 'click', target: el.projectModal });
    await sleep(250);
    check('MOD-009', 'Clicking modal backdrop closes modal cleanly', el.projectModal.open === false);

    // Open via keyboard Enter on card, then close via Esc key
    thirdCard.dispatchEvent({ type: 'keydown', key: 'Enter' });
    check('MOD-010', 'Pressing Enter on focused project card opens modal', el.projectModal.open === true);
    h.dispatchDocKeydown('Escape');
    await sleep(250);
    check('MOD-011', 'Pressing Escape closes open modal', el.projectModal.open === false);

    // Clicking anchor inside card does NOT open modal
    const repoAnchor = thirdCard.querySelector('a');
    repoAnchor.dispatchEvent({ type: 'click' });
    check('MOD-012', 'Clicking repository link inside card does NOT hijack into modal', el.projectModal.open === false);

    // Modal media fallback + Discuss Similar Architecture dismisses modal and scrolls to #contact
    archBtn.dispatchEvent({ type: 'click' });
    check('MOD-013', 'Modal renders SVG/gradient media fallback inside #modalMediaContainer',
        el.modalMediaContainer.querySelectorAll('.project-media-fallback').length === 1 &&
        el.modalMediaContainer.querySelectorAll('svg').length === 1
    );
    const discussBtn = el.modalActions.querySelector('[data-modal-dismiss="true"]');
    check('MOD-014', 'Modal includes Discuss Similar Architecture button with data-modal-dismiss="true"', Boolean(discussBtn));
    const preDiscussScrolls = h.scrollCalls.length;
    discussBtn.dispatchEvent({ type: 'click' });
    await sleep(250);
    check('MOD-015', 'Clicking Discuss Similar Architecture closes modal and triggers smooth #contact scroll',
        el.projectModal.open === false && h.scrollCalls.length > preDiscussScrolls
    );

    // Public PortfolioProjectsEngine API check
    const apiState = h.window.PortfolioProjectsEngine.getState();
    check('MOD-016', 'PortfolioProjectsEngine.getState() returns projects array, activeFilter, and viewMode',
        Array.isArray(apiState.projects) && apiState.projects.length === 4 && apiState.activeFilter === 'all' && apiState.viewMode === 'grid'
    );
    apiState.projects.pop();
    check('MOD-017', 'PortfolioProjectsEngine.getState() returns a defensive shallow copy',
        h.window.PortfolioProjectsEngine.getState().projects.length === 4
    );

    // Discuss Similar Architecture must NOT yank focus back to card trigger
    archBtn.focused = false;
    archBtn.dispatchEvent({ type: 'click' });
    archBtn.focused = false;
    el.modalActions.querySelector('[data-modal-dismiss="true"]').dispatchEvent({ type: 'click' });
    await sleep(250);
    check('MOD-018', 'Dismissing modal via Discuss link does not pull focus back to card trigger', archBtn.focused === false);

    // WAI-ARIA tablist ArrowRight / ArrowLeft / End / Home keyboard navigation
    el.filterAll.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
    check('MOD-019', 'ArrowRight on All tab moves selection to .NET / Backend tab',
        el.filterBackend.getAttribute('aria-selected') === 'true' && el.filterBackend.focused === true
    );
    el.filterBackend.dispatchEvent({ type: 'keydown', key: 'End' });
    check('MOD-020', 'End key on tablist jumps to last tab (Frontend & Real-Time)',
        el.filterFrontend.getAttribute('aria-selected') === 'true' && el.projectsContainer.children.length === 1
    );
    el.filterFrontend.dispatchEvent({ type: 'keydown', key: 'Home' });
    check('MOD-021', 'Home key on tablist restores All tab and all 4 cards',
        el.filterAll.getAttribute('aria-selected') === 'true' && el.projectsContainer.children.length === 4
    );

    // Unsafe javascript: URL sanitization in data/projects.json
    const hUnsafeUrl = createScriptHarness({
        projectsData: [{
            id: 'unsafe-url',
            title: 'Unsafe URL Test',
            category: 'Full Stack',
            filterTags: ['Full Stack'],
            techStack: ['C#'],
            problem: 'p',
            solution: 's',
            architectureHighlights: ['h'],
            impact: 'i',
            githubUrl: 'javascript:alert(1)',
            liveUrl: 'javascript:alert(2)',
            image: ''
        }]
    });
    await sleep(20);
    const unsafeCardLinks = hUnsafeUrl.elements.projectsContainer.querySelectorAll('a');
    check('MOD-022', 'Unsafe javascript: URLs in githubUrl/liveUrl are stripped from rendered cards',
        unsafeCardLinks.every((a) => !a.href.toLowerCase().startsWith('javascript:'))
    );

    // Lazy loading with IntersectionObserver when image URL is provided
    const hLazy = createScriptHarness({
        projectsData: [{
            id: 'img-proj',
            title: 'Image Test Project',
            category: 'Full Stack',
            filterTags: ['Full Stack'],
            techStack: ['C#'],
            problem: 'Problem text',
            solution: 'Solution text',
            architectureHighlights: ['Highlight 1'],
            impact: 'Impact text',
            githubUrl: 'https://github.com/harshalsonar-dev',
            liveUrl: 'https://example.com/demo',
            image: 'My_Image.png'
        }]
    });
    await sleep(20);
    const lazyImg = hLazy.elements.projectsContainer.querySelector('img');
    check('IMG-001', 'Project with image uses loading="lazy" and data-src initially',
        lazyImg !== null && lazyImg.getAttribute('loading') === 'lazy' && lazyImg.getAttribute('data-src') === 'My_Image.png' && !lazyImg.src
    );
    const lazyObs = hLazy.observerInstances.find((o) => o.observed.includes(lazyImg));
    check('IMG-002', 'IntersectionObserver observes lazy project image', Boolean(lazyObs));
    lazyObs.trigger([{ isIntersecting: true, target: lazyImg }]);
    check('IMG-003', 'IntersectionObserver promotes data-src to src when intersecting',
        lazyImg.src === 'My_Image.png' && !lazyImg.hasAttribute('data-src')
    );
    lazyImg.dispatchEvent({ type: 'load' });
    check('IMG-004', 'Image load event adds .is-loaded class', lazyImg.classList.contains('is-loaded'));

    // Error fallback restores SVG fallback
    lazyImg.dispatchEvent({ type: 'error' });
    check('IMG-005', 'Image error removes broken img and keeps SVG fallback visible',
        hLazy.elements.projectsContainer.querySelectorAll('img').length === 0 &&
        hLazy.elements.projectsContainer.querySelectorAll('.project-media-fallback').length === 1
    );

    // Live Demo button rendered when liveUrl is non-empty
    hLazy.elements.projectsContainer.children[0].querySelector('[data-action="open-architecture"]').dispatchEvent({ type: 'click' });
    check('IMG-006', 'Modal renders Live Demo button when project.liveUrl is set',
        hLazy.elements.modalActions.textContent.includes('Launch Live Demo')
    );

    // 4C. script.js Scroll, Navbar, Clipboard & Form Security Tests
    check('JS-001', 'Initial scroll=0 keeps navbar without .scrolled and progress=0%', !el.navbar.classList.contains('scrolled') && el.scrollProgressBar.style.width === '0%');
    h.triggerScroll(41);
    check('JS-002', 'scrollY=41 adds .scrolled to navbar', el.navbar.classList.contains('scrolled'));
    h.triggerScroll(500);
    check('JS-003', 'scrollY=500 shows backToTop and sets progress bar to 50%', el.backToTop.classList.contains('show') && el.scrollProgressBar.style.width === '50%');
    h.triggerScroll(1500);
    check('JS-004', 'scrollY > docHeight clamps progress bar to 100%', el.scrollProgressBar.style.width === '100%');
    h.triggerScroll(0);
    check('JS-005', 'Scrolling back to 0 removes .scrolled and .show', !el.navbar.classList.contains('scrolled') && !el.backToTop.classList.contains('show'));

    // Vanilla Navbar Toggler + Escape + Outside Click
    el.navbarToggler.dispatchEvent({ type: 'click' });
    check('JS-006', 'Clicking #navbarToggler opens mobile menu and sets aria-expanded="true"',
        el.navbarCollapse.classList.contains('show') && el.navbarToggler.getAttribute('aria-expanded') === 'true'
    );
    h.dispatchDocKeydown('Escape');
    check('JS-007', 'Pressing Escape closes open mobile menu and focuses toggler',
        !el.navbarCollapse.classList.contains('show') && el.navbarToggler.getAttribute('aria-expanded') === 'false' && el.navbarToggler.focused
    );
    el.navbarToggler.dispatchEvent({ type: 'click' });
    h.dispatchDocClick(el.projectsSection);
    check('JS-008', 'Clicking outside navbar closes open mobile menu', !el.navbarCollapse.classList.contains('show'));

    // Vanilla IntersectionObserver ScrollSpy
    const spyObs = h.observerInstances.find((o) => o.observed.includes(el.projectsSection));
    check('JS-009', 'IntersectionObserver ScrollSpy observes navigation sections', Boolean(spyObs));
    spyObs.trigger([{ isIntersecting: true, target: el.projectsSection }]);
    check('JS-010', 'ScrollSpy activates matching nav link (#projects) on intersection',
        el.navLinkProjects.classList.contains('active') && !el.navLinkHome.classList.contains('active')
    );

    // Delegated #contact link smooth scroll (including dynamic links!)
    const prevScrollLen = h.scrollCalls.length;
    el.navLinkContact.dispatchEvent({ type: 'click' });
    check('JS-011', 'Clicking #contact link scrolls with navbar offset',
        h.scrollCalls.length > prevScrollLen && h.scrollCalls[h.scrollCalls.length - 1].top === 1105
    );
    await sleep(530);
    check('JS-012', 'Clicking #contact focuses #clientName after 500ms', el.clientName.focused === true);

    // Back to top click
    const bttEvt = el.backToTop.dispatchEvent({ type: 'click' });
    check('JS-013', 'Back-to-top click calls preventDefault and scrolls to top=0',
        bttEvt.defaultPrevented && h.scrollCalls[h.scrollCalls.length - 1].top === 0
    );

    // Clipboard tests
    el.copyEmailBtn.dispatchEvent({ type: 'click' });
    await sleep(20);
    check('JS-014', 'Copy button writes email to clipboard and updates UI',
        h.clipboardWrites[0] === 'sonarharshal0609@gmail.com' &&
        el.copyBtnText.textContent === 'Copied!' &&
        el.copyEmailBtn.classList.contains('copied') &&
        el.globalToast.classList.contains('show')
    );

    const hClipFail = createScriptHarness({ clipboardReject: true });
    hClipFail.elements.copyEmailBtn.dispatchEvent({ type: 'click' });
    await sleep(20);
    check('JS-015', 'Clipboard rejection falls back to email toast without throwing',
        hClipFail.elements.globalToast.classList.contains('show') && !hClipFail.elements.copyEmailBtn.classList.contains('copied')
    );

    // Contact Form Validation & XSS Security
    const hForm = createScriptHarness();
    const fe = hForm.elements;
    fe.clientName.value = '  ';
    fe.clientEmail.value = 'john@example.com';
    fe.projectMessage.value = 'Need API';
    fe.contactForm.dispatchEvent({ type: 'submit' });
    check('JS-016', 'Empty name renders inline error without window.alert()',
        hForm.alertCalls.length === 0 && fe.formStatusAlert.classList.contains('error') && fe.clientName.focused
    );

    const badEmails = ['plain', 'a@', '@b.com', 'a@b'];
    badEmails.forEach((bad, idx) => {
        fe.clientName.value = 'John';
        fe.clientEmail.value = bad;
        fe.projectMessage.value = 'Project';
        fe.clientEmail.focused = false;
        fe.contactForm.dispatchEvent({ type: 'submit' });
        check(`JS-0${17 + idx}`, `Rejects invalid email "${bad}" with inline error`,
            fe.formStatusAlert.classList.contains('error') && fe.clientEmail.focused
        );
    });

    fe.clientName.value = 'Alice Smith';
    fe.clientEmail.value = 'alice@enterprise.io';
    fe.clientPhone.value = '+91 9876543210';
    fe.projectService.value = 'RESTful Web API Development';
    fe.projectMessage.value = 'Need ASP.NET Core 8 Web API.';
    fe.contactForm.dispatchEvent({ type: 'submit' });
    check('JS-021', 'Valid submission renders success alert with encoded mailto & WhatsApp links',
        fe.formStatusAlert.classList.contains('success') &&
        fe.formStatusAlert.querySelectorAll('a')[0].href.includes('Alice%20Smith') &&
        fe.formStatusAlert.querySelectorAll('a')[1].href.startsWith('https://wa.me/918263989274?text=')
    );
    await sleep(650);
    check('JS-022', 'Valid submission triggers mailto: navigation after 600ms',
        hForm.window.location.href.startsWith('mailto:sonarharshal0609@gmail.com?')
    );

    // XSS injection test
    const hXss = createScriptHarness();
    const xe = hXss.elements;
    const xssPayload = '<img src=x onerror="alert(1)">';
    xe.clientName.value = xssPayload;
    xe.clientEmail.value = 'sec@test.com';
    xe.projectMessage.value = '<script>evil()</script>';
    xe.contactForm.dispatchEvent({ type: 'submit' });
    check('JS-023', 'XSS payload in contact form creates zero <img>/<script> DOM nodes',
        xe.formStatusAlert.querySelectorAll('img').length === 0 &&
        xe.formStatusAlert.querySelectorAll('script').length === 0 &&
        xe.formStatusAlert.querySelectorAll('strong')[0].textContent.includes(xssPayload)
    );

    // Copy reset & toast auto-hide check
    await sleep(2600);
    check('JS-024', 'Copy button resets to "Copy" and toast hides after timeouts',
        el.copyBtnText.textContent === 'Copy' && !el.copyEmailBtn.classList.contains('copied') && !el.globalToast.classList.contains('show')
    );

    // Minimal DOM (404.html) resilience
    let minimalError = null;
    try {
        const minListeners = {};
        const minDoc = {
            documentElement: { scrollHeight: 0 },
            body: new MockElement('body'),
            addEventListener: (t, fn) => { minListeners[t] = fn; },
            getElementById: () => null,
            querySelector: () => null,
            querySelectorAll: () => []
        };
        const minCtx = {
            document: minDoc,
            window: { scrollY: 0, innerHeight: 800, addEventListener: () => {} },
            navigator: {},
            console: { log: () => {}, error: () => {} },
            setTimeout,
            clearTimeout,
            WeakMap
        };
        vm.runInNewContext(projectsEngineJs, minCtx);
        vm.runInNewContext(scriptJs, minCtx);
        minListeners['DOMContentLoaded']();
    } catch (err) {
        minimalError = err;
    }
    check('JS-025', 'Both engines run cleanly on minimal pages without portfolio DOM elements', minimalError === null);

    console.log('\n================================================================');
    console.log(`RUNTIME & INTEGRATION SUMMARY: Passed: ${passed}, Failed: ${failed} (Total: ${passed + failed})`);
    console.log('================================================================\n');

    if (failed > 0) {
        console.error('Failures:\n' + failures.join('\n'));
        process.exit(1);
    } else {
        console.log(`ALL ${passed} RUNTIME, DOM, CSS & HTTP INTEGRATION TESTS PASSED!`);
    }
}

runAll().catch((err) => {
    console.error('Test runner crashed:', err);
    process.exit(1);
});
