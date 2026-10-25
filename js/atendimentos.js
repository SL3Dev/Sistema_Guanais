/**
 * atendimentos.js - Novo atendimento: preenchimento automático do pacote
 * Espaço Guanais - Sistema de Gestão Clínica
 * Scripts clássicos carregados em ordem pelo index.html (escopo global compartilhado).
 */

// ====================== FUNÇÕES DE PACOTES E ATENDIMENTOS ======================
let pacienteInfoAtual = null;

async function buscarInfoCompletaPaciente(pacienteId) {
    if (!pacienteId) return null;
    
    try {
        const response = await fetch(`api/pacientes.php?id=${encodeURIComponent(pacienteId)}&completo=true`);
        const result = await response.json();
        
        if (result.success && result.data) {
            return result.data;
        }
        return null;
    } catch (error) {
        console.error('Erro ao buscar informações completas do paciente:', error);
        return null;
    }
}

async function preencherPacoteAutomatico(pacienteId) {
    if (!pacienteId) {
        resetarInfoAtendimento();
        return;
    }
    
    const pacienteInfo = await buscarInfoCompletaPaciente(pacienteId);
    pacienteInfoAtual = pacienteInfo;
    
    if (!pacienteInfo) {
        mostrarToast('Erro ao buscar informações do paciente', 'danger');
        resetarInfoAtendimento();
        return;
    }
    
    const tipoPacoteField = document.getElementById('atendPacoteTipo');
    const dataInicioField = document.getElementById('atendInicioPacote');
    const atendUnidadeField = document.getElementById('atendUnidade');
    const infoPacienteDiv = document.getElementById('infoPacienteSelecionado');
    
    const finTipoPacote = document.getElementById('finTipoPacote');
    const finDataInicio = document.getElementById('finDataInicio');
    
    // Prioridade 1: Pacote Ativo formally registered
    if (pacienteInfo.pacote) {
        const pacote = pacienteInfo.pacote;
        const dataInicioISO = formataDataISO(pacote.data_inicio);
        
        if (tipoPacoteField) tipoPacoteField.value = pacote.tipo_pacote;
        if (dataInicioField) dataInicioField.value = dataInicioISO;
        if (finTipoPacote) finTipoPacote.value = pacote.tipo_pacote;
        if (finDataInicio) finDataInicio.value = dataInicioISO;
        
        mostrarToast(`Pacote ${pacote.tipo_pacote} ativo encontrado!`, 'success');
    } 
    // Prioridade 2: Histórico do último atendimento (Solicitação do Usuário)
    else if (pacienteInfo.ultimo_atendimento) {
        const ultimo = pacienteInfo.ultimo_atendimento;
        const dataInicioISO = formataDataISO(ultimo.data_inicio_pacote);
        
        if (tipoPacoteField) tipoPacoteField.value = ultimo.tipo_pacote;
        if (dataInicioField) dataInicioField.value = dataInicioISO;
        if (atendUnidadeField) atendUnidadeField.value = ultimo.unidade || 'ESPAÇO GUANAIS';
        
        if (finTipoPacote) finTipoPacote.value = ultimo.tipo_pacote;
        if (finDataInicio) finDataInicio.value = dataInicioISO;
        
        mostrarToast(`Histórico encontrado: Pacote ${ultimo.tipo_pacote} (Início: ${ultimo.data_inicio_pacote})`, 'info');
    } else {
        if (tipoPacoteField) tipoPacoteField.value = 'Avulso';
        if (dataInicioField) dataInicioField.value = '';
        if (finTipoPacote) finTipoPacote.value = 'Avulso';
        if (finDataInicio) finDataInicio.value = '';
    }

    // Atualizar visualização do resumo
    if (infoPacienteDiv) {
        const totalAtendimentos = pacienteInfo.total_atendimentos || 0;
        const totalFaltas = pacienteInfo.total_faltas || 0;
        const ultimoAtend = pacienteInfo.ultimo_atendimento;
        
        let htmlInfo = `
            <div class="alert alert-info mb-0">
                <div class="row g-3">
                    <div class="col-md-4">
                        <div class="d-flex align-items-center mb-2">
                            <i class="bi bi-person-circle me-2 text-primary"></i>
                            <div>
                                <strong>Paciente:</strong><br>
                                <span class="text-muted">${escaparHtml(pacienteInfo.nome)}</span>
                            </div>
                        </div>
                        <div class="d-flex align-items-center">
                            <i class="bi bi-clock-history me-2 text-muted"></i>
                            <span class="text-muted">Último: ${ultimoAtend ? ultimoAtend.data_atendimento : 'Nunca'}</span>
                        </div>
                    </div>`;

        if (pacienteInfo.pacote) {
            const pacote = pacienteInfo.pacote;
            const sessoesRealizadas = pacote.sessoes_realizadas || 0;
            const sessoesRestantes = pacote.sessoes_restantes || 0;
            
            htmlInfo += `
                    <div class="col-md-4">
                        <div class="d-flex align-items-center mb-2">
                            <i class="bi bi-box-seam me-2 text-success"></i>
                            <div>
                                <strong>Pacote ${pacote.tipo_pacote} (Ativo)</strong><br>
                                <span class="text-muted">Início: ${pacote.data_inicio}</span>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-4">
                        <div class="row g-2">
                            <div class="col-6">
                                <div class="p-2 bg-white rounded shadow-sm text-center">
                                    <small class="text-muted d-block">Sessões</small>
                                    <strong class="text-success">${sessoesRealizadas}/${pacote.sessoes_estimadas || 0}</strong>
                                </div>
                            </div>
                            <div class="col-6">
                                <div class="p-2 bg-white rounded shadow-sm text-center">
                                    <small class="text-muted d-block">Restantes</small>
                                    <strong class="text-warning">${sessoesRestantes}</strong>
                                </div>
                            </div>
                        </div>
                    </div>`;
        } else if (ultimoAtend) {
            htmlInfo += `
                    <div class="col-md-4">
                        <div class="d-flex align-items-center mb-2">
                            <i class="bi bi-arrow-repeat me-2 text-info"></i>
                            <div>
                                <strong>Último Pacote: ${ultimoAtend.tipo_pacote}</strong><br>
                                <span class="text-muted">Início Ref: ${ultimoAtend.data_inicio_pacote}</span>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-4">
                        <div class="row g-2">
                            <div class="col-6">
                                <div class="p-2 bg-white rounded shadow-sm text-center">
                                    <small class="text-muted d-block">Total Atend.</small>
                                    <strong class="text-primary">${totalAtendimentos}</strong>
                                </div>
                            </div>
                            <div class="col-6">
                                <div class="p-2 bg-white rounded shadow-sm text-center">
                                    <small class="text-muted d-block">Faltas</small>
                                    <strong class="text-danger">${totalFaltas}</strong>
                                </div>
                            </div>
                        </div>
                    </div>`;
        } else {
            htmlInfo += `
                    <div class="col-md-8 text-center py-2">
                        <em class="text-muted">Nenhum histórico de pacotes ou atendimentos encontrado.</em>
                    </div>`;
        }
        
        htmlInfo += `</div></div>`;
        infoPacienteDiv.innerHTML = htmlInfo;
    }
}

function resetarInfoAtendimento() {
    const infoPacienteDiv = document.getElementById('infoPacienteSelecionado');
    if (infoPacienteDiv) {
        infoPacienteDiv.innerHTML = '';
    }
    pacienteInfoAtual = null;
}

// Listeners para preencher automaticamente quando selecionar paciente
document.addEventListener('DOMContentLoaded', function() {
    const atendData = document.getElementById('atendData');
    if (atendData) {
        atendData.value = hojeISO();
    }
    
    const atendPaciente = document.getElementById('atendPaciente');
    const finPaciente = document.getElementById('finPaciente');
    
    if (atendPaciente) {
        atendPaciente.addEventListener('change', function() {
            if (this.value) preencherPacoteAutomatico(this.value);
            else resetarInfoAtendimento();
        });
    }
    
    if (finPaciente) {
        finPaciente.addEventListener('change', function() {
            if (this.value) preencherPacoteAutomatico(this.value);
        });
    }
});

