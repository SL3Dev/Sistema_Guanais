/**
 * app.js - Inicialização, tema, login e listeners (carregar por último)
 * Espaço Guanais - Sistema de Gestão Clínica
 * Scripts clássicos carregados em ordem pelo index.html (escopo global compartilhado).
 */

// ====================== INICIALIZAÇÃO ======================
async function inicializarSistema(moduloInicial = 'dashboard') {
    aplicarEstadoSidebar();

    // Skeleton loading nas tabelas principais enquanto os dados chegam
    mostrarSkeletonTabela('agendaTbody', 8);
    mostrarSkeletonTabela('pacientesTbody', 5);
    mostrarSkeletonTabela('finTbody', 9);
    mostrarSkeletonTabela('despesasTbody', 6);

    // Carregar configurações primeiro para as logos
    await carregarConfiguracoes();

    // Carregar todos os dados da API
    await Promise.all([
        carregarPacientes(),
        carregarAtendimentos(),
        carregarFinanceiro(),
        carregarDespesas()
    ]);
    
    // Aplicar restrições de permissão na UI
    aplicarPermissoesUI();

    initDashboardInteractivity();

    renderPacientes();
    renderAgenda();
    renderFinanceiro();
    renderDespesas();
    renderDashboardSummaries();
    initCharts();
    atualizarSelectPacientes();
    
    // Setar valor padrão do mês atual
    const hoje = new Date();
    const mesAtual = hoje.toISOString().slice(0, 7);
    const finMesFiltro = document.getElementById('finMesFiltro');
    const relatorioMes = document.getElementById('relatorioMes');

    if (finMesFiltro) finMesFiltro.value = mesAtual;
    if (relatorioMes) relatorioMes.value = mesAtual;
    
    const finMesFiltroElement = document.getElementById('finMesFiltro');
    if (finMesFiltroElement) {
        finMesFiltroElement.addEventListener('change', () => {
            carregarFinanceiro(finMesFiltroElement.value, document.getElementById('finClinicaFiltro').value)
                .then(() => renderFinanceiro());
        });
    }

    const finClinicaFiltroElement = document.getElementById('finClinicaFiltro');
    if (finClinicaFiltroElement) {
        finClinicaFiltroElement.addEventListener('change', () => {
            carregarFinanceiro(document.getElementById('finMesFiltro').value, finClinicaFiltroElement.value)
                .then(() => renderFinanceiro());
        });
    }
    
    const filtroNomeElement = document.getElementById('filtroNome');
    if (filtroNomeElement) filtroNomeElement.addEventListener('input', renderAgenda);
    
    const filtroPacoteElement = document.getElementById('filtroPacote');
    if (filtroPacoteElement) filtroPacoteElement.addEventListener('change', renderAgenda);
    
    const filtroStatusElement = document.getElementById('filtroStatus');
    if (filtroStatusElement) filtroStatusElement.addEventListener('change', renderAgenda);
    
    const filtroUnidadeElement = document.getElementById('filtroUnidade');
    if (filtroUnidadeElement) filtroUnidadeElement.addEventListener('change', renderAgenda);
    
    const buscaPacienteElement = document.getElementById('buscaPaciente');
    if (buscaPacienteElement) buscaPacienteElement.addEventListener('input', renderPacientes);
    
    const pacNascElement = document.getElementById('pacNasc');
    if (pacNascElement) {
        pacNascElement.addEventListener('change', function() {
            let idade = calcularIdade(this.value);
            document.getElementById('respSec').classList.toggle('d-none', idade >= 18);
            document.getElementById('emergSec').classList.toggle('d-none', idade < 18);
        });
    }
    
    aplicarRegraExcecao();

    // Ativar a aba inicial após a inicialização completa
    irParaAba(moduloInicial);
}

function atualizarSelectPacientes() {
    let opts = '<option value="">Selecione</option>';
    dados.pacientes.forEach(p => opts += `<option value="${p.id}">${p.nome}</option>`);
    
    const finPaciente = document.getElementById('finPaciente');
    const atendPaciente = document.getElementById('atendPaciente');
    const relatorioPaciente = document.getElementById('relatorioPaciente');
    
    if (finPaciente) finPaciente.innerHTML = opts;
    if (atendPaciente) atendPaciente.innerHTML = opts;
    if (relatorioPaciente) relatorioPaciente.innerHTML = '<option value="">Todos os pacientes</option>' + opts.replace('<option value="">Selecione</option>', '');
}

async function carregarPsicologasResponsaveis() {
    const select = document.getElementById('pacPsicologa');
    if (!select) return;

    const valorAtual = select.value || '';
    select.innerHTML = '<option value="">Selecione</option>';

    try {
        const result = await apiRequest('usuarios.php');
        const usuarios = Array.isArray(result.data) ? result.data : [];
        const psicologas = usuarios.filter(u => u.tipo === 'psicologa' && (u.ativo == 1 || u.ativo === true));

        psicologas.forEach(psi => {
            const option = document.createElement('option');
            option.value = psi.id;
            option.textContent = textoPlano(psi.nome || psi.usuario || `Psicóloga #${psi.id}`);
            option.dataset.foto = psi.foto_perfil || '';
            option.dataset.email = psi.email || '';
            option.dataset.abordagem = psi.abordagem || '';
            option.dataset.tipoPsicoterapia = psi.tipo_psicoterapia || '';
            select.appendChild(option);
        });

        if (valorAtual && select.querySelector(`option[value="${valorAtual}"]`)) {
            select.value = valorAtual;
        }
    } catch (error) {
        // Usuários sem permissão em configurações podem não acessar este endpoint
    }
}

function atualizarCardPsicologaResponsavel(dadosPsicologa = null) {
    const card = document.getElementById('psicologaResponsavelCard');
    const foto = document.getElementById('psicologaResponsavelFoto');
    const nome = document.getElementById('psicologaResponsavelNome');
    const tipo = document.getElementById('psicologaResponsavelTipo');
    const infos = document.getElementById('psicologaResponsavelInfos');

    if (!card || !foto || !nome || !tipo || !infos) return;

    if (!dadosPsicologa || !dadosPsicologa.nome) {
        card.classList.add('d-none');
        return;
    }

    const fotoPath = dadosPsicologa.foto || 'https://placehold.co/64x64';
    foto.src = fotoPath;
    nome.textContent = textoPlano(dadosPsicologa.nome);
    tipo.textContent = textoPlano(dadosPsicologa.tipo_psicoterapia ? `Psicoterapia: ${dadosPsicologa.tipo_psicoterapia}` : 'Psicóloga responsável');

    const infoParts = [];
    if (dadosPsicologa.abordagem) infoParts.push(`Abordagem: ${dadosPsicologa.abordagem}`);
    if (dadosPsicologa.email) infoParts.push(dadosPsicologa.email);
    infos.textContent = infoParts.join(' • ');

    card.classList.remove('d-none');
}

function destacarPacienteNaLista(p) {
    const card = document.getElementById('pacienteHighlightCard');
    if (!card || !p) return;

    const nome = document.getElementById('pacienteHighlightNome');
    const id = document.getElementById('pacienteHighlightId');
    const psiFoto = document.getElementById('pacienteHighlightPsiFoto');
    const psiNome = document.getElementById('pacienteHighlightPsiNome');
    const psiTipo = document.getElementById('pacienteHighlightPsiTipo');
    const psiInfo = document.getElementById('pacienteHighlightPsiInfo');

    if (nome) nome.textContent = textoPlano(p.nome || 'Paciente');
    if (id) id.textContent = `ID ${p.id || '—'}`;
    if (psiFoto) psiFoto.src = p.psicologa_foto || 'https://placehold.co/72x72';
    if (psiNome) psiNome.textContent = textoPlano(p.psicologa_nome || 'Psicóloga não vinculada');
    if (psiTipo) psiTipo.textContent = textoPlano(p.psicologa_tipo_psicoterapia ? `Psicoterapia: ${p.psicologa_tipo_psicoterapia}` : '');

    const infoParts = [];
    if (p.psicologa_abordagem) infoParts.push(`Abordagem: ${p.psicologa_abordagem}`);
    if (p.psicologa_email) infoParts.push(p.psicologa_email);
    if (psiInfo) psiInfo.textContent = textoPlano(infoParts.join(' • ')) || 'Selecione uma psicóloga responsável no cadastro para exibir os dados completos.';

    pacienteVisaoAtualId = p.id;

    const selStatus = document.getElementById('pacienteHighlightStatus');
    if (selStatus) {
        const atual = p.status || 'Ativo';
        selStatus.innerHTML = STATUS_PACIENTE.map(s => `<option ${s === atual ? 'selected' : ''}>${s}</option>`).join('');
        selStatus.disabled = !userHasPermission('pacientes', 'editar');
    }

    const boxPacote = document.getElementById('pacienteHighlightPacote');
    if (boxPacote) boxPacote.innerHTML = 'pacote' in p ? htmlResumoPacote(p.pacote) : '';

    const boxSessoes = document.getElementById('pacienteHighlightSessoes');
    if (boxSessoes) {
        boxSessoes.innerHTML = `<div class="small mb-2">${textoSituacaoLgpd(p, termoLgpdCache?.versao)}</div>`
            + ('sessoes_recentes' in p ? htmlSessoesRecentes(p.sessoes_recentes) : '');
    }

    card.classList.remove('d-none');
}

async function selecionarPacienteLista(id) {
    let p = null;
    try {
        const result = await apiRequest(`pacientes.php?id=${id}&completo=true`);
        p = result?.data || null;
    } catch (error) {
        p = dados.pacientes.find(x => x.id === id);
    }

    if (!p) return;
    destacarPacienteNaLista(p);
}


// ========== TEMA ESCURO/CLARO ==========
function toggleTheme() {
    const body = document.body;
    // Crossfade suave entre temas (respeita prefers-reduced-motion via CSS)
    if (!prefereReduzirMovimento()) {
        body.classList.add('theme-transitioning');
        setTimeout(() => body.classList.remove('theme-transitioning'), 450);
    }
    const isDark = body.classList.toggle('dark');
    localStorage.setItem('theme', isDark ? 'dark' : 'light');
    updateThemeIcons();
}

function updateThemeIcons() {
    const isDark = document.body.classList.contains('dark');
    const sunIcon = document.querySelector('#themeToggle .bi-sun-fill');
    const moonIcon = document.querySelector('#themeToggle .bi-moon-fill');
    
    if (sunIcon) sunIcon.style.display = isDark ? 'none' : 'inline';
    if (moonIcon) moonIcon.style.display = isDark ? 'inline' : 'none';
}

if (localStorage.getItem('theme') === 'dark') {
    document.body.classList.add('dark');
}
updateThemeIcons();

const themeToggle = document.getElementById('themeToggle');
if (themeToggle) {
    themeToggle.addEventListener('click', toggleTheme);
}

// ========== TRANSIÇÃO ANIMADA ENTRE TELAS ==========
function transicaoTelaLoginApp(deId, paraId) {
    const deEl = document.getElementById(deId);
    const paraEl = document.getElementById(paraId);
    if (!deEl || !paraEl) return;

    if (prefereReduzirMovimento()) {
        deEl.style.display = 'none';
        paraEl.style.display = 'flex';
        return;
    }

    // Animação de saída da tela atual
    deEl.classList.add('login-exiting');
    setTimeout(() => {
        deEl.classList.remove('login-exiting');
        deEl.style.display = 'none';
        // Animação de entrada da nova tela
        paraEl.style.display = 'flex';
        paraEl.classList.add('app-entering');
        setTimeout(() => {
            paraEl.classList.remove('app-entering');
        }, 400);
    }, 300);
}

// ========== LOGIN ==========
async function sairSistema() {
    await logout();
    transicaoTelaLoginApp('appScreen', 'loginScreen');
    sessionStorage.clear();
}

document.getElementById('loginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    let user = document.getElementById('loginUser').value;
    let pass = document.getElementById('loginPass').value;

    const success = await login(user, pass);
    if (success) {
        transicaoTelaLoginApp('loginScreen', 'appScreen');
        atualizarHeaderUsuario();
        selectModule('dashboard');
        mostrarToast('Bem-vindo ao sistema!');
    } else {
        mostrarToast('Usuário ou senha inválidos', 'danger');
    }
});

async function verificarLoginSalvo() {
    if (sessionStorage.getItem('logged') === 'true') {
        const authValid = await verificarAuth();
        if (authValid) {
            // Sessão válida: mostra app diretamente (sem animação para não atrasar reload)
            document.getElementById('loginScreen').style.display = 'none';
            document.getElementById('appScreen').style.display = 'flex';
            atualizarHeaderUsuario();
            selectModule('dashboard');
        } else {
            sessionStorage.clear();
        }
    }
}

verificarLoginSalvo();

async function sairSistema() {
    await logout();
    document.getElementById('appScreen').style.display = 'none';
    document.getElementById('loginScreen').style.display = 'flex';
    sessionStorage.clear();
}

// ====================== LISTENERS DAS ABAS ======================
function initTabListeners() {
    const pacientesTab = document.querySelector('[data-bs-target="#pacientes"]');
    if (pacientesTab) {
        pacientesTab.addEventListener('shown.bs.tab', function() {
            renderPacientes();
        });
    }
    
    const agendaTab = document.querySelector('[data-bs-target="#agenda"]');
    if (agendaTab) {
        agendaTab.addEventListener('shown.bs.tab', function() {
            renderAgenda();
        });
    }
    
    const financeiroTab = document.querySelector('[data-bs-target="#financeiro"]');
    if (financeiroTab) {
        financeiroTab.addEventListener('shown.bs.tab', function() {
            renderFinanceiro();
        });
    }
    
    const despesasTab = document.querySelector('[data-bs-target="#despesas"]');
    if (despesasTab) {
        despesasTab.addEventListener('shown.bs.tab', function() {
            renderDespesas();
        });
    }
    
    const relatoriosTab = document.querySelector('[data-bs-target="#relatorios"]');
    if (relatoriosTab) {
        relatoriosTab.addEventListener('shown.bs.tab', function() {
            atualizarSelectPacientes();
        });
    }

    const prontuarioTab = document.querySelector('[data-bs-target="#prontuario"]');
    if (prontuarioTab) {
        prontuarioTab.addEventListener('shown.bs.tab', function() {
            renderProntuarioLista();
        });
    }
}


// ==================== INICIALIZAÇÃO ====================
document.addEventListener('DOMContentLoaded', function() {
    initUsuariosTab();
    initTabListeners();
    initFormPersistence();
    
    // Verificar se está logado e inicializar sistema
    verificarLoginSalvo();
});

