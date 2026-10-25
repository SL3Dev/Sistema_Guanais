/**
 * core.js - API, dados globais, autenticação, usuários, configurações e utilitários
 * Espaço Guanais - Sistema de Gestão Clínica
 * Scripts clássicos carregados em ordem pelo index.html (escopo global compartilhado).
 */

// script.js
// Sistema de Gestão Clínica Espaço Guanais - Versão com API

// ====================== CONFIGURAÇÃO DA API ======================
const API_BASE_URL = 'api/';

// ====================== DADOS GLOBAIS ======================
let dados = { pacientes: [], atendimentos: [], financeiro: [], despesas: [] };
let usuarioLogado = null;
let sistemaInicializado = false;

// ====================== PWA ======================
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('service-worker.js').catch(() => {});
    });
}

// ====================== MICROINTERAÇÕES ======================

function prefereReduzirMovimento() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Anima um número de 0 até valorFinal dentro do elemento (usado nos cards do Dashboard)
function animarContador(el, valorFinal, opcoes = {}) {
    if (!el) return;
    const duracao = opcoes.duracao || 600;
    const formatar = opcoes.formatar || (v => Math.round(v).toLocaleString('pt-BR'));

    // Garante o valor final correto mesmo se requestAnimationFrame nunca disparar
    // (aba em segundo plano, navegador que pausa rAF, etc.) - a animação, quando
    // roda, sobrescreve isso rapidamente com a contagem visual.
    el.textContent = formatar(valorFinal);

    if (prefereReduzirMovimento()) {
        return;
    }

    const inicioTempo = performance.now();
    function passo(agora) {
        const progresso = Math.min((agora - inicioTempo) / duracao, 1);
        const valorAtual = valorFinal * progresso;
        el.textContent = formatar(valorAtual);
        if (progresso < 1) {
            requestAnimationFrame(passo);
        } else {
            el.textContent = formatar(valorFinal);
        }
    }
    requestAnimationFrame(passo);
}

// Preenche um <tbody> com linhas de skeleton (placeholder pulsante) enquanto os dados carregam
function mostrarSkeletonTabela(tbodyId, colunas, linhas = 4) {
    const tbody = document.getElementById(tbodyId);
    if (!tbody) return;
    const celulas = Array.from({ length: colunas }, () => '<td><span class="skeleton-bar"></span></td>').join('');
    tbody.innerHTML = Array.from({ length: linhas }, () => `<tr>${celulas}</tr>`).join('');
}

// ====================== STAGGER ENTRANCE ======================
// Aplica animação em cascata nos filhos diretos de um container
function aplicarStaggerEntrance(containerSelector) {
    if (prefereReduzirMovimento()) return;
    const container = document.querySelector(containerSelector);
    if (!container) return;
    // Remove e re-adiciona a classe para reiniciar a animação
    container.classList.remove('reveal-stagger');
    void container.offsetWidth; // força reflow
    container.classList.add('reveal-stagger');
}

// ====================== BARRA DE PROGRESSO ======================
let _loadingBarEl = null;
function mostrarLoadingBar() {
    if (prefereReduzirMovimento()) return;
    if (!_loadingBarEl) {
        _loadingBarEl = document.createElement('div');
        _loadingBarEl.className = 'loading-bar';
        _loadingBarEl.style.width = '0%';
        document.body.appendChild(_loadingBarEl);
    }
    _loadingBarEl.style.width = '70%';
    _loadingBarEl.style.opacity = '1';
}
function esconderLoadingBar() {
    if (!_loadingBarEl) return;
    _loadingBarEl.style.width = '100%';
    setTimeout(() => {
        if (_loadingBarEl) {
            _loadingBarEl.style.opacity = '0';
            setTimeout(() => {
                if (_loadingBarEl) _loadingBarEl.style.width = '0%';
            }, 300);
        }
    }, 200);
}

// ====================== PALETA DE COMANDO (Ctrl+K / Cmd+K) ======================
let paletaIndiceAtivo = 0;
let paletaItens = [];

function comandosNavegacaoPaleta() {
    return Array.from(document.querySelectorAll('#mainTab .nav-link')).map(btn => ({
        tipo: 'navegar',
        titulo: btn.getAttribute('title') || btn.textContent.trim(),
        icone: btn.querySelector('i')?.className || 'ph ph-arrow-right',
        acao: () => irParaAba(btn.getAttribute('data-bs-target').replace('#', ''))
    }));
}

function comandosAcoesRapidas() {
    const base = [
        { tipo: 'acao', titulo: 'Novo Paciente', icone: 'ph ph-user-plus', acao: () => { irParaAba('pacientes'); abrirNovoPaciente(); } },
        { tipo: 'acao', titulo: 'Novo Atendimento', icone: 'ph ph-plus-circle', acao: () => irParaAba('novoAtendimento') },
        { tipo: 'acao', titulo: 'Aplicar PHQ-9 (Depressão)', icone: 'ph ph-clipboard-text', acao: () => abrirNovaEscala('PHQ-9') },
        { tipo: 'acao', titulo: 'Aplicar GAD-7 (Ansiedade)', icone: 'ph ph-clipboard-text', acao: () => abrirNovaEscala('GAD-7') },
        { tipo: 'acao', titulo: 'Enviar Lembrete WhatsApp', icone: 'ph ph-whatsapp-logo', acao: () => abrirModalLembrete() },
        { tipo: 'acao', titulo: 'Alternar tema claro/escuro', icone: 'ph ph-circle-half', acao: () => toggleTheme() },
        { tipo: 'acao', titulo: 'Sair do sistema', icone: 'ph ph-sign-out', acao: () => sairSistema() },
    ];
    // Comandos contextuais baseados na aba ativa
    const abaAtiva = document.querySelector('#mainTab .nav-link.active')?.dataset?.bsTarget?.replace('#', '');
    if (abaAtiva === 'pacientes') {
        base.push({ tipo: 'acao', titulo: 'Buscar Paciente por Nome', icone: 'ph ph-magnifying-glass', acao: () => { const el = document.getElementById('buscaPacientes'); if (el) el.focus(); } });
    }
    if (abaAtiva === 'agenda') {
        base.push({ tipo: 'acao', titulo: 'Agendar Retorno', icone: 'ph ph-calendar-plus', acao: () => irParaAba('novoAtendimento') });
    }
    return base;
}

function comandosPacientesPaleta(termo) {
    if (!termo || termo.length < 2) return [];
    const t = termo.toLowerCase();
    return (dados.pacientes || [])
        .filter(p => p.nome.toLowerCase().includes(t) || (p.cpf && p.cpf.includes(t)))
        .slice(0, 5)
        .map(p => ({
            tipo: 'paciente',
            titulo: p.nome,
            subtitulo: p.telefone || 'Sem telefone',
            icone: 'ph ph-user',
            acao: () => { irParaAba('pacientes'); navigateBySearch(p.id); }
        }));
}

function renderPaleta(termo = '') {
    const t = termo.trim().toLowerCase();
    const todos = [...comandosNavegacaoPaleta(), ...comandosAcoesRapidas()];
    const filtrados = t
        ? todos.filter(c => c.titulo.toLowerCase().includes(t))
        : todos;
    const pacientes = comandosPacientesPaleta(termo);

    paletaItens = [...pacientes, ...filtrados];
    paletaIndiceAtivo = 0;

    const resultsEl = document.getElementById('commandPaletteResults');
    if (!resultsEl) return;

    if (paletaItens.length === 0) {
        resultsEl.innerHTML = '<div class="command-palette-empty">Nada encontrado</div>';
        return;
    }

    let html = '';
    if (pacientes.length > 0) {
        html += '<div class="command-palette-group-label">Pacientes</div>';
        pacientes.forEach((item, i) => {
            html += itemPaletaHTML(item, i);
        });
    }
    html += '<div class="command-palette-group-label">Ações</div>';
    filtrados.forEach((item, i) => {
        html += itemPaletaHTML(item, pacientes.length + i);
    });

    resultsEl.innerHTML = html;
}

function itemPaletaHTML(item, index) {
    const ativo = index === paletaIndiceAtivo ? ' is-active' : '';
    const subtitulo = item.subtitulo ? `<small class="text-muted ms-auto">${item.subtitulo}</small>` : '';
    return `<div class="command-palette-item${ativo}" data-index="${index}" onclick="executarComandoPaleta(${index})">
        <i class="${item.icone}"></i><span>${item.titulo}</span>${subtitulo}
    </div>`;
}

function atualizarSelecaoPaleta() {
    document.querySelectorAll('.command-palette-item').forEach(el => {
        el.classList.toggle('is-active', Number(el.dataset.index) === paletaIndiceAtivo);
    });
    const ativo = document.querySelector('.command-palette-item.is-active');
    if (ativo) ativo.scrollIntoView({ block: 'nearest' });
}

function executarComandoPaleta(index) {
    const item = paletaItens[index];
    if (!item) return;
    fecharPaleta();
    item.acao();
}

function abrirPaleta() {
    const overlay = document.getElementById('commandPalette');
    const input = document.getElementById('commandPaletteInput');
    if (!overlay || !input) return;
    overlay.style.display = 'flex';
    input.value = '';
    renderPaleta('');
    setTimeout(() => input.focus(), 0);
}

function fecharPaleta() {
    const overlay = document.getElementById('commandPalette');
    if (overlay) overlay.style.display = 'none';
}

document.addEventListener('keydown', function(e) {
    const paletaAberta = document.getElementById('commandPalette')?.style.display === 'flex';
    const sistemaAtivo = document.getElementById('appScreen')?.style.display !== 'none';

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && sistemaAtivo) {
        e.preventDefault();
        paletaAberta ? fecharPaleta() : abrirPaleta();
        return;
    }

    if (!paletaAberta) return;

    if (e.key === 'Escape') {
        fecharPaleta();
    } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        paletaIndiceAtivo = Math.min(paletaIndiceAtivo + 1, paletaItens.length - 1);
        atualizarSelecaoPaleta();
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        paletaIndiceAtivo = Math.max(paletaIndiceAtivo - 1, 0);
        atualizarSelecaoPaleta();
    } else if (e.key === 'Enter') {
        e.preventDefault();
        executarComandoPaleta(paletaIndiceAtivo);
    }
});

document.addEventListener('DOMContentLoaded', function() {
    const paletaInput = document.getElementById('commandPaletteInput');
    if (paletaInput) {
        paletaInput.addEventListener('input', () => renderPaleta(paletaInput.value));
    }
});

// ====================== GRÁFICOS E UI ======================
let chartFaturamento = null;
let chartStatus = null;
let chartUnidade = null;

function initCharts() {
    const ultimosMeses = obterResumoFaturamento6Meses();
    const statusResumo = obterResumoStatusSessao();
    const unidadeResumo = obterResumoUnidades();

    // 1. Gráfico de Faturamento
    const ctxFaturamento = document.getElementById('chartFaturamento');
    if (ctxFaturamento) {
        if (chartFaturamento) chartFaturamento.destroy();
        chartFaturamento = new Chart(ctxFaturamento, {
            type: 'bar',
            data: {
                labels: ultimosMeses.labels,
                datasets: [{
                    label: 'Faturamento',
                    data: ultimosMeses.valores,
                    backgroundColor: 'rgba(99, 134, 119, 0.75)',
                    borderColor: '#638677',
                    borderWidth: 1,
                    borderRadius: 5
                }]
            },
            options: { responsive: true, scales: { y: { beginAtZero: true } } }
        });
    }

    // 2. Gráfico de Status
    const ctxStatus = document.getElementById('chartStatus');
    if (ctxStatus) {
        if (chartStatus) chartStatus.destroy();
        chartStatus = new Chart(ctxStatus, {
            type: 'pie',
            data: {
                labels: ['Confirmado', 'Falta', 'Exceção'],
                datasets: [{
                    data: [statusResumo.confirmado, statusResumo.falta, statusResumo.excecao],
                    backgroundColor: ['#4F6D60', '#C1554A', '#C08A5C']
                }]
            },
            options: { responsive: true }
        });
    }

    // 3. Gráfico de Unidades
    const ctxUnidade = document.getElementById('chartUnidade');
    if (ctxUnidade) {
        if (chartUnidade) chartUnidade.destroy();
        chartUnidade = new Chart(ctxUnidade, {
            type: 'doughnut',
            data: {
                labels: ['ANIMO', 'ESPAÇO GUANAIS'],
                datasets: [{
                    data: [unidadeResumo.animo, unidadeResumo.guanais],
                    backgroundColor: ['#5B8A9A', '#638677']
                }]
            },
            options: { responsive: true }
        });
    }
}

function obterResumoStatusSessao() {
    const base = Array.isArray(dados.atendimentos) ? dados.atendimentos : [];
    const confirmado = base.filter(a => a.status === 'Confirmado').length;
    const falta = base.filter(a => a.status === 'Falta').length;
    const excecao = base.filter(a => ['Exceção Justificada', 'Excecao Justificada'].includes(a.status)).length;
    return { confirmado, falta, excecao };
}

function obterResumoUnidades() {
    const base = Array.isArray(dados.atendimentos) ? dados.atendimentos : [];
    const animo = base.filter(a => a.unidade === 'ANIMO').length;
    const guanais = base.filter(a => a.unidade === 'ESPAÇO GUANAIS').length;
    return { animo, guanais };
}

function obterResumoFaturamento6Meses() {
    const labels = [];
    const valores = [];
    const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const hoje = new Date();

    for (let i = 5; i >= 0; i--) {
        const ref = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
        const key = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, '0')}`;
        labels.push(meses[ref.getMonth()]);

        const totalMes = (dados.financeiro || [])
            .filter(f => formataDataISO(f.data || '').startsWith(key))
            .reduce((acc, f) => acc + parseFloat(f.valor || 0), 0);
        valores.push(Number(totalMes.toFixed(2)));
    }

    return { labels, valores };
}

// Funções do Prontuário
async function abrirProntuario(id) {
    irParaAba('prontuario');
    await carregarProntuarioNoModulo(id);
}

async function salvarEvolucaoProntuario(id) {
    const evolucao = document.getElementById('prontuarioEvolucao').value;
    
    try {
        const result = await apiRequest('atendimentos.php', 'PATCH', {
            id_atendimento: id,
            evolucao: evolucao
        });
        
        if (result.success) {
            mostrarToast('Prontuário salvo com sucesso');
            renderAgenda();
            renderProntuarioLista();
        }
    } catch (error) {
        console.error(error);
    }
}

// ====================== BUSCA GLOBAL ======================
function handleGlobalSearch() {
    const term = document.getElementById('globalSearch').value.toLowerCase();
    const resultsDiv = document.getElementById('globalSearchResults');
    
    if (term.length < 2) {
        resultsDiv.classList.add('d-none');
        return;
    }
    
    const filtered = dados.pacientes.filter(p => 
        p.nome.toLowerCase().includes(term) || 
        (p.cpf && p.cpf.includes(term))
    ).slice(0, 5);
    
    if (filtered.length > 0) {
        resultsDiv.innerHTML = filtered.map(p => `
            <div class="p-3 border-bottom result-item" onclick="navigateBySearch('${p.id}')" style="cursor: pointer;">
                <div class="fw-bold">${p.nome}</div>
                <small class="text-muted">${p.telefone || 'Sem telefone'}</small>
            </div>
        `).join('');
        resultsDiv.classList.remove('d-none');
    } else {
        resultsDiv.innerHTML = '<div class="p-3 text-muted">Nenhum paciente encontrado.</div>';
        resultsDiv.classList.remove('d-none');
    }
}

function navigateBySearch(pacienteId) {
    document.getElementById('globalSearchResults').classList.add('d-none');
    document.getElementById('globalSearch').value = '';
    
    selectModule('pacientes');
    editarPaciente(pacienteId);
}

// ====================== GESTÃO DE ARQUIVOS ======================
async function abrirModalArquivos() {
    const pacienteId = document.getElementById('pacId').value;
    if (!pacienteId) return;
    
    const modal = new bootstrap.Modal(document.getElementById('modalArquivos'));
    modal.show();
    
    await carregarArquivosPaciente(pacienteId);
}

async function carregarArquivosPaciente(pacienteId) {
    const tbody = document.getElementById('listaArquivosPaciente');
    tbody.innerHTML = '<tr><td colspan="4" class="text-center py-3">Carregando...</td></tr>';
    
    try {
        const result = await apiRequest(`arquivos.php?paciente_id=${pacienteId}`);
        if (result.success) {
            if (result.data.length === 0) {
                tbody.innerHTML = '<tr><td colspan="4" class="text-center py-3 text-muted">Nenhum arquivo anexado.</td></tr>';
                return;
            }
            
            tbody.innerHTML = result.data.map(arq => `
                <tr>
                    <td><i class="ph ph-file-text me-2"></i>${arq.nome_original}</td>
                    <td>${formataDataBR(arq.criado_em.split(' ')[0])}</td>
                    <td>${(arq.tamanho / 1024).toFixed(1)} KB</td>
                    <td class="text-center">
                        <a href="${API_BASE_URL}arquivos.php?download=${arq.id}" target="_blank" rel="noopener" class="btn btn-sm btn-outline-primary me-1" title="Abrir arquivo"><i class="ph ph-eye"></i></a>
                        <button class="btn btn-sm btn-outline-danger" onclick="excluirArquivoPaciente(${arq.id}, '${pacienteId}')" title="Excluir arquivo"><i class="ph ph-trash"></i></button>
                    </td>
                </tr>
            `).join('');
        }
    } catch (error) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-center py-3 text-danger">Erro ao carregar arquivos.</td></tr>';
    }
}

async function uploadArquivoPaciente() {
    const pacienteId = document.getElementById('pacId').value;
    const fileInput = document.getElementById('inputArquivoPaciente');
    
    if (!fileInput.files[0]) {
        mostrarToast('Selecione um arquivo', 'warning');
        return;
    }
    
    const formData = new FormData();
    formData.append('arquivo', fileInput.files[0]);
    formData.append('paciente_id', pacienteId);
    
    try {
        const response = await fetch('api/arquivos.php', {
            method: 'POST',
            body: formData,
            credentials: 'same-origin'
        });
        const result = await response.json();
        
        if (result.success) {
            mostrarToast('Arquivo enviado!');
            fileInput.value = '';
            await carregarArquivosPaciente(pacienteId);
        } else {
            mostrarToast(result.error || 'Erro no upload', 'danger');
        }
    } catch (error) {
        mostrarToast('Erro de conexão', 'danger');
    }
}

async function excluirArquivoPaciente(id, pacienteId) {
    if (!confirm('Excluir este arquivo permanentemente?')) return;
    
    try {
        const result = await apiRequest(`arquivos.php?id=${id}`, 'DELETE');
        if (result.success) {
            mostrarToast('Arquivo removido');
            await carregarArquivosPaciente(pacienteId);
        }
    } catch (error) {
        console.error(error);
    }
}

// ====================== PERSISTÊNCIA DE FORMULÁRIO ======================
function initFormPersistence() {
    const forms = ['pacienteForm', 'atendimentoForm', 'financeiroForm', 'despesaForm'];
    
    forms.forEach(formId => {
        const form = document.getElementById(formId);
        if (!form) return;
        
        // Carregar rascunho
        const draft = localStorage.getItem(`draft_${formId}`);
        if (draft) {
            const data = JSON.parse(draft);
            Object.keys(data).forEach(key => {
                const input = form.querySelector(`#${key}`);
                if (input && !input.value) { // Só preenche se estiver vazio
                    if (input.type === 'checkbox') input.checked = data[key];
                    else input.value = data[key];
                }
            });
        }
        
        // Salvar rascunho ao digitar
        form.addEventListener('input', () => {
            const formData = {};
            form.querySelectorAll('input, select, textarea').forEach(input => {
                if (input.id) {
                    formData[input.id] = input.type === 'checkbox' ? input.checked : input.value;
                }
            });
            localStorage.setItem(`draft_${formId}`, JSON.stringify(formData));
        });
        
        // Limpar rascunho ao enviar
        form.addEventListener('submit', () => {
            localStorage.removeItem(`draft_${formId}`);
        });
    });
}
async function apiRequest(endpoint, method = 'GET', data = null, silent = false) {
    const url = API_BASE_URL + endpoint;
    const csrfMeta = document.querySelector('meta[name="csrf-token"]');
    const headers = {
        'Content-Type': 'application/json',
    };
    // Injeta CSRF token em requisições state-changing
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase()) && csrfMeta?.content) {
        headers['X-CSRF-Token'] = csrfMeta.content;
    }
    const options = {
        method: method,
        headers: headers,
        credentials: 'same-origin'
    };

    if (data && method !== 'GET') {
        options.body = JSON.stringify(data);
    }

    // Barra de progresso para feedback visual de carregamento
    if (!silent) mostrarLoadingBar();

    try {
        const response = await fetch(url, options);
        const result = await response.json();
        
        // Sessão expirou no servidor enquanto a tela estava aberta
        if (response.status === 401 && usuarioLogado && !endpoint.startsWith('auth.php')) {
            encerrarSessao(result.error === 'Sessão expirada por inatividade'
                ? 'Sua sessão expirou por inatividade. Entre novamente.'
                : 'Sua sessão terminou. Entre novamente.');
            throw new Error(result.error || 'Sessão encerrada');
        }

        if (!response.ok) {
            const erro = new Error(result.error || 'Erro na requisição');
            erro.status = response.status;
            erro.details = result.details || null;
            throw erro;
        }

        // Feedback visual para mutações
        if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(method.toUpperCase())) {
            mostrarSalvo();
        }

        return result;
    } catch (error) {
        console.error('Erro na API:', error);
        // Durante a troca obrigatória de senha o modal já explica o bloqueio
        // Conflito de horário (409) é tratado por quem chamou, com confirmação
        const ehConflitoHorario = error.status === 409 && Array.isArray(error.details);
        if (!silent && !ehConflitoHorario && !String(error.message).startsWith('Troque sua senha')) {
            mostrarToast('Erro: ' + error.message, 'danger');
        }
        throw error;
    } finally {
        esconderLoadingBar();
    }
}

async function uploadFotoPerfilUsuario(file, usuarioId = null) {
    if (!file) return '';

    const formData = new FormData();
    formData.append('foto_perfil', file);
    if (usuarioId) formData.append('usuario_id', String(usuarioId));

    const response = await fetch('api/usuarios.php?upload_foto=1', {
        method: 'POST',
        body: formData,
        credentials: 'same-origin'
    });

    const result = await response.json();
    if (!response.ok || !result.success) {
        throw new Error(result.error || 'Erro ao enviar foto de perfil');
    }

    return result.data?.foto_perfil || '';
}

// ====================== AUTENTICAÇÃO ======================
async function login(usuario, senha) {
    try {
        const result = await apiRequest('auth.php', 'POST', { usuario, senha });
        if (result.success) {
            usuarioLogado = result.data.user;
            sessionStorage.setItem('logged', 'true');
            sessionStorage.setItem('usuario', JSON.stringify(usuarioLogado));
            // Preencher meta tag CSRF com token recebido do servidor
            if (result.data.csrf_token) {
                const csrfMeta = document.querySelector('meta[name="csrf-token"]');
                if (csrfMeta) csrfMeta.content = result.data.csrf_token;
            }
            if (result.data.trocar_senha) exigirTrocaSenha();
            return true;
        }
        return false;
    } catch (error) {
        return false;
    }
}

async function verificarAuth() {
    try {
        const result = await apiRequest('auth.php', 'GET');
        if (result.data && result.data.logged) {
            usuarioLogado = result.data.user;
            sessionStorage.setItem('usuario', JSON.stringify(usuarioLogado));
            // Preencher meta tag CSRF com token recebido do servidor
            if (result.data.csrf_token) {
                const csrfMeta = document.querySelector('meta[name="csrf-token"]');
                if (csrfMeta) csrfMeta.content = result.data.csrf_token;
            }
            if (result.data.trocar_senha) exigirTrocaSenha();
            return true;
        }
        return false;
    } catch (error) {
        return false;
    }
}

// Senha padrão/fraca: o sistema fica bloqueado até a troca (o servidor também bloqueia)
function exigirTrocaSenha() {
    const el = document.getElementById('modalTrocarSenha');
    if (!el) return;
    ['trocaSenhaAtual', 'trocaSenhaNova', 'trocaSenhaConfirma'].forEach(id => document.getElementById(id).value = '');
    bootstrap.Modal.getOrCreateInstance(el, { backdrop: 'static', keyboard: false }).show();
}

async function salvarTrocaSenha() {
    const atual = document.getElementById('trocaSenhaAtual').value;
    const nova = document.getElementById('trocaSenhaNova').value;
    const confirma = document.getElementById('trocaSenhaConfirma').value;
    if (nova.length < 8) { mostrarToast('A nova senha deve ter pelo menos 8 caracteres', 'warning'); return; }
    if (nova !== confirma) { mostrarToast('A confirmação não confere com a nova senha', 'warning'); return; }
    try {
        const result = await apiRequest('auth.php', 'PUT', { senha_atual: atual, nova_senha: nova });
        if (result.success) {
            bootstrap.Modal.getInstance(document.getElementById('modalTrocarSenha'))?.hide();
            mostrarToast('Senha alterada com sucesso');
            // Recarrega para buscar os dados que estavam bloqueados (a sessão continua ativa)
            setTimeout(() => location.reload(), 800);
        }
    } catch (error) { /* toast já exibido */ }
}

function userHasPermission(modulo, acao) {
    if (!usuarioLogado) return false;
    
    // Admin tem acesso total (pelo tipo do usuário, igual ao hasPermission() do servidor)
    if (usuarioLogado.tipo === 'admin' || usuarioLogado.usuario === 'admin') return true;
    
    if (!usuarioLogado.permissoes) return false;
    
    return usuarioLogado.permissoes.some(p => 
        p.modulo === modulo && p.acao === acao && parseInt(p.permitido) === 1
    );
}

function podeAcessarProntuarioDoAtendimento(atendimento) {
    if (!usuarioLogado || !atendimento) return false;
    if (usuarioLogado.tipo === 'admin') return true;
    if (usuarioLogado.tipo !== 'psicologa') return false;

    const paciente = (dados.pacientes || []).find(p => String(p.id).trim() === String(atendimento.paciente_id || '').trim());
    if (!paciente || !paciente.psicologa_responsavel_id) return false;

    return String(paciente.psicologa_responsavel_id) === String(usuarioLogado.id);
}

function aplicarPermissoesUI() {
    if (!usuarioLogado) return;

    const configAuditoriaTabItem = document.getElementById('configAuditoriaTabItem');
    if (configAuditoriaTabItem) {
        configAuditoriaTabItem.classList.toggle('d-none', usuarioLogado.tipo !== 'admin');
    }
    document.getElementById('configBackupTabItem')?.classList.toggle('d-none', usuarioLogado.tipo !== 'admin');

    const modulosConfig = {
        'agenda': 'atendimentos',
        'prontuario': 'atendimentos',
        'pacientes': 'pacientes',
        'financeiro': 'financeiro',
        'despesas': 'despesas',
        'novoAtendimento': 'atendimentos',
        'relatorios': 'financeiro',
        'configuracoes': 'configuracoes',
        'ajuda': 'configuracoes' // Ajuda pode ter permissão de visualização geral ou de configurações
    };

    // Aplicar permissões aos cards da tela de seleção de módulos
    Object.keys(modulosConfig).forEach(moduloId => {
        const card = document.querySelector(`#moduleSelectionScreen .menu-card[onclick*="${moduloId}"]`);
        if (card) {
            if (!userHasPermission(modulosConfig[moduloId], 'visualizar')) {
                card.parentElement.style.display = 'none';
            } else {
                card.parentElement.style.display = 'block';
            }
        }
    });

    // Aplicar permissões às abas principais (mantido do código original)
    const abas = {
        '#dashboard': 'dashboard', // Dashboard é sempre visível, mas pode ter elementos internos restritos
        '#agenda': 'atendimentos',
        '#prontuario': 'atendimentos',
        '#pacientes': 'pacientes',
        '#financeiro': 'financeiro',
        '#despesas': 'despesas',
        '#novoAtendimento': 'atendimentos',
        '#relatorios': 'financeiro',
        '#configuracoes': 'configuracoes',
        '#ajuda': 'configuracoes'
    };

    Object.keys(abas).forEach(id => {
        const tabBtn = document.querySelector(`[data-bs-target="${id}"]`);
        if (tabBtn) {
            // O dashboard é um caso especial, sempre visível, mas seus cards internos são controlados
            if (id === '#dashboard') {
                tabBtn.parentElement.style.display = 'block';
            } else if (!userHasPermission(modulosConfig[id.replace('#', '')], 'visualizar')) {
                tabBtn.parentElement.style.display = 'none';
            } else {
                tabBtn.parentElement.style.display = 'block';
            }
        }
    });

    // 2. Botões de ação globais (Criar) - Mantido do código original
    if (!userHasPermission('pacientes', 'criar')) {
        const pacForm = document.getElementById('pacienteForm');
        if (pacForm) pacForm.querySelector('button[type="submit"]').disabled = true;
        document.getElementById('btnNovoPaciente')?.classList.add('d-none');
    }

    if (!userHasPermission('atendimentos', 'criar')) {
        const atendForm = document.getElementById('atendimentoForm');
        if (atendForm) atendForm.querySelector('button[type="submit"]').disabled = true;
    }

    if (!userHasPermission('financeiro', 'criar')) {
        const finForm = document.getElementById('financeiroForm');
        if (finForm) finForm.querySelector('button[type="submit"]').disabled = true;
    }

    if (!userHasPermission('despesas', 'criar')) {
        const despForm = document.getElementById('despesaForm');
        if (despForm) despForm.querySelector('button[type="submit"]').disabled = true;
    }

    if (!userHasPermission('configuracoes', 'criar')) {
        const usuForm = document.getElementById('usuarioForm');
        if (usuForm) usuForm.querySelector('button[type="submit"]').disabled = true;
    }
}

// ---------- Sessão: expiração por inatividade ----------
const INATIVIDADE_MIN = 30; // igual ao SESSAO_INATIVIDADE_MIN do servidor
let ultimaAtividade = Date.now();
let encerrandoSessao = false;

['click', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach(evt =>
    document.addEventListener(evt, () => { ultimaAtividade = Date.now(); }, { passive: true }));

// Sai do sistema e volta ao login com uma mensagem (dados da tela são descartados)
async function encerrarSessao(motivo) {
    if (encerrandoSessao) return;
    encerrandoSessao = true;
    try { await fetch(API_BASE_URL + 'auth.php', { method: 'DELETE', credentials: 'same-origin' }); } catch (e) { /* offline */ }
    sessionStorage.clear();
    try { localStorage.setItem('guanais_motivo_saida', motivo); } catch (e) { /* sem storage */ }
    location.reload();
}

// Verificação local (não consulta o servidor, então não mantém a sessão viva sozinha)
setInterval(() => {
    if (usuarioLogado && Date.now() - ultimaAtividade > INATIVIDADE_MIN * 60 * 1000) {
        encerrarSessao(`Sessão encerrada após ${INATIVIDADE_MIN} minutos sem uso. Entre novamente.`);
    }
}, 60 * 1000);

// Mostra na tela de login por que a sessão anterior terminou
document.addEventListener('DOMContentLoaded', () => {
    let motivo = null;
    try { motivo = localStorage.getItem('guanais_motivo_saida'); localStorage.removeItem('guanais_motivo_saida'); } catch (e) { /* sem storage */ }
    if (motivo) setTimeout(() => mostrarToast(motivo, 'warning'), 300);
});

async function logout() {
    try {
        await apiRequest('auth.php', 'DELETE');
    } catch (error) {
        // Ignora erro no logout
    }
    sessionStorage.clear();
    usuarioLogado = null;
}

// Exibe o sistema principal direto (sem tela intermediária de seleção de módulo)
function selectModule(moduleId) {
    document.getElementById('appScreen').style.display = 'block';
    if (!sistemaInicializado) {
        inicializarSistema(moduleId);
        sistemaInicializado = true;
    } else {
        irParaAba(moduleId);
        renderDashboardSummaries();
        initCharts();
    }
}

// ====================== PACIENTES ======================
async function carregarPacientes() {
    try {
        const [result] = await Promise.all([apiRequest('pacientes.php'), obterTermoLgpd()]);
        if (result.success) {
            dados.pacientes = result.data || [];
        }
    } catch (error) {
        dados.pacientes = [];
    }
}

async function salvarPaciente(paciente) {
    const method = paciente.id ? 'PUT' : 'POST';
    const endpoint = 'pacientes.php';
    
    try {
        const result = await apiRequest(endpoint, method, paciente);
        if (result.success) {
            mostrarToast('Paciente salvo com sucesso');
            await carregarPacientes();
            return result.data || true; // dados do paciente (inclui sessões geradas do pacote)
        }
    } catch (error) {
        return false;
    }
}

async function excluirPacienteAPI(id) {
    try {
        const result = await apiRequest('pacientes.php?id=' + id, 'DELETE');
        if (result.success) {
            mostrarToast('Paciente removido');
            await carregarPacientes();
            return true;
        }
    } catch (error) {
        return false;
    }
}

// ====================== ATENDIMENTOS ======================
async function carregarAtendimentos() {
    try {
        const result = await apiRequest('atendimentos.php');
        if (result.success) {
            dados.atendimentos = result.data.atendimentos || [];
        }
    } catch (error) {
        dados.atendimentos = [];
    }
}

async function salvarAtendimento(atendimento) {
    try {
        const result = await apiRequest('atendimentos.php', 'POST', atendimento);
        if (result.success) {
            mostrarToast('Atendimento registrado com sucesso');
            await carregarAtendimentos();
            return true;
        }
    } catch (error) {
        if (error.status === 409 && confirmarConflitoHorario(error.details)) {
            return salvarAtendimento({ ...atendimento, ignorar_conflito: true });
        }
        return false;
    }
}

// ---------- Acessibilidade aplicada a todo conteúdo (inclusive o gerado depois) ----------
// - botões só com ícone recebem aria-label a partir do title
// - elementos clicáveis que não são botões (cards, alertas, linhas) ficam acessíveis pelo teclado
const SELETOR_CLICAVEL = '.dash-card-clicavel, .agenda-alerta-item, .timeline-item, .dash-preview-item, .list-group-item-custom, tr[onclick]';

function melhorarAcessibilidade(raiz) {
    if (!raiz || !raiz.querySelectorAll) return;
    raiz.querySelectorAll('button:not([aria-label]), a.btn:not([aria-label])').forEach(b => {
        if (!b.textContent.trim() && b.title) b.setAttribute('aria-label', b.title);
    });
    raiz.querySelectorAll(SELETOR_CLICAVEL).forEach(el => {
        if (el.hasAttribute('tabindex')) return;
        el.setAttribute('tabindex', '0');
        if (el.tagName !== 'TR') el.setAttribute('role', 'button');
    });
}

// Enter/Espaço acionam os elementos clicáveis como se fossem botões
document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.(SELETOR_CLICAVEL)) {
        e.preventDefault();
        e.target.click();
    }
});

document.addEventListener('DOMContentLoaded', () => {
    // Modais declarados dentro de uma aba ficavam presos à área animada dela: o cabeçalho
    // fixo passava por cima do título e a posição saía errada. Na raiz do <body> eles
    // ficam acima de tudo, como o Bootstrap espera.
    document.querySelectorAll('.tab-pane .modal').forEach(m => document.body.appendChild(m));

    melhorarAcessibilidade(document.body);
    new MutationObserver(mudancas => {
        for (const m of mudancas) m.addedNodes.forEach(n => { if (n.nodeType === 1) melhorarAcessibilidade(n.parentElement || n); });
    }).observe(document.body, { childList: true, subtree: true });
});

// ---------- Texto vindo do servidor ----------
// O servidor guarda o texto com &, <, > e aspas codificados (&amp; etc.), o que deixa seguro
// montar HTML com ele. Para campos de formulário, planilhas, CSV e mensagens use o texto plano.
const _decodificador = document.createElement('textarea');
function textoPlano(valor) {
    if (valor === null || valor === undefined) return '';
    const s = String(valor);
    if (!s.includes('&')) return s;
    _decodificador.innerHTML = s;
    return _decodificador.value;
}

// Aplica textoPlano em todos os textos de uma lista de objetos (exportações)
function planificarLinhas(linhas) {
    return (linhas || []).map(l => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, typeof v === 'string' ? textoPlano(v) : v])));
}

// Escapa texto digitado/plano para inserir em HTML
function escaparHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Data/hora locais ----------
// toISOString() usa UTC: depois das 21h no Brasil já "vira" o dia seguinte
function hojeISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Chave ordenável "AAAA-MM-DD HH:MM" de um atendimento (sem hora = início do dia)
function chaveDataHora(a) {
    return `${formataDataISO(a.data_atendimento)} ${a.hora_atendimento || '00:00'}`;
}

function dataHoraSessao(a) {
    return `${a.data_atendimento}${a.hora_atendimento ? ' às ' + a.hora_atendimento : ''}`;
}

// Mostra as sessões em conflito e pergunta se deve agendar mesmo assim
function confirmarConflitoHorario(conflitos) {
    const lista = (conflitos || []).map(c =>
        `• ${textoPlano(c.paciente_nome)} — ${c.data_atendimento} às ${c.hora_atendimento} (${c.motivo})`
    ).join('\n');
    return confirm(`Conflito de horário com:\n\n${lista}\n\nAgendar mesmo assim?`);
}

async function excluirAtendimentoAPI(id) {
    try {
        const result = await apiRequest('atendimentos.php?id=' + id, 'DELETE');
        if (result.success) {
            mostrarToast('Atendimento removido');
            await carregarAtendimentos();
            return true;
        }
    } catch (error) {
        return false;
    }
}

// ====================== FINANCEIRO ======================
async function carregarFinanceiro(mes = null, clinica = null) {
    let params = '';
    if (mes) params += '&mes=' + mes;
    if (clinica) params += '&clinica=' + clinica;
    
    try {
        const result = await apiRequest('financeiro.php?' + params);
        if (result.success) {
            dados.financeiro = result.data.lancamentos || [];
            return result.data.resumo || null;
        }
    } catch (error) {
        dados.financeiro = [];
    }
    return null;
}

async function salvarFinanceiro(lancamento) {
    try {
        const result = await apiRequest('financeiro.php', 'POST', lancamento);
        if (result.success) {
            mostrarToast('Recebimento registrado com sucesso');
            await carregarFinanceiro();
            return true;
        }
    } catch (error) {
        return false;
    }
}

async function excluirFinanceiroAPI(id) {
    try {
        const result = await apiRequest('financeiro.php?id=' + id, 'DELETE');
        if (result.success) {
            mostrarToast('Lançamento removido');
            await carregarFinanceiro();
            return true;
        }
    } catch (error) {
        return false;
    }
}

// ====================== DESPESAS ======================
async function carregarDespesas() {
    try {
        const result = await apiRequest('despesas.php');
        if (result.success) {
            dados.despesas = result.data || [];
        }
    } catch (error) {
        dados.despesas = [];
    }
}

async function salvarDespesa(despesa) {
    try {
        const result = await apiRequest('despesas.php', 'POST', despesa);
        if (result.success) {
            mostrarToast('Despesa cadastrada com sucesso');
            await carregarDespesas();
            return true;
        }
    } catch (error) {
        return false;
    }
}

async function pagarParcelaAPI(id) {
    try {
        const result = await apiRequest('despesas.php', 'PATCH', { id });
        if (result.success) {
            mostrarToast('Parcela paga com sucesso');
            await carregarDespesas();
            return true;
        }
    } catch (error) {
        return false;
    }
}

async function excluirDespesaAPI(id) {
    try {
        const result = await apiRequest('despesas.php?id=' + id, 'DELETE');
        if (result.success) {
            mostrarToast('Despesa removida');
            await carregarDespesas();
            return true;
        }
    } catch (error) {
        return false;
    }
}

// ====================== USUÁRIOS E PERMISSÕES ======================
let usuariosData = [];

async function carregarUsuarios() {
    try {
        const result = await apiRequest('usuarios.php');
        if (result.success) {
            usuariosData = result.data || [];
            renderUsuarios();
        }
    } catch (error) {
        console.error('Erro ao carregar usuários:', error);
    }
}

function renderUsuarios() {
    let html = '';
    
    const podeEditar = userHasPermission('configuracoes', 'editar');
    const podeExcluir = userHasPermission('configuracoes', 'excluir');

    usuariosData.forEach(u => {
        const tipoLabel = u.tipo === 'admin'
            ? 'Administrador'
            : u.tipo === 'terapeuta'
                ? 'Terapeuta'
                : u.tipo === 'psicologa'
                    ? 'Psicóloga'
                    : 'Secretaria';
        const statusClass = u.ativo ? 'badge-success' : 'badge-danger';
        const statusLabel = u.ativo ? 'Ativo' : 'Inativo';
        
        html += `<tr>
            <td>${u.id}</td>
            <td>${u.usuario}</td>
            <td>${u.nome}</td>
            <td><span class="badge-custom ${u.tipo === 'admin' ? 'badge-warning' : 'badge-info'}">${tipoLabel}</span></td>
            <td><span class="badge-custom ${statusClass}">${statusLabel}</span></td>
            <td class="text-center">
                ${podeEditar ? `
                    <button class="btn btn-sm btn-outline" onclick="gerenciarPermissoes(${u.id})" title="Permissões">
                        <i class="bi bi-shield-lock"></i>
                    </button>
                    <button class="btn btn-sm btn-outline" onclick="editarUsuario(${u.id})" title="Editar">
                        <i class="bi bi-pencil"></i>
                    </button>
                ` : ''}
                ${podeExcluir ? `
                    <button class="btn btn-sm btn-outline text-danger" onclick="excluirUsuario(${u.id})" title="Excluir" ${u.id === 1 ? 'disabled' : ''}>
                        <i class="bi bi-trash"></i>
                    </button>
                ` : ''}
            </td>
        </tr>`;
    });
    document.getElementById('usuariosTbody').innerHTML = html || '<tr><td colspan="6" class="text-center py-3 text-muted">Nenhum usuário encontrado</td></tr>';
}

document.getElementById('usuarioForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const usuario = document.getElementById('usuUsuario').value.trim();
    const senha = document.getElementById('usuSenha').value;
    const nome = document.getElementById('usuNome').value.trim();
    const email = document.getElementById('usuEmail').value.trim();
    const tipo = document.getElementById('usuTipo').value;
    const abordagem = document.getElementById('usuAbordagem')?.value?.trim() || '';
    const temas = document.getElementById('usuTemas')?.value?.trim() || '';
    const formacao_academica = document.getElementById('usuFormacaoAcademica')?.value?.trim() || '';
    const idiomas = document.getElementById('usuIdiomas')?.value?.trim() || '';
    const idade = document.getElementById('usuIdade')?.value || '';
    const foto_perfil = document.getElementById('usuFotoPerfil')?.value?.trim() || '';
    const foto_perfil_file = document.getElementById('usuFotoPerfilFile')?.files?.[0] || null;
    const tipo_psicoterapia = document.getElementById('usuTipoPsicoterapia')?.value?.trim() || '';
    
    if (!usuario) { mostrarToast('Usuário é obrigatório', 'danger'); return; }
    if (!senha || senha.length < 4) { mostrarToast('Senha deve ter pelo menos 4 caracteres', 'danger'); return; }
    if (!nome) { mostrarToast('Nome é obrigatório', 'danger'); return; }
    if (email && !email.includes('@')) { mostrarToast('Email inválido', 'danger'); return; }
    
    if (tipo === 'psicologa') {
        if (!abordagem || !temas || !formacao_academica || !idiomas || !idade || !tipo_psicoterapia) {
            mostrarToast('Preencha todos os campos obrigatórios da psicóloga', 'danger');
            return;
        }
    }

    let fotoPerfilFinal = foto_perfil;
    if (foto_perfil_file) {
        fotoPerfilFinal = await uploadFotoPerfilUsuario(foto_perfil_file);
    }

    const novoUsuario = {
        usuario,
        senha,
        nome,
        email,
        tipo,
        abordagem,
        temas,
        formacao_academica,
        idiomas,
        idade: idade ? parseInt(idade, 10) : null,
        foto_perfil: fotoPerfilFinal,
        tipo_psicoterapia
    };
    
    try {
        const result = await apiRequest('usuarios.php', 'POST', novoUsuario);
        if (result.success) {
            mostrarToast('Usuário criado com sucesso');
            document.getElementById('usuarioForm').reset();
            const fileInput = document.getElementById('usuFotoPerfilFile');
            if (fileInput) fileInput.value = '';
            await carregarUsuarios();
        } else {
            mostrarToast(result.error || 'Erro ao criar usuário', 'danger');
        }
    } catch (error) {
        console.error('Erro ao criar usuário:', error);
        mostrarToast('Erro ao criar usuário: ' + error.message, 'danger');
    }
});

async function editarUsuario(id) {
    try {
        const response = await fetch(`api/usuarios.php?id=${id}`, { credentials: 'same-origin' });
        const result = await response.json();
        if (result.success && result.data) {
            const usuario = result.data;
            document.getElementById('editUsuId').value = usuario.id;
            document.getElementById('editUsuNome').value = textoPlano(usuario.nome);
            document.getElementById('editUsuEmail').value = textoPlano(usuario.email);
            document.getElementById('editUsuTipo').value = usuario.tipo || 'secretaria';
            document.getElementById('editUsuAbordagem').value = textoPlano(usuario.abordagem);
            document.getElementById('editUsuTemas').value = textoPlano(usuario.temas);
            document.getElementById('editUsuFormacaoAcademica').value = textoPlano(usuario.formacao_academica);
            document.getElementById('editUsuIdiomas').value = textoPlano(usuario.idiomas);
            document.getElementById('editUsuIdade').value = usuario.idade || '';
            document.getElementById('editUsuFotoPerfil').value = usuario.foto_perfil || '';
            const editFileInput = document.getElementById('editUsuFotoPerfilFile');
            if (editFileInput) editFileInput.value = '';
            document.getElementById('editUsuTipoPsicoterapia').value = textoPlano(usuario.tipo_psicoterapia);
            document.getElementById('editUsuAtivo').checked = usuario.ativo == 1;
            document.getElementById('editUsuSenha').value = '';
            toggleCamposPsicologaEdicao();

            new bootstrap.Modal(document.getElementById('modalEditarUsuario')).show();
        } else {
            mostrarToast('Erro ao carregar dados do usuário', 'danger');
        }
    } catch (error) {
        console.error(error);
        mostrarToast('Erro de conexão', 'danger');
    }
}

async function atualizarUsuario() {
    const id = document.getElementById('editUsuId').value;
    const nome = document.getElementById('editUsuNome').value;
    const email = document.getElementById('editUsuEmail').value;
    const tipo = document.getElementById('editUsuTipo').value;
    const ativo = document.getElementById('editUsuAtivo').checked ? 1 : 0;
    const senha = document.getElementById('editUsuSenha').value;
    const abordagem = document.getElementById('editUsuAbordagem')?.value?.trim() || '';
    const temas = document.getElementById('editUsuTemas')?.value?.trim() || '';
    const formacao_academica = document.getElementById('editUsuFormacaoAcademica')?.value?.trim() || '';
    const idiomas = document.getElementById('editUsuIdiomas')?.value?.trim() || '';
    const idade = document.getElementById('editUsuIdade')?.value || '';
    const foto_perfil = document.getElementById('editUsuFotoPerfil')?.value?.trim() || '';
    const foto_perfil_file = document.getElementById('editUsuFotoPerfilFile')?.files?.[0] || null;
    const tipo_psicoterapia = document.getElementById('editUsuTipoPsicoterapia')?.value?.trim() || '';

    if (tipo === 'psicologa' && (!abordagem || !temas || !formacao_academica || !idiomas || !idade || !tipo_psicoterapia)) {
        mostrarToast('Preencha todos os campos obrigatórios da psicóloga', 'danger');
        return;
    }

    let fotoPerfilFinal = foto_perfil;
    if (foto_perfil_file) {
        fotoPerfilFinal = await uploadFotoPerfilUsuario(foto_perfil_file, id);
    }

    const payload = {
        nome,
        email,
        tipo,
        ativo,
        abordagem,
        temas,
        formacao_academica,
        idiomas,
        idade: idade ? parseInt(idade, 10) : null,
        foto_perfil: fotoPerfilFinal,
        tipo_psicoterapia
    };
    if (senha.trim() !== '') payload.senha = senha;

    try {
        const response = await fetch(`api/usuarios.php?id=${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify(payload)
        });
        const result = await response.json();
        if (result.success) {
            bootstrap.Modal.getInstance(document.getElementById('modalEditarUsuario')).hide();
            carregarUsuarios();
            mostrarToast('Usuário atualizado com sucesso');
        } else {
            mostrarToast('Erro: ' + (result.error || 'Não foi possível atualizar'), 'danger');
        }
    } catch (error) {
        console.error(error);
        mostrarToast('Erro de conexão', 'danger');
    }
}

async function excluirUsuario(id) {
    if (id === 1) {
        mostrarToast('Não é possível excluir o usuário administrador principal', 'danger');
        return;
    }
    if (!confirm('Tem certeza que deseja excluir este usuário?')) return;
    
    try {
        const result = await apiRequest('usuarios.php?id=' + id, 'DELETE');
        if (result.success) {
            mostrarToast('Usuário excluído com sucesso');
            await carregarUsuarios();
        }
    } catch (error) {
        console.error('Erro ao excluir usuário:', error);
    }
}

async function gerenciarPermissoes(usuarioId) {
    try {
        const response = await fetch(`api/usuarios.php?id=${usuarioId}`, { credentials: 'same-origin' });
        const result = await response.json();
        if (result.success && result.data) {
            const usuario = result.data;
            document.getElementById('permUsuarioId').value = usuarioId;

            const tbody = document.getElementById('permissoesBody');
            if (tbody) {
                const modulos = ['pacientes', 'atendimentos', 'financeiro', 'despesas', 'configuracoes'];
                const acoes = ['visualizar', 'criar', 'editar', 'excluir'];

                tbody.innerHTML = '';
                modulos.forEach(modulo => {
                    const row = document.createElement('tr');
                    row.innerHTML = `<td><strong>${modulo.charAt(0).toUpperCase() + modulo.slice(1)}</strong></td>`;
                    acoes.forEach(acao => {
                        const permissao = usuario.permissoes?.find(p => p.modulo === modulo && p.acao === acao);
                        const checked = permissao && permissao.permitido == 1 ? 'checked' : '';
                        row.innerHTML += `
                            <td class="text-center">
                                <input type="checkbox" class="perm-checkbox" data-modulo="${modulo}" data-acao="${acao}" ${checked}>
                            </td>
                        `;
                    });
                    tbody.appendChild(row);
                });
            }
            new bootstrap.Modal(document.getElementById('modalPermissoes')).show();
        } else {
            mostrarToast('Erro ao carregar permissões', 'danger');
        }
    } catch (error) {
        console.error(error);
        mostrarToast('Erro de conexão', 'danger');
    }
}

async function salvarPermissoes() {
    const usuarioId = document.getElementById('permUsuarioId').value;
    const checkboxes = document.querySelectorAll('#permissoesBody .perm-checkbox');
    const permissoes = [];

    checkboxes.forEach(cb => {
        permissoes.push({
            modulo: cb.getAttribute('data-modulo'),
            acao: cb.getAttribute('data-acao'),
            permitido: cb.checked ? 1 : 0
        });
    });

    try {
        const response = await fetch(`api/usuarios.php?id=${usuarioId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ permissoes })
        });
        const result = await response.json();
        if (result.success) {
            bootstrap.Modal.getInstance(document.getElementById('modalPermissoes')).hide();
            mostrarToast('Permissões salvas com sucesso');
            await carregarUsuarios();
        } else {
            mostrarToast('Erro: ' + (result.error || 'Não foi possível salvar'), 'danger');
        }
    } catch (error) {
        console.error(error);
        mostrarToast('Erro de conexão', 'danger');
    }
}

function initUsuariosTab() {
    const tipoNovo = document.getElementById('usuTipo');
    if (tipoNovo) {
        tipoNovo.addEventListener('change', toggleCamposPsicologaCadastro);
        toggleCamposPsicologaCadastro();
    }

    const tipoEdicao = document.getElementById('editUsuTipo');
    if (tipoEdicao) {
        tipoEdicao.addEventListener('change', toggleCamposPsicologaEdicao);
        toggleCamposPsicologaEdicao();
    }

    const configTab = document.querySelector('#mainTab button[data-bs-target="#configuracoes"]');
    if (configTab) {
        configTab.addEventListener('shown.bs.tab', function() {
            carregarUsuarios();
            carregarAuditoriaBackup();
        });
    }
    if (document.querySelector('#configuracoes').classList.contains('show')) {
        carregarUsuarios();
        carregarAuditoriaBackup();
    }
}

function toggleCamposPsicologaCadastro() {
    const tipo = document.getElementById('usuTipo')?.value;
    const secao = document.getElementById('camposPsicologa');
    if (!secao) return;
    secao.classList.toggle('d-none', tipo !== 'psicologa');
}

function toggleCamposPsicologaEdicao() {
    const tipo = document.getElementById('editUsuTipo')?.value;
    const secao = document.getElementById('editCamposPsicologa');
    if (!secao) return;
    secao.classList.toggle('d-none', tipo !== 'psicologa');
}

// ====================== FUNÇÕES AUXILIARES ======================
function mostrarToast(mensagem, tipo = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) {
        // Fallback se o container não existir
        let toastDiv = document.createElement('div');
        toastDiv.className = `toast-msg toast-${tipo}`;
        toastDiv.innerHTML = `<i class="bi bi-info-circle"></i> ${mensagem}`;
        document.body.appendChild(toastDiv);
        setTimeout(() => toastDiv.remove(), 3000);
        return;
    }
    const toast = document.createElement('div');
    toast.className = `toast-msg toast-${tipo}`;
    const icones = { success: 'check-circle-fill', danger: 'x-circle-fill', warning: 'exclamation-triangle-fill' };
    toast.innerHTML = `<i class="bi bi-${icones[tipo] || 'info-circle-fill'}"></i>${mensagem}`;
    container.appendChild(toast);
    setTimeout(() => { if (toast.parentNode) toast.remove(); }, 3200);
}

function mostrarSalvo() {
    const ind = document.getElementById('status-salvo');
    if (!ind) return;
    ind.style.display = 'inline-flex';
    clearTimeout(ind._timer);
    ind._timer = setTimeout(() => { ind.style.display = 'none'; }, 2500);
}

function gerarId(prefixo) {
    return prefixo + String(Date.now() % 10000 + Math.floor(Math.random() * 1000)).padStart(4, '0');
}

function formataDataBR(iso) {
    if (!iso) return '';
    let [a, m, d] = iso.split('-');
    return `${d}/${m}/${a}`;
}

function formataDataISO(br) {
    if (br && br.includes('/')) {
        let [d, m, a] = br.split('/');
        return `${a}-${m}-${d}`;
    }
    return br;
}

function calcularIdade(dataNasc) {
    if (!dataNasc) return 0;
    // Aceita dd/mm/aaaa (como vem da API) ou aaaa-mm-dd (campo de data). new Date('15/01/2001')
    // lia mês/dia: dava NaN para dias acima de 12 e idade errada nos demais.
    const [a, m, d] = formataDataISO(String(dataNasc)).split('-').map(Number);
    if (!a || !m || !d) return 0;
    const hoje = new Date();
    let idade = hoje.getFullYear() - a;
    if (hoje.getMonth() + 1 < m || (hoje.getMonth() + 1 === m && hoje.getDate() < d)) idade--;
    return idade;
}

// ====================== DASHBOARD INTERACTIVITY ======================
function initDashboardInteractivity() {
    const cardAtivos = document.getElementById('cardAtivos');
    const cardFaltas = document.getElementById('cardFaltas');
    const cardExcecoes = document.getElementById('cardExcecoes');
    const cardProximo = document.getElementById('cardProximo');

    if (cardAtivos) {
        cardAtivos.addEventListener('click', () => {
            const tabTrigger = new bootstrap.Tab(document.querySelector('[data-bs-target="#pacientes"]'));
            tabTrigger.show();
            mostrarToast('Listando pacientes ativos', 'info');
        });
    }

    if (cardFaltas) {
        cardFaltas.addEventListener('click', () => {
            limparFiltrosAgenda();
            document.getElementById('filtroStatus').value = 'Falta';
            renderAgenda();
            mostrarToast('Filtrando faltas registradas no mês', 'info');
        });
    }

    if (cardExcecoes) {
        cardExcecoes.addEventListener('click', () => {
            limparFiltrosAgenda();
            document.getElementById('filtroStatus').value = 'Exceção Justificada';
            renderAgenda();
            mostrarToast('Filtrando exceções justificadas', 'info');
        });
    }

    if (cardProximo) {
        cardProximo.addEventListener('click', () => {
            limparFiltrosAgenda();
            const hojeStr = hojeISO();
            let proximos = dados.atendimentos.filter(a => formataDataISO(a.data_atendimento) >= hojeStr);
            
            if (proximos.length > 0) {
                // Ordenar para garantir que o mais próximo apareça primeiro
                proximos.sort((a, b) => new Date(formataDataISO(a.data_atendimento)) - new Date(formataDataISO(b.data_atendimento)));
                const proximo = proximos[0];
                
                // Mostrar apenas os próximos e destacar o primeiro
                renderAgenda(proximos);
                mostrarToast(`Localizado próximo atendimento: ${proximo.paciente_nome} em ${proximo.data_atendimento}`, 'info');
            } else {
                mostrarToast('Nenhum atendimento futuro encontrado', 'warning');
            }
        });
    }
}

function atualizarHeaderUsuario() {
    if (!usuarioLogado) return;
    const nome = usuarioLogado.nome || usuarioLogado.usuario || 'Usuário';
    const tipo = usuarioLogado.tipo || 'perfil';
    const foto = usuarioLogado.foto_perfil || '';

    const nameEl = document.getElementById('loggedUserName');
    const roleEl = document.getElementById('loggedUserRole');
    const avatarEl = document.getElementById('loggedUserAvatar');
    const welcomeEl = document.getElementById('userNameDisplay');

    if (nameEl) nameEl.textContent = textoPlano(nome);
    if (roleEl) roleEl.textContent = (tipo.charAt(0).toUpperCase() + tipo.slice(1));
    if (welcomeEl) welcomeEl.textContent = textoPlano(nome.split(' ')[0]);
    if (avatarEl) {
        avatarEl.src = foto || `https://ui-avatars.com/api/?name=${encodeURIComponent(nome)}&background=638677&color=fff`;
        avatarEl.onerror = () => {
            avatarEl.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(nome)}&background=638677&color=fff`;
        };
    }
}

// ====================== CONFIGURAÇÕES E LOGOS ======================
async function carregarConfiguracoes() {
    try {
        const result = await apiRequest('configuracoes.php');
        if (result.success && result.data) {
            result.data.forEach(config => {
                if (config.chave === 'logo_path') {
                    atualizarLogoUI('header', config.valor);
                } else if (config.chave === 'logo_login') {
                    atualizarLogoUI('login', config.valor);
                } else if (config.chave === 'nome_sistema') {
                    aplicarNomeSistema(config.valor);
                } else if (config.chave === 'subtitulo_sistema') {
                    aplicarSubtituloSistema(config.valor);
                }
            });
        }
    } catch (error) {
        console.error('Erro ao carregar configurações:', error);
    }
}

function aplicarNomeSistema(nome) {
    if (!nome) return;
    
    // Atualizar no Login
    const loginTitle = document.getElementById('loginSystemName');
    if (loginTitle) loginTitle.textContent = textoPlano(nome);
    
    // Atualizar na Seleção de Módulos
    const selectionTitle = document.getElementById('selectionSystemName');
    if (selectionTitle) selectionTitle.textContent = textoPlano(nome);
    
    // Atualizar no Cabeçalho
    const headerTitle = document.getElementById('headerSystemName');
    if (headerTitle) headerTitle.textContent = textoPlano(nome);
    
    // Atualizar no input das configurações
    const configInput = document.getElementById('configNomeSistema');
    if (configInput) configInput.value = nome;
    
    // Título da aba do navegador
    document.title = `${nome} — Sistema de Gestão Clínica`;
}

function aplicarSubtituloSistema(subtitulo) {
    if (subtitulo === undefined || subtitulo === null) return;
    
    // Atualizar no Login
    const loginSub = document.getElementById('loginSystemSubtitle');
    if (loginSub) loginSub.textContent = subtitulo;
    
    // Atualizar no Cabeçalho
    const headerSub = document.getElementById('headerSystemSubtitle');
    if (headerSub) headerSub.textContent = subtitulo;
    
    // Atualizar no input das configurações
    const configInput = document.getElementById('configSubtituloSistema');
    if (configInput) configInput.value = subtitulo;
}

async function salvarIdentidadeSistema() {
    const nome = document.getElementById('configNomeSistema').value.trim();
    const subtitulo = document.getElementById('configSubtituloSistema').value.trim();
    
    if (!nome) {
        mostrarToast('O nome do sistema não pode ficar vazio', 'warning');
        return;
    }
    
    try {
        // Salvar nome
        await apiRequest('configuracoes.php', 'PUT', { chave: 'nome_sistema', valor: nome });
        aplicarNomeSistema(nome);
        
        // Salvar subtitulo
        await apiRequest('configuracoes.php', 'PUT', { chave: 'subtitulo_sistema', valor: subtitulo });
        aplicarSubtituloSistema(subtitulo);
        
        mostrarToast('Identidade visual atualizada com sucesso!');
    } catch (error) {
        mostrarToast('Erro ao salvar configurações: ' + error.message, 'danger');
    }
}

function atualizarLogoUI(tipo, path) {
    if (!path) return;
    
    // Adicionar timestamp para evitar cache
    const timestampedPath = path + '?t=' + new Date().getTime();
    
    if (tipo === 'header') {
        const img = document.getElementById('headerLogoImg');
        const icon = document.getElementById('headerLogoIcon');
        const preview = document.getElementById('previewHeaderLogo');
        
        if (img) {
            img.src = timestampedPath;
            img.style.display = 'block';
            if (icon) icon.style.display = 'none';
        }
        if (preview) preview.src = timestampedPath;
    } else if (tipo === 'login') {
        const preview = document.getElementById('previewLoginLogo');
        if (preview) preview.src = timestampedPath;
        
        // Se quisermos mostrar a logo na tela de login também
        const loginHeader = document.querySelector('.login-header-group');
        let loginLogoImg = document.getElementById('loginLogoImg');
        
        if (loginHeader) {
            if (!loginLogoImg) {
                loginLogoImg = document.createElement('img');
                loginLogoImg.id = 'loginLogoImg';
                loginLogoImg.style.maxWidth = '200px';
                loginLogoImg.style.marginBottom = '1.5rem';
                loginHeader.prepend(loginLogoImg);
            }
            loginLogoImg.src = timestampedPath;
            // Ocultar títulos se houver logo? O usuário pediu para mexer no nome...
            // Vamos manter os títulos por enquanto.
        }
    }
}

async function uploadLogo(tipo) {
    const inputId = tipo === 'login' ? 'inputLoginLogo' : 'inputHeaderLogo';
    const fileInput = document.getElementById(inputId);
    
    if (!fileInput || !fileInput.files[0]) {
        mostrarToast('Selecione um arquivo primeiro', 'warning');
        return;
    }
    
    const formData = new FormData();
    formData.append('logo', fileInput.files[0]);
    formData.append('type', tipo);
    
    try {
        const response = await fetch('api/configuracoes.php', {
            method: 'POST',
            body: formData,
            credentials: 'same-origin'
        });
        
        const result = await response.json();
        if (result.success) {
            mostrarToast('Logo atualizada com sucesso!');
            atualizarLogoUI(tipo, result.data.path);
            fileInput.value = '';
        } else {
            mostrarToast(result.error || 'Erro no upload', 'danger');
        }
    } catch (error) {
        console.error('Erro no upload:', error);
        mostrarToast('Erro de conexão ao enviar logo', 'danger');
    }
}

// ====================== NAVEGAÇÃO ======================
function irParaAba(tabId) {
    const tabEl = document.querySelector(`button[data-bs-target="#${tabId}"]`);
    if (tabEl) {
        const tab = new bootstrap.Tab(tabEl);
        tab.show();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
}


/* ====================== SPOTLIGHT CARD ====================== */
/* Efeito de brilho radial que segue o cursor dentro dos cards */
function initSpotlightCards() {
    const cards = document.querySelectorAll('.dash-card');
    cards.forEach(card => {
        card.addEventListener('mousemove', (e) => {
            const rect = card.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;
            card.style.setProperty('--mouse-x', `${x}px`);
            card.style.setProperty('--mouse-y', `${y}px`);
        });
    });
}

/* ====================== BACKGROUND PATHS ====================== */
/* Linhas SVG animadas no fundo substituindo as pétalas estáticas */
function initBackgroundPaths() {
    // Só na tela de login
    const loginContainer = document.querySelector(".login-container");
    if (!loginContainer || loginContainer.classList.contains('has-bg-paths')) return;
    
    loginContainer.classList.add('has-bg-paths');
    
    const pathsContainer = document.createElement('div');
    pathsContainer.className = 'bg-paths-container';
    pathsContainer.innerHTML = `
        <svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">
            <path class="bg-path bg-path-1" d="M-100,200 Q400,100 800,300 T1600,200 T2200,400" />
            <path class="bg-path bg-path-2" d="M-100,500 Q300,400 700,600 T1400,500 T2100,700" />
            <path class="bg-path bg-path-3" d="M-100,800 Q500,700 900,900 T1700,800 T2300,1000" />
            <path class="bg-path bg-path-4" d="M200,-100 Q300,300 500,600 T800,1200" />
        </svg>
    `;
    loginContainer.insertBefore(pathsContainer, loginContainer.firstChild);
}

// Inicializar quando o DOM estiver pronto
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        try { initSpotlightCards(); } catch(e) { console.error('Spotlight error:', e); }
        try { initBackgroundPaths(); } catch(e) { console.error('BackgroundPaths error:', e); }
    });
} else {
    try { initSpotlightCards(); } catch(e) { console.error('Spotlight error:', e); }
    try { initBackgroundPaths(); } catch(e) { console.error('BackgroundPaths error:', e); }
}
