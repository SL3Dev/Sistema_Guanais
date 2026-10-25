/**
 * agenda.js - Agenda: lista, filtros e calendário
 * Espaço Guanais - Sistema de Gestão Clínica
 * Scripts clássicos carregados em ordem pelo index.html (escopo global compartilhado).
 */

// ========== AGENDA ==========
function aplicarRegraExcecao() {
    if (!dados.atendimentos.length) return;
    
    let hoje = new Date();
    dados.atendimentos.forEach(a => {
        if (a.status !== 'Confirmado' || a.tipo_pacote === 'Avulso') return;
        let dataAtual = new Date(formataDataISO(a.data_atendimento));
        let dataInicio = new Date(formataDataISO(a.data_inicio_pacote));
        let diff = (dataAtual - dataInicio) / 86400000;
        let limite = a.tipo_pacote === 'Mensal' ? 35 : 20;
    });
}

function filtrarHoje() {
    limparFiltrosAgenda();
    const hoje = hojeISO();
    const filtroData = document.getElementById('filtroData');
    if (filtroData) filtroData.value = hoje;
    
    // Agora o renderAgenda filtrará pela data do picker
    renderAgenda();
    mostrarToast('Exibindo atendimentos de hoje', 'info');
}

// Modificar renderAgenda para aceitar dados opcionais
function renderAgenda(dadosCustom = null) {
    let nome = document.getElementById('filtroNome')?.value.toLowerCase() || '';
    let pacote = document.getElementById('filtroPacote')?.value || '';
    let status = document.getElementById('filtroStatus')?.value || '';
    let unidade = document.getElementById('filtroUnidade')?.value || '';
    let dataFiltro = document.getElementById('filtroData')?.value || '';
    atualizarFiltroPsicologas();
    let psicologa = document.getElementById('filtroPsicologa')?.value || '';

    let base = dadosCustom || dados.atendimentos;

    let filtrados = base.filter(a => {
        if (psicologa === 'sem' ? a.psicologa_id : (psicologa && String(a.psicologa_id) !== psicologa)) return false;
        let nomePaciente = (a.paciente_nome || '').toLowerCase();
        let tipoPacote = a.tipo_pacote || '';
        let statusAtend = a.status || '';
        let unidadeAtend = a.unidade || '';
        let dataAtend = formataDataISO(a.data_atendimento);
        
        return nomePaciente.includes(nome) &&
            (!pacote || tipoPacote === pacote) &&
            (!status || statusAtend === status) &&
            (!unidade || unidadeAtend === unidade) &&
            (!dataFiltro || dataAtend === dataFiltro);
    });
    
    // Com filtro de dia: ordem do dia (hora crescente). Sem filtro: mais recentes primeiro
    filtrados.sort((a, b) => dataFiltro
        ? chaveDataHora(a).localeCompare(chaveDataHora(b))
        : chaveDataHora(b).localeCompare(chaveDataHora(a)));

    const agora = new Date();
    const agoraChave = `${hojeISO()} ${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`;
    const mesAtual = hojeISO().slice(0, 7);
    let faltasMes = 0, excecoes = 0, proximo = null;
    filtrados.forEach(a => {
        let statusAtend = a.status || '';

        if (statusAtend === 'Falta' && formataDataISO(a.data_atendimento).startsWith(mesAtual)) faltasMes++;
        if (statusAtend === 'Exceção Justificada' || statusAtend === 'Excecao Justificada') excecoes++;
        // Próximo: sessão futura ainda de pé (sem hora conta o dia inteiro)
        const chave = a.hora_atendimento ? chaveDataHora(a) : `${formataDataISO(a.data_atendimento)} 23:59`;
        if (['Agendado', 'Confirmado'].includes(statusAtend) && chave >= agoraChave && (!proximo || chaveDataHora(a) < chaveDataHora(proximo))) proximo = a;
    });

    document.getElementById('dashFaltas').innerText = faltasMes;
    document.getElementById('dashExcecoes').innerText = excecoes;
    document.getElementById('dashProximo').innerHTML = proximo
        ? `${escaparHtml(proximo.data_atendimento)}${proximo.hora_atendimento ? ' ' + escaparHtml(proximo.hora_atendimento) : ''}<br><small>${escaparHtml(proximo.paciente_nome)}</small>`
        : '—';
    
    let html = '';
    const podeExcluir = userHasPermission('atendimentos', 'excluir');

    filtrados.forEach(a => {
        let idAtend = a.id_atendimento || '';
        let nomePaciente = a.paciente_nome || '';
        let unidadeAtend = a.unidade || '';
        let dataAtend = a.data_atendimento || '';
        let tipoPacote = a.tipo_pacote || '';
        let dataInicioPacote = a.data_inicio_pacote || '';
        let statusAtend = a.status || '';
        
        let badgeClass = badgeClassePorStatus(statusAtend);
        
        const podeVerProntuario = podeAcessarProntuarioDoAtendimento(a);
        const podeEditarStatus = userHasPermission('atendimentos', 'editar');

        html += `<tr>
            <td>${idAtend}</td>
            <td><div class="tabela-paciente-cell">${avatarChip(nomePaciente)}<span>${escaparHtml(nomePaciente)}${a.psicologa_nome ? `<small class="d-block text-muted">${escaparHtml(a.psicologa_nome)}</small>` : ''}</span></div></td>
            <td>${unidadeAtend}</td>
            <td>${dataAtend}${a.hora_atendimento ? `<br><small class="fw-semibold">${a.hora_atendimento}</small>` : ''}</td>
            <td>${tipoPacote}</td>
            <td>${dataInicioPacote}</td>
            <td><span class="badge-custom ${badgeClass}">${statusAtend}</span></td>
            <td>
                <div class="d-flex gap-1">
                    ${['Agendado', 'Confirmado'].includes(statusAtend) && a.telefone_paciente ? `<button class="btn btn-sm btn-outline-success" onclick="abrirWhatsAppSessao('${idAtend}')" title="Enviar lembrete pelo WhatsApp"><i class="bi bi-whatsapp"></i></button>` : ''}
                    ${podeEditarStatus ? `<button class="btn btn-sm btn-outline-secondary" onclick="abrirStatusSessao('${idAtend}')" title="Alterar status (confirmar, reagendar, cancelar)"><i class="bi bi-arrow-repeat"></i></button>` : ''}
                    ${podeVerProntuario ? `
                        <button class="btn btn-sm btn-outline-primary" onclick="carregarProntuarioNoModulo('${idAtend}')" title="Prontuário">
                            <i class="bi bi-journal-text"></i>
                        </button>
                    ` : ''}
                    ${podeExcluir ? `<button class="btn btn-sm btn-outline text-danger" onclick="excluirAtendimento('${idAtend}')" title="Excluir"><i class="bi bi-trash"></i></button>` : ''}
                </div>
            </td>
        </tr>`;
    });
    document.getElementById('agendaTbody').innerHTML = html || '<tr><td colspan="8" class="text-center py-3 text-muted">Nenhum atendimento encontrado</td></tr>';

    // O calendário mostra o mesmo recorte de psicóloga da lista
    atendimentosCalendario = psicologa ? base.filter(a => psicologa === 'sem' ? !a.psicologa_id : String(a.psicologa_id) === psicologa) : null;
    atualizarEventosCalendario();
}

let atendimentosCalendario = null;

// Monta as opções de psicóloga a partir das próprias sessões (não exige acesso a Usuários).
// Psicóloga logada já recebe só as suas sessões do servidor, então o filtro some para ela.
function atualizarFiltroPsicologas() {
    const select = document.getElementById('filtroPsicologa');
    const box = document.getElementById('filtroPsicologaBox');
    if (!select) return;
    if (usuarioLogado?.tipo === 'psicologa') { box?.classList.add('d-none'); return; }

    const mapa = new Map();
    let temSem = false;
    (dados.atendimentos || []).forEach(a => {
        if (a.psicologa_id) mapa.set(String(a.psicologa_id), a.psicologa_nome || `Psicóloga #${a.psicologa_id}`);
        else temSem = true;
    });
    const chave = [...mapa.entries()].map(e => e.join(':')).join('|') + (temSem ? '|sem' : '');
    if (select.dataset.chave === chave) return;

    const atual = select.value;
    select.innerHTML = '<option value="">Todas as psicólogas</option>'
        + [...mapa.entries()].sort((a, b) => a[1].localeCompare(b[1]))
            .map(([id, nome]) => `<option value="${id}">${nome}</option>`).join('')
        + (temSem ? '<option value="sem">Sem psicóloga vinculada</option>' : '');
    select.dataset.chave = chave;
    if ([...select.options].some(o => o.value === atual)) select.value = atual;
}

// ====================== CALENDÁRIO VISUAL DA AGENDA ======================
let calendarioAgendaInstancia = null;

function alternarVisaoAgenda(visao) {
    const btnLista = document.getElementById('btnVisaoLista');
    const btnCal = document.getElementById('btnVisaoCalendario');
    const containerLista = document.getElementById('agendaTabelaContainer');
    const containerCal = document.getElementById('agendaCalendarioContainer');
    if (!btnLista || !btnCal || !containerLista || !containerCal) return;

    if (visao === 'calendario') {
        containerLista.style.display = 'none';
        containerCal.style.display = 'block';
        btnCal.classList.replace('btn-outline-secondary', 'btn-verde');
        btnLista.classList.replace('btn-verde', 'btn-outline-secondary');
        if (!calendarioAgendaInstancia) {
            inicializarCalendarioAgenda();
        } else {
            atualizarEventosCalendario();
            calendarioAgendaInstancia.updateSize();
        }
    } else {
        containerCal.style.display = 'none';
        containerLista.style.display = 'block';
        btnLista.classList.replace('btn-outline-secondary', 'btn-verde');
        btnCal.classList.replace('btn-verde', 'btn-outline-secondary');
    }
}

function corEventoAgendaPorStatus(status) {
    switch (status) {
        case 'Confirmado': return { bg: '#4F6D60', border: '#3D5449' };
        case 'Falta': return { bg: '#C1554A', border: '#A3443A' };
        case 'Exceção Justificada':
        case 'Excecao Justificada': return { bg: '#C08A5C', border: '#A06F45' };
        case 'Reagendado': return { bg: '#5B8A9A', border: '#496F7C' };
        case 'Agendado': return { bg: '#3B82C4', border: '#2E6AA3' };
        case 'Cancelado': return { bg: '#8A8F8C', border: '#6B706D' };
        default: return { bg: '#6B7A72', border: '#4F6D60' };
    }
}

// Classe de badge (badge-custom) consistente por status de atendimento
function badgeClassePorStatus(status) {
    if (status === 'Confirmado') return 'badge-success';
    if (status === 'Falta' || status === 'Cancelado') return 'badge-danger';
    if (status === 'Exceção Justificada' || status === 'Excecao Justificada' || status === 'Reagendado') return 'badge-warning';
    return 'badge-info';
}

function montarEventosCalendarioAgenda() {
    return (atendimentosCalendario || dados.atendimentos || []).map(a => {
        const cor = corEventoAgendaPorStatus(a.status);
        const dataISO = formataDataISO(a.data_atendimento);
        if (!dataISO) return null;
        const comHora = !!a.hora_atendimento;
        let fim;
        if (comHora) {
            // Duração padrão da sessão (50 min), igual à usada na checagem de conflito
            const [h, m] = a.hora_atendimento.split(':').map(Number);
            const total = h * 60 + m + 50;
            fim = `${dataISO}T${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
        }
        return {
            id: String(a.id_atendimento || ''),
            title: a.paciente_nome || 'Atendimento',
            start: comHora ? `${dataISO}T${a.hora_atendimento}` : dataISO,
            end: fim,
            allDay: !comHora,
            backgroundColor: cor.bg,
            borderColor: cor.border
        };
    }).filter(Boolean);
}

function inicializarCalendarioAgenda() {
    const el = document.getElementById('agendaCalendario');
    if (!el || typeof FullCalendar === 'undefined') return;

    calendarioAgendaInstancia = new FullCalendar.Calendar(el, {
        locale: 'pt-br',
        height: 650,
        headerToolbar: { left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,timeGridDay' },
        buttonText: { today: 'Hoje', month: 'Mês', week: 'Semana', day: 'Dia' },
        slotMinTime: '07:00:00',
        slotMaxTime: '22:00:00',
        allDaySlot: true,
        allDayText: 'Sem hora',
        eventTimeFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
        events: montarEventosCalendarioAgenda(),
        eventClick: function (info) {
            const nome = info.event.title;
            const filtroNomeEl = document.getElementById('filtroNome');
            if (filtroNomeEl) filtroNomeEl.value = nome;
            renderAgenda();
            alternarVisaoAgenda('lista');
            mostrarToast(`Filtrando agenda por "${nome}"`, 'info');
        }
    });
    calendarioAgendaInstancia.render();
}

function atualizarEventosCalendario() {
    if (!calendarioAgendaInstancia) return;
    calendarioAgendaInstancia.removeAllEvents();
    calendarioAgendaInstancia.addEventSource(montarEventosCalendarioAgenda());
}

async function excluirAtendimento(id) {
    if (confirm('Excluir atendimento?')) {
        const success = await excluirAtendimentoAPI(id);
        if (success) {
            renderAgenda();
        }
    }
}

function limparFiltrosAgenda() {
    document.getElementById('filtroNome').value = '';
    document.getElementById('filtroPacote').value = '';
    document.getElementById('filtroStatus').value = '';
    document.getElementById('filtroUnidade').value = '';
    const filtroPsi = document.getElementById('filtroPsicologa');
    if (filtroPsi) filtroPsi.value = '';
    renderAgenda();
}

document.getElementById('atendimentoForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    let pacienteId = document.getElementById('atendPaciente').value;
    let pacienteNome = document.getElementById('atendPaciente').options[document.getElementById('atendPaciente').selectedIndex]?.text || '';
    let dataAtendimento = document.getElementById('atendData').value;
    let tipoPacote = document.getElementById('atendPacoteTipo').value;
    let dataInicioPacote = document.getElementById('atendInicioPacote').value;
    let status = document.getElementById('atendStatus').value;
    let unidade = document.getElementById('atendUnidade').value;
    
    // Validações
    if (!pacienteId) {
        mostrarToast('Selecione um paciente', 'danger');
        return;
    }
    if (!dataAtendimento) {
        mostrarToast('Informe a data do atendimento', 'danger');
        return;
    }
    if (!dataInicioPacote) {
        mostrarToast('Informe a data de início do pacote', 'danger');
        return;
    }
    
    let novo = {
        paciente_id: pacienteId,
        paciente_nome: pacienteNome,
        data_atendimento: formataDataISO(dataAtendimento),
        hora_atendimento: document.getElementById('atendHora')?.value || '',
        tipo_pacote: tipoPacote,
        data_inicio_pacote: formataDataISO(dataInicioPacote),
        status: status,
        unidade: unidade,
        evolucao: document.getElementById('atenEvolucao')?.value?.trim() || ''
    };
    
    const success = await salvarAtendimento(novo);
    if (success) {
        renderAgenda();
        e.target.reset();
        document.getElementById('atendData').value = hojeISO();
        resetarInfoAtendimento();
    }
});

