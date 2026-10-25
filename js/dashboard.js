/**
 * dashboard.js - Dashboard: sparklines, alertas e previews dos cards
 * Espaço Guanais - Sistema de Gestão Clínica
 * Scripts clássicos carregados em ordem pelo index.html (escopo global compartilhado).
 */

// ====================== SPARKLINES DOS CARDS DO DASHBOARD ======================
// (inspirado nos "stats cards" com mini-gráfico do catálogo 21st.dev, recriado
// em SVG puro - sem framer-motion/React, só CSS pra animação de "desenhar a linha")

function ultimos7DiasISO() {
    const dias = [];
    for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        dias.push(d.toISOString().slice(0, 10));
    }
    return dias;
}

function sparklineSessoesUltimos7Dias() {
    return ultimos7DiasISO().map(dia =>
        (dados.atendimentos || []).filter(a => formataDataISO(a.data_atendimento) === dia).length
    );
}

function sparklineConfirmadosUltimos7Dias() {
    return ultimos7DiasISO().map(dia =>
        (dados.atendimentos || []).filter(a => formataDataISO(a.data_atendimento) === dia && a.status === 'Confirmado').length
    );
}

function sparklinePacientesNovosUltimos7Dias() {
    return ultimos7DiasISO().map(dia =>
        (dados.pacientes || []).filter(p => (p.criado_em || '').slice(0, 10) === dia).length
    );
}

function desenharSparkline(svgId, valores, cor) {
    const svg = document.getElementById(svgId);
    if (!svg || !valores || valores.length === 0) return;

    const max = Math.max(...valores, 1);
    const min = Math.min(...valores, 0);
    const range = (max - min) || 1;
    const stepX = 100 / Math.max(valores.length - 1, 1);

    const pontos = valores.map((v, i) => {
        const x = i * stepX;
        const y = 27 - ((v - min) / range) * 24;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');

    svg.innerHTML = `<polyline class="sparkline-linha" points="${pontos}" stroke="${cor}"/>`;
}

function atualizarSparklinesDashboard() {
    desenharSparkline('sparkSessoesHoje', sparklineSessoesUltimos7Dias(), '#638677');
    desenharSparkline('sparkPacientesAtivos', sparklinePacientesNovosUltimos7Dias(), '#5B8A9A');
    desenharSparkline('sparkStatusResumo', sparklineConfirmadosUltimos7Dias(), '#4F6D60');
    desenharSparkline('sparkResumoFinanceiro', obterResumoFaturamento6Meses().valores, '#C08A5C');
}

// Avatar circular com iniciais coloridas, cor determinística por nome
// Cores das iniciais com contraste mínimo de 4,5:1 sobre o fundo (WCAG AA)
const AVATAR_PALETTE = [
    { bg: '#E7EEE9', fg: '#4F6D60' },
    { bg: '#EAF1F3', fg: '#4B717E' },
    { bg: '#F3E4D8', fg: '#835E3F' },
    { bg: '#F0E6EC', fg: '#8E556F' },
    { bg: '#EFEAE0', fg: '#74674D' },
    { bg: '#E3EAF0', fg: '#506A88' }
];

function iniciaisNome(nome) {
    const partes = (nome || '').trim().split(/\s+/).filter(Boolean);
    if (partes.length === 0) return '?';
    if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
    return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

function avatarChip(nome) {
    const n = nome || '';
    let hash = 0;
    for (let i = 0; i < n.length; i++) hash = (hash + n.charCodeAt(i)) % AVATAR_PALETTE.length;
    const cor = AVATAR_PALETTE[hash];
    return `<span class="avatar-chip" style="background:${cor.bg};color:${cor.fg};">${iniciaisNome(n)}</span>`;
}

// Sidebar colapsável: alterna entre rail de ícones e ícone+rótulo, persistindo a escolha
function toggleSidebar() {
    const appScreen = document.getElementById('appScreen');
    if (!appScreen) return;
    appScreen.classList.toggle('sidebar-expanded');
    try {
        localStorage.setItem('sidebarExpanded', appScreen.classList.contains('sidebar-expanded') ? '1' : '0');
    } catch (e) { /* localStorage indisponível */ }
}

function aplicarEstadoSidebar() {
    try {
        // Padrão: expandida (ícone + rótulo). Só recolhe se o usuário já escolheu recolher antes.
        if (localStorage.getItem('sidebarExpanded') !== '0') {
            document.getElementById('appScreen')?.classList.add('sidebar-expanded');
        }
    } catch (e) {
        document.getElementById('appScreen')?.classList.add('sidebar-expanded');
    }
}

// Leva o usuário pra Agenda já filtrada por um paciente específico
function irParaAgendaFiltrada(nomePaciente) {
    irParaAba('agenda');
    const filtroNomeEl = document.getElementById('filtroNome');
    if (filtroNomeEl) filtroNomeEl.value = nomePaciente;
    renderAgenda();
}

// Alertas da Agenda: pacientes com faltas recorrentes no mês + sessões em exceção não resolvidas
function renderizarAlertasAgenda() {
    const container = document.getElementById('alertasAgenda');
    if (!container) return;

    const mesAtual = hojeISO().slice(0, 7);
    const atendimentos = dados.atendimentos || [];

    // Faltas recorrentes (2+ no mês atual, por paciente)
    const faltasPorPaciente = {};
    atendimentos
        .filter(a => a.status === 'Falta' && formataDataISO(a.data_atendimento).startsWith(mesAtual))
        .forEach(a => {
            const nome = a.paciente_nome || 'Paciente';
            faltasPorPaciente[nome] = (faltasPorPaciente[nome] || 0) + 1;
        });
    const faltasRecorrentes = Object.entries(faltasPorPaciente)
        .filter(([, qtd]) => qtd >= 2)
        .sort((a, b) => b[1] - a[1]);

    // Sessões em exceção justificada (pacote estourou o prazo), mais recentes primeiro
    const excecoes = atendimentos
        .filter(a => a.status === 'Exceção Justificada' || a.status === 'Excecao Justificada')
        .sort((a, b) => new Date(formataDataISO(b.data_atendimento)) - new Date(formataDataISO(a.data_atendimento)))
        .slice(0, 5);

    // Pacotes vencidos, concluídos ou com 1 sessão restante (só pacientes em atendimento)
    const pacotesAlerta = (dados.pacientes || [])
        .filter(p => p.pacote_resumo && ['Ativo', 'Em pausa', undefined, null, ''].includes(p.status))
        .map(p => ({ p, r: p.pacote_resumo }))
        .filter(({ r }) => r.vencido || r.sessoes_restantes <= 1)
        .sort((a, b) => (b.r.vencido - a.r.vencido) || (a.r.sessoes_restantes - b.r.sessoes_restantes));

    // Pacotes com pagamento pendente ou parcial
    const pagamentosPendentes = (dados.pacientes || [])
        .filter(p => p.pacote_resumo && ['Pendente', 'Parcial'].includes(p.pacote_resumo.status_pagamento))
        .sort((a, b) => (b.pacote_resumo.saldo_pagamento || 0) - (a.pacote_resumo.saldo_pagamento || 0));

    // Pacientes em atendimento sem o termo LGPD aceito na versão atual
    const versaoTermo = typeof termoLgpdCache !== 'undefined' ? termoLgpdCache?.versao : null;
    const semTermo = (dados.pacientes || [])
        .filter(p => ['Ativo', 'Em pausa', undefined, null, ''].includes(p.status) && situacaoLgpd(p, versaoTermo) !== 'ok');

    const totalAlertas = faltasRecorrentes.length + excecoes.length + pacotesAlerta.length + pagamentosPendentes.length + (semTermo.length ? 1 : 0);

    const bellBadge = document.getElementById('headerBellBadge');
    if (bellBadge) {
        bellBadge.textContent = totalAlertas > 99 ? '99+' : totalAlertas;
        bellBadge.classList.toggle('d-none', totalAlertas === 0);
    }

    if (totalAlertas === 0) {
        container.className = 'agenda-alertas-card';
        container.innerHTML = `
            <div class="agenda-alertas-titulo ok"><i class="ph ph-check-circle"></i>Alertas da Agenda</div>
            <div class="agenda-alertas-ok">Nenhum problema encontrado — faltas e pacotes em dia.</div>
        `;
        return;
    }

    container.className = 'agenda-alertas-card tem-alertas';
    let html = `<div class="agenda-alertas-titulo alerta"><i class="ph ph-warning"></i>Alertas da Agenda (${totalAlertas})</div>`;

    faltasRecorrentes.forEach(([nome, qtd]) => {
        html += `
            <div class="agenda-alerta-item" onclick="irParaAgendaFiltrada('${nome.replace(/'/g, "\\'")}')">
                <span class="badge-alerta falta">${qtd} faltas</span>
                <span>${nome} — ${qtd} faltas registradas este mês</span>
            </div>`;
    });

    pagamentosPendentes.forEach(p => {
        const r = p.pacote_resumo;
        html += `
            <div class="agenda-alerta-item" onclick="irParaAba('pacientes'); selecionarPacienteLista('${p.id}')">
                <span class="badge-alerta falta">${r.status_pagamento === 'Parcial' ? 'Pgto parcial' : 'A receber'}</span>
                <span>${escaparHtml(p.nome)} — pacote ${escaparHtml(r.tipo_pacote)} com ${moedaBR(r.saldo_pagamento)} a receber</span>
            </div>`;
    });

    if (semTermo.length) {
        const nomes = semTermo.slice(0, 3).map(p => p.nome).join(', ') + (semTermo.length > 3 ? ` e mais ${semTermo.length - 3}` : '');
        html += `
            <div class="agenda-alerta-item" onclick="irParaAba('pacientes'); selecionarPacienteLista('${semTermo[0].id}')">
                <span class="badge-alerta excecao">LGPD</span>
                <span>${semTermo.length} paciente(s) sem o termo de consentimento aceito: ${nomes}</span>
            </div>`;
    }

    pacotesAlerta.forEach(({ p, r }) => {
        const rotulo = r.vencido ? 'Vencido' : (r.sessoes_restantes === 0 ? 'Concluído' : 'Última sessão');
        const texto = r.vencido
            ? `pacote ${r.tipo_pacote} vencido (${r.sessoes_consumidas}/${r.sessoes_estimadas} sessões usadas) — renovar`
            : (r.sessoes_restantes === 0
                ? `pacote ${r.tipo_pacote} concluído (${r.sessoes_estimadas}/${r.sessoes_estimadas}) — renovar`
                : `pacote ${r.tipo_pacote} com 1 sessão restante`);
        html += `
            <div class="agenda-alerta-item" onclick="irParaAba('pacientes'); selecionarPacienteLista('${p.id}')">
                <span class="badge-alerta excecao">${rotulo}</span>
                <span>${escaparHtml(p.nome)} — ${escaparHtml(texto)}</span>
            </div>`;
    });

    excecoes.forEach(a => {
        html += `
            <div class="agenda-alerta-item" onclick="irParaAgendaFiltrada('${(a.paciente_nome || '').replace(/'/g, "\\'")}')">
                <span class="badge-alerta excecao">Exceção</span>
                <span>${a.paciente_nome || 'Paciente'} — sessão de ${a.data_atendimento} ultrapassou o prazo do pacote</span>
            </div>`;
    });

    container.innerHTML = html;
}

// ====================== PREVIEW DOS CARDS DO DASHBOARD ======================
function abrirPreviewCard(tipo, elementoCard) {
    const popover = document.getElementById('dashCardPopover');
    const tituloEl = document.getElementById('dashCardPopoverTitulo');
    const listaEl = document.getElementById('dashCardPopoverLista');
    if (!popover || !tituloEl || !listaEl) return;

    let titulo = '';
    let itensHtml = '';

    if (tipo === 'sessoesHoje') {
        titulo = '<i class="ph ph-calendar-check"></i> Sessões de Hoje';
        const hojeStr = hojeISO();
        const atendHoje = (dados.atendimentos || [])
            .filter(a => formataDataISO(a.data_atendimento) === hojeStr)
            .sort((a, b) => chaveDataHora(a).localeCompare(chaveDataHora(b)) || (a.paciente_nome || '').localeCompare(b.paciente_nome || ''));

        if (atendHoje.length === 0) {
            itensHtml = '<div class="dash-preview-vazio">Nenhuma sessão marcada para hoje.</div>';
        } else {
            itensHtml = atendHoje.map(a => `
                <div class="dash-preview-item" onclick="fecharPreviewCard(); irParaAgendaFiltrada('${(a.paciente_nome || '').replace(/'/g, "\\'")}')">
                    <div class="dpi-linha1"><span>${a.hora_atendimento ? `<strong>${a.hora_atendimento}</strong> · ` : ''}${a.paciente_nome || 'Paciente'}</span><span>${a.status || ''}</span></div>
                    <div class="dpi-linha2">${a.unidade || ''} • ${a.tipo_pacote || ''}</div>
                </div>
            `).join('');
        }
    } else if (tipo === 'pacientesAtivos') {
        titulo = '<i class="ph ph-users"></i> Pacientes Ativos';
        const ativos = (dados.pacientes || [])
            .filter(p => p.ativo != 0)
            .slice()
            .sort((a, b) => String(b.id).localeCompare(String(a.id)))
            .slice(0, 8);

        if (ativos.length === 0) {
            itensHtml = '<div class="dash-preview-vazio">Nenhum paciente ativo cadastrado.</div>';
        } else {
            itensHtml = ativos.map(p => `
                <div class="dash-preview-item" onclick="fecharPreviewCard(); navigateBySearch('${p.id}')">
                    <div class="dpi-linha1"><span>${escaparHtml(p.nome)}</span></div>
                    <div class="dpi-linha2">${escaparHtml(p.telefone || 'Sem telefone')}</div>
                </div>
            `).join('');
        }
    } else if (tipo === 'statusSessoes') {
        titulo = '<i class="ph ph-chart-pie-slice"></i> Status das Sessões';
        const resumo = obterResumoStatusSessao();
        const total = (dados.atendimentos || []).length || 0;
        const outros = Math.max(0, total - resumo.confirmado - resumo.falta - resumo.excecao);

        itensHtml = `
            <div class="dash-preview-status-linha"><span>Confirmado</span><span class="badge-custom bg-success-subtle text-success">${resumo.confirmado}</span></div>
            <div class="dash-preview-status-linha"><span>Falta</span><span class="badge-custom bg-danger-subtle text-danger">${resumo.falta}</span></div>
            <div class="dash-preview-status-linha"><span>Exceção Justificada</span><span class="badge-custom bg-warning-subtle text-warning">${resumo.excecao}</span></div>
            <div class="dash-preview-status-linha"><span>Outros</span><span class="badge-custom bg-secondary-subtle text-secondary">${outros}</span></div>
        `;
    } else if (tipo === 'resumoFinanceiro') {
        titulo = '<i class="ph ph-currency-circle-dollar"></i> Lançamentos do Mês';
        const mesAtual = hojeISO().slice(0, 7);
        const lancamentosMes = (dados.financeiro || [])
            .filter(f => f.data && formataDataISO(f.data).startsWith(mesAtual))
            .sort((a, b) => formataDataISO(b.data).localeCompare(formataDataISO(a.data)))
            .slice(0, 8);

        if (lancamentosMes.length === 0) {
            itensHtml = '<div class="dash-preview-vazio">Nenhum lançamento financeiro este mês.</div>';
        } else {
            itensHtml = lancamentosMes.map(f => `
                <div class="dash-preview-item" onclick="fecharPreviewCard(); navigateBySearch('${f.paciente_id || ''}')">
                    <div class="dpi-linha1"><span>${escaparHtml(f.paciente_nome || 'Paciente')}</span><span>R$ ${(parseFloat(f.valor) || 0).toFixed(2)}</span></div>
                    <div class="dpi-linha2">${f.data || ''} • ${f.clinica || ''}</div>
                </div>
            `).join('');
        }
    } else {
        return;
    }

    tituloEl.innerHTML = titulo;
    listaEl.innerHTML = itensHtml;

    const rect = elementoCard.getBoundingClientRect();
    popover.style.display = 'flex';
    const larguraPopover = 320;
    let left = rect.left;
    if (left + larguraPopover > window.innerWidth - 12) {
        left = window.innerWidth - larguraPopover - 12;
    }
    popover.style.left = `${Math.max(12, left)}px`;
    popover.style.top = `${rect.bottom + 8}px`;

    setTimeout(() => document.addEventListener('click', fecharPreviewCardAoClicarFora), 0);
}

function fecharPreviewCard() {
    const popover = document.getElementById('dashCardPopover');
    if (popover) popover.style.display = 'none';
    document.removeEventListener('click', fecharPreviewCardAoClicarFora);
}

function fecharPreviewCardAoClicarFora(evento) {
    const popover = document.getElementById('dashCardPopover');
    if (!popover) return;
    if (!popover.contains(evento.target) && !evento.target.closest('.dash-card-clicavel')) {
        fecharPreviewCard();
    }
}

// ---------- Indicadores do mês (faltas, cancelamentos, ocupação, renovação, ticket) ----------
async function carregarIndicadoresDashboard() {
    const box = document.getElementById('dashIndicadores');
    if (!box) return;
    let ind;
    try {
        ind = (await apiRequest('indicadores.php?tipo=dashboard', 'GET', null, true)).data;
    } catch (e) { box.innerHTML = ''; return; }

    const pct = v => v === null || v === undefined ? '—' : `${String(v).replace('.', ',')}%`;
    // Variação em relação ao mês anterior; "bom" indica se subir é positivo
    const variacao = (atual, anterior, bom) => {
        if (atual === null || anterior === null || atual === undefined || anterior === undefined) return '';
        const d = Math.round((atual - anterior) * 10) / 10;
        if (d === 0) return '<small class="text-muted">= mês anterior</small>';
        const melhor = bom === 'subir' ? d > 0 : d < 0;
        return `<small class="${melhor ? 'text-success' : 'text-danger'}">${d > 0 ? '▲' : '▼'} ${String(Math.abs(d)).replace('.', ',')} p.p. vs mês anterior</small>`;
    };
    const card = (icone, rotulo, valor, detalhe, dica) => `
        <div class="col-6 col-lg">
            <div class="dash-card h-100" title="${dica}">
                <div class="dash-card-head"><div class="dash-icon"><i class="ph ${icone}"></i></div><div class="dash-label">${rotulo}</div></div>
                <div class="dash-value" style="font-size:1.6rem">${valor}</div>
                <div>${detalhe}</div>
            </div>
        </div>`;

    const m = ind.mes, a = ind.mes_anterior;
    box.innerHTML =
        card('ph-user-minus', 'Taxa de faltas', pct(m.taxa_faltas), variacao(m.taxa_faltas, a.taxa_faltas, 'descer') || `<small class="text-muted">${m.faltas} falta(s) no mês</small>`,
             'Faltas ÷ (sessões realizadas + faltas) no mês atual')
        + card('ph-calendar-x', 'Cancelamentos', pct(m.taxa_cancelamento), variacao(m.taxa_cancelamento, a.taxa_cancelamento, 'descer') || `<small class="text-muted">${m.canceladas} no mês</small>`,
             'Sessões canceladas no mês atual')
        + card('ph-calendar-check', 'Ocupação da semana', `${ind.sessoes_semana}`, `<small class="text-muted">sessões · próxima semana: ${ind.sessoes_proxima_semana}</small>`,
             'Sessões agendadas/confirmadas de segunda a domingo')
        + card('ph-arrows-clockwise', 'Renovação de pacotes', pct(ind.taxa_renovacao), `<small class="text-muted">${ind.pacotes_renovados_90d} de ${ind.pacotes_terminados_90d} (90 dias)</small>`,
             'Pacotes que terminaram nos últimos 90 dias e foram seguidos de um novo pacote')
        + card('ph-receipt', 'Ticket médio', ind.ticket_medio !== null ? moedaBR(ind.ticket_medio) : '—', '<small class="text-muted">por pacote (90 dias)</small>',
             'Valor médio dos pacotes criados nos últimos 90 dias');

    // Animação em cascata nos cards de indicadores
    aplicarStaggerEntrance('#dashIndicadores');
}

function renderDashboardSummaries() {
    atualizarSparklinesDashboard();
    renderizarAlertasAgenda();
    carregarIndicadoresDashboard();
    // Carregar widget de lembretes WhatsApp pendentes
    if (typeof carregarLembretesPendentes === 'function') carregarLembretesPendentes();

    // 0. Cards de topo (Sessões Hoje / Pacientes Ativos / Status Sessões / Resumo Financeiro)
    const hojeStr = hojeISO();
    const atendHoje = (dados.atendimentos || []).filter(a => formataDataISO(a.data_atendimento) === hojeStr);
    const statusResumo = obterResumoStatusSessao();

    const elSessoes = document.getElementById('dashSessoesHoje');
    const elPacAtivos = document.getElementById('dashPacientesAtivos');
    const elStatus = document.getElementById('dashStatusResumo');
    const elFin = document.getElementById('dashResumoFinanceiro');

    if (elSessoes) animarContador(elSessoes, atendHoje.length);
    if (elPacAtivos) animarContador(elPacAtivos, (dados.pacientes || []).filter(p => p.ativo != 0).length);
    if (elStatus) elStatus.textContent = `${statusResumo.confirmado}/${(dados.atendimentos || []).length || 0}`;
    if (elFin) {
        const total = (dados.financeiro || []).reduce((acc, f) => acc + parseFloat(f.valor || 0), 0);
        animarContador(elFin, total, {
            formatar: v => `R$ ${Math.round(v).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`
        });
    }

    // 1. Próximos Atendimentos
    const proximosDiv = document.getElementById('dashboardProximos');
    if (proximosDiv) {
        const hoje = hojeISO();
        const proximos = (dados.atendimentos || [])
            .filter(a => formataDataISO(a.data_atendimento) >= hoje && ['Agendado', 'Confirmado'].includes(a.status))
            .sort((a, b) => chaveDataHora(a).localeCompare(chaveDataHora(b)))
            .slice(0, 5);

        if (proximos.length === 0) {
            proximosDiv.innerHTML = '<div class="text-center py-4 text-muted">Nenhum atendimento agendado para hoje ou próximos dias.</div>';
        } else {
            proximosDiv.innerHTML = proximos.map(a => `
                <div class="list-group-item-custom" onclick="selectModule('agenda')" style="cursor: pointer;">
                    <div class="time-badge">${String(a.data_atendimento).slice(0, 5)}${a.hora_atendimento ? `<br><small>${a.hora_atendimento}</small>` : ''}</div>
                    <div class="flex-grow-1">
                        <div class="fw-bold mb-0" style="font-size: 0.9rem;">${a.paciente_nome}</div>
                        <small class="text-muted" style="font-size: 0.75rem;">${a.unidade} • ${a.tipo_pacote}</small>
                    </div>
                    <i class="bi bi-chevron-right text-muted" style="font-size: 0.8rem;"></i>
                </div>
            `).join('');
        }
    }

    // 2. Resumo Financeiro no Dashboard
    const finResumoDiv = document.getElementById('dashboardFinResumo');
    if (finResumoDiv) {
        const mesAtual = hojeISO().slice(0, 7);
        const lancamentosMes = (dados.financeiro || []).filter(f => f.data && formataDataISO(f.data).startsWith(mesAtual));
        
        const totalBruto = lancamentosMes.reduce((acc, curr) => acc + parseFloat(curr.valor || 0), 0);
        const totalLiquido = lancamentosMes.reduce((acc, curr) => acc + parseFloat(curr.receita_disponivel || 0), 0);

        finResumoDiv.innerHTML = `
            <div class="row g-2">
                <div class="col-6">
                    <div class="p-3 bg-light rounded shadow-sm">
                        <small class="text-muted d-block text-uppercase" style="font-size: .75rem; letter-spacing: 1px;">Bruto</small>
                        <strong class="text-verde" style="font-size: 1.2rem;">R$ ${totalBruto.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>
                    </div>
                </div>
                <div class="col-6">
                    <div class="p-3 bg-light rounded shadow-sm">
                        <small class="text-muted d-block text-uppercase" style="font-size: .75rem; letter-spacing: 1px;">Líquido</small>
                        <strong class="text-ouro" style="font-size: 1.2rem;">R$ ${totalLiquido.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>
                    </div>
                </div>
            </div>
            <button class="btn btn-sm btn-outline-secondary w-100 mt-3" onclick="selectModule('financeiro')">
                Ver Detalhes Financeiros <i class="bi bi-arrow-right ms-1"></i>
            </button>
        `;
    }
}

function formataDataBR(data) {
    if (!data) return '';
    const partes = data.split('-');
    if (partes.length === 3) {
        return `${partes[2]}/${partes[1]}/${partes[0]}`;
    }
    return data;
}

