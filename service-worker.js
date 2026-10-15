// service-worker.js - Espaço Guanais
// Cacheia o "app shell" (HTML/CSS/JS/ícones) para carregamento rápido e uso
// parcialmente offline. Chamadas de API (api/*.php) NUNCA são cacheadas -
// sempre vão direto pra rede, para nunca servir dados de paciente/financeiro
// desatualizados ou de outra sessão.

const CACHE_NAME = 'espaco-guanais-v13';
const APP_SHELL = [
    './',
    'index.html',
    'css/style.css?v=11',
    'js/core.js?v=18',
    'js/dashboard.js?v=18',
    'js/pacientes.js?v=18',
    'js/agenda.js?v=18',
    'js/financeiro.js?v=18',
    'js/atendimentos.js?v=18',
    'js/importar-exportar.js?v=18',
    'js/relatorios.js?v=18',
    'js/backup.js?v=18',
    'js/app.js?v=18',
    'icons/icon-192.png',
    'icons/icon-512.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(APP_SHELL))
            .catch(() => {}) // não falha a instalação se algum asset opcional não carregar
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k.startsWith('espaco-guanais-') && k !== CACHE_NAME).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    const scope = new URL(self.registration.scope);
    if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname) || url.pathname.endsWith('/iniciar.html')) return;

    // Nunca interceptar chamadas de API - sempre buscar da rede
    if (url.pathname.includes('/api/')) {
        return;
    }

    // Só cachear GET; outros métodos passam direto
    if (event.request.method !== 'GET') {
        return;
    }

    event.respondWith(
        caches.match(event.request).then((cached) => {
            const buscaRede = fetch(event.request, { cache: 'no-store' })
                .then((response) => {
                    if (response && response.status === 200 && response.type === 'basic') {
                        const copia = response.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copia));
                    }
                    return response;
                })
                .catch(() => cached || Response.error());
            return buscaRede;
        })
    );
});
