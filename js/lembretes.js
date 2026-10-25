/**
 * Módulo de Lembretes WhatsApp (Deep Link)
 * Gera links wa.me com mensagem personalizada e gerencia lembretes pendentes.
 */

// Template padrão de mensagem
const TEMPLATE_LEMBRETE = 'Olá, {nome}! Passando para lembrar da sua sessão no dia {data} às {hora}, na unidade {unidade}. Podemos confirmar sua presença?';

/**
 * Gera link WhatsApp deep link para um atendimento
 */
function gerarLinkWhatsAppAtendimento(atendimento) {
    const nome = primeiroNome(atendimento.paciente_nome || '');
    const data = formatarDataCurta(atendimento.data_atendimento);
    const hora = atendimento.hora_atendimento || '';
    const unidade = atendimento.unidade || 'Espaço Guanais';
    const telefone = atendimento.telefone_paciente || '';

    if (!telefone) return null;

    const mensagem = TEMPLATE_LEMBRETE
        .replace('{nome}', nome)
        .replace('{data}', data)
        .replace('{hora}', hora)
        .replace('{unidade}', unidade);

    return linkWhatsApp(telefone, mensagem);
}

/**
 * Abre modal de criação de lembrete personalizado
 */
function abrirModalLembrete(pacienteId, pacienteNome, telefone, atendimentoId) {
    const container = document.getElementById('modalLembreteContainer');
    if (!container) return;

    const hoje = new Date().toISOString().slice(0, 16);
    const msgPadrao = pacienteNome
        ? `Olá, ${primeiroNome(pacienteNome)}! Tudo bem? Aqui é do Espaço Guanais.`
        : '';

    container.innerHTML = `
        <div class="card card-modern p-3 mb-3">
            <h5 class="mb-3"><i class="ph ph-whatsapp-logo me-2 text-success"></i>Novo Lembrete WhatsApp</h5>
            <form id="formLembrete">
                <input type="hidden" name="paciente_id" value="${escaparHtml(String(pacienteId || ''))}">
                <input type="hidden" name="atendimento_id" value="${escaparHtml(String(atendimentoId || ''))}">
                <div class="mb-2">
                    <label class="form-label small">Telefone</label>
                    <input type="tel" class="form-control form-control-sm" name="telefone"
                           value="${escaparHtml(telefone || '')}" required placeholder="(11) 99999-9999">
                </div>
                <div class="mb-2">
                    <label class="form-label small">Agendado para</label>
                    <input type="datetime-local" class="form-control form-control-sm" name="agendado_para"
                           value="${hoje}" required>
                </div>
                <div class="mb-2">
                    <label class="form-label small">Mensagem</label>
                    <textarea class="form-control form-control-sm" name="mensagem" rows="3"
                              required maxlength="500">${escaparHtml(msgPadrao)}</textarea>
                </div>
                <div class="d-flex gap-2 mt-3">
                    <button type="submit" class="btn btn-verde btn-sm">
                        <i class="ph ph-paper-plane-right me-1"></i>Criar Lembrete
                    </button>
                    <button type="button" class="btn btn-outline-secondary btn-sm" onclick="fecharModalLembrete()">
                        Cancelar
                    </button>
                </div>
            </form>
        </div>`;

    const form = document.getElementById('formLembrete');
    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            await submeterLembrete(form);
        });
    }
}

/**
 * Submete o formulário de lembrete
 */
async function submeterLembrete(form) {
    const dados = Object.fromEntries(new FormData(form));
    try {
        const result = await apiRequest('lembretes.php', 'POST', {
            paciente_id: dados.paciente_id,
            atendimento_id: dados.atendimento_id || null,
            telefone: dados.telefone,
            mensagem: dados.mensagem,
            agendado_para: dados.agendado_para
        });
        mostrarToast('Lembrete criado! Link WhatsApp gerado.', 'success');
        // Abrir link em nova aba
        if (result.data?.link) {
            window.open(result.data.link, '_blank', 'noopener,noreferrer');
        }
        fecharModalLembrete();
        carregarLembretesPendentes();
    } catch (error) {
        // Erro já tratado pelo apiRequest
    }
}

/**
 * Fecha o modal de lembrete
 */
function fecharModalLembrete() {
    const container = document.getElementById('modalLembreteContainer');
    if (container) container.innerHTML = '';
}

/**
 * Carrega lembretes pendentes do dia para exibição no dashboard
 */
async function carregarLembretesPendentes() {
    const container = document.getElementById('lembretesPendentesContainer');
    if (!container) return;

    try {
        const hoje = new Date().toISOString().slice(0, 10);
        const result = await apiRequest(`lembretes.php?status=pendente&data_inicio=${hoje}&data_fim=${hoje}`, 'GET', null, true);
        const lembretes = result.data || [];

        if (lembretes.length === 0) {
            container.innerHTML = '<p class="text-muted small text-center py-2">Nenhum lembrete pendente hoje.</p>';
            return;
        }

        let html = '<div class="list-group list-group-flush">';
        lembretes.forEach(l => {
            const dataHora = new Date(l.agendado_para).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            html += `
                <div class="list-group-item d-flex justify-content-between align-items-start px-0">
                    <div>
                        <span class="fw-semibold small">${escaparHtml(l.paciente_nome || 'Paciente')}</span>
                        <br><small class="text-muted">${dataHora}</small>
                    </div>
                    <div class="d-flex gap-1">
                        <a href="https://wa.me/${l.telefone.replace(/\D/g, '')}?text=${encodeURIComponent(l.mensagem)}"
                           target="_blank" rel="noopener noreferrer"
                           class="btn btn-sm btn-outline-success" title="Abrir WhatsApp">
                            <i class="bi bi-whatsapp"></i>
                        </a>
                        <button class="btn btn-sm btn-outline-primary" title="Marcar como enviado"
                                onclick="atualizarStatusLembrete(${l.id}, 'enviado')">
                            <i class="bi bi-check-lg"></i>
                        </button>
                    </div>
                </div>`;
        });
        html += '</div>';
        container.innerHTML = html;
    } catch (error) {
        // Silencioso — widget opcional do dashboard
    }
}

/**
 * Atualiza status de um lembrete
 */
async function atualizarStatusLembrete(id, status) {
    try {
        await apiRequest('lembretes.php', 'PATCH', { id, status });
        mostrarToast(`Lembrete marcado como ${status}.`, 'success');
        carregarLembretesPendentes();
    } catch (error) {
        // Erro já tratado
    }
}

/**
 * Extrai primeiro nome
 */
function primeiroNome(nomeCompleto) {
    if (!nomeCompleto) return '';
    return nomeCompleto.split(' ')[0];
}

/**
 * Formata data curta (DD/MM)
 */
function formatarDataCurta(dataStr) {
    if (!dataStr) return '';
    const partes = dataStr.split('-');
    if (partes.length === 3) return `${partes[2]}/${partes[1]}`;
    return dataStr;
}

/**
 * Gera link wa.me (função utilitária reutilizável)
 */
function linkWhatsApp(telefone, mensagem) {
    const digitos = (telefone || '').replace(/\D/g, '');
    if (!digitos) return null;
    const tel = digitos.length === 11 ? '55' + digitos : digitos;
    return `https://wa.me/${tel}?text=${encodeURIComponent(mensagem)}`;
}