const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const ROOT = path.resolve(__dirname);

const MIME_TYPES = {
    '.html': 'text/html; charset=UTF-8',
    '.css': 'text/css; charset=UTF-8',
    '.js': 'application/javascript; charset=UTF-8',
    '.json': 'application/json; charset=UTF-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.ico': 'image/x-icon',
    '.txt': 'text/plain; charset=UTF-8',
    '.xml': 'application/xml; charset=UTF-8',
    '.woff2': 'font/woff2'
};

function sendNotFound(res) {
    const notFoundPath = path.join(ROOT, '404.html');
    fs.readFile(notFoundPath, (err, content) => {
        if (err) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=UTF-8' });
            return res.end('404 Not Found');
        }
        res.writeHead(404, {
            'Content-Type': 'text/html; charset=UTF-8',
            'Content-Length': content.length,
            'Cache-Control': 'no-cache'
        });
        res.end(content);
    });
}

const BLOCKED_FILES = new Set([
    'server.js',
    'run_500_tests.js',
    'run_200_runtime_tests.js'
]);

function createPortfolioServer() {
    return http.createServer((req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405, {
                'Content-Type': 'text/plain; charset=UTF-8',
                'Allow': 'GET, HEAD'
            });
            return res.end('405 Method Not Allowed');
        }

        const rawUrl = req.url || '/';
        const rawPathPart = rawUrl.split('?')[0].split('#')[0];

        let decodedRawPath;
        try {
            decodedRawPath = decodeURIComponent(rawPathPart);
        } catch (err) {
            res.writeHead(400, { 'Content-Type': 'text/plain; charset=UTF-8' });
            return res.end('400 Bad Request');
        }

        // Reject explicit path traversal attempts before URL normalization
        const rawSegments = decodedRawPath.split(/[\\/]+/);
        if (rawSegments.includes('..')) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=UTF-8' });
            return res.end('403 Forbidden');
        }

        let pathname;
        try {
            const parsedUrl = new URL(rawUrl, 'http://localhost');
            pathname = decodeURIComponent(parsedUrl.pathname);
        } catch (err) {
            res.writeHead(400, { 'Content-Type': 'text/plain; charset=UTF-8' });
            return res.end('400 Bad Request');
        }

        if (pathname === '/') {
            pathname = '/index.html';
        }

        const safePath = path.resolve(ROOT, '.' + pathname);

        if (safePath !== ROOT && !safePath.startsWith(ROOT + path.sep)) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=UTF-8' });
            return res.end('403 Forbidden');
        }

        // Block dotfiles, hidden directories (e.g. .git, .vscode), and internal server/test scripts
        const relativePath = path.relative(ROOT, safePath);
        if (
            relativePath.split(path.sep).some(segment => segment.startsWith('.')) ||
            BLOCKED_FILES.has(relativePath)
        ) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=UTF-8' });
            return res.end('403 Forbidden');
        }

        fs.stat(safePath, (err, stats) => {
            if (err || !stats.isFile()) {
                return sendNotFound(res);
            }

            const ext = path.extname(safePath).toLowerCase();
            const contentType = MIME_TYPES[ext] || 'application/octet-stream';

            res.writeHead(200, {
                'Content-Type': contentType,
                'Content-Length': stats.size,
                'Cache-Control': 'no-cache',
                'X-Content-Type-Options': 'nosniff'
            });

            if (req.method === 'HEAD') {
                return res.end();
            }

            const stream = fs.createReadStream(safePath);
            stream.on('error', () => {
                if (!res.headersSent) {
                    res.writeHead(500, { 'Content-Type': 'text/plain; charset=UTF-8' });
                }
                res.end('500 Internal Server Error');
            });
            stream.pipe(res);
        });
    });
}

const server = createPortfolioServer();

if (require.main === module) {
    server.listen(PORT, () => {
        console.log(`Portfolio server is running at http://localhost:${PORT}`);
    });
}

module.exports = {
    server,
    createPortfolioServer,
    MIME_TYPES,
    ROOT
};
